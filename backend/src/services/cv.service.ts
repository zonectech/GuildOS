import { randomUUID } from 'node:crypto';
import { siteLink } from '../utils/site-link';
import { authStore } from '../store/auth-store';
import { getReputation } from './reputation.service';
import { listUserCertificates } from './event.service';
import { getUserLeadershipHistory } from './community.service';
import { EventModel } from '../models/event.model';
import { EventRegistrationModel } from '../models/event-registration.model';
import { EventSpeakerModel } from '../models/event-speaker.model';
import { EventVolunteerModel } from '../models/event-volunteer.model';
import {
  CvDocumentModel,
  type CvContent,
  type CvCustomization,
  type CvExperienceItem,
  type CvLeadershipItem,
  type CvMode,
  type CvTemplate,
} from '../models/cv-document.model';
import { CvProjectModel } from '../models/cv-project.model';
import { CvGenerationLogModel } from '../models/cv-generation-log.model';
import { enhanceCvContent, PROMPT_VERSION } from './cv-ai.service';
import { listMyCredentials } from './external-credential.service';
import { listUserHackathonProjects } from './hackathon/hackathon-profile.service';
import { createNotification } from './notification.service';

const TEMPLATES: CvTemplate[] = ['PROFESSIONAL', 'MODERN', 'EXECUTIVE', 'ACADEMIC', 'TECHNICAL'];
const MODES: CvMode[] = ['INTERNSHIP', 'SCHOLARSHIP', 'LEADERSHIP', 'TECHNICAL'];

function roleLabel(role: string) {
  return role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function periodLabel(start: Date | null, end: Date | null) {
  const fmt = (d: Date | null) => (d ? new Date(d).toLocaleDateString('en-NG', { year: 'numeric', month: 'short', timeZone: 'Africa/Lagos' }) : '');
  const s = fmt(start);
  const e = end ? fmt(end) : 'Present';
  return [s, e].filter(Boolean).join(' – ');
}

async function generateCvId(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `CV-${year}-`;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const count = await CvDocumentModel.countDocuments({ cvId: { $regex: `^${prefix}` } });
    const cvId = `${prefix}${String(count + 1 + attempt).padStart(6, '0')}`;
    const exists = await CvDocumentModel.exists({ cvId });
    if (!exists) return cvId;
  }
  return `${prefix}${randomUUID().slice(0, 6).toUpperCase()}`;
}

type GenerateInput = {
  template?: string;
  mode?: string;
  customization?: Partial<CvCustomization>;
  projects?: Array<{ name?: string; description?: string; url?: string; role?: string }>;
};

