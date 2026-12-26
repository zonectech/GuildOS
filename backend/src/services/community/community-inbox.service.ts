import mongoose from 'mongoose';
import { ANNOUNCEMENT_REACTIONS, AnnouncementModel, CommunityThreadMessageModel, CommunityThreadModel, InboxStateModel, ScheduledAnnouncementModel } from '../../models/community-inbox.model';
import { CommunityModel } from '../../models/community.model';
import { ContentReportModel } from '../../models/content-report.model';
import { EventModel } from '../../models/event.model';
import { EventRegistrationModel } from '../../models/event-registration.model';
import { MembershipModel } from '../../models/membership.model';
import { UserModel } from '../../models/user.model';
import { createNotification } from '../notification.service';
import { hasCommunityPermission } from './community-shared';

const oid = (v: string) => new mongoose.Types.ObjectId(v);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const REGISTERED = ['CONFIRMED', 'WAITLISTED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE'];
/** Announcements: one per 10 minutes, at most 10 a day, per community. Student messages: 20 an hour per chat. */
export const LIMITS = { announceGapMs: 10 * 60_000, announcePerDay: 10, studentPerHour: 20 };

/** A team member's title when they haven't been given one. */
const ROLE_TITLE: Record<string, string> = { FOUNDER: 'Owner', PRESIDENT: 'Admin', VICE_PRESIDENT: 'Admin', SECRETARY: 'Admin', TREASURER: 'Admin', ORGANIZER: 'Admin', COORDINATOR: 'Admin', VOLUNTEER: 'Volunteer', MEMBER: 'Member' };
type Membershipish = { _id: unknown; role: string; title?: string; status?: string };
const titleOf = (m: Membershipish | null | undefined) => (m ? m.title || ROLE_TITLE[m.role] || '' : '');

/** Who is speaking for the community right now: their membership and title (kept on what they send). */
async function teamIdentity(communityId: string, userId: string) {
  const m = (await MembershipModel.findOne({ communityId, userId, status: 'ACTIVE' }).select('_id role title').lean()) as Membershipish | null;
  return { membershipId: m?._id ?? null, title: titleOf(m) };
}

/**
 * "Former": the sender no longer holds the title they signed with (left, removed, stepped down, or
 * their title changed). Works out every sender in one query.
 */
async function formerSet(snapshots: { membershipId?: unknown; title?: string }[]) {
  const ids = [...new Set(snapshots.map((s) => String(s.membershipId ?? '')).filter((id) => mongoose.isValidObjectId(id)))];
  const now = ids.length ? ((await MembershipModel.find({ _id: { $in: ids } }).select('_id role title status').lean()) as Membershipish[]) : [];
  const byId = new Map(now.map((m) => [String(m._id), m]));
  return (s: { membershipId?: unknown; title?: string }) => {
    if (!s.membershipId) return false;
    const m = byId.get(String(s.membershipId));
    return !m || m.status !== 'ACTIVE' || !hasCommunityPermission(m.role as never, 'VOLUNTEER') || titleOf(m) !== (s.title ?? '');
  };
}

/** Owners and Admins (coordinator and above) answer for the community. */
export async function requireTeam(communityId: string, userId: string) {
  const m = await MembershipModel.findOne({ communityId, userId, status: 'ACTIVE' }).select('role').lean();
  if (!m || !hasCommunityPermission(m.role, 'COORDINATOR')) throw new Error('Only the community’s leaders can do this');
  return m;
}
type InboxState = { announcementsSeenAt: Date; blockedCommunityIds: mongoose.Types.ObjectId[] };
async function state(userId: string): Promise<InboxState> {
  const s = (await InboxStateModel.findOne({ userId }).lean()) as InboxState | null;
  return s ?? { announcementsSeenAt: new Date(0), blockedCommunityIds: [] };
}
const blocked = (s: { blockedCommunityIds?: unknown[] }, communityId: string) => (s.blockedCommunityIds ?? []).some((c) => String(c) === communityId);

