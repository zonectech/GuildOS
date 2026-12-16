import mongoose from 'mongoose';
import { CommunityModel } from '../../models/community.model';
import { EventModel } from '../../models/event.model';
import { EventRegistrationModel } from '../../models/event-registration.model';
import { GroupChatMessageModel, GroupChatRoomModel } from '../../models/group-chat.model';
import { MembershipModel } from '../../models/membership.model';
import { UserModel } from '../../models/user.model';
import { emitToUser } from '../../realtime';
import { hasCommunityPermission } from './community-shared';
import { eventManagingCommunityIds, requireEventManager } from '../event/event-shared';
import { GROUP_CHAT_ATTENDEE_STATUSES, GROUP_CHAT_REACTION_EMOJIS, groupChatRoleLabel } from './group-chat.constants';

type OpenRoomOptions = { cursor?: string; limit?: number };

const MAX_PAGE_LIMIT = 120;
const DEFAULT_PAGE_LIMIT = 50;
const MAX_PINNED_MESSAGES = 5;

export class GroupChatError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const badRequest = (message: string) => new GroupChatError(400, message);
const forbidden = (message: string) => new GroupChatError(403, message);
const notFound = (message: string) => new GroupChatError(404, message);

function roomPinnedIds(room: any): mongoose.Types.ObjectId[] {
  const list = Array.isArray(room?.pinnedMessageIds) && room.pinnedMessageIds.length ? room.pinnedMessageIds : (room?.pinnedMessageId ? [room.pinnedMessageId] : []);
  const seen = new Set<string>();
  const ids: mongoose.Types.ObjectId[] = [];
  for (const raw of list) {
    const id = String(raw ?? '').trim();
    if (!id || seen.has(id) || !mongoose.isValidObjectId(id)) continue;
    seen.add(id);
    ids.push(new mongoose.Types.ObjectId(id));
  }
  return ids;
}

async function eventManagerAccessIds(eventIds: mongoose.Types.ObjectId[], userId: string) {
  if (!eventIds.length) return new Set<string>();
  const checks = await Promise.all(eventIds.map(async (eventId) => {
    try {
      await requireEventManager(String(eventId), userId);
      return String(eventId);
    } catch {
      return null;
    }
  }));
  return new Set<string>(checks.filter((id): id is string => Boolean(id)));
}

async function listRoomRecipientIds(room: { kind: 'COMMUNITY' | 'EVENT'; communityId: unknown; eventId?: unknown | null }) {
  if (room.kind === 'COMMUNITY') {
    const members = await MembershipModel.find({ communityId: room.communityId, status: 'ACTIVE' }).select('userId').lean();
    return [...new Set(members.map((m: any) => String(m.userId)))];
  }
  const eventId = room.eventId ? String(room.eventId) : '';
  if (!eventId || !mongoose.isValidObjectId(eventId)) return [];
  const [attendees, event] = await Promise.all([
    EventRegistrationModel.find({ eventId, status: { $in: GROUP_CHAT_ATTENDEE_STATUSES as unknown as string[] } }).select('userId').lean(),
    EventModel.findById(eventId).select('communityId').lean() as any,
  ]);
  const managingCommunityIds = event ? await eventManagingCommunityIds(event) : [];
  const managerMemberships = managingCommunityIds.length
    ? await MembershipModel.find({ communityId: { $in: managingCommunityIds }, status: 'ACTIVE' }).select('userId role').lean()
    : [];
  const managerIds = managerMemberships
    .filter((m: any) => hasCommunityPermission(m.role, 'COORDINATOR'))
    .map((m: any) => String(m.userId));
  return [...new Set([
    ...attendees.map((r: any) => String(r.userId)),
    ...managerIds,
  ].filter(Boolean))];
}

async function emitRoomRefresh(room: { _id: unknown; communityId: unknown; kind: 'COMMUNITY' | 'EVENT'; eventId?: unknown | null }) {
  const recipients = await listRoomRecipientIds(room);
  const payload = {
    type: 'group-chat:refresh',
    communityId: String(room.communityId),
    roomId: String(room._id),
    at: Date.now(),
  } as const;
  for (const id of recipients) emitToUser(id, payload);
}

