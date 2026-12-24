/**
 * Adds a few sample messages to the chat rooms of one sample community, so the chat room can be tried.
 * Safe to run twice: a room that already has messages is left alone.
 *
 *   npm run seed:chat              (shows what it would do, writes nothing)
 *   npm run seed:chat -- --write   (writes the messages)
 *   npm run seed:chat -- --write --community=sample-gdg-futminna
 *
 * It prints the database it connected to, so you can check it is the same one Render uses.
 */
import mongoose from 'mongoose';
import { config } from '../src/config';
import { CommunityModel } from '../src/models/community.model';
import { MembershipModel } from '../src/models/membership.model';
import { UserModel } from '../src/models/user.model';
import { GroupChatMessageModel, GroupChatRoomModel } from '../src/models/group-chat.model';
import { groupChatRoleLabel } from '../src/services/community/group-chat.constants';

const write = process.argv.includes('--write');
const slug = process.argv.find((a) => a.startsWith('--community='))?.split('=')[1] ?? 'sample-gdg-futminna';

const COMMUNITY_LINES = [
  'Welcome everyone! This is the place for questions between meetups.',
  'Is the Flutter study group still on Saturday?',
  'Yes, 10 AM at the ICT centre. Bring your laptop.',
  'Can someone share the slides from last week?',
  'I added them to the community page under Resources.',
  'Thank you! See you all on Saturday.',
];
const EVENT_LINES = [
  'Looking forward to DevFest! Who else is coming?',
  'Me! Is there a dress code?',
  'Smart casual is fine. Check-in opens at 9 AM.',
  'Will the talks be recorded?',
  'Yes, we will share the recordings after the event.',
];

function hostOf(uri: string) {
  try { const u = new URL(uri.replace(/^mongodb\+srv:/, 'http:').replace(/^mongodb:/, 'http:')); return `${u.hostname}${u.pathname}`; }
  catch { return '(could not read the address)'; }
}

async function main() {
  console.log(`Database: ${hostOf(config.mongoUri)}`);
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 15000 });
  const community = await CommunityModel.findOne({ slug }).select('_id name');
  if (!community) throw new Error(`No community with the address "${slug}" in this database.`);
  console.log(`Community: ${community.name}`);

  const memberships = await MembershipModel.find({ communityId: community._id, status: 'ACTIVE' }).limit(12).lean();
  const users = await UserModel.find({ _id: { $in: memberships.map((m: any) => m.userId) }, deletedAt: null }).select('_id fullName').lean();
  const speakers = memberships.filter((m: any) => users.some((u: any) => String(u._id) === String(m.userId)));
  if (!speakers.length) throw new Error('The community has no active members to post as.');
  console.log(`Members who can post: ${speakers.length}`);

  const rooms = await GroupChatRoomModel.find({ communityId: community._id }).lean();
  if (!rooms.length) console.log('No chat rooms yet. Open the community chat once on the site, then run this again.');
  let added = 0;
  for (const room of rooms as any[]) {
    const existing = await GroupChatMessageModel.countDocuments({ roomId: room._id });
    if (existing) { console.log(`- ${room.title}: already has ${existing} messages, left alone`); continue; }
    const lines = room.kind === 'EVENT' ? EVENT_LINES : COMMUNITY_LINES;
    const start = Date.now() - lines.length * 7 * 60_000;
    const docs = lines.map((content, i) => {
      const m: any = speakers[i % speakers.length];
      return { roomId: room._id, userId: m.userId, membershipId: m._id, role: groupChatRoleLabel(m.role), title: m.title ?? '', content, createdAt: new Date(start + i * 7 * 60_000) };
    });
    console.log(`- ${room.title}: ${write ? 'adding' : 'would add'} ${docs.length} messages`);
    if (write) {
      await GroupChatMessageModel.insertMany(docs);
      await GroupChatRoomModel.updateOne({ _id: room._id }, { $set: { lastMessageAt: docs[docs.length - 1].createdAt } });
      added += docs.length;
    }
  }
  console.log(write ? `Done. Added ${added} messages.` : 'Nothing written. Run again with --write to add them.');
  await mongoose.disconnect();
}

main().catch(async (error) => { console.error(error instanceof Error ? error.message : error); await mongoose.disconnect().catch(() => {}); process.exit(1); });