/* ── Chats ─────────────────────────────────────────────────────────── */

/** "Contact the host": a student writes to a community. One conversation per student and community. */
export async function messageCommunity(studentId: string, input: { communityId?: unknown; message?: unknown; eventId?: unknown }) {
  const communityId = text(input.communityId, 40);
  const content = text(input.message, 2000);
  if (!mongoose.isValidObjectId(communityId)) throw new Error('Choose a community');
  if (content.length < 2) throw new Error('Write a message');
  const community = await CommunityModel.findOne({ _id: communityId, archivedAt: null }).select('name slug').lean();
  if (!community) throw new Error('Community not found');
  if (await MembershipModel.exists({ communityId, userId: studentId, status: 'ACTIVE', role: { $nin: ['MEMBER', 'VOLUNTEER'] } })) throw new Error('You run this community; reply from its inbox instead');
  const eventId = mongoose.isValidObjectId(input.eventId) ? String(input.eventId) : null;
  const thread = await CommunityThreadModel.findOneAndUpdate(
    { communityId, studentId },
    { $setOnInsert: { communityId, studentId, eventId }, $set: { status: 'OPEN' } },
    { upsert: true, new: true },
  );
  await addMessage(thread, studentId, false, content);
  return thread;
}

/** Add a message to a chat, from the student or from the team (whoever is allowed). */
export async function postInThread(threadId: string, userId: string, input: { content?: unknown }) {
  const content = text(input.content, 2000);
  if (content.length < 1) throw new Error('Write a message');
  const thread = await CommunityThreadModel.findById(threadId);
  if (!thread) throw new Error('Conversation not found');
  const isStudent = String(thread.studentId) === userId;
  if (!isStudent) await requireTeam(String(thread.communityId), userId);
  if (!isStudent && blocked(await state(String(thread.studentId)), String(thread.communityId))) throw new Error('This student has paused messages from your community');
  return addMessage(thread, userId, !isStudent, content);
}

/** Organizer-initiated event support: opens or reuses the community's one support thread with an attendee. */
export async function messageAttendee(communityId: string, actorId: string, input: { eventId?: unknown; userId?: unknown; message?: unknown }) {
  await requireTeam(communityId, actorId);
  const attendeeId = text(input.userId, 40);
  const eventId = text(input.eventId, 40);
  const content = text(input.message, 2000);
  if (!mongoose.isValidObjectId(attendeeId) || !mongoose.isValidObjectId(eventId)) throw new Error('Choose an attendee and event');
  if (content.length < 2) throw new Error('Write a message');
  const registration = await EventRegistrationModel.findOne({
    eventId, userId: attendeeId, status: { $nin: ['CANCELLED', 'REJECTED'] },
  }).select('_id').lean();
  if (!registration) throw new Error('This person is not registered for the event');
  const event = await EventModel.findOne({ _id: eventId, communityId, deletedAt: null }).select('_id').lean();
  if (!event) throw new Error('Event not found');
  const thread = await CommunityThreadModel.findOneAndUpdate(
    { communityId, studentId: attendeeId },
    { $setOnInsert: { communityId, studentId: attendeeId, eventId }, $set: { status: 'OPEN' } },
    { upsert: true, new: true },
  );
  await addMessage(thread, actorId, true, content);
  return thread;
}