async function context(roomId: string, userId: string) {
  if (!mongoose.isValidObjectId(roomId)) throw notFound('Conversation not found');
  const room = await GroupChatRoomModel.findById(roomId).lean() as any;
  if (!room) throw notFound('Conversation not found');
  const membership = await MembershipModel.findOne({ communityId: room.communityId, userId, status: 'ACTIVE' }).lean();
  if (room.kind === 'COMMUNITY' && !membership) throw forbidden('Only community members can open this chat');
  let eventManager = false;
  if (room.kind === 'EVENT') {
    const registration = await EventRegistrationModel.exists({
      eventId: room.eventId, userId,
      status: { $in: GROUP_CHAT_ATTENDEE_STATUSES as unknown as string[] },
    });
    try {
      await requireEventManager(String(room.eventId), userId);
      eventManager = true;
    } catch {
      eventManager = false;
    }
    if (!registration && !eventManager) {
      throw forbidden('Only confirmed event attendees can open this chat');
    }
  }
  return { room, membership, eventManager };
}

export async function ensureGroupRooms(communityId: string, userId: string) {
  const membership = await MembershipModel.findOne({ communityId, userId, status: 'ACTIVE' }).lean();
  const community = await CommunityModel.findById(communityId).select('name logo archivedAt').lean() as any;
  if (!community || community.archivedAt) throw notFound('Community not found');
  if (membership) {
    await GroupChatRoomModel.updateOne(
      { kind: 'COMMUNITY', communityId },
      { $setOnInsert: { kind: 'COMMUNITY', communityId, eventId: null, title: `${community.name} chat` } },
      { upsert: true },
    );
  }
  const events = await EventModel.find({ communityId, deletedAt: null, status: { $nin: ['DRAFT', 'ARCHIVED'] } }).select('_id title bannerImage gallery').lean() as any[];
  const eventIds = events.map((e) => e._id) as mongoose.Types.ObjectId[];
  const registrations = await EventRegistrationModel.find({
    eventId: { $in: eventIds }, userId,
    status: { $in: GROUP_CHAT_ATTENDEE_STATUSES as unknown as string[] },
  }).select('eventId').lean();
  const managerAccess = await eventManagerAccessIds(eventIds, userId);
  const accessible = new Set([...registrations.map((r) => String(r.eventId)), ...managerAccess]);
  for (const event of events.filter((e) => accessible.has(String(e._id)))) {
    await GroupChatRoomModel.updateOne(
      { kind: 'EVENT', communityId, eventId: event._id },
      { $setOnInsert: { kind: 'EVENT', communityId, eventId: event._id, title: `${event.title} chat` } },
      { upsert: true },
    );
  }
  const roomFilters: Record<string, unknown>[] = [];
  if (membership) roomFilters.push({ kind: 'COMMUNITY' });
  if (accessible.size) roomFilters.push({ kind: 'EVENT', eventId: { $in: [...accessible] } });
  const rooms = roomFilters.length
    ? await GroupChatRoomModel.find({ communityId, $or: roomFilters }).sort({ kind: 1, lastMessageAt: -1 }).lean()
    : [];
  const eventsById = new Map(events.map((event) => [String(event._id), event]));
  return rooms.map((room) => {
    const event = room.eventId ? eventsById.get(String(room.eventId)) : null;
    const iconImage = room.kind === 'COMMUNITY' ? (community.logo ?? '') : (event?.bannerImage || event?.gallery?.[0] || '');
    const canManage = room.kind === 'COMMUNITY'
      ? Boolean(membership && hasCommunityPermission(membership.role, 'COORDINATOR'))
      : managerAccess.has(String(room.eventId));
    return { ...room, canManage, iconImage, iconKind: room.kind };
  });
}

