import mongoose from 'mongoose';
import { CommunityModel } from '../../models/community.model';
import { EventModel } from '../../models/event.model';
import { EventRegistrationModel } from '../../models/event-registration.model';
import { GroupChatMessageModel, GroupChatReadModel, GroupChatRoomModel } from '../../models/group-chat.model';
import { createNotification } from '../notification.service';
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

/** Leaders who look after a room: Coordinator and above in the community, or the event's managers. */
async function listRoomManagerIds(room: { kind: 'COMMUNITY' | 'EVENT'; communityId: unknown; eventId?: unknown | null }) {
  let communityIds: unknown[] = [room.communityId];
  if (room.kind === 'EVENT' && room.eventId && mongoose.isValidObjectId(String(room.eventId))) {
    const event = await EventModel.findById(room.eventId).select('communityId').lean() as any;
    if (event) communityIds = await eventManagingCommunityIds(event);
  }
  const memberships = await MembershipModel.find({ communityId: { $in: communityIds }, status: 'ACTIVE' }).select('userId role').lean();
  return [...new Set(memberships.filter((m: any) => hasCommunityPermission(m.role, 'COORDINATOR')).map((m: any) => String(m.userId)))];
}

const REMOVED_TEXT = 'Message removed';
const canModerateRoom = (room: any, membership: any, eventManager: boolean) => (room.kind === 'COMMUNITY'
  ? Boolean(membership && hasCommunityPermission(membership.role, 'COORDINATOR'))
  : eventManager);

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
  // What's new in each room for this person, and the last thing said there.
  const reads = rooms.length ? await GroupChatReadModel.find({ userId, roomId: { $in: rooms.map((r: any) => r._id) } }).select('roomId lastReadAt').lean() as any[] : [];
  const readBy = new Map(reads.map((r) => [String(r.roomId), r.lastReadAt as Date]));
  const latest = await Promise.all(rooms.map(async (room: any) => {
    const last = await GroupChatMessageModel.findOne({ roomId: room._id, deletedAt: null }).sort({ _id: -1 }).select('userId content createdAt').lean() as any;
    if (!last) return { last: null, unreadCount: 0 };
    const since = readBy.get(String(room._id));
    const unreadCount = await GroupChatMessageModel.countDocuments(
      { roomId: room._id, deletedAt: null, userId: { $ne: userId }, ...(since ? { createdAt: { $gt: since } } : {}) },
      { limit: 100 },
    );
    return { last, unreadCount };
  }));
  const senderIds = [...new Set(latest.map((l) => (l.last ? String(l.last.userId) : '')).filter(Boolean))];
  const senders = senderIds.length ? await UserModel.find({ _id: { $in: senderIds } }).select('fullName').lean() as any[] : [];
  const senderName = new Map(senders.map((u) => [String(u._id), u.fullName as string]));
  return rooms.map((room, index) => {
    const event = room.eventId ? eventsById.get(String(room.eventId)) : null;
    const iconImage = room.kind === 'COMMUNITY' ? (community.logo ?? '') : (event?.bannerImage || event?.gallery?.[0] || '');
    const canManage = room.kind === 'COMMUNITY'
      ? Boolean(membership && hasCommunityPermission(membership.role, 'COORDINATOR'))
      : managerAccess.has(String(room.eventId));
    const { last, unreadCount } = latest[index];
    return {
      ...room, canManage, iconImage, iconKind: room.kind, unreadCount,
      lastMessage: last ? {
        content: String(last.content ?? '').slice(0, 140),
        userName: senderName.get(String(last.userId)) ?? 'Member',
        mine: String(last.userId) === String(userId),
        createdAt: last.createdAt,
      } : null,
    };
  });
}