async function addMessage(thread: any, senderId: string, fromTeam: boolean, content: string) {
  if (!fromTeam) {
    const recent = await CommunityThreadMessageModel.countDocuments({ threadId: thread._id, fromTeam: false, createdAt: { $gte: new Date(Date.now() - 3600_000) } });
    if (recent >= LIMITS.studentPerHour) throw new Error('You’ve sent a lot of messages. Wait for the community to reply');
  }
  const who = fromTeam ? await teamIdentity(String(thread.communityId), senderId) : null;
  const msg = await CommunityThreadMessageModel.create({ threadId: thread._id, senderId, fromTeam, content, senderMembershipId: who?.membershipId ?? null, senderTitle: who?.title ?? '' });
  const wasUnreadTeam = thread.unreadTeam;
  if (fromTeam) {
    const sender = (await UserModel.findById(senderId).select('fullName').lean()) as { fullName?: string } | null;
    thread.lastReplyBy = { userId: senderId, name: sender?.fullName ?? '', title: who?.title ?? '' };
  }
  thread.lastMessage = content.slice(0, 160);
  thread.lastMessageAt = msg.createdAt;
  thread.lastFromTeam = fromTeam;
  if (fromTeam) thread.unreadStudent += 1; else { thread.unreadTeam += 1; thread.status = 'OPEN'; }
  await thread.save();

  // Chats live in the Inbox only: its badge and an in-app toast, never a notification.
  return msg;
}

/** The sender changes their own message within 24 hours. The earlier wording is kept in its history. */
export async function editThreadMessage(threadId: string, messageId: string, userId: string, input: { content?: unknown }) {
  const content = text(input.content, 2000);
  if (content.length < 1) throw new Error('Write a message');
  if (!mongoose.isValidObjectId(messageId)) throw new Error('Message not found');
  const thread = await CommunityThreadModel.findById(threadId);
  if (!thread) throw new Error('Conversation not found');
  if (String(thread.studentId) !== userId) await requireTeam(String(thread.communityId), userId);
  const msg = await CommunityThreadMessageModel.findOne({ _id: messageId, threadId: thread._id });
  if (!msg) throw new Error('Message not found');
  if (String(msg.senderId) !== userId) throw new Error('You can only edit your own messages');
  if (Date.now() - new Date(msg.createdAt).getTime() > 24 * 60 * 60 * 1000) throw new Error('Messages can be edited for 24 hours after sending');
  if (msg.content === content) return { edited: false };
  msg.history.push({ content: msg.content, replacedAt: new Date() });
  msg.content = content;
  msg.editedAt = new Date();
  await msg.save();
  // Keep the list's preview honest when the edited message is the latest one.
  const newest = await CommunityThreadMessageModel.findOne({ threadId: thread._id }).sort({ createdAt: -1 }).select('_id').lean() as { _id: unknown } | null;
  if (newest && String(newest._id) === String(msg._id)) { thread.lastMessage = content.slice(0, 160); await thread.save(); }
  return { edited: true, editedAt: msg.editedAt };
}

/** A student's chats with communities. */
export async function studentThreads(studentId: string) {
  const threads = await CommunityThreadModel.find({ studentId }).sort({ lastMessageAt: -1 }).limit(100).lean();
  const communities = await CommunityModel.find({ _id: { $in: threads.map((t) => t.communityId) } }).select('name slug logo verificationStatus replyIdentity').lean();
  const byId = new Map(communities.map((c) => [String(c._id), c]));
  // "Title only" communities don't reveal who on the team replied.
  return threads.map((t) => { const c = byId.get(String(t.communityId)); return { ...t, lastReplyBy: c?.replyIdentity === 'TITLE_ONLY' && t.lastReplyBy ? { ...t.lastReplyBy, name: '' } : t.lastReplyBy, viewers: undefined, community: c ?? null }; });
}

/** The team inbox: a community's chats, open or resolved. */
const VIEWING_MS = 25_000;
type Viewer = { userId: unknown; name: string; at: Date };
/** Other team members with the chat open right now. */
const othersViewing = (viewers: Viewer[] | undefined, me: string) => (viewers ?? []).filter((v) => String(v.userId) !== me && Date.now() - new Date(v.at).getTime() < VIEWING_MS).map((v) => ({ name: v.name }));