export async function openGroupRoom(roomId: string, userId: string, options: OpenRoomOptions = {}) {
  const { room, membership, eventManager } = await context(roomId, userId);
  const limit = Math.max(1, Math.min(Number(options.limit) || DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT));
  const cursor = typeof options.cursor === 'string' ? options.cursor.trim() : '';
  if (cursor && !mongoose.isValidObjectId(cursor)) throw badRequest('Invalid message cursor');
  const messageQuery: Record<string, unknown> = { roomId };
  if (cursor) messageQuery._id = { $lt: new mongoose.Types.ObjectId(cursor) };
  const [community, event] = await Promise.all([
    CommunityModel.findById(room.communityId).select('logo').lean() as any,
    room.eventId ? EventModel.findById(room.eventId).select('bannerImage gallery').lean() as any : Promise.resolve(null),
  ]);
  const iconImage = room.kind === 'COMMUNITY' ? (community?.logo ?? '') : (event?.bannerImage || event?.gallery?.[0] || '');
  const page = await GroupChatMessageModel.find(messageQuery).sort({ _id: -1 }).limit(limit + 1).lean() as any[];
  const hasNext = page.length > limit;
  const messages = hasNext ? page.slice(0, limit) : page;
  const nextCursor = hasNext ? String(messages[messages.length - 1]?._id ?? '') : null;
  const replyIds = [...new Set(messages.map((m) => m.replyToMessageId ? String(m.replyToMessageId) : '').filter(Boolean))];
  const replyMessages = replyIds.length
    ? await GroupChatMessageModel.find({ _id: { $in: replyIds } }).select('_id userId content').lean() as any[]
    : [];
  const userIds = [...new Set([...messages.map((m) => String(m.userId)), ...replyMessages.map((m) => String(m.userId))])];
  const users = await UserModel.find({ _id: { $in: userIds } }).select('fullName profile.avatar profile.username').lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  const repliesById = new Map(replyMessages.map((m) => [String(m._id), m]));
  const pinnedIds = roomPinnedIds(room);
  const pinnedDocs = pinnedIds.length
    ? await GroupChatMessageModel.find({ _id: { $in: pinnedIds }, roomId }).lean() as any[]
    : [];
  const pinnedById = new Map(pinnedDocs.map((m) => [String(m._id), m]));
  const pinnedMessages = pinnedIds.map((id) => pinnedById.get(String(id))).filter(Boolean) as any[];
  const decorate = (m: any) => {
    const user = byId.get(String(m.userId));
    const reply = m.replyToMessageId ? repliesById.get(String(m.replyToMessageId)) : null;
    const replyUser = reply ? byId.get(String(reply.userId)) : null;
    const grouped = new Map<string, Set<string>>();
    for (const reaction of (m.reactions ?? []) as any[]) {
      const emoji = typeof reaction?.emoji === 'string' ? reaction.emoji : '';
      if (!emoji) continue;
      if (!grouped.has(emoji)) grouped.set(emoji, new Set<string>());
      for (const rid of reaction.userIds ?? []) grouped.get(emoji)?.add(String(rid));
    }
    return {
      id: String(m._id),
      content: m.content,
      role: m.role,
      title: m.title,
      createdAt: m.createdAt,
      user: { id: String(m.userId), name: user?.fullName ?? 'Member', avatar: user?.profile?.avatar ?? '', username: user?.profile?.username ?? '' },
      replyTo: reply ? { id: String(reply._id), content: reply.content, userName: replyUser?.fullName ?? 'Member' } : null,
      reactions: [...grouped.entries()].map(([emoji, who]) => ({ emoji, count: who.size, mine: who.has(String(userId)) })),
    };
  };
  return {
    room: {
      ...room,
      id: String(room._id),
      canPin: room.kind === 'COMMUNITY'
        ? Boolean(membership && hasCommunityPermission(membership.role, 'COORDINATOR'))
        : eventManager,
      iconImage,
      iconKind: room.kind,
    },
    messages: messages.reverse().map(decorate),
    pinned: pinnedMessages[0] ? decorate(pinnedMessages[0]) : null,
    pinnedMessages: pinnedMessages.map(decorate),
    nextCursor,
  };
}

