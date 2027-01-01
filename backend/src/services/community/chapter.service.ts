import { createHash, randomInt } from 'node:crypto';
import mongoose from 'mongoose';
import { config } from '../../config';
import { CommunityModel } from '../../models/community.model';
import { EventModel } from '../../models/event.model';
import { UserModel } from '../../models/user.model';
import { createNotification } from '../notification.service';
import { alertAdminsOfReview } from './review-alerts';
import { sendEmail, chapterCodeEmail } from '../../utils/email';
import { requireEditableEvent } from '../event/event-core.service';
import { chapterLeadSchool, schoolEmailNeeded, twinMessage, verifiedChapterTwin } from './chapter-school';

/**
 * Campus chapters: a community that belongs to a bigger organization. The lead verifies a school email
 * from the chapter's school and confirms their program email by code (the acceptance email is extra), an admin checks it,
 * and only then does the organization's name and logo show, and fill in as a sponsor on events.
 */
export type ChapterDecision = 'VERIFY' | 'MORE' | 'DECLINE';

const hash = (communityId: string, email: string, code: string) => createHash('sha256').update(`chapter:${communityId}:${email}:${code}`).digest('hex');
const looksLikeEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const cleanUpload = (path?: string) => { const p = String(path ?? '').trim(); return p.startsWith('/uploads/') || p.startsWith('https://') ? p : ''; };
const cleanHttps = (url?: string) => { const u = String(url ?? '').trim(); return /^https:\/\/\S+$/i.test(u) ? u.slice(0, 300) : ''; };

async function ownedCommunity(communityId: string, actorId: string) {
  if (!mongoose.Types.ObjectId.isValid(communityId)) throw new Error('Community not found');
  const community = await CommunityModel.findById(communityId).select('+chapterProof');
  if (!community || community.archivedAt) throw new Error('Community not found');
  if (community.founder.toString() !== actorId) throw new Error('Only the community owner can do this');
  return community;
}

function emptyProof() {
  return { programEmail: '', emailVerified: false, codeHash: '', codeExpires: null, codeAttempts: 0, codeSentAt: null, file: '', profileUrl: '', submittedAt: null, reviewerNote: '', reviewedAt: null, reviewedBy: null };
}

/** The owner's own view of the chapter check (never shown to the public). */
export async function getChapterCheck(communityId: string, actorId: string) {
  const c = await ownedCommunity(communityId, actorId);
  const p = c.chapterProof;
  const school = await chapterLeadSchool(actorId, c.university);
  const twin = c.chapterStatus === 'VERIFIED' ? null : await verifiedChapterTwin(c.university, c.parentOrganization ?? '', c._id.toString());
  return {
    status: c.chapterStatus ?? 'NONE', organization: c.parentOrganization ?? '', logo: c.parentOrganizationLogo ?? '', autoSponsor: c.chapterAutoSponsor !== false,
    programEmail: p?.programEmail ?? '', emailVerified: Boolean(p?.emailVerified), file: p?.file ?? '', profileUrl: p?.profileUrl ?? '', reviewerNote: p?.reviewerNote ?? '',
    school: c.university, schoolEmail: school.email, schoolEmailOk: school.ok, twin: twin?.name ?? '',
  };
}

/** Save the proof and send it for review. A program email also gets a code to confirm. */
export async function submitChapterProof(communityId: string, actorId: string, input: { organization?: string; programEmail?: string; file?: string; profileUrl?: string }) {
  const c = await ownedCommunity(communityId, actorId);
  const organization = String(input.organization ?? c.parentOrganization ?? '').trim().slice(0, 80);
  if (organization.length < 2) throw new Error('Add the organization your chapter belongs to');
  const twin = await verifiedChapterTwin(c.university, organization, c._id.toString());
  if (twin) throw new Error(twinMessage(twin, organization, c.university));
  if (!(await chapterLeadSchool(actorId, c.university)).ok) throw new Error(schoolEmailNeeded(c.university));
  const programEmail = String(input.programEmail ?? '').trim().toLowerCase();
  if (programEmail && (programEmail.length > 254 || !looksLikeEmail(programEmail))) throw new Error('Enter a valid program email');
  const file = cleanUpload(input.file);
  if (!programEmail) throw new Error('Add your program email: the address the organization gave you as a lead or ambassador');
  const previous = c.chapterProof ?? emptyProof();
  const sameEmail = Boolean(programEmail) && previous.programEmail === programEmail;
  if (organization !== c.parentOrganization) c.chapterAutoSponsor = true;
  c.parentOrganization = organization;
  c.chapterStatus = 'PENDING';
  c.chapterProof = {
    ...emptyProof(), programEmail,
    emailVerified: sameEmail ? Boolean(previous.emailVerified) : false,
    codeHash: sameEmail ? previous.codeHash : '', codeExpires: sameEmail ? previous.codeExpires : null, codeAttempts: sameEmail ? previous.codeAttempts : 0, codeSentAt: sameEmail ? previous.codeSentAt : null,
    file, profileUrl: cleanHttps(input.profileUrl), submittedAt: new Date(),
  };
  await c.save();
  let codeSent = false;
  if (programEmail && !c.chapterProof.emailVerified) {
    try { await sendChapterCode(communityId, actorId); codeSent = true; } catch { /* the file, if any, still goes to review; the owner can resend */ }
  }
  void alertAdminsOfReview({ kind: 'chapter', name: c.name, detail: `${c.name} asks to be verified as a chapter of ${organization}.` });
  return { ...(await getChapterCheck(communityId, actorId)), codeSent };
}