async function buildBaselineContent(userId: string, projects: GenerateInput['projects']) {
  const user = await authStore.getPublicUserById(userId);
  if (!user) throw new Error('User not found');

  const [reputation, certificates, leadershipHistory, organizedEvents, speakerRecords, volunteerRecords, eventsCompleted, externalCredentials, hackathonProjects] = await Promise.all([
    getReputation(userId),
    listUserCertificates(userId),
    getUserLeadershipHistory(userId),
    EventModel.find({ createdBy: userId, deletedAt: null }).select('title').sort({ createdAt: -1 }).lean(),
    EventSpeakerModel.find({ userId }).lean(),
    EventVolunteerModel.find({ userId }).lean(),
    EventRegistrationModel.countDocuments({ userId, status: 'COMPLETED' }),
    listMyCredentials(userId),
    listUserHackathonProjects(userId),
  ]);

  const profileUrl = siteLink(`/u/${encodeURIComponent(user.profile.username || userId)}`);

  const leadership: CvLeadershipItem[] = leadershipHistory.map((entry) => {
    const org = entry.community?.name ?? 'Student Community';
    const title = roleLabel(entry.role);
    return {
      title,
      organization: org,
      startDate: entry.startDate ?? null,
      endDate: entry.endDate ?? null,
      current: entry.current,
      verified: entry.verificationStatus === 'VERIFIED',
      bullets: [
        `Served as ${title} of ${org}${entry.current ? ' (current)' : ''}.`,
        'Coordinated members, activities, and community operations.',
      ],
    };
  });

  const experience: CvExperienceItem[] = [];
  for (const ev of organizedEvents) {
    experience.push({
      kind: 'ORGANIZER',
      title: 'Event Organizer',
      organization: ev.title,
      period: '',
      url: '',
      bullets: [`Planned and ran "${ev.title}", managing logistics and participants.`],
    });
  }
  const speakerEventIds = speakerRecords.map((s) => s.eventId);
  const volunteerEventIds = volunteerRecords.map((v) => v.eventId);
  const linkedEvents = await EventModel.find({ _id: { $in: [...speakerEventIds, ...volunteerEventIds] } }).select('title').lean();
  const eventTitleById = new Map(linkedEvents.map((e) => [e._id.toString(), e.title]));

  for (const sp of speakerRecords) {
    const title = eventTitleById.get(sp.eventId.toString()) ?? 'Community Event';
    experience.push({
      kind: 'SPEAKER',
      title: `${roleLabel(sp.speakerType)} Speaker`,
      organization: title,
      period: '',
      url: '',
      bullets: [`Delivered a ${sp.speakerType.toLowerCase()} session at "${title}".`],
    });
  }
  for (const vol of volunteerRecords) {
    const title = eventTitleById.get(vol.eventId.toString()) ?? 'Community Event';
    // The default role names ("Volunteer", the older "Event Helper") add nothing to "Event Volunteer".
    const custom = Boolean(vol.role && !['volunteer', 'community volunteer', 'event helper', 'event volunteer'].includes(vol.role.trim().toLowerCase()));
    experience.push({
      kind: 'VOLUNTEER',
      title: custom ? `Volunteer, ${vol.role}` : 'Event Volunteer',
      organization: title,
      period: '',
      url: '',
      bullets: [`Supported "${title}"${custom ? ` as ${vol.role}` : ' as a volunteer'}, contributing to smooth delivery.`],
    });
  }
  // Hackathon projects are recorded by Kintriva (team + submission), unlike self-declared projects.
  for (const hp of hackathonProjects) {
    experience.push({
      kind: 'PROJECT',
      title: hp.awards.length ? `${hp.title} (${hp.awards.join(', ')})` : hp.title,
      organization: `${hp.eventTitle} (Hackathon${hp.communityName ? `, ${hp.communityName}` : ''})`,
      period: '',
      url: hp.url,
      bullets: [
        `${hp.teamSize > 1 ? `Built with a team of ${hp.teamSize}` : 'Built solo'} at "${hp.eventTitle}"${hp.tagline ? `: ${hp.tagline}` : '.'}`,
      ],
    });
  }
  for (const p of projects ?? []) {
    if (!p?.name?.trim()) continue;
    experience.push({
      kind: 'PROJECT',
      title: p.name.trim(),
      organization: p.role?.trim() || 'Personal Project',
      period: '',
      url: p.url?.trim() || '',
      bullets: [p.description?.trim() || 'Personal project.'],
    });
  }

  const certifications = [
    ...certificates.map((c) => ({
      title: c.eventTitle,
      issuer: c.communityName,
      date: (c.issuedAt as Date) ?? null,
      serial: c.serial,
      verifyUrl: c.verificationUrl,
      status: c.status,
    })),
    // Self-reported external credentials (Coursera, internships, etc) — no serial/verify link,
    // status marks them as unverified so the renderer never implies Kintriva verified them.
    ...externalCredentials.map((c) => ({
      title: c.title,
      issuer: c.issuer,
      date: c.issueDate ? new Date(c.issueDate) : null,
      serial: '',
      verifyUrl: '',
      status: 'SELF_REPORTED',
    })),
  ];

  // Skills — every entry traceable to a verified activity (plus the user's own declared skills).
  const skillSet = new Set<string>();
  for (const i of user.profile.interests ?? []) if (i.trim()) skillSet.add(i.trim());
  for (const s of user.profile.skills ?? []) if (s.trim()) skillSet.add(s.trim());
  if (leadership.length) ['Leadership', 'Community Management', 'Event Coordination'].forEach((s) => skillSet.add(s));
  if (speakerRecords.length) skillSet.add('Public Speaking');
  if (volunteerRecords.length) ['Teamwork', 'Volunteering'].forEach((s) => skillSet.add(s));
  if (organizedEvents.length) skillSet.add('Event Management');

  // Awards — from reputation level and badges.
  const awards: string[] = [];
  if (reputation.guildScore > 0) awards.push(`${reputation.level} Member`);
  for (const b of reputation.badges) awards.push(`${b.label}`);
  for (const hp of hackathonProjects) for (const label of hp.awards) awards.push(`${label}, ${hp.eventTitle}`);
  if (hackathonProjects.length) skillSet.add('Rapid Prototyping');

  const content: CvContent = {
    header: {
      fullName: user.fullName,
      email: user.email,
      phone: user.profile.phoneNumber ?? '',
      location: user.profile.location ?? '',
      publicProfileUrl: profileUrl,
    },
    summary: '',
    education: {
      university: user.profile.university ?? '',
      course: user.profile.department || user.profile.faculty || '',
      graduationYear: user.profile.graduationYear ?? null,
      level: user.profile.level ?? '',
      achievements: [],
    },
    leadership,
    experience,
    certifications,
    skills: Array.from(skillSet),
    projects: (projects ?? [])
      .filter((p) => p?.name?.trim())
      .map((p) => ({ name: p!.name!.trim(), description: p?.description?.trim() ?? '', url: p?.url?.trim() ?? '', role: p?.role?.trim() ?? '' })),
    awards,
    guildScore: reputation.guildScore > 0 ? { score: reputation.guildScore, level: reputation.level } : null,
  };

  return {
    content,
    source: { certificates: certificates.length, roles: leadership.length, events: eventsCompleted, credentials: externalCredentials.length },
  };
}