export async function sendGroupMessage(roomId: string, userId: string, contentInput: unknown, replyToMessageIdInput?: unknown) {
  const { room, membership, eventManager } = await context(roomId, userId);
  const content = typeof contentInput === 'string' ? contentInput.trim().slice(0, 2000) : '';
  if (!content) throw badRequest('Write a message');
  const replyToMessageId = typeof replyToMessageIdInput === 'string' ? replyToMessageIdInput.trim() : '';
  if (replyToMessageId) {
    if (!mongoose.isValidObjectId(replyToMessageId)) throw notFound('Reply target not found');
    const target = await GroupChatMessageModel.findOne({ _id: replyToMessageId, roomId }).select('_id').lean() as any;
    if (!target) throw notFound('Reply target not found');
  }
  const recent = await GroupChatMessageModel.countDocuments({ roomId, userId, createdAt: { $gte: new Date(Date.now() - 60_000) } });
  if (recent >= 30) throw forbidden('Slow down before sending more messages');
  const message = await GroupChatMessageModel.create({
    roomId, userId, membershipId: membership?._id ?? null,
    role: membership ? groupChatRoleLabel(membership.role) : (eventManager ? 'Admin' : 'Member'),
    title: membership?.title ?? (eventManager ? 'Organizer' : ''),
    content,
    replyToMessageId: replyToMessageId || null,
  });
  await GroupChatRoomModel.updateOne({ _id: room._id }, { $set: { lastMessageAt: message.createdAt } });
  await emitRoomRefresh(room);
  return message;
}

export async function reactGroupMessage(roomId: string, messageId: string, userId: string, emojiInput: unknown) {
  const { room } = await context(roomId, userId);
  const emoji = typeof emojiInput === 'string' ? emojiInput.trim() : '';
  if (!GROUP_CHAT_REACTION_EMOJIS.includes(emoji as typeof GROUP_CHAT_REACTION_EMOJIS[number])) throw badRequest('Unsupported reaction');
  if (!mongoose.isValidObjectId(messageId)) throw notFound('Message not found');
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const exists = await GroupChatMessageModel.exists({ _id: messageId, roomId });
  if (!exists) throw notFound('Message not found');
  const removed = await GroupChatMessageModel.updateOne(
    { _id: messageId, roomId, reactions: { $elemMatch: { emoji, userIds: userObjectId } } },
    { $pull: { 'reactions.$.userIds': userObjectId } },
  );
  if ((removed.modifiedCount ?? 0) > 0) {
    await GroupChatMessageModel.updateOne(
      { _id: messageId, roomId },
      { $pull: { reactions: { userIds: { $size: 0 } } } },
    );
    await emitRoomRefresh(room);
    return { ok: true };
  }
  const addedToExisting = await GroupChatMessageModel.updateOne(
    { _id: messageId, roomId, 'reactions.emoji': emoji },
    { $addToSet: { 'reactions.$.userIds': userObjectId } },
  );
  if ((addedToExisting.matchedCount ?? 0) === 0) {
    await GroupChatMessageModel.updateOne(
      { _id: messageId, roomId, reactions: { $not: { $elemMatch: { emoji } } } },
      { $push: { reactions: { emoji, userIds: [userObjectId] } } },
    );
  }
  await emitRoomRefresh(room);
  return { ok: true };
}