export async function sendChapterCode(communityId: string, actorId: string) {
  const c = await ownedCommunity(communityId, actorId);
  const email = c.chapterProof?.programEmail ?? '';
  if (!email) throw new Error('Add your program email first');
  if (c.chapterProof?.emailVerified) return { sent: false, verified: true };
  if (!config.smtpHost && !config.brevoApiKey && !config.resendApiKey) throw new Error('Email codes are unavailable until email delivery is set up. Upload your acceptance email instead.');
  const sentAt = c.chapterProof?.codeSentAt?.getTime() ?? 0;
  if (Date.now() - sentAt < 60_000) throw new Error('Wait one minute between codes');
  const code = String(randomInt(100000, 1000000));
  await CommunityModel.updateOne({ _id: c._id }, { $set: {
    'chapterProof.codeHash': hash(communityId, email, code), 'chapterProof.codeExpires': new Date(Date.now() + 15 * 60_000),
    'chapterProof.codeAttempts': 0, 'chapterProof.codeSentAt': new Date(),
  } });
  const user = await UserModel.findById(actorId).select('fullName').lean();
  try { await sendEmail(email, chapterCodeEmail(user?.fullName ?? '', code, c.parentOrganization)); }
  catch {
    await CommunityModel.updateOne({ _id: c._id }, { $set: { 'chapterProof.codeHash': '', 'chapterProof.codeExpires': null, 'chapterProof.codeSentAt': null } });
    throw new Error('We could not send the code. Try again, or upload your acceptance email.');
  }
  return { sent: true };
}

export async function verifyChapterCode(communityId: string, actorId: string, code: string) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) throw new Error('Enter the six-digit code');
  const c = await ownedCommunity(communityId, actorId);
  const p = c.chapterProof;
  if (!p?.codeHash || !p.codeExpires || p.codeExpires.getTime() < Date.now() || (p.codeAttempts ?? 0) >= 5) throw new Error('Incorrect or expired code. Request a new one.');
  await CommunityModel.updateOne({ _id: c._id }, { $inc: { 'chapterProof.codeAttempts': 1 } });
  if (hash(communityId, p.programEmail, code.trim()) !== p.codeHash) throw new Error('Incorrect or expired code. Request a new one.');
  await CommunityModel.updateOne({ _id: c._id }, { $set: { 'chapterProof.emailVerified': true, 'chapterProof.codeHash': '', 'chapterProof.codeExpires': null } });
  return { verified: true };
}

/** The automatic sponsor toggle is the owner's to change at any time. The logo only shows once
 *  verified, and a new logo on an already-verified chapter is an impersonation vector, so it goes
 *  back to a reviewer before it shows again. */
export async function updateChapterDisplay(communityId: string, actorId: string, input: { logo?: string; autoSponsor?: boolean }) {
  const c = await ownedCommunity(communityId, actorId);
  if (input.logo !== undefined) {
    const logo = cleanUpload(input.logo);
    if (logo !== (c.parentOrganizationLogo ?? '') && c.chapterStatus === 'VERIFIED') {
      c.chapterStatus = 'PENDING';
      c.chapterProof = { ...(c.chapterProof ?? emptyProof()), submittedAt: new Date(), reviewedAt: null, reviewedBy: null, reviewerNote: '' };
    }
    c.parentOrganizationLogo = logo;
  }
  if (input.autoSponsor !== undefined) c.chapterAutoSponsor = Boolean(input.autoSponsor);
  await c.save();
  return getChapterCheck(communityId, actorId);
}

/** Turning a chapter back into a club of its own clears the claim and the proof. */
export async function clearChapter(communityId: string, actorId: string) {
  const c = await ownedCommunity(communityId, actorId);
  c.parentOrganization = ''; c.parentOrganizationLogo = ''; c.chapterStatus = 'NONE'; c.chapterAutoSponsor = true; c.chapterProof = emptyProof();
  await c.save();
  return getChapterCheck(communityId, actorId);
}