export async function generateCv(userId: string, input: GenerateInput) {
  const template = (TEMPLATES.includes(input.template as CvTemplate) ? input.template : 'PROFESSIONAL') as CvTemplate;
  const mode = (MODES.includes(input.mode as CvMode) ? input.mode : 'INTERNSHIP') as CvMode;

  const { content: baseline, source } = await buildBaselineContent(userId, input.projects);
  const { content, aiGenerated } = await enhanceCvContent(baseline, mode);

  // Projects persist across generations — next CV pre-fills them automatically.
  if (Array.isArray(input.projects)) {
    await saveCvProjects(userId, input.projects).catch(() => undefined);
  }

  const cvId = await generateCvId();
  const verificationId = `VER-${randomUUID().slice(0, 8).toUpperCase()}`;
  const publicUrl = `/cv/verify/${verificationId}`;

  const customization: CvCustomization = {
    hideCertificates: Boolean(input.customization?.hideCertificates),
    hideGuildScore: Boolean(input.customization?.hideGuildScore),
    sectionOrder: Array.isArray(input.customization?.sectionOrder) ? input.customization!.sectionOrder!.map(String) : [],
  };

  const doc = await CvDocumentModel.create({
    userId,
    cvId,
    verificationId,
    template,
    mode,
    publicUrl,
    content,
    customization,
    source,
    aiGenerated,
  });

  await CvGenerationLogModel.create({
    userId,
    cvId,
    promptVersion: PROMPT_VERSION,
    mode,
    template,
    sourceCertificates: source.certificates,
    sourceRoles: source.roles,
    sourceEvents: source.events,
    sourceCredentials: source.credentials,
    aiGenerated,
  });

  return {
    cvId: doc.cvId,
    verificationId: doc.verificationId,
    template: doc.template,
    mode: doc.mode,
    publicUrl: doc.publicUrl,
    aiGenerated,
    status: 'generated' as const,
  };
}

export async function listMyCvs(userId: string) {
  const cvs = await CvDocumentModel.find({ userId }).sort({ createdAt: -1 }).lean();
  return cvs.map((cv) => ({
    cvId: cv.cvId,
    verificationId: cv.verificationId,
    template: cv.template,
    mode: cv.mode,
    publicUrl: cv.publicUrl,
    aiGenerated: cv.aiGenerated,
    createdAt: cv.createdAt,
    refreshedAt: cv.refreshedAt ?? null,
    refreshCount: cv.refreshCount ?? 0,
  }));
}

export async function getCvForOwner(cvId: string, userId: string) {
  const cv = await CvDocumentModel.findOne({ cvId, userId }).lean();
  if (!cv) throw new Error('CV not found');
  return {
    cvId: cv.cvId,
    verificationId: cv.verificationId,
    template: cv.template,
    mode: cv.mode,
    publicUrl: cv.publicUrl,
    aiGenerated: cv.aiGenerated,
    customization: cv.customization,
    content: cv.content,
    createdAt: cv.createdAt,
    refreshedAt: cv.refreshedAt ?? null,
    refreshCount: cv.refreshCount ?? 0,
  };
}

