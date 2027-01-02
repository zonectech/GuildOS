import mongoose from 'mongoose';
import { EventModel } from '../models/event.model';
import { EventRegistrationModel } from '../models/event-registration.model';
import { CertificateModel } from '../models/certificate.model';
import { getCommunityBySlug } from './community/community-core.service';
import { CommunityModel } from '../models/community.model';
import { chapterLeadSchool } from './community/chapter-school';
import { MembershipModel } from '../models/membership.model';
import { CommunityJoinRequestModel } from '../models/community-join-request.model';
import { UserModel } from '../models/user.model';
import { getCertificateBySerial } from './event/event-certificate.service';
import { findEventMemberships, membershipWith } from './event/event-shared';

/**
 * Live facts for Ask Kintriva, read only: the asker's own status (never anyone else's) and the public
 * facts of the event or community on the page. Drafts and private events give nothing, so a question
 * can never reveal more than the page would. Each fact is a short plain line.
 */
const when = (d: Date | null | undefined) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

const REG: Record<string, string> = {
  PENDING_APPROVAL: 'You asked for a place and the organizer has not approved it yet.',
  CONFIRMED: 'You are registered. Your pass is ready on this page and in My events.',
  WAITLISTED: 'You are on the waitlist. You get a place if one frees up.',
  CHECKED_IN: 'You are checked in.',
  CHECKED_OUT: 'You are checked in and checked out.',
  COMPLETED: 'You attended, and your attendance is final.',
  PARTIAL_ATTENDANCE: 'Your attendance was recorded as partial.',
  CANCELLED: 'You cancelled your place.',
  REJECTED: 'The organizer declined your request.',
  NO_SHOW: 'You were registered but not checked in.',
};

async function eventFacts(slug: string, userId?: string): Promise<string[]> {
  const ev = await EventModel.findOne({ slug, deletedAt: null })
    .select('title status visibility communityId startDate endDate mode venue registrationDeadline registrationClosed waitlistEnabled attendanceSource partnerRegistrationLabel cancellationReason certificateEnabled certificateAudience')
    .lean() as Record<string, any> | null;
  if (!ev || ev.status === 'DRAFT' || ev.visibility === 'PRIVATE') return [];
  const facts = [`Event: ${ev.title}.`];
  if (ev.cancellationReason) facts.push('The organizer cancelled this event.');
  if (ev.startDate) facts.push(`Starts ${when(ev.startDate)}${ev.endDate ? `, ends ${when(ev.endDate)}` : ''} (Lagos time).`);
  if (ev.mode === 'VIRTUAL') facts.push('It is online.');
  else if (ev.venue) facts.push(`Venue: ${ev.venue}${ev.mode === 'HYBRID' ? ', and online' : ''}.`);
  const external = ev.attendanceSource === 'EXTERNAL';
  if (external) facts.push(`Registration and tickets are on ${ev.partnerRegistrationLabel || 'another site'}, not on Kintriva.`);
  else if (ev.registrationClosed) facts.push('Registration is closed.');
  else if (ev.registrationDeadline) facts.push(`Registration ${new Date(ev.registrationDeadline) < new Date() ? 'closed' : 'closes'} ${when(ev.registrationDeadline)}.`);
  const over = ['COMPLETED', 'ARCHIVED'].includes(ev.status) || (ev.endDate && new Date(ev.endDate) < new Date());
  if (over) facts.push('The event has ended.');
  if (ev.certificateEnabled) facts.push(ev.certificateAudience === 'TEAM' ? 'This event gives certificates to its event team only, not to attendees.' : external ? 'This event gives a Kintriva certificate once the organizer matches you from their attendee list.' : 'This event gives a certificate. You get it after you check in and out, at the door or online, and the organizer confirms who attended.');
  else facts.push('This event does not give a certificate.');
  if (!userId) return facts;
  const runs = await findEventMemberships(ev as { _id: unknown; communityId: unknown }, userId).then((m) => Boolean(membershipWith(m, 'COORDINATOR'))).catch(() => false);
  if (runs) { facts.push('You run this event, so you manage it from the Manage page and do not need to register.'); return facts; }
  const reg = await EventRegistrationModel.findOne({ eventId: ev._id, userId }).select('status').lean() as { status?: string } | null;
  facts.push(reg?.status ? (REG[reg.status] ?? '') : `You have not registered${external ? ' on Kintriva' : ''}.`);
  if (reg?.status === 'COMPLETED') {
    const cert = await CertificateModel.exists({ eventId: ev._id, userId, status: 'VERIFIED' });
    facts.push(cert ? 'Your certificate for this event is out, under Certificates.' : 'You have no certificate for this event.');
  }
  return facts.filter(Boolean);
}