export async function teamThreads(communityId: string, userId: string, status: 'OPEN' | 'RESOLVED' = 'OPEN') {
  await requireTeam(communityId, userId);
  const threads = await CommunityThreadModel.find({ communityId, status }).sort({ lastMessageAt: -1 }).limit(200).lean();
  const students = await UserModel.find({ _id: { $in: threads.map((t) => t.studentId) } }).select('fullName pronouns profile.avatar profile.department profile.university').lean();
  const byId = new Map(students.map((s) => [String(s._id), s]));
  return threads.map((t) => ({ ...t, viewers: othersViewing(t.viewers, userId), student: byId.get(String(t.studentId)) ?? null }));
}

/** "I have this chat open": a heartbeat every few seconds; returns who else on the team is looking. */
export async function viewingThread(threadId: string, userId: string) {
  const thread = (await CommunityThreadModel.findById(threadId).select('communityId viewers').lean()) as { communityId: unknown; viewers?: Viewer[] } | null;
  if (!thread) throw new Error('Conversation not found');
  await requireTeam(String(thread.communityId), userId);
  const me = (await UserModel.findById(userId).select('fullName').lean()) as { fullName?: string } | null;
  const fresh = (thread.viewers ?? []).filter((v) => String(v.userId) !== userId && Date.now() - new Date(v.at).getTime() < VIEWING_MS);
  await CommunityThreadModel.updateOne({ _id: threadId }, { $set: { viewers: [...fresh, { userId: oid(userId), name: me?.fullName ?? 'Admin', at: new Date() }] } });
  return { viewers: othersViewing(fresh, userId) };
}

/**
 * One chat with its messages; reading it clears the reader's unread count.
 * Team replies carry the sender's title as it was when sent ("former" if they no longer hold it).
 * Students see the name too unless the community chose "Title only"; the team always sees the real sender.
 */
export async function openThread(threadId: string, userId: string) {
  const thread = await CommunityThreadModel.findById(threadId);
  if (!thread) throw new Error('Conversation not found');
  const isStudent = String(thread.studentId) === userId;
  if (!isStudent) await requireTeam(String(thread.communityId), userId);
  if (isStudent && thread.unreadStudent) { thread.unreadStudent = 0; await thread.save(); }
  if (!isStudent && thread.unreadTeam) { thread.unreadTeam = 0; await thread.save(); }
  const messages = await CommunityThreadMessageModel.find({ threadId }).sort({ createdAt: 1 }).limit(500).lean();
  const senders = await UserModel.find({ _id: { $in: [...new Set(messages.map((m) => String(m.senderId)))] } }).select('fullName pronouns profile.avatar').lean();
  const names = new Map(senders.map((s) => [String(s._id), s]));
  const community = (await CommunityModel.findById(thread.communityId).select('name slug logo replyIdentity').lean()) as { replyIdentity?: string } & Record<string, unknown> | null;
  const student = await UserModel.findById(thread.studentId).select('fullName pronouns profile.avatar').lean();
  const former = await formerSet(messages.filter((m) => m.fromTeam).map((m) => ({ membershipId: m.senderMembershipId, title: m.senderTitle })));
  const hideNames = isStudent && community?.replyIdentity === 'TITLE_ONLY';
  return {
    thread: thread.toObject(), community, student, viewer: isStudent ? 'STUDENT' : 'TEAM',
    viewers: isStudent ? [] : othersViewing(thread.viewers, userId),
    blocked: blocked(await state(String(thread.studentId)), String(thread.communityId)),
    messages: messages.map((m) => {
      const who = names.get(String(m.senderId));
      const team = m.fromTeam;
      return {
        _id: m._id, fromTeam: team, content: m.content, createdAt: m.createdAt,
        mine: String(m.senderId) === userId, editedAt: m.editedAt ?? null,
        senderName: team && hideNames ? '' : who?.fullName ?? '',
        senderPronouns: team && hideNames ? '' : who?.pronouns ?? '',
        senderAvatar: team && hideNames ? '' : who?.profile?.avatar ?? '',
        senderTitle: team ? m.senderTitle || 'Team' : '',
        former: team ? former({ membershipId: m.senderMembershipId, title: m.senderTitle }) : false,
      };
    }),
  };
}