/* ── Admin ── */
export async function listPendingChapters() {
  const rows = await CommunityModel.find({ chapterStatus: 'PENDING', archivedAt: null }).select('+chapterProof name slug logo university founder parentOrganization parentOrganizationLogo').sort({ updatedAt: 1 }).limit(100).lean();
  const founders = await UserModel.find({ _id: { $in: rows.map((r) => r.founder) } }).select('fullName').lean();
  const nameOf = new Map(founders.map((u) => [u._id.toString(), u.fullName]));
  const extra = new Map(await Promise.all(rows.map(async (r) => {
    const [school, twin] = await Promise.all([chapterLeadSchool(r.founder.toString(), r.university), verifiedChapterTwin(r.university, r.parentOrganization ?? '', r._id.toString())]);
    return [r._id.toString(), { schoolEmail: school.email, schoolEmailOk: school.ok, twin: twin?.name ?? '' }] as const;
  })));
  return rows.map((r) => ({
    ...extra.get(r._id.toString()),
    id: r._id.toString(), name: r.name, slug: r.slug, logo: r.logo, school: r.university, organization: r.parentOrganization, organizationLogo: r.parentOrganizationLogo,
    lead: nameOf.get(r.founder.toString()) ?? '',
    proof: { programEmail: r.chapterProof?.programEmail ?? '', emailVerified: Boolean(r.chapterProof?.emailVerified), file: r.chapterProof?.file ?? '', profileUrl: r.chapterProof?.profileUrl ?? '', submittedAt: r.chapterProof?.submittedAt ?? null },
  }));
}

export async function decideChapter(adminId: string, communityId: string, decision: ChapterDecision, note = '') {
  if (!mongoose.Types.ObjectId.isValid(communityId)) throw new Error('Community not found');
  const c = await CommunityModel.findById(communityId).select('+chapterProof');
  if (!c || !c.parentOrganization) throw new Error('Community not found');
  if (decision !== 'VERIFY' && decision !== 'MORE' && decision !== 'DECLINE') throw new Error('Choose verify, ask for more or decline');
  const text = String(note ?? '').trim().slice(0, 500);
  if (decision === 'MORE' && text.length < 5) throw new Error('Say what you need from the lead');
  if (decision === 'VERIFY') {
    // Both emails are what tells a real chapter apart: the school email shows they study there,
    // the confirmed program email shows the organization made them a lead.
    if (!c.chapterProof?.emailVerified) throw new Error('The lead hasn’t confirmed their program email yet. Ask for more, or wait for the code to be confirmed.');
    if (!(await chapterLeadSchool(c.founder.toString(), c.university)).ok) throw new Error('The lead hasn’t verified a school email from this school yet.');
    const twin = await verifiedChapterTwin(c.university, c.parentOrganization, c._id.toString());
    if (twin) throw new Error(twinMessage(twin, c.parentOrganization, c.university));
  }
  c.chapterStatus = decision === 'VERIFY' ? 'VERIFIED' : decision === 'MORE' ? 'MORE_INFO' : 'DECLINED';
  c.chapterProof = { ...(c.chapterProof ?? emptyProof()), reviewerNote: text, reviewedAt: new Date(), reviewedBy: new mongoose.Types.ObjectId(adminId) };
  await c.save();
  await createNotification({
    userId: c.founder.toString(), actorId: adminId, type: 'SYSTEM',
    title: decision === 'VERIFY' ? `${c.name} is a verified ${c.parentOrganization} chapter` : decision === 'MORE' ? `A reviewer needs more for ${c.name}'s chapter check` : `${c.name}'s chapter check wasn't approved`,
    body: decision === 'VERIFY' ? 'The organization now shows on your page and your events.' : text || 'Your community carries on as a club of its own.',
    link: `/communities/${c.slug}/manage?tab=settings`,
  });
  return { id: c._id.toString(), status: c.chapterStatus };
}

/* ── Events ── */
export async function setChapterSponsorHidden(eventId: string, actorId: string, hidden: boolean) {
  if (!mongoose.Types.ObjectId.isValid(eventId)) throw new Error('Event not found');
  await requireEditableEvent(eventId, actorId);
  const event = await EventModel.findOne({ _id: eventId, deletedAt: null });
  if (!event) throw new Error('Event not found');
  event.hideChapterSponsor = Boolean(hidden);
  await event.save();
  return { hidden: event.hideChapterSponsor };
}

export { chapterSponsorFor } from './chapter-sponsor';