export async function openGroupRoom(roomId: string, userId: string, options: OpenRoomOptions = {}) {
  const { room, membership, eventManager } = await context(roomId, userId);
  const limit = Math.max(1, Math.min(Number(options.limit) || DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT));
  const cursor = typeof options.cursor === 'string' ? options.cursor.trim() : '';
  if (cursor && !mongoose.isValidObjectId(cursor)) throw badRequest('Invalid message cursor');
  const messageQuery: Record<string, unknown> = { roomId };
  // Opening the latest page marks the room read; the earlier time lets the page show where new messages start.
  let lastReadAt: Date | null = null;
  if (!cursor) {
    const before = await GroupChatReadModel.findOneAndUpdate({ roomId: room._id, userId }, { $set: { lastReadAt: new Date() } }, { upsert: true, new: false }).lean() as any;
    lastReadAt = before?.lastReadAt ?? null;
  }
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
    ? await GroupChatMessageModel.find({ _id: { $in: replyIds } }).select('_id userId content deletedAt').lean() as any[]
    : [];
  const userIds = [...new Set([...messages.map((m) => String(m.userId)), ...replyMessages.map((m) => String(m.userId))])];
  const users = await UserModel.find({ _id: { $in: userIds } }).select('fullName profile.avatar profile.username').lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  const repliesById = new Map(replyMessages.map((m) => [String(m._id), m]));
  const pinnedIds = roomPinnedIds(room);
  const pinnedDocs = pinnedIds.length
    ? await GroupChatMessageModel.find({ _id: { $in: pinnedIds }, roomId, deletedAt: null }).lean() as any[]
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
    const removed = Boolean(m.deletedAt);
    return {
      id: String(m._id),
      content: removed ? '' : m.content,
      removed,
      role: m.role,
      title: m.title,
      createdAt: m.createdAt,
      editedAt: removed ? null : (m.editedAt ?? null),
      user: { id: String(m.userId), name: user?.fullName ?? 'Member', avatar: user?.profile?.avatar ?? '', username: user?.profile?.username ?? '' },
      replyTo: reply ? { id: String(reply._id), content: reply.deletedAt ? REMOVED_TEXT : reply.content, userName: replyUser?.fullName ?? 'Member' } : null,
      reactions: removed ? [] : [...grouped.entries()].map(([emoji, who]) => ({ emoji, count: who.size, mine: who.has(String(userId)) })),
    };
  };
  return {
    room: {
      ...room,
      id: String(room._id),
      canPin: canModerateRoom(room, membership, eventManager),
      canModerate: canModerateRoom(room, membership, eventManager),
      iconImage,
      iconKind: room.kind,
    },
    lastReadAt,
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

/** The sender, or a leader of the room, takes a message down for everyone. */
export async function removeGroupMessage(roomId: string, messageId: string, userId: string) {
  const { room, membership, eventManager } = await context(roomId, userId);
  if (!mongoose.isValidObjectId(messageId)) throw notFound('Message not found');
  const message = await GroupChatMessageModel.findOne({ _id: messageId, roomId: room._id });
  if (!message || message.deletedAt) throw notFound('Message not found');
  if (String(message.userId) !== String(userId) && !canModerateRoom(room, membership, eventManager)) {
    throw forbidden('Only the sender or a leader can remove this message');
  }
  message.deletedAt = new Date();
  message.content = REMOVED_TEXT;
  message.reactions = [];
  await message.save();
  await GroupChatRoomModel.updateOne({ _id: room._id }, { $pull: { pinnedMessageIds: message._id } });
  await GroupChatRoomModel.updateOne({ _id: room._id, pinnedMessageId: message._id }, { $set: { pinnedMessageId: null } });
  await emitRoomRefresh(room);
  return { removed: true };
}

/** How long after sending the sender can still change their own message. */
const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

/** The sender changes their own message. The earlier wording is kept in its history, and readers see an "edited" mark. */
export async function editGroupMessage(roomId: string, messageId: string, userId: string, contentInput: unknown) {
  const { room } = await context(roomId, userId);
  if (!mongoose.isValidObjectId(messageId)) throw notFound('Message not found');
  const content = typeof contentInput === 'string' ? contentInput.trim().slice(0, 2000) : '';
  if (!content) throw badRequest('Write a message');
  const message = await GroupChatMessageModel.findOne({ _id: messageId, roomId: room._id });
  if (!message || message.deletedAt) throw notFound('Message not found');
  if (String(message.userId) !== String(userId)) throw forbidden('You can only edit your own messages');
  if (Date.now() - new Date(message.createdAt).getTime() > EDIT_WINDOW_MS) throw forbidden('Messages can be edited for 24 hours after sending');
  if (message.content === content) return { edited: false };
  message.history.push({ content: message.content, replacedAt: new Date() });
  message.content = content;
  message.editedAt = new Date();
  await message.save();
  await emitRoomRefresh(room);
  return { edited: true, editedAt: message.editedAt };
}

/** Anyone in the room can flag a message; the room's leaders get an alert to look at it. */
export async function reportGroupMessage(roomId: string, messageId: string, userId: string, reasonInput?: unknown) {
  const { room } = await context(roomId, userId);
  if (!mongoose.isValidObjectId(messageId)) throw notFound('Message not found');
  const message = await GroupChatMessageModel.findOne({ _id: messageId, roomId: room._id, deletedAt: null }).select('userId content').lean() as any;
  if (!message) throw notFound('Message not found');
  if (String(message.userId) === String(userId)) throw badRequest('You can remove your own message instead');
  const reason = typeof reasonInput === 'string' ? reasonInput.trim().slice(0, 200) : '';
  const managers = (await listRoomManagerIds(room)).filter((id) => id !== String(message.userId));
  const quote = String(message.content ?? '').slice(0, 120);
  await Promise.all(managers.map((managerId) => createNotification({
    userId: managerId,
    actorId: null,
    type: 'SYSTEM',
    title: `A message was reported in ${room.title}`,
    body: reason ? `“${quote}” · Reason: ${reason}` : `“${quote}”`,
    link: `/inbox?tab=groups&community=${String(room.communityId)}`,
    deliveryKey: `group-chat-report:${messageId}:${userId}:${managerId}`,
  }).catch(() => undefined)));
  return { reported: true };
}

/**
 * Every community where this person has a group room: the ones they belong to,
 * plus the ones hosting an event they're confirmed for (even without joining).
 * Light on data: names, logos and the titles of their event rooms only.
 */
export async function listMyGroupPlaces(userId: string) {
  const [memberships, registrations] = await Promise.all([
    MembershipModel.find({ userId, status: 'ACTIVE' }).select('communityId').lean() as Promise<any[]>,
    EventRegistrationModel.find({ userId, status: { $in: GROUP_CHAT_ATTENDEE_STATUSES as unknown as string[] } })
      .select('eventId').sort({ _id: -1 }).limit(200).lean() as Promise<any[]>,
  ]);
  const events = registrations.length
    ? await EventModel.find({ _id: { $in: registrations.map((r) => r.eventId) }, deletedAt: null, status: { $nin: ['DRAFT', 'ARCHIVED'] } })
      .select('_id title communityId startDate').lean() as any[]
    : [];
  const memberOf = new Set(memberships.map((m) => String(m.communityId)));
  const ids = [...new Set([...memberOf, ...events.map((e) => String(e.communityId))])].filter((id) => mongoose.isValidObjectId(id));
  if (!ids.length) return [];
  const communities = await CommunityModel.find({ _id: { $in: ids }, archivedAt: null }).select('name slug logo').lean() as any[];
  const eventsBy = new Map<string, { id: string; title: string; startDate: Date | null }[]>();
  for (const e of events) {
    const key = String(e.communityId);
    const list = eventsBy.get(key) ?? [];
    list.push({ id: String(e._id), title: String(e.title ?? 'Event'), startDate: e.startDate ?? null });
    eventsBy.set(key, list);
  }
  return communities.map((c) => {
    const id = String(c._id);
    const evs = (eventsBy.get(id) ?? []).sort((a, b) => (b.startDate?.getTime?.() ?? 0) - (a.startDate?.getTime?.() ?? 0));
    return { communityId: id, slug: String(c.slug ?? ''), name: String(c.name ?? 'Community'), logo: String(c.logo ?? ''), member: memberOf.has(id), events: evs.map(({ id: eventId, title }) => ({ eventId, title })) };
  }).sort((a, b) => (b.events.length - a.events.length) || a.name.localeCompare(b.name));
}
