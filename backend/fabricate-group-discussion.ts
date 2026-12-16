import './scripts/local-only';
import './src/config';
import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';
import { connectDatabase } from './src/db';
import { CommunityModel } from './src/models/community.model';
import { EventRegistrationModel } from './src/models/event-registration.model';
import { GroupChatMessageModel, GroupChatRoomModel } from './src/models/group-chat.model';
import { MembershipModel } from './src/models/membership.model';
import { UserModel } from './src/models/user.model';
import { ensureGroupRooms } from './src/services/community/group-chat.service';
import { hashPassword } from './src/utils/password';

type RoomDoc = {
  _id: mongoose.Types.ObjectId;
  kind: 'COMMUNITY' | 'EVENT';
  communityId: mongoose.Types.ObjectId;
  eventId: mongoose.Types.ObjectId | null;
  title: string;
};

type MemberDoc = {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  role: string;
  title?: string;
};

type Speaker = {
  userId: mongoose.Types.ObjectId;
  membershipId: mongoose.Types.ObjectId;
  roleLabel: string;
  title: string;
};

const COMMUNITY_LINES = [
  'Welcome everyone. Drop your intro and what you want to build this month.',
  'Can we move the planning call to 7pm today?',
  'Slides and recording from yesterday are now in the resources folder.',
  'Reminder: RSVP early so we can sort seating and tags.',
  'If you are new, ask any question here. We have your back.',
  'Shout out to everyone who helped at check-in today.',
  'Please vote on the workshop topics before noon tomorrow.',
  'Logistics update: registration opens 30 minutes before kickoff.',
  'We need two volunteers for social media snippets this week.',
  'Thanks all. Agenda for next week is now pinned in the docs channel.',
];

const EVENT_LINES = [
  'Who is already on site?',
  'If you are coming late, use the side gate and show your pass code.',
  'Networking starts right after the first session.',
  'Please keep this room for event updates and attendee questions.',
  'The venue map is on the event page if you are finding parking.',
  'Water and charging points are near the front desk.',
  'Quick reminder: certificate is issued after attendance is finalized.',
  'Panel starts in 10 minutes. Please settle in.',
  'Thanks for the energy today. Feedback link is now live.',
  'Team photo after closing remarks. Meet by the main banner.',
];