export async function setThreadStatus(threadId: string, userId: string, status: unknown) {
  if (status !== 'OPEN' && status !== 'RESOLVED') throw new Error('Choose open or resolved');
  const thread = await CommunityThreadModel.findById(threadId);
  if (!thread) throw new Error('Conversation not found');
  await requireTeam(String(thread.communityId), userId);
  thread.status = status;
  thread.resolvedBy = status === 'RESOLVED' ? (userId as never) : null;
  await thread.save();
  return thread;
}

/* ── Announcements ─────────────────────────────────────────────────── */

/** Who an announcement would reach. ALL = active members who haven't blocked the community. */
export async function audienceOf(communityId: string, audience: { kind?: unknown; eventId?: unknown }) {
  const kind = audience.kind === 'REGISTERED' || audience.kind === 'ATTENDED' ? audience.kind : 'ALL';
  let ids: string[];
  let eventId: string | null = null;
  if (kind === 'ALL') {
    ids = (await MembershipModel.find({ communityId, status: 'ACTIVE' }).select('userId').lean()).map((m) => String(m.userId));
  } else {
    eventId = mongoose.isValidObjectId(audience.eventId) ? String(audience.eventId) : '';
    const event = eventId ? await EventModel.findOne({ _id: eventId, communityId, deletedAt: null }).select('_id').lean() : null;
    if (!event) throw new Error('Choose one of your community’s events');
    const statuses = kind === 'ATTENDED' ? ['COMPLETED'] : REGISTERED;
    ids = (await EventRegistrationModel.find({ eventId, status: { $in: statuses } }).select('userId').lean()).map((r) => String(r.userId));
  }
  const blockers = new Set((await InboxStateModel.find({ userId: { $in: ids.map(oid) }, blockedCommunityIds: oid(communityId) }).select('userId').lean()).map((s) => String(s.userId)));
  return { kind, eventId, ids: [...new Set(ids)].filter((id) => !blockers.has(id)) };
}

export async function postAnnouncement(communityId: string, authorId: string, input: { text?: unknown; image?: unknown; eventId?: unknown; audience?: { kind?: unknown; eventId?: unknown }; skipRateLimit?: boolean }) {
  await requireTeam(communityId, authorId);
  const body = text(input.text, 2000);
  if (body.length < 3) throw new Error('Write your announcement');
  const image = text(input.image, 300);
  if (image && !/^(\/uploads\/|https:\/\/)/.test(image)) throw new Error('Upload the image first');
  const attach = mongoose.isValidObjectId(input.eventId) ? await EventModel.findOne({ _id: input.eventId, communityId, deletedAt: null }).select('_id').lean() : null;
  if (!input.skipRateLimit) {
    const last = (await AnnouncementModel.findOne({ communityId }).sort({ createdAt: -1 }).select('createdAt').lean()) as { createdAt: Date } | null;
    if (last && Date.now() - new Date(last.createdAt).getTime() < LIMITS.announceGapMs) throw new Error('One announcement every 10 minutes. Try again shortly');
    const today = await AnnouncementModel.countDocuments({ communityId, createdAt: { $gte: new Date(Date.now() - 86400_000) } });
    if (today >= LIMITS.announcePerDay) throw new Error('That’s 10 announcements today. Try again tomorrow');
  }

  const aud = await audienceOf(communityId, input.audience ?? {});
  const who = await teamIdentity(communityId, authorId);
  const a = await AnnouncementModel.create({
    communityId, authorId, authorMembershipId: who.membershipId, authorTitle: who.title, text: body, image, eventId: attach?._id ?? null,
    audience: { kind: aud.kind, eventId: aud.eventId }, recipientIds: aud.kind === 'ALL' ? [] : aud.ids.map(oid), deliveredCount: aud.ids.length,
  });
  // Announcements show in Inbox › Announcements (a dot on Inbox), not as notifications.
  return a;
}

