import mongoose from 'mongoose';
import { EventModel } from '../models/event.model';
import { EventRegistrationModel } from '../models/event-registration.model';
import { CertificateModel } from '../models/certificate.model';
import { getCommunityBySlug } from './community/community-core.service';
import { MembershipModel } from '../models/membership.model';
import { CommunityJoinRequestModel } from '../models/community-join-request.model';
import { UserModel } from '../models/user.model';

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
    .select('title status visibility startDate endDate mode venue registrationDeadline registrationClosed waitlistEnabled attendanceSource partnerRegistrationLabel cancellationReason')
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
  if (!userId) return facts;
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
