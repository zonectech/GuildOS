import { withEventMutation } from './event-capacity.service';
import { siteLink } from '../../utils/site-link';
import { attendanceEligibility } from './event-attendance-eligibility';
import { ticketCoveredDays } from './event-ticket.service';
import { UserModel } from '../../models/user.model';
import { assertCertificateAttendance } from './event-certificate-policy';
import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { EventModel, DEFAULT_CERTIFICATE_THEME, DEFAULT_CERTIFICATE_CONTENT } from '../../models/event.model';
import { EventSponsorModel } from '../../models/event-sponsor.model';
import { EventPartnershipModel } from '../../models/event-partnership.model';
import { EventRegistrationModel } from '../../models/event-registration.model';
import { EventVolunteerModel } from '../../models/event-volunteer.model';
import { CertificateModel } from '../../models/certificate.model';
import { CommunityModel } from '../../models/community.model';
import { PostModel } from '../../models/post.model';
import { ReputationActivityModel } from '../../models/reputation-activity.model';
import { authStore } from '../../store/auth-store';
import { buildDomainActivityRecord } from '../domain-activity.service';
import { createMilestonePost } from '../feed.service';
import { createNotification } from '../notification.service';
import { recalculateReputation } from '../reputation.service';
import { sendEmail, certificateEarnedEmail } from '../../utils/email';
import { requireEventManager, isMultiDayEvent, distinctDaysAttended, eventTotalDays } from './event-shared';
import { sendEventAppreciation } from './event-registration.service';
import { certificateNameFrom, cleanCertificateName } from '../../utils/certificate-name';
import { teamQualifies } from './event-team-registration.service';

// Crockford-style alphabet: no I/L/O/U so serials can be read out loud or typed from
// print without ambiguity (0/O, 1/I/L confusion).
const SERIAL_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ0123456789';

type EffectiveCertificateStatus = 'VERIFIED' | 'REVOKED' | 'EXPIRED' | 'INVALID';

function randomSerialSuffix(length = 8): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += SERIAL_ALPHABET[bytes[i] % SERIAL_ALPHABET.length]; // 256 % 32 === 0 → uniform
  }
  return out;
}

/**
 * Serials are RANDOM (e.g. KTV-2026-7WQ4K9TB; ones issued before the rename start GLD-), not sequential. Sequential counters
 * race under concurrent issuance, get re-used after deletions (a freed number could
 * silently point new people at old shared links), and leak issuance volume. 32^8 ≈
 * 1.1 trillion combinations per year-prefix make collisions practically impossible,
 * the exists() probe plus the unique index on `serial` make them actually impossible.
 */