export async function scheduleAnnouncement(communityId: string, authorId: string, input: { text?: unknown; image?: unknown; eventId?: unknown; audience?: { kind?: unknown; eventId?: unknown }; scheduledAt?: unknown }) {
  await requireTeam(communityId, authorId);
  const body = text(input.text, 2000);
  if (body.length < 3) throw new Error('Write your announcement');
  const at = new Date(String(input.scheduledAt ?? ''));
  if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 60_000) throw new Error('Choose a time at least one minute from now');
  if (at.getTime() > Date.now() + 366 * 86400_000) throw new Error('Schedule announcements up to one year ahead');
  const aud = await audienceOf(communityId, input.audience ?? {});
  return ScheduledAnnouncementModel.create({
    communityId, authorId, scheduledAt: at,
    payload: { text: body, image: text(input.image, 300), eventId: text(input.eventId, 40), audience: { kind: aud.kind, eventId: aud.eventId ?? '' } },
  });
}

export async function listScheduledAnnouncements(communityId: string, actorId: string) {
  await requireTeam(communityId, actorId);
  return ScheduledAnnouncementModel.find({ communityId, status: { $in: ['SCHEDULED', 'SENDING', 'FAILED'] } }).sort({ scheduledAt: 1 }).limit(100).lean();
}

export async function cancelScheduledAnnouncement(communityId: string, actorId: string, id: string) {
  await requireTeam(communityId, actorId);
  const result = await ScheduledAnnouncementModel.findOneAndUpdate(
    { _id: id, communityId, status: { $in: ['SCHEDULED', 'FAILED'] } },
    { $set: { status: 'CANCELLED' } },
    { new: true },
  );
  if (!result) throw new Error('Scheduled announcement is already sending or no longer exists');
  return { cancelled: true };
}

export async function processScheduledAnnouncements(now = new Date()) {
  const jobs = await ScheduledAnnouncementModel.find({ status: 'SCHEDULED', scheduledAt: { $lte: now } }).sort({ scheduledAt: 1 }).limit(20);
  let sent = 0;
  for (const job of jobs) {
    const claimed = await ScheduledAnnouncementModel.findOneAndUpdate(
      { _id: job._id, status: 'SCHEDULED' },
      { $set: { status: 'SENDING' }, $inc: { attempts: 1 } },
      { new: true },
    );
    if (!claimed) continue;
    try {
      const a = await postAnnouncement(String(job.communityId), String(job.authorId), {
        ...job.payload.toObject(),
        audience: job.payload.audience?.toObject?.() ?? job.payload.audience,
        skipRateLimit: true,
      });
      claimed.status = 'SENT'; claimed.sentAt = new Date(); claimed.announcementId = a._id; claimed.lastError = '';
      await claimed.save(); sent += 1;
    } catch (error) {
      claimed.status = claimed.attempts >= 3 ? 'FAILED' : 'SCHEDULED';
      claimed.scheduledAt = new Date(Date.now() + 5 * 60_000);
      claimed.lastError = error instanceof Error ? error.message.slice(0, 300) : 'Delivery failed';
      await claimed.save();
    }
  }
  return sent;
}