export async function deleteCv(cvId: string, userId: string) {
  const cv = await CvDocumentModel.findOne({ cvId, userId });
  if (!cv) throw new Error('CV not found');
  await cv.deleteOne();
  return { message: 'CV deleted' };
}

/**
 * Re-baselines an EXISTING CV against the user's current reputation, certificates,
 * skills, and credentials — then re-runs the AI polish. The cvId/verificationId/publicUrl
 * NEVER change, so any link already shared with a recruiter or pasted on LinkedIn keeps
 * working and simply shows the updated content next time it's opened.
 */
export async function refreshCv(cvId: string, userId: string) {
  const cv = await CvDocumentModel.findOne({ cvId, userId });
  if (!cv) throw new Error('CV not found');

  const existingProjects = await listCvProjects(userId);
  const { content: baseline, source } = await buildBaselineContent(userId, existingProjects);
  const { content, aiGenerated } = await enhanceCvContent(baseline, cv.mode);

  cv.content = content;
  cv.source = source;
  cv.aiGenerated = aiGenerated;
  cv.refreshedAt = new Date();
  cv.refreshCount = (cv.refreshCount ?? 0) + 1;
  cv.staleNotifiedAt = null;
  cv.markModified('content');
  await cv.save();

  await CvGenerationLogModel.create({
    userId,
    cvId,
    promptVersion: PROMPT_VERSION,
    mode: cv.mode,
    template: cv.template,
    sourceCertificates: source.certificates,
    sourceRoles: source.roles,
    sourceEvents: source.events,
    sourceCredentials: source.credentials,
    aiGenerated,
    refreshed: true,
  });

  return {
    cvId: cv.cvId,
    verificationId: cv.verificationId,
    template: cv.template,
    mode: cv.mode,
    publicUrl: cv.publicUrl,
    aiGenerated,
    refreshedAt: cv.refreshedAt,
    refreshCount: cv.refreshCount,
    status: 'refreshed' as const,
  };
}

/**
 * Cheap (no-AI) check comparing what a CV was built from against the user's CURRENT
 * counts, so the builder can nudge "your reputation moved — refresh this CV" without
 * spending an AI call just to find out.
 */
function isCvStale(
  storedSource: { certificates: number; roles: number; events: number; credentials: number },
  storedScore: number,
  liveSource: { certificates: number; roles: number; events: number; credentials: number },
  liveScore: number,
) {
  return Boolean(
    storedScore !== liveScore ||
    storedSource.certificates !== liveSource.certificates ||
    storedSource.roles !== liveSource.roles ||
    storedSource.events !== liveSource.events ||
    (storedSource.credentials ?? 0) !== liveSource.credentials,
  );
}

export async function getCvFreshness(cvId: string, userId: string) {
  const cv = await CvDocumentModel.findOne({ cvId, userId }).lean();
  if (!cv) throw new Error('CV not found');

  const { content: liveBaseline, source: liveSource } = await buildBaselineContent(userId, []);
  const storedScore = cv.content?.guildScore?.score ?? 0;
  const liveScore = liveBaseline.guildScore?.score ?? 0;
  const stale = isCvStale(cv.source, storedScore, liveSource, liveScore);

  return {
    stale,
    generatedAt: cv.createdAt,
    refreshedAt: cv.refreshedAt ?? null,
    storedGuildScore: storedScore,
    currentGuildScore: liveScore,
    storedSource: cv.source,
    currentSource: liveSource,
  };
}

/**
 * Scheduler sweep: bell-notifies (in-app only, no email/AI cost) once per user when any
 * of their CVs has drifted from current reputation/certs/skills/credentials, then dedupes
 * via staleNotifiedAt so the same CV doesn't nag more than once every 14 days. Only
 * considers CVs that haven't been touched in the last 3 days (freshly generated/refreshed
 * CVs are, by definition, not stale yet). Refreshing a CV resets its own dedupe window.
 */