export async function pinGroupMessage(roomId: string, messageId: string, userId: string) {
  const { room, membership, eventManager } = await context(roomId, userId);
  const canPin = room.kind === 'COMMUNITY'
    ? Boolean(membership && hasCommunityPermission(membership.role, 'COORDINATOR'))
    : eventManager;
  if (!canPin) throw forbidden('Only community leaders can pin messages');
  if (!mongoose.isValidObjectId(messageId)) throw notFound('Message not found');
  const message = await GroupChatMessageModel.findOne({ _id: messageId, roomId }).select('_id').lean() as any;
  if (!message) throw notFound('Message not found');
  const pinnedObjectId = new mongoose.Types.ObjectId(String(message._id));
  await GroupChatRoomModel.updateOne(
    { _id: room._id },
    [
      {
        $set: {
          _nextPinnedIds: {
            $slice: [
              {
                $reduce: {
                  input: {
                    $concatArrays: [
                      [pinnedObjectId],
                      {
                        $cond: [
                          { $gt: [{ $size: { $ifNull: ['$pinnedMessageIds', []] } }, 0] },
                          '$pinnedMessageIds',
                          {
                            $cond: [
                              { $eq: [{ $type: '$pinnedMessageId' }, 'objectId'] },
                              ['$pinnedMessageId'],
                              [],
                            ],
                          },
                        ],
                      },
                    ],
                  },
                  initialValue: [],
                  in: {
                    $cond: [
                      { $in: ['$$this', '$$value'] },
                      '$$value',
                      { $concatArrays: ['$$value', ['$$this']] },
                    ],
                  },
                },
              },
              MAX_PINNED_MESSAGES,
            ],
          },
        },
      },
      {
        $set: {
          pinnedMessageIds: '$_nextPinnedIds',
          pinnedMessageId: { $ifNull: [{ $arrayElemAt: ['$_nextPinnedIds', 0] }, null] },
        },
      },
      { $unset: '_nextPinnedIds' },
    ],
  );
  await emitRoomRefresh(room);
  const refreshed = await GroupChatRoomModel.findById(room._id).lean() as any;
  return { pinnedMessageIds: roomPinnedIds(refreshed).map((id) => String(id)) };
}

export async function unpinGroupMessage(roomId: string, userId: string, messageIdInput?: unknown) {
  const { room, membership, eventManager } = await context(roomId, userId);
  const canPin = room.kind === 'COMMUNITY'
    ? Boolean(membership && hasCommunityPermission(membership.role, 'COORDINATOR'))
    : eventManager;
  if (!canPin) throw forbidden('Only community leaders can unpin messages');
  const messageId = typeof messageIdInput === 'string' ? messageIdInput.trim() : '';
  if (messageId && !mongoose.isValidObjectId(messageId)) throw notFound('Message not found');
  const unpinObjectId = messageId ? new mongoose.Types.ObjectId(messageId) : null;
  await GroupChatRoomModel.updateOne(
    { _id: room._id },
    [
      {
        $set: {
          _dedupedPinnedIds: {
            $reduce: {
              input: {
                $cond: [
                  { $gt: [{ $size: { $ifNull: ['$pinnedMessageIds', []] } }, 0] },
                  '$pinnedMessageIds',
                  {
                    $cond: [
                      { $eq: [{ $type: '$pinnedMessageId' }, 'objectId'] },
                      ['$pinnedMessageId'],
                      [],
                    ],
                  },
                ],
              },
              initialValue: [],
              in: {
                $cond: [
                  { $in: ['$$this', '$$value'] },
                  '$$value',
                  { $concatArrays: ['$$value', ['$$this']] },
                ],
              },
            },
          },
        },
      },
      {
        $set: {
          pinnedMessageIds: unpinObjectId
            ? {
              $filter: {
                input: '$_dedupedPinnedIds',
                as: 'pid',
                cond: { $ne: ['$$pid', unpinObjectId] },
              },
            }
            : { $slice: ['$_dedupedPinnedIds', 1, MAX_PINNED_MESSAGES] },
        },
      },
      {
        $set: {
          pinnedMessageId: { $ifNull: [{ $arrayElemAt: ['$pinnedMessageIds', 0] }, null] },
        },
      },
      { $unset: '_dedupedPinnedIds' },
    ],
  );
  await emitRoomRefresh(room);
  const refreshed = await GroupChatRoomModel.findById(room._id).lean() as any;
  return { unpinned: true, pinnedMessageIds: roomPinnedIds(refreshed).map((id) => String(id)) };
}