const shapeAnnouncement = (a: any, userId: string | null, community?: any, event?: any, author?: { name: string; pronouns: string; avatar: string; former: boolean; hideName: boolean }) => {
  const counts: Record<string, number> = {};
  for (const r of a.reactions ?? []) counts[r.emoji] = (counts[r.emoji] ?? 0) + 1;
  return {
    id: String(a._id), communityId: String(a.communityId), text: a.text, image: a.image, createdAt: a.createdAt, audience: a.audience, deliveredCount: a.deliveredCount,
    emailSent: a.emailSent ?? 0, emailFailed: a.emailFailed ?? 0,
    reactions: ANNOUNCEMENT_REACTIONS.map((emoji) => ({ emoji, count: counts[emoji] ?? 0, mine: Boolean(userId && (a.reactions ?? []).some((r: any) => String(r.userId) === userId && r.emoji === emoji)) })),
    community: community ? { id: String(community._id), name: community.name, slug: community.slug, logo: community.logo, verified: community.verificationStatus === 'VERIFIED' } : null,
    event: event ? { id: String(event._id), title: event.title, slug: event.slug, startDate: event.startDate, venue: event.venue, bannerImage: event.bannerImage, type: event.type } : null,
    // Signed by the team member who posted it: their title as it was then, "former" if they no longer hold it.
    sender: author ? { name: author.hideName ? '' : author.name, pronouns: author.hideName ? '' : author.pronouns, avatar: author.hideName ? '' : author.avatar, title: a.authorTitle || 'Team', former: author.former } : null,
  };
};
/** `teamOf`: communities the viewer leads; they always see who really posted. */
async function decorate(list: any[], userId: string | null, teamOf: Set<string> = new Set()) {
  const communities = await CommunityModel.find({ _id: { $in: list.map((a) => a.communityId) } }).select('name slug logo verificationStatus replyIdentity').lean();
  const authors = await UserModel.find({ _id: { $in: [...new Set(list.map((a) => String(a.authorId)))] } }).select('fullName pronouns profile.avatar').lean();
  const authorById = new Map(authors.map((u) => [String(u._id), u]));
  const former = await formerSet(list.map((a) => ({ membershipId: a.authorMembershipId, title: a.authorTitle })));
  const events = await EventModel.find({ _id: { $in: list.map((a) => a.eventId).filter(Boolean) } }).select('title slug startDate venue bannerImage type').lean();
  const c = new Map(communities.map((x) => [String(x._id), x]));
  const e = new Map(events.map((x) => [String(x._id), x]));
  return list.map((a) => {
    const com = c.get(String(a.communityId));
    const u = authorById.get(String(a.authorId));
    const author = { name: u?.fullName ?? '', pronouns: u?.pronouns ?? '', avatar: u?.profile?.avatar ?? '', former: former({ membershipId: a.authorMembershipId, title: a.authorTitle }), hideName: com?.replyIdentity === 'TITLE_ONLY' && !teamOf.has(String(a.communityId)) };
    return shapeAnnouncement(a, userId, com, a.eventId ? e.get(String(a.eventId)) : null, author);
  });
}

/** Announcements for a student: everything from communities they're in, plus event-targeted ones sent to them. */
export async function myAnnouncements(userId: string, before?: string) {
  const s = await state(userId);
  const memberships = await MembershipModel.find({ userId, status: 'ACTIVE' }).select('communityId role').lean();
  const memberOf = memberships.map((m) => m.communityId);
  const teamOf = new Set(memberships.filter((m) => hasCommunityPermission(m.role, 'COORDINATOR')).map((m) => String(m.communityId)));
  const blockedIds = (s.blockedCommunityIds ?? []).map(String);
  const q: Record<string, unknown> = {
    hiddenAt: null,
    communityId: { $nin: blockedIds.map(oid) },
    $or: [{ 'audience.kind': 'ALL', communityId: { $in: memberOf } }, { recipientIds: oid(userId) }],
  };
  if (before && !Number.isNaN(new Date(before).getTime())) q.createdAt = { $lt: new Date(before) };
  const list = await AnnouncementModel.find(q).sort({ createdAt: -1 }).limit(20).lean();
  return { announcements: await decorate(list, userId, teamOf), seenAt: s.announcementsSeenAt, next: list.length === 20 ? list[list.length - 1].createdAt : null };
}
export async function markAnnouncementsSeen(userId: string) {
  await InboxStateModel.updateOne({ userId }, { $set: { announcementsSeenAt: new Date() } }, { upsert: true });
}
/** A community's own announcements (for its leaders). */
export async function communityAnnouncements(communityId: string, userId: string) {
  await requireTeam(communityId, userId);
  const list = await AnnouncementModel.find({ communityId }).sort({ createdAt: -1 }).limit(50).lean();
  return decorate(list, userId, new Set([communityId]));
}