async function generateCertificateSerial(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `KTV-${year}-`;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const serial = `${prefix}${randomSerialSuffix()}`;
    const exists = await CertificateModel.exists({ serial });
    if (!exists) return serial;
  }
  return `${prefix}${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
}

function certificateVerificationUrl(serial: string) {
  return siteLink(`/certificates/${serial}`);
}

function resolveCertificateStatus(input: {
  status?: string | null;
  expiresAt?: Date | null;
}): EffectiveCertificateStatus {
  if (input.status === 'REVOKED') return 'REVOKED';
  if (input.status === 'INVALID') return 'INVALID';
  if (input.status === 'EXPIRED') return 'EXPIRED';
  if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) return 'EXPIRED';
  return 'VERIFIED';
}

// Shared with the leadership-session certificate flow (community-leader-certificate.service).
export { generateCertificateSerial, certificateVerificationUrl };

export async function issueEventCertificates(eventId: string, actorId: string) {
  const event = await requireEventManager(eventId, actorId);
  if (!event.certificateEnabled) {
    throw new Error('Certificates are not enabled for this event');
  }
  assertCertificateAttendance(event);
  if (!event.attendanceFinalizedAt) {
    throw new Error('Finalize attendance before issuing certificates');
  }
  const mode = event.certificateMode ?? 'STANDARD';
  // External listings have no team on Kintriva, so their certificates always go to attendees.
  const audience = event.attendanceSource === 'EXTERNAL' ? 'ALL' : (event.certificateAudience ?? 'ALL');
  const forAttendees = audience !== 'TEAM';
  if (forAttendees && mode === 'CUSTOM' && !event.certificateTemplate) {
    throw new Error('Upload a certificate template before issuing');
  }

  const community = await CommunityModel.findById(event.communityId).lean();
  if (!community) {
    throw new Error('Community not found');
  }
  if (community.verificationStatus !== 'VERIFIED') {
    throw new Error('Only verified communities can issue certificates');
  }

  if (!event.endDate || event.endDate.getTime() > Date.now()) {
    throw new Error('Wait until the event ends before issuing attendance certificates');
  }
  const team = await mintTeamCertificates(eventId, actorId).catch(() => 0);
  if (!forAttendees) {
    const total = await CertificateModel.countDocuments({ eventId });
    return { issued: team, totalCertificates: total, appreciationSent: 0 };
  }
  const result = await mintEventCertificates(eventId, actorId, () => requireEventManager(eventId, actorId));
  return { ...result, issued: result.issued + team };
}

/**
 * Certificates go out on their own at check-out and at finalize. Anything not
 * ready yet (event still running, community unverified, no template) is skipped
 * quietly, and the organizer's Issue button stays as the backup.
 */
export async function autoIssueEventCertificates(eventId: string, registrationId?: string) {
  const load = async () => {
    const event = await EventModel.findOne({ _id: eventId, deletedAt: null });
    if (!event) throw new Error('Event not found');
    return event;
  };
  const event = await load();
  if (!event.certificateEnabled || !event.endDate || event.endDate.getTime() > Date.now()) return null;
  // Certificates only ever go to finalized attendance.
  if (!event.attendanceFinalizedAt) return null;
  if (event.attendanceSource !== 'EXTERNAL' && !event.qrEnabled) return null;
  const forAttendees = event.attendanceSource === 'EXTERNAL' || (event.certificateAudience ?? 'ALL') !== 'TEAM';
  if (forAttendees && (event.certificateMode ?? 'STANDARD') === 'CUSTOM' && !event.certificateTemplate) return null;
  const community = await CommunityModel.findById(event.communityId).select('verificationStatus archivedAt adminSuspended').lean();
  if (!community || community.verificationStatus !== 'VERIFIED' || community.archivedAt || community.adminSuspended) return null;
  // The event team first, so a helper who also attended gets the volunteer certificate as their one.
  const team = registrationId ? 0 : await mintTeamCertificates(eventId, String(event.createdBy)).catch(() => 0);
  if (!forAttendees) return { issued: team, totalCertificates: await CertificateModel.countDocuments({ eventId }), appreciationSent: 0 };
  const result = await mintEventCertificates(eventId, String(event.createdBy), load, registrationId);
  return { ...result, issued: result.issued + team };
}

/**
 * Gives the event team's certificates for one person, or for everyone marked as here, once the event
 * gives certificates and attendance is finalized. Called when someone is marked after finalize and when
 * a helper verifies their email. Never throws: anything not ready is skipped, as with attendance.
 */
export async function issueTeamCertificates(eventId: string, userId?: string) {
  const event = await EventModel.findOne({ _id: eventId, deletedAt: null }).select('createdBy').lean();
  if (!event) return 0;
  return mintTeamCertificates(eventId, String(event.createdBy), userId).catch((error) => {
    console.warn('[Kintriva] team certificate issue failed:', error instanceof Error ? error.message : error);
    return 0;
  });
}

/** The attendance wording doesn't fit a helper, so their certificate keeps only the design, logo and signer. */
const teamContent = (content: typeof DEFAULT_CERTIFICATE_CONTENT | undefined | null) => ({ ...(content ?? DEFAULT_CERTIFICATE_CONTENT), title: '', message: '' });

/**
 * Volunteer certificates for the people on the event team who were marked as here (by an organizer or
 * by scanning at the door). One certificate per person per event still holds: someone who also attended
 * and already has the attendance certificate has it turned into the volunteer one (same serial and link).
 */
/**
 * How a volunteer certificate is drawn. Attendee artwork usually says "for attending", so it is never
 * reused for the team: the team gets its own uploaded artwork (same name, QR and signature spots), or
 * the Kintriva design when the organizer added none.
 */
function teamDesign(event: { certificateMode?: string; certificateTeamTemplate?: string; certificateQrBox?: unknown; certificateSignatureBox?: unknown }) {
  const custom = event.certificateMode === 'CUSTOM' && Boolean(event.certificateTeamTemplate);
  return {
    mode: (custom ? 'CUSTOM' : 'STANDARD') as 'CUSTOM' | 'STANDARD',
    templateImage: custom ? String(event.certificateTeamTemplate) : '',
    qrBox: custom ? (event.certificateQrBox ?? null) : null,
    signatureBox: custom ? (event.certificateSignatureBox ?? null) : null,
  };
}

async function mintTeamCertificates(eventId: string, actorId: string, onlyUserId?: string) {
  if (!mongoose.isValidObjectId(eventId)) return 0;
  const event = await EventModel.findOne({ _id: eventId, deletedAt: null });
  if (!event?.certificateEnabled || !event.attendanceFinalizedAt) return 0;
  if ((event.certificateAudience ?? 'ALL') === 'ATTENDEES') return 0;
  const design = teamDesign(event);
  const community = await CommunityModel.findById(event.communityId).lean();
  if (!community || community.verificationStatus !== 'VERIFIED' || community.archivedAt || community.adminSuspended) return 0;
  const team = (await EventVolunteerModel.find({ eventId, presentAt: { $ne: null }, ...(onlyUserId ? { userId: onlyUserId } : {}) }).lean()).filter((row) => teamQualifies(event, row));
  let issued = 0;
  for (const row of team) {
    // Like attendance certificates, these need a verified email; issuePendingCertificates catches up later.
    const user = await UserModel.findOne({ _id: row.userId, status: 'ACTIVE', deletedAt: null, emailVerified: true });
    if (!user) continue;
    const existing = await CertificateModel.findOne({ eventId, userId: row.userId });
    if (existing) {
      if (existing.type !== 'VOLUNTEER' && existing.status === 'VERIFIED') {
        existing.type = 'VOLUNTEER';
        existing.sectionName = row.duty ?? '';
        existing.content = teamContent(existing.content as typeof DEFAULT_CERTIFICATE_CONTENT);
        // Swap the attendee artwork for the team's design, so it never says "for attending".
        existing.mode = design.mode;
        existing.templateImage = design.templateImage;
        existing.qrBox = design.qrBox as typeof existing.qrBox;
        existing.signatureBox = design.signatureBox as typeof existing.signatureBox;
        await existing.save();
      }
      continue;
    }
    const registration = await EventRegistrationModel.findOne({ eventId, userId: row.userId }).select('_id').lean();
    let created;
    try {
      created = await CertificateModel.create({
        serial: await generateCertificateSerial(),
        verificationToken: randomUUID(),
        eventId,
        communityId: event.communityId,
        userId: row.userId,
        registrationId: registration?._id ?? null,
        attendeeName: certificateNameFrom(user),
        eventTitle: event.title,
        communityName: community.name,
        university: user.profile?.university ?? '',
        type: 'VOLUNTEER',
        mode: design.mode,
        templateImage: design.templateImage,
        namePlacement: event.certificateNamePlacement,
        qrBox: design.qrBox,
        signatureBox: design.signatureBox,
        theme: event.certificateTheme ?? DEFAULT_CERTIFICATE_THEME,
        content: teamContent(event.certificateContent),
        style: event.certificateStyle ?? 'CLASSIC',
        eventDate: event.startDate ?? null,
        attendanceEvidence: 'GUILDOS',
        attendanceMinutes: 0,
        daysAttended: 0,
        totalDays: 0,
        // The duty they did (e.g. "Registration desk"), shown on the certificate.
        sectionName: row.duty ?? '',
        issuedBy: actorId,
      });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) continue; // issued a moment ago by another run
      throw error;
    }
    if (registration) await EventRegistrationModel.updateOne({ _id: registration._id }, { $set: { certificateIssued: true } });
    await createNotification({
      userId: String(row.userId),
      type: 'CERTIFICATE_EARNED',
      title: `You earned a volunteer certificate for ${event.title}`,
      body: community.name,
      link: `/certificates/${created.serial}`,
    });
    if (user.email) {
      void sendEmail(user.email, certificateEarnedEmail(user.fullName, event.title, community.name, certificateVerificationUrl(created.serial))).catch(() => undefined);
    }
    issued++;
  }
  if (issued) await EventModel.updateOne({ _id: eventId }, { certificatesIssued: await CertificateModel.countDocuments({ eventId }) });
  return issued;
}

async function mintEventCertificates(
  eventId: string,
  actorId: string,
  loadEvent: () => ReturnType<typeof requireEventManager>,
  registrationId?: string,
) {
  const event = await loadEvent();
  const community = await CommunityModel.findById(event.communityId).lean();
  if (!community) {
    throw new Error('Community not found');
  }
  const eligible=await EventRegistrationModel.find({eventId,status:'COMPLETED',certificateIssued:false,certificateEligible:true,...(registrationId?{_id:registrationId}:{})});
  let issued=0;
  for(const initial of eligible){
    const minted=await withEventMutation(eventId,async()=>{
      const event=await loadEvent();
      if(!event.certificateEnabled)return null;
      assertCertificateAttendance(event);
      const mode=event.certificateMode ?? 'STANDARD';
      if(mode==='CUSTOM'&&!event.certificateTemplate)throw new Error('Upload a certificate template before issuing');
      const registration=await EventRegistrationModel.findOne({_id:initial._id,eventId,status:'COMPLETED',certificateIssued:false,certificateEligible:true});
      if(!registration)return null;
      const covered=await ticketCoveredDays(event,String(registration.userId),String(registration._id));
      if(!attendanceEligibility(event,registration,covered)){registration.certificateEligible=false;await registration.save();return null;}
      const community=await CommunityModel.findById(event.communityId).lean();
      if(!community||community.verificationStatus!=='VERIFIED'||community.archivedAt||community.adminSuspended)throw new Error('Only active verified communities can issue certificates');
      // A certificate needs a verified email address. Unverified attendees stay eligible and get it the moment they verify (issuePendingCertificates).
      const user=await UserModel.findOne({_id:registration.userId,status:'ACTIVE',deletedAt:null,emailVerified:true});if(!user)return null;
      const existing=await CertificateModel.findOne({eventId,userId:registration.userId});
      if(existing){registration.certificateIssued=true;await registration.save();return {created:existing,registration,user,fresh:false};}
    const created = await CertificateModel.create({
        serial: await generateCertificateSerial(),
        verificationToken: randomUUID(),
        eventId,
        communityId: event.communityId,
        userId: registration.userId,
        registrationId: registration._id,
        attendeeName: certificateNameFrom(user),
        eventTitle: event.title,
        communityName: community.name,
        university: user.profile?.university ?? '',
        type: event.certificateType ?? 'ATTENDANCE',
        mode,
        templateImage: mode === 'CUSTOM' ? event.certificateTemplate : '',
        namePlacement: event.certificateNamePlacement,
        // Verification QR for custom artwork (null = none). Copied at issue time, like the placement.
        qrBox: mode === 'CUSTOM' ? (event.certificateQrBox ?? null) : null,
        signatureBox: mode === 'CUSTOM' ? (event.certificateSignatureBox ?? null) : null,
        theme: event.certificateTheme ?? DEFAULT_CERTIFICATE_THEME,
        content: event.certificateContent ?? DEFAULT_CERTIFICATE_CONTENT,
        style: event.certificateStyle ?? 'CLASSIC',
        eventDate: event.startDate ?? null,
        attendanceEvidence: registration.attendanceEvidence ?? 'GUILDOS',
        attendanceMinutes: registration.attendanceMinutes ?? 0,
        // Multi-day proof-of-work: "Attended 3 of 3 days" on the certificate.
        daysAttended: isMultiDayEvent(event) ? distinctDaysAttended(event, registration) : 0,
        totalDays: isMultiDayEvent(event) ? eventTotalDays(event) : 0,
        // Section/track completed (e.g. "Data Science") — snapshotted so later edits don't rewrite history.
        sectionName: (event.sections ?? []).find((s) => s.key === registration.sectionKey)?.name ?? '',
        issuedBy: actorId,
      });

      registration.certificateIssued=true;await registration.save();
      return {created,registration,user,fresh:true};
    });
    if(!minted)continue;
    const {created,registration,user}=minted;
    if(minted.fresh){
      await buildDomainActivityRecord(registration.userId.toString(), 'CERTIFICATE', event.title, `Certificate for ${event.title}`);
      await createMilestonePost(registration.userId.toString(), {
        type: 'CERTIFICATE',
        label: `Earned a verified certificate for ${event.title} · @${community.name}`,
        refId: created._id.toString(),
        communityId: event.communityId.toString(),
        // Tag the community so the caption renders it as a clickable mention.
        tags: [{ type: 'COMMUNITY', refId: event.communityId.toString(), label: community.name, handle: community.slug }],
      });
      await createNotification({
        userId: registration.userId.toString(),
        type: 'CERTIFICATE_EARNED',
        title: `You earned a certificate for ${event.title}`,
        body: community.name,
        link: `/certificates/${created.serial}`,
      });
      // Instant congratulations email (fire-and-forget so the issue loop stays fast).
      if (user.email) {
        void sendEmail(
          user.email,
          certificateEarnedEmail(user.fullName, event.title, community.name, certificateVerificationUrl(created.serial)),
        ).catch(() => undefined);
      }
    }
    issued++;
  }

  const total = await CertificateModel.countDocuments({ eventId });
  await EventModel.updateOne({ _id: eventId }, { certificatesIssued: total });

  // AUTO appreciation: pair the thank-you blast with the certificate drop so
  // organizers don't have to remember it (CUSTOM = designed by hand, OFF = none).
  // Single check-outs skip it, or the first person out would trigger it for everyone.
  // Only when the organizer wrote their own message: otherwise the standard thank-you sent when
  // attendance closes (notifyAttendeeThankYou) covers it, and attendees would get two.
  let appreciationSent = Boolean(event.appreciationSentAt);
  const ownMessage = Boolean(event.appreciationDesign?.message?.trim() || event.appreciationDesign?.subject?.trim());
  if (!registrationId && total > 0 && event.appreciationMode === 'AUTO' && ownMessage && !event.appreciationSentAt) {
    await sendEventAppreciation(eventId, actorId, {})
      .then(() => {
        appreciationSent = true;
      })
      .catch((error) => {
        console.warn('[Kintriva] auto appreciation failed:', error instanceof Error ? error.message : error);
      });
  }

  return { issued, totalCertificates: total, appreciationSent };
}

export async function listUserCertificates(userId: string) {
  const certificates = await CertificateModel.find({ userId }).sort({ issuedAt: -1 }).lean();
  // The event's own date and link, so certificates show the same date as the stamp for that event.
  const events = await EventModel.find({ _id: { $in: certificates.map((c) => c.eventId).filter(Boolean) } }).select('startDate slug timezone').lean();
  const eventById = new Map(events.map((e) => [String(e._id), e]));
  return certificates.map((certificate) => ({
    eventDate: eventById.get(String(certificate.eventId))?.startDate ?? null,
    eventSlug: eventById.get(String(certificate.eventId))?.slug ?? '',
    serial: certificate.serial,
    eventTitle: certificate.eventTitle,
    communityName: certificate.communityName,
    type: certificate.type ?? 'ATTENDANCE',
    status: resolveCertificateStatus(certificate),
    verificationUrl: certificateVerificationUrl(certificate.serial),
    issuedAt: certificate.issuedAt,
    expiresAt: certificate.expiresAt ?? null,
  }));
}

/** Light certificate lookup for link previews — never touches verification counters. */
export async function getCertificateMetaBySerial(serial: string) {
  const certificate = await CertificateModel.findOne({ serial })
    .select('serial attendeeName eventTitle communityName type status issuedAt')
    .lean();
  if (!certificate) {
    throw new Error('Certificate not found');
  }
  return {
    serial: certificate.serial,
    attendeeName: certificate.attendeeName,
    eventTitle: certificate.eventTitle,
    communityName: certificate.communityName,
    type: certificate.type ?? 'ATTENDANCE',
    status: resolveCertificateStatus(certificate),
    issuedAt: certificate.issuedAt,
    expiresAt: certificate.expiresAt ?? null,
  };
}

export async function getCertificateBySerial(serial: string) {
  const certificate = await CertificateModel.findOneAndUpdate(
    { serial },
    { $inc: { verificationCount: 1 }, $set: { lastVerifiedAt: new Date() } },
    { new: true },
  ).lean();
  if (!certificate) {
    throw new Error('Certificate not found');
  }
  const status = resolveCertificateStatus(certificate);
  // Sponsor perk delivery (LOGO_CERTIFICATES): sponsors flagged for certificate
  // placement appear on every certificate issued for the event. Leadership-session
  // certificates have no event, so all the event-derived extras stay empty.
  const [certificateSponsors, certEvent, acceptedPartnerships] = certificate.eventId
    ? await Promise.all([
        EventSponsorModel.find({ eventId: certificate.eventId, showOnCertificate: true })
          .sort({ createdAt: 1 })
          .select('name logo')
          .lean(),
        EventModel.findById(certificate.eventId).select('partners').lean(),
        EventPartnershipModel.find({ eventId: certificate.eventId, status: 'ACCEPTED' }).select('communityId').lean(),
      ])
    : [[], null, []];
  const coHostCommunities = acceptedPartnerships.length
    ? await CommunityModel.find({ _id: { $in: acceptedPartnerships.map((p) => p.communityId) } }).select('name logo').lean()
    : [];
  return {
    verified: status === 'VERIFIED',
    status,
    serial: certificate.serial,
    attendeeName: certificate.attendeeName,
    studentName: certificate.attendeeName,
    eventTitle: certificate.eventTitle,
    eventName: certificate.eventTitle,
    communityName: certificate.communityName,
    university: certificate.university ?? '',
    type: certificate.type ?? 'ATTENDANCE',
    mode: certificate.mode ?? 'STANDARD',
    templateImage: certificate.templateImage,
    namePlacement: certificate.namePlacement,
    qrBox: certificate.qrBox ?? null,
    theme: certificate.theme ?? DEFAULT_CERTIFICATE_THEME,
    content: certificate.content ?? DEFAULT_CERTIFICATE_CONTENT,
    style: certificate.style ?? 'CLASSIC',
    eventDate: certificate.eventDate,
    attendanceEvidence: certificate.attendanceEvidence ?? 'GUILDOS',
    attendanceDuration: certificate.attendanceMinutes ?? 0,
    attendanceMinutes: certificate.attendanceMinutes ?? 0,
    daysAttended: certificate.daysAttended ?? 0,
    totalDays: certificate.totalDays ?? 0,
    sectionName: certificate.sectionName ?? '',
    verificationUrl: certificateVerificationUrl(certificate.serial),
    verificationCount: certificate.verificationCount ?? 0,
    revokeReason: certificate.revokeReason ?? '',
    expiresAt: certificate.expiresAt ?? null,
    invalidationReason: certificate.invalidationReason ?? '',
    issueDate: certificate.issuedAt,
    issuedAt: certificate.issuedAt,
    sponsors: certificateSponsors.map((s) => ({ name: s.name, logo: s.logo })),
    partners: (certEvent?.partners ?? []).map((p) => ({ name: p.name, logo: p.logo })),
    coHosts: coHostCommunities.map((c) => ({ name: c.name, logo: c.logo })),
  };
}

export async function revokeCertificate(serial: string, adminId: string, reason: string) {
  const certificate = await CertificateModel.findOne({ serial });
  if (!certificate) {
    throw new Error('Certificate not found');
  }
  certificate.status = 'REVOKED';
  certificate.revokedAt = new Date();
  certificate.revokedBy = new mongoose.Types.ObjectId(adminId);
  certificate.revokeReason = reason?.trim() ?? '';
  certificate.invalidationReason = '';
  certificate.invalidatedAt = null;
  certificate.invalidatedBy = null;
  await certificate.save();

  // Revoke ≠ delete: the record and its serial stay forever, and the public page keeps
  // answering "REVOKED" — but the flywheel side-effects are rolled back so a revoked
  // credential stops decorating the holder's profile:
  // 1. The "earned a certificate" milestone post comes off their feed.
  await PostModel.deleteMany({
    kind: 'MILESTONE',
    'milestone.type': 'CERTIFICATE',
    'milestone.refId': certificate._id.toString(),
  }).catch(() => undefined);
  // 2. Leadership-service certificates also awarded Guild Score points — take those back.
  if (certificate.leaderId && certificate.userId) {
    const removed = await ReputationActivityModel.deleteOne({
      userId: certificate.userId,
      type: 'LEADERSHIP_SERVED',
      referenceId: certificate.leaderId,
    }).catch(() => null);
    if (removed?.deletedCount) {
      await recalculateReputation(certificate.userId.toString()).catch(() => undefined);
    }
  }

  return {
    serial: certificate.serial,
    status: certificate.status,
    revokedAt: certificate.revokedAt,
    revokeReason: certificate.revokeReason,
  };
}

export async function invalidateCertificate(serial: string, adminId: string, reason: string) {
  const certificate = await CertificateModel.findOne({ serial });
  if (!certificate) {
    throw new Error('Certificate not found');
  }
  certificate.status = 'INVALID';
  certificate.invalidatedAt = new Date();
  certificate.invalidatedBy = new mongoose.Types.ObjectId(adminId);
  certificate.invalidationReason = reason?.trim() ?? '';
  await certificate.save();
  return {
    serial: certificate.serial,
    status: certificate.status,
    invalidatedAt: certificate.invalidatedAt,
    invalidationReason: certificate.invalidationReason,
  };
}

export async function setCertificateExpiry(serial: string, expiresAt: Date | null) {
  const certificate = await CertificateModel.findOne({ serial });
  if (!certificate) {
    throw new Error('Certificate not found');
  }
  certificate.expiresAt = expiresAt;
  if (certificate.status === 'EXPIRED') {
    certificate.status = 'VERIFIED';
  }
  await certificate.save();
  return {
    serial: certificate.serial,
    status: resolveCertificateStatus(certificate),
    expiresAt: certificate.expiresAt,
  };
}
/**
 * Someone just verified their email: issue every certificate they earned while unverified (attendance
 * finalized, record complete and eligible, nothing issued yet). Safe to call more than once.
 */
export async function issuePendingCertificates(userId: string) {
  const pending = await EventRegistrationModel.find({ userId, status: 'COMPLETED', certificateEligible: true, certificateIssued: false }).select('_id eventId').lean();
  let issued = 0;
  for (const r of pending) {
    const event = await EventModel.findOne({ _id: r.eventId, deletedAt: null }).select('attendanceFinalizedAt').lean();
    if (!event?.attendanceFinalizedAt) continue;
    const result = await autoIssueEventCertificates(String(r.eventId), String(r._id)).catch(() => null);
    if (result) issued += 1;
  }
  // Event team certificates they earned while unverified.
  const team = await EventVolunteerModel.find({ userId, presentAt: { $ne: null } }).select('eventId').lean();
  for (const t of team) issued += await issueTeamCertificates(String(t.eventId), userId);
  return issued;
}

/**
 * An organizer corrects the name on a certificate they issued (a typo, or the student's full official name).
 * The serial and link stay the same; the student is told.
 */
export async function correctCertificateName(eventId: string, actorId: string, userId: string, rawName: string) {
  await requireEventManager(eventId, actorId);
  const name = cleanCertificateName(rawName);
  if (!name) throw new Error('Enter the name to print on the certificate');
  if (!mongoose.isValidObjectId(userId)) throw new Error('Certificate not found');
  const certificate = await CertificateModel.findOne({ eventId, userId });
  if (!certificate) throw new Error('Certificate not found');
  if (certificate.status !== 'VERIFIED') throw new Error('Only a valid certificate can be corrected');
  if (certificate.attendeeName === name) return { serial: certificate.serial, attendeeName: name };
  certificate.attendeeName = name;
  await certificate.save();
  await createNotification({
    userId,
    type: 'CERTIFICATE_EARNED',
    title: 'Your certificate name was updated',
    body: `Your certificate for ${certificate.eventTitle} now reads "${name}".`,
    link: `/certificates/${certificate.serial}`,
  }).catch(() => undefined);
  return { serial: certificate.serial, attendeeName: name };
}