export async function notifyStaleCvs() {
  const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);

  const candidates = await CvDocumentModel.find({
    $and: [
      { $or: [{ refreshedAt: { $lte: threeDaysAgo } }, { refreshedAt: null, createdAt: { $lte: threeDaysAgo } }] },
      { $or: [{ staleNotifiedAt: null }, { staleNotifiedAt: { $lte: fourteenDaysAgo } }] },
    ],
  }).select('cvId userId source content.guildScore').lean();

  const notifiedUsers = new Set<string>();
  let notified = 0;

  for (const cv of candidates) {
    const userId = cv.userId.toString();
    try {
      const { content: liveBaseline, source: liveSource } = await buildBaselineContent(userId, []);
      const storedScore = cv.content?.guildScore?.score ?? 0;
      const liveScore = liveBaseline.guildScore?.score ?? 0;
      if (!isCvStale(cv.source, storedScore, liveSource, liveScore)) continue;

      if (!notifiedUsers.has(userId)) {
        await createNotification({
          userId,
          type: 'SYSTEM',
          title: 'Your CV is out of date',
          body: `Your reputation, certificates, or credentials have changed since you last generated or refreshed ${cv.cvId}. Refresh it any time. The link stays the same.`,
          link: '/cv',
        });
        notifiedUsers.add(userId);
        notified += 1;
      }
      await CvDocumentModel.updateOne({ _id: cv._id }, { $set: { staleNotifiedAt: new Date() } });
    } catch {
      // best-effort — one user's data hiccup shouldn't stop the sweep
    }
  }

  return { checked: candidates.length, notified };
}

const CV_SECTION_KEYS = ['summary', 'education', 'leadership', 'experience', 'certifications', 'skills', 'projects', 'awards'] as const;

/** Owner-only customization update: hide flags + drag-to-reorder section order. */
export async function updateCvCustomization(
  cvId: string,
  userId: string,
  input: Partial<{ hideCertificates: boolean; hideGuildScore: boolean; sectionOrder: string[] }>,
) {
  const cv = await CvDocumentModel.findOne({ cvId, userId });
  if (!cv) throw new Error('CV not found');
  if (input.hideCertificates !== undefined) cv.customization.hideCertificates = Boolean(input.hideCertificates);
  if (input.hideGuildScore !== undefined) cv.customization.hideGuildScore = Boolean(input.hideGuildScore);
  if (input.sectionOrder !== undefined) {
    const order = Array.isArray(input.sectionOrder) ? input.sectionOrder.map(String) : [];
    // Only known section keys, no duplicates — the renderer appends anything missing.
    cv.customization.sectionOrder = order.filter((key, i) => (CV_SECTION_KEYS as readonly string[]).includes(key) && order.indexOf(key) === i);
  }
  cv.markModified('customization');
  await cv.save();
  return { customization: cv.customization };
}

/** The user's persistent projects (pre-fills the CV builder). */
export async function listCvProjects(userId: string) {
  const projects = await CvProjectModel.find({ userId }).sort({ position: 1, createdAt: 1 }).lean();
  return projects.map((p) => ({ name: p.name, description: p.description, url: p.url, role: p.role }));
}

/** Replace-all save of the projects collection (max 20, validated + truncated). */
export async function saveCvProjects(
  userId: string,
  projects: Array<{ name?: string; description?: string; url?: string; role?: string }>,
) {
  const clean = (Array.isArray(projects) ? projects : [])
    .map((p) => ({
      name: String(p?.name ?? '').trim().slice(0, 140),
      description: String(p?.description ?? '').trim().slice(0, 600),
      url: String(p?.url ?? '').trim().slice(0, 300),
      role: String(p?.role ?? '').trim().slice(0, 100),
    }))
    .filter((p) => p.name)
    .slice(0, 20);
  await CvProjectModel.deleteMany({ userId });
  if (clean.length) {
    await CvProjectModel.insertMany(clean.map((p, position) => ({ ...p, userId, position })));
  }
  return { projects: clean };
}

export async function verifyCv(verificationId: string) {
  const cv = await CvDocumentModel.findOne({ verificationId }).lean();
  if (!cv) throw new Error('CV not found');

  // Apply the owner's customization to the public verification view.
  const content: CvContent = { ...cv.content };
  if (cv.customization?.hideCertificates) content.certifications = [];
  if (cv.customization?.hideGuildScore) content.guildScore = null;

  return {
    verified: true,
    status: 'AUTHENTIC' as const,
    cvId: cv.cvId,
    verificationId: cv.verificationId,
    template: cv.template,
    mode: cv.mode,
    ownerName: content.header.fullName,
    profileUrl: content.header.publicProfileUrl,
    generatedAt: cv.createdAt,
    refreshedAt: cv.refreshedAt ?? null,
    certificateCount: cv.source?.certificates ?? content.certifications.length,
    leadershipCount: cv.source?.roles ?? content.leadership.length,
    eventCount: cv.source?.events ?? 0,
    content,
  };
}