/** Toggle a reaction (one of a few emoji). */
export async function react(announcementId: string, userId: string, emoji: unknown) {
  if (!(ANNOUNCEMENT_REACTIONS as readonly string[]).includes(String(emoji))) throw new Error('Pick one of the reactions');
  const a = await AnnouncementModel.findOne({ _id: announcementId, hiddenAt: null });
  if (!a) throw new Error('Announcement not found');
  const canSee = a.recipientIds.some((r: unknown) => String(r) === userId) || (a.audience?.kind === 'ALL' && await MembershipModel.exists({ communityId: a.communityId, userId, status: 'ACTIVE' }));
  if (!canSee) throw new Error('Announcement not found');
  const i = a.reactions.findIndex((r: any) => String(r.userId) === userId && r.emoji === emoji);
  if (i >= 0) a.reactions.splice(i, 1); else a.reactions.push({ userId: oid(userId), emoji: String(emoji) });
  await a.save();
  return (await decorate([a.toObject()], userId))[0];
}

/** Report an announcement or a message to the platform moderators. */
export async function reportContent(kind: 'ANNOUNCEMENT' | 'COMMUNITY_MESSAGE', targetId: string, reporterId: string, reason: unknown) {
  if (!mongoose.isValidObjectId(targetId)) throw new Error('Not found');
  const exists = kind === 'ANNOUNCEMENT' ? await AnnouncementModel.exists({ _id: targetId }) : await CommunityThreadMessageModel.exists({ _id: targetId });
  if (!exists) throw new Error('Not found');
  await ContentReportModel.updateOne({ targetType: kind, targetId, reporterId }, { $setOnInsert: { targetType: kind, targetId, reporterId, reason: text(reason, 500) } }, { upsert: true });
  return { reported: true };
}

/* ── Blocking and unread ───────────────────────────────────────────── */

export async function setBlocked(userId: string, communityId: string, on: boolean) {
  if (!mongoose.isValidObjectId(communityId)) throw new Error('Community not found');
  await InboxStateModel.updateOne({ userId }, on ? { $addToSet: { blockedCommunityIds: oid(communityId) } } : { $pull: { blockedCommunityIds: oid(communityId) } }, { upsert: true });
  return { blocked: on };
}
export async function blockedCommunities(userId: string) {
  const s = await state(userId);
  return CommunityModel.find({ _id: { $in: s.blockedCommunityIds ?? [] } }).select('name slug logo').lean();
}

/** Unread counts for the nav and the inbox tabs. */
export async function unreadCounts(userId: string) {
  const s = await state(userId);
  const chats = (await CommunityThreadModel.find({ studentId: userId, unreadStudent: { $gt: 0 } }).select('unreadStudent').lean()).reduce((n, t) => n + t.unreadStudent, 0);
  const memberOf = (await MembershipModel.find({ userId, status: 'ACTIVE' }).select('communityId role').lean());
  const blockedIds = (s.blockedCommunityIds ?? []).map(String);
  const announcements = await AnnouncementModel.countDocuments({
    hiddenAt: null, createdAt: { $gt: s.announcementsSeenAt }, authorId: { $ne: oid(userId) }, communityId: { $nin: blockedIds.map(oid) },
    $or: [{ 'audience.kind': 'ALL', communityId: { $in: memberOf.map((m) => m.communityId) } }, { recipientIds: oid(userId) }],
  });
  const led = memberOf.filter((m) => hasCommunityPermission(m.role, 'COORDINATOR')).map((m) => m.communityId);
  const team = led.length ? (await CommunityThreadModel.find({ communityId: { $in: led }, unreadTeam: { $gt: 0 }, status: 'OPEN' }).select('unreadTeam').lean()).reduce((n, t) => n + t.unreadTeam, 0) : 0;
  return { chats, announcements, team, total: chats + announcements + team };
}