function arg(name: string): string | undefined {
  const i = process.argv.findIndex((x) => x === `--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function intArg(name: string, fallback: number): number {
  const raw = arg(name);
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function roleLabel(role: string): string {
  if (role === 'FOUNDER') return 'Owner';
  if (['PRESIDENT', 'VICE_PRESIDENT', 'SECRETARY', 'TREASURER', 'ORGANIZER', 'COORDINATOR'].includes(role)) return 'Admin';
  if (role === 'VOLUNTEER') return 'Helper';
  return 'Member';
}

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function spacedTimes(count: number, end = Date.now(), spanMinutes = 180): Date[] {
  const start = end - spanMinutes * 60_000;
  const out: Date[] = [];
  for (let i = 0; i < count; i++) {
    const t = start + Math.floor(((end - start) * (i + 1)) / (count + 1));
    out.push(new Date(t + Math.floor(Math.random() * 40_000)));
  }
  return out;
}

async function ensureSpeakers(communityId: mongoose.Types.ObjectId, needed = 5): Promise<Speaker[]> {
  const active = await MembershipModel.find({ communityId, status: 'ACTIVE' }).select('_id userId role title').lean() as MemberDoc[];
  if (active.length >= needed) {
    return active.slice(0, needed).map((m) => ({ userId: m.userId, membershipId: m._id, roleLabel: roleLabel(m.role), title: m.title ?? '' }));
  }

  const shortage = needed - active.length;
  const made: MemberDoc[] = [];
  for (let i = 0; i < shortage; i++) {
    const stamp = `${Date.now()}-${randomBytes(2).toString('hex')}`;
    const email = `grpchat-${stamp}@guildos.local`;
    const pw = `Grp-${randomBytes(6).toString('base64url')}7a`;
    const { salt, hash } = hashPassword(pw);
    const user = await UserModel.create({
      fullName: `Discussion Member ${i + 1}`,
      email,
      passwordSalt: salt,
      passwordHash: hash,
      role: 'STUDENT',
      status: 'ACTIVE',
      emailVerified: true,
      profile: { username: `grpchat_${stamp}` },
    } as never);
    const membership = await MembershipModel.create({
      userId: user._id,
      communityId,
      role: i === 0 ? 'VOLUNTEER' : 'MEMBER',
      status: 'ACTIVE',
      assignedBy: null,
      title: i === 0 ? 'Volunteer' : '',
    } as never);
    made.push({ _id: membership._id, userId: user._id, role: membership.role, title: membership.title });
    console.log(`Created fixture member: ${email}`);
  }

  const merged = [...active, ...made];
  return merged.slice(0, needed).map((m) => ({ userId: m.userId, membershipId: m._id, roleLabel: roleLabel(m.role), title: m.title ?? '' }));
}

async function fabricateRoom(room: RoomDoc, speakers: Speaker[], lines: string[], count: number, pin = false) {
  if (!count || !speakers.length) return { inserted: 0, pinned: false };
  const times = spacedTimes(count);
  const docs = times.map((createdAt, i) => {
    const s = speakers[i % speakers.length];
    return {
      roomId: room._id,
      userId: s.userId,
      membershipId: s.membershipId,
      role: s.roleLabel,
      title: s.title,
      content: pick(lines),
      createdAt,
      updatedAt: createdAt,
    };
  });
  const inserted = await GroupChatMessageModel.insertMany(docs, { ordered: true });
  await GroupChatRoomModel.updateOne({ _id: room._id }, { $set: { lastMessageAt: docs[docs.length - 1].createdAt } });

  let didPin = false;
  if (pin) {
    const leader = inserted.find((m: any) => m.role !== 'Member') ?? inserted[0];
    if (leader) {
      await GroupChatRoomModel.updateOne({ _id: room._id }, { $set: { pinnedMessageId: leader._id } });
      didPin = true;
    }
  }

  return { inserted: inserted.length, pinned: didPin };
}

async function main() {
  const slug = arg('community');
  const asUserEmail = (arg('asUserEmail') ?? '').trim().toLowerCase();
  const communityMsgCount = intArg('communityMessages', 24);
  const eventMsgCount = intArg('eventMessages', 14);
  const eventRoomLimit = intArg('eventRooms', 2);

  await connectDatabase();

  const community = slug
    ? await CommunityModel.findOne({ slug }).select('_id slug name').lean()
    : await CommunityModel.findOne({ archivedAt: null }).sort({ memberCount: -1, createdAt: 1 }).select('_id slug name').lean();

  if (!community) throw new Error('No community found. Seed demo data first, or pass --community <slug>.');

  const asUser = asUserEmail ? await UserModel.findOne({ email: asUserEmail }).select('_id').lean() : null;
  const selectedMember = (asUser
    ? await MembershipModel.findOne({ communityId: community._id, userId: asUser._id, status: 'ACTIVE' }).select('userId').lean()
    : null)
    ?? await MembershipModel.findOne({ communityId: community._id, status: 'ACTIVE', role: 'FOUNDER' }).select('userId').lean()
    ?? await MembershipModel.findOne({ communityId: community._id, status: 'ACTIVE' }).select('userId').lean();
  if (!selectedMember) throw new Error(`No active member in community ${community.slug}`);

  // Ensures community room and accessible event rooms are created before seeding messages.
  await ensureGroupRooms(String(community._id), String(selectedMember.userId));

  const rooms = await GroupChatRoomModel.find({ communityId: community._id }).select('_id kind communityId eventId title').sort({ kind: 1, createdAt: 1 }).lean() as RoomDoc[];
  const communityRoom = rooms.find((r) => r.kind === 'COMMUNITY');
  const eventRooms = rooms.filter((r) => r.kind === 'EVENT').slice(0, eventRoomLimit);
  if (!communityRoom) throw new Error('Community room was not created');

  const baseSpeakers = await ensureSpeakers(community._id, 6);

  // Keep event room speakers realistic by intersecting with confirmed attendees when available.
  const eventSpeakerMap = new Map<string, Speaker[]>();
  for (const room of eventRooms) {
    const attendeeRegs = await EventRegistrationModel.find({
      eventId: room.eventId,
      status: { $in: ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE'] },
    }).select('userId').lean();
    const attendeeSet = new Set(attendeeRegs.map((r: any) => String(r.userId)));
    const attendees = baseSpeakers.filter((s) => attendeeSet.has(String(s.userId)));
    eventSpeakerMap.set(String(room._id), attendees.length ? attendees : baseSpeakers);
  }

  const communityResult = await fabricateRoom(communityRoom, baseSpeakers, COMMUNITY_LINES, communityMsgCount, true);

  let eventInserted = 0;
  let pinnedEvents = 0;
  for (const room of eventRooms) {
    const seeded = await fabricateRoom(room, eventSpeakerMap.get(String(room._id)) ?? baseSpeakers, EVENT_LINES, eventMsgCount, false);
    eventInserted += seeded.inserted;
    if (seeded.pinned) pinnedEvents += 1;
  }

  console.log('--- Group discussion fabricated ---');
  console.log(`community=${community.slug}`);
  console.log(`communityRoom=${String(communityRoom._id)}`);
  console.log(`communityMessages=${communityResult.inserted}`);
  console.log(`communityPinned=${communityResult.pinned ? 'yes' : 'no'}`);
  console.log(`eventRoomsSeeded=${eventRooms.length}`);
  console.log(`eventMessages=${eventInserted}`);
  console.log(`eventPinned=${pinnedEvents}`);
  console.log('Tip: open /inbox?tab=groups&community=<communityId>&communitySlug=<slug>');

  await mongoose.disconnect();
}

void main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  try { await mongoose.disconnect(); } catch {}
  process.exit(1);
});