async function communityFacts(slug: string, userId?: string): Promise<string[]> {
  const c = await getCommunityBySlug(slug) as Record<string, any> | null;
  if (!c || c.archivedAt || c.adminSuspended || c.verificationStatus !== 'VERIFIED') return [];
  const facts = [`Community: ${c.name}. ${c.autoApprove ? 'Anyone can join with one press.' : 'Leaders approve each request to join.'}`];
  if (!userId) return facts;
  const [member, request] = await Promise.all([
    MembershipModel.exists({ communityId: c._id, userId, status: 'ACTIVE' }),
    CommunityJoinRequestModel.findOne({ communityId: c._id, userId }).select('status').lean() as Promise<{ status?: string } | null>,
  ]);
  facts.push(member ? 'You are a member.' : request?.status === 'PENDING' ? 'Your request to join is waiting for the leaders.' : request?.status === 'REJECTED' ? 'Your request to join was declined.' : 'You are not a member.');
  // The owner's own chapter check, so "why isn't my chapter showing?" gets a real answer.
  if (c.parentOrganization && String(c.founder?._id ?? c.founder) === userId) {
    const own = await CommunityModel.findById(c._id).select('+chapterProof chapterStatus university parentOrganization').lean() as Record<string, any> | null;
    if (own) {
      const school = await chapterLeadSchool(userId, own.university ?? '');
      const status: Record<string, string> = { NONE: 'not sent for review yet', PENDING: 'waiting for a reviewer', MORE_INFO: 'waiting for more from you', VERIFIED: 'verified', DECLINED: 'not approved' };
      facts.push(`You own this community. Its chapter check for ${own.parentOrganization} is ${status[own.chapterStatus ?? 'NONE'] ?? 'not sent yet'}.`);
      if (own.chapterStatus !== 'VERIFIED') facts.push(`Your school email from ${own.university} is ${school.ok ? 'verified' : 'not verified yet'}. Your program email is ${own.chapterProof?.emailVerified ? 'confirmed' : own.chapterProof?.programEmail ? 'added but not confirmed with the code yet' : 'not added yet'}. Both are needed, in Settings under Campus chapter of.`);
    }
  }
  return facts;
}

export async function helpFacts(path: string, userId?: string): Promise<string[]> {
  const clean = path.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  const facts: string[] = [];
  if (userId && mongoose.isValidObjectId(userId)) {
    const u = await UserModel.findById(userId).select('emailVerified onboardingCompleted').lean() as { emailVerified?: boolean; onboardingCompleted?: boolean } | null;
    if (u) {
      facts.push(u.emailVerified ? 'Your email is verified.' : 'Your email is not verified yet.');
      if (!u.onboardingCompleted) facts.push('You have not finished setting up your profile.');
    }
  } else userId = undefined;
  const ev = clean.match(/^\/events\/([a-z0-9-]{3,120})$/i);
  const short = clean.match(/^\/e\/([a-z0-9]{3,12})$/i);
  const com = clean.match(/^\/communities\/([a-z0-9-]{2,80})$/i);
  try {
    if (ev && !['new', 'going', 'saved', 'hosting'].includes(ev[1])) facts.push(...await eventFacts(ev[1], userId));
    else if (short) {
      const hit = await EventModel.findOne({ slug: { $regex: `-${short[1].toLowerCase()}$` }, status: { $ne: 'DRAFT' } }).select('slug').lean() as { slug?: string } | null;
      if (hit?.slug) facts.push(...await eventFacts(hit.slug, userId));
    } else if (com && !['new', 'request'].includes(com[1])) facts.push(...await communityFacts(com[1], userId));
    else if (userId && clean === '/me/certificates') {
      const n = await CertificateModel.countDocuments({ userId, status: 'VERIFIED' });
      facts.push(`You have ${n} certificate${n === 1 ? '' : 's'}.`);
    }
  } catch { /* facts are a bonus; the guide still answers */ }
  return facts.slice(0, 12);
}

/**
 * A certificate code in the question, checked the same way the public check page does. The answer is
 * built from the record itself, not by the AI, so it can't be talked into calling a fake one real.
 */
const CODE = /\b(?:KTV|GLD)-\d{4}-[A-Z0-9]{6,12}\b/i;
export async function certificateCheck(question: string): Promise<{ serial: string; text: string } | null> {
  const m = question.match(CODE);
  if (!m) return null;
  const serial = m[0].toUpperCase();
  try {
    const c = await getCertificateBySerial(serial) as Record<string, any>;
    const date = c.eventDate ? new Date(c.eventDate).toLocaleDateString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'long', year: 'numeric' }) : '';
    const what = [c.eventTitle && `for ${c.eventTitle}`, c.communityName && `by ${c.communityName}`, date && `on ${date}`].filter(Boolean).join(' ');
    if (c.verified) return { serial, text: `Yes, ${serial} is a real Kintriva certificate. It was issued to ${c.attendeeName}${what ? ` ${what}` : ''}.` };
    const why = c.status === 'REVOKED' ? 'was withdrawn by the organizer' : c.status === 'EXPIRED' ? 'has expired' : 'is not valid';
    return { serial, text: `${serial} was issued to ${c.attendeeName}${what ? ` ${what}` : ''}, but it ${why}, so it no longer counts.` };
  } catch {
    return { serial, text: `No Kintriva certificate has the code ${serial}. Check that every letter and number matches the certificate.` };
  }
}
