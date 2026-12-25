/**
 * Messages: students and communities (never student to student), community announcements, and
 * event updates. Real endpoints (/api/inbox); event updates are your event notifications.
 */
import { api, enc, isNotFound, mediaUrl } from './client';
import { notifications, type Notice } from './session';

export interface Unread { chats: number; announcements: number; team: number; total: number }
export const unread = () => api<Unread>('/api/inbox/unread');

type RawCommunity = { _id: string; name: string; slug: string; logo?: string; verificationStatus?: string } | null;
const toCommunity = (c: RawCommunity) => (c ? { id: c._id, name: c.name, slug: c.slug, logo: mediaUrl(c.logo), verified: c.verificationStatus === 'VERIFIED' } : null);

/** Conversation: one student and one community's team. */
export interface Conversation {
  /** Team side: who replied last, and who else has it open right now. */
  repliedBy: string; repliedByTitle: string; viewing: string[];
  id: string; status: 'OPEN' | 'RESOLVED'; lastMessage: string; lastMessageAt: string; lastFromTeam: boolean; unread: number;
  community: ReturnType<typeof toCommunity>; student: { name: string; avatar: string; department: string } | null;
}
type RawThread = { lastReplyBy?: { name?: string; title?: string } | null; viewers?: { name: string }[]; _id: string; status: Conversation['status']; lastMessage: string; lastMessageAt: string; lastFromTeam: boolean; unreadStudent: number; unreadTeam: number; community?: RawCommunity; student?: { fullName: string; profile?: { avatar?: string; department?: string } } | null };
const toConversation = (t: RawThread, side: 'STUDENT' | 'TEAM'): Conversation => ({
  id: t._id, repliedBy: t.lastReplyBy?.name ?? '', repliedByTitle: t.lastReplyBy?.title ?? '', viewing: (t.viewers ?? []).map((v) => v.name), status: t.status, lastMessage: t.lastMessage, lastMessageAt: t.lastMessageAt, lastFromTeam: t.lastFromTeam, unread: side === 'STUDENT' ? t.unreadStudent : t.unreadTeam,
  community: toCommunity(t.community ?? null), student: t.student ? { name: t.student.fullName, avatar: mediaUrl(t.student.profile?.avatar), department: t.student.profile?.department ?? '' } : null,
});
export const myChats = () => api<{ chats: RawThread[] }>('/api/inbox/chats').then((r) => r.chats.map((t) => toConversation(t, 'STUDENT')));
export const teamChats = (communityId: string, status: 'OPEN' | 'RESOLVED') => api<{ chats: RawThread[] }>(`/api/inbox/community/${enc(communityId)}/chats?status=${status}`).then((r) => r.chats.map((t) => toConversation(t, 'TEAM')));
/** "Contact the host": starts (or continues) your chat with a community. */
export const contactCommunity = (communityId: string, message: string, eventId?: string) =>
  api<{ chat: { _id: string } }>('/api/inbox/chats', { method: 'POST', body: JSON.stringify({ communityId, message, eventId }) }).then((r) => r.chat._id);

/** Message: `fromTeam` replies show the community; the team also sees which admin wrote it. */
/** Team messages are signed: name (unless the community chose Title only), pronouns, title as it was when sent, and former. */
export interface Message { id: string; fromTeam: boolean; content: string; createdAt: string; senderName: string; senderAvatar: string; senderPronouns: string; senderTitle: string; former: boolean; pending?: boolean; /** Sent by the person viewing (only they can edit it). */ mine?: boolean; editedAt?: string | null }
export interface ChatDetail { viewing: string[]; id: string; status: Conversation['status']; viewer: 'STUDENT' | 'TEAM'; blocked: boolean; community: ReturnType<typeof toCommunity>; student: { name: string; avatar: string } | null; messages: Message[] }
export const openChat = (id: string) => api<{ viewers?: { name: string }[]; thread: { _id: string; status: Conversation['status'] }; viewer: ChatDetail['viewer']; blocked: boolean; community: RawCommunity; student: { fullName: string; profile?: { avatar?: string } } | null; messages: { _id: string; fromTeam: boolean; content: string; createdAt: string; senderName: string; senderAvatar: string; senderPronouns?: string; senderTitle?: string; former?: boolean; mine?: boolean; editedAt?: string | null }[] }>(`/api/inbox/chats/${enc(id)}`)
  .then((r): ChatDetail => ({
    viewing: (r.viewers ?? []).map((v) => v.name), id: r.thread._id, status: r.thread.status, viewer: r.viewer, blocked: r.blocked, community: toCommunity(r.community), student: r.student ? { name: r.student.fullName, avatar: mediaUrl(r.student.profile?.avatar) } : null,
    messages: r.messages.map((m) => ({ id: m._id, fromTeam: m.fromTeam, content: m.content, createdAt: m.createdAt, senderName: m.senderName, senderAvatar: mediaUrl(m.senderAvatar), senderPronouns: m.senderPronouns ?? '', senderTitle: m.senderTitle ?? '', former: Boolean(m.former), mine: Boolean(m.mine), editedAt: m.editedAt ?? null })),
  }));
/** Team side: I have this chat open (every few seconds); returns who else is looking. */
export const viewing = (chatId: string) => api<{ viewers: { name: string }[] }>(`/api/inbox/chats/${enc(chatId)}/viewing`, { method: 'POST' }).then((r) => r.viewers.map((v) => v.name));
/** The sender changes their own chat message (up to 24 hours after sending). */
export const editChatMessage = (chatId: string, messageId: string, content: string) => api<{ edited: boolean }>(`/api/inbox/chats/${enc(chatId)}/messages/${enc(messageId)}`, { method: 'PATCH', body: JSON.stringify({ content }) });
export const sendMessage = (chatId: string, content: string) => api(`/api/inbox/chats/${enc(chatId)}/messages`, { method: 'POST', body: JSON.stringify({ content }) });
export const setChatStatus = (chatId: string, status: Conversation['status']) => api(`/api/inbox/chats/${enc(chatId)}`, { method: 'PATCH', body: JSON.stringify({ status }) });
export const reportMessage = (id: string, reason: string) => api(`/api/inbox/messages/${enc(id)}/report`, { method: 'POST', body: JSON.stringify({ reason }) });

/** Announcement: WhatsApp-Channels-style posts from communities. */
export interface Announcement {
  id: string; text: string; image: string; createdAt: string; deliveredCount: number; audience: { kind: 'ALL' | 'REGISTERED' | 'ATTENDED' };
  reactions: { emoji: string; count: number; mine: boolean }[];
  community: { id: string; name: string; slug: string; logo: string; verified: boolean } | null;
  event: { id: string; title: string; slug: string; startDate: string | null; venue: string; cover: string; type: string } | null;
  /** Who posted it: name (hidden with Title only), pronouns, title as it was then, former. */
  sender: { name: string; pronouns: string; avatar: string; title: string; former: boolean } | null;
}
export interface ScheduledAnnouncement {
  _id: string; scheduledAt: string; status: 'SCHEDULED' | 'SENDING' | 'FAILED';
  attempts: number; lastError: string;
  payload: { text: string; image: string; audience: { kind: Audience['kind']; eventId: string } };
}
type RawAnn = Omit<Announcement, 'event'> & { event: { id: string; title: string; slug: string; startDate: string | null; venue: string; bannerImage?: string; type: string } | null };
const toAnn = (a: RawAnn): Announcement => ({ ...a, sender: a.sender ? { ...a.sender, avatar: mediaUrl(a.sender.avatar) } : null, image: mediaUrl(a.image), community: a.community ? { ...a.community, logo: mediaUrl(a.community.logo) } : null, event: a.event ? { ...a.event, cover: mediaUrl(a.event.bannerImage) } : null });
export const announcements = (before?: string) => api<{ announcements: RawAnn[]; seenAt: string; next: string | null }>(`/api/inbox/announcements${before ? `?before=${enc(before)}` : ''}`)
  .then((r) => ({ items: r.announcements.map(toAnn), seenAt: r.seenAt, next: r.next }));
export const markAnnouncementsSeen = () => api('/api/inbox/announcements/seen', { method: 'POST' });
export const reactTo = (id: string, emoji: string) => api<{ announcement: RawAnn }>(`/api/inbox/announcements/${enc(id)}/react`, { method: 'POST', body: JSON.stringify({ emoji }) }).then((r) => toAnn(r.announcement));
export const reportAnnouncement = (id: string, reason: string) => api(`/api/inbox/announcements/${enc(id)}/report`, { method: 'POST', body: JSON.stringify({ reason }) });
export const communityAnnouncements = (communityId: string) => api<{ announcements: RawAnn[] }>(`/api/inbox/community/${enc(communityId)}/announcements`).then((r) => r.announcements.map(toAnn));
export type Audience = { kind: 'ALL' } | { kind: 'REGISTERED' | 'ATTENDED'; eventId: string };
export const audienceCount = (communityId: string, a: Audience) => api<{ count: number }>(`/api/inbox/community/${enc(communityId)}/audience`, { method: 'POST', body: JSON.stringify(a) }).then((r) => r.count);
export const postAnnouncement = (communityId: string, input: { text: string; image?: string; eventId?: string; audience: Audience }) =>
  api<{ announcement: { id: string; deliveredCount: number } }>(`/api/inbox/community/${enc(communityId)}/announcements`, { method: 'POST', body: JSON.stringify(input) }).then((r) => r.announcement);
export const scheduledAnnouncements = (communityId: string) =>
  api<{ scheduled: ScheduledAnnouncement[] }>(`/api/inbox/community/${enc(communityId)}/announcements/scheduled`).then((r) => r.scheduled);
export const scheduleAnnouncement = (communityId: string, input: { text: string; image?: string; eventId?: string; audience: Audience; scheduledAt: string }) =>
  api<{ scheduled: ScheduledAnnouncement }>(`/api/inbox/community/${enc(communityId)}/announcements/schedule`, { method: 'POST', body: JSON.stringify(input) }).then((r) => r.scheduled);
export const cancelScheduledAnnouncement = (communityId: string, id: string) =>
  api(`/api/inbox/community/${enc(communityId)}/announcements/scheduled/${enc(id)}`, { method: 'DELETE' });
export const messageAttendee = (communityId: string, eventId: string, userId: string, message: string) =>
  api<{ chat: { _id: string } }>(`/api/inbox/community/${enc(communityId)}/attendees/message`, { method: 'POST', body: JSON.stringify({ eventId, userId, message }) }).then((r) => r.chat._id);

/** Blocking a community's messages and announcements (you can undo it). */
export const blockCommunity = (communityId: string) => api(`/api/inbox/blocks/${enc(communityId)}`, { method: 'POST' });
export const unblockCommunity = (communityId: string) => api(`/api/inbox/blocks/${enc(communityId)}`, { method: 'DELETE' });
export const blockedList = () => api<{ communities: { _id: string; name: string; slug: string; logo?: string }[] }>('/api/inbox/blocks').then((r) => r.communities.map((c) => ({ id: c._id, name: c.name, slug: c.slug, logo: mediaUrl(c.logo) })));

/** Event updates: venue changes, reminders and cancellations for events you registered for. */
export async function eventUpdates(): Promise<Notice[]> {
  const r = await notifications();
  // Venue/time changes, cancellations and organizer updates (also on the bell, with a pop-up).
  return r.items.filter((n) => n.category === 'EVENT_UPDATE');
}

/** Quick replies for the team inbox. */
export const QUICK_REPLIES = ['Yes, bring your laptop.', 'Registration is free; just tap Register on the event page.', 'Your certificate comes after we finalize attendance.', 'Thanks! We’ve fixed it.', 'See you there!'];

export interface GroupRoom {
  _id: string;
  id: string;
  kind: 'COMMUNITY' | 'EVENT';
  communityId: string;
  eventId: string | null;
  title: string;
  lastMessageAt: string;
  canManage: boolean;
  canPin: boolean;
  iconImage?: string;
  iconKind?: 'COMMUNITY' | 'EVENT';
  /** Messages from others since this person last opened the room (100 means 99+). */
  unreadCount?: number;
  lastMessage?: { content: string; userName: string; mine: boolean; createdAt: string } | null;
  /** The sender's leaders: may pin and remove any message. */
  canModerate?: boolean;
}

export interface GroupMessage {
  id: string;
  content: string;
  role: string;
  title: string;
  createdAt: string;
  /** When the sender last changed it; null if never. */
  editedAt?: string | null;
  /** Taken down by its sender or a leader; content is empty. */
  removed?: boolean;
  user: { id: string; name: string; avatar: string; username?: string };
  replyTo: { id: string; content: string; userName: string } | null;
  reactions: { emoji: string; count: number; mine: boolean }[];
}

export interface OpenGroupRoom {
  room: GroupRoom;
  messages: GroupMessage[];
  pinned: GroupMessage | null;
  pinnedMessages: GroupMessage[];
  nextCursor: string | null;
  /** When this person last opened the room before now; new messages start after it. */
  lastReadAt?: string | null;
}

const toGroupRoom = (room: GroupRoom): GroupRoom => ({
  ...room,
  id: room.id || room._id,
  iconImage: mediaUrl(room.iconImage),
});

const toGroupMessage = (message: GroupMessage): GroupMessage => ({
  ...message,
  user: {
    ...message.user,
    avatar: mediaUrl(message.user.avatar),
  },
});

const toOpenGroupRoom = (payload: OpenGroupRoom): OpenGroupRoom => {
  const messages = Array.isArray(payload?.messages) ? payload.messages : [];
  const pinnedMessages = Array.isArray(payload?.pinnedMessages) ? payload.pinnedMessages : [];
  const pinned = payload?.pinned ?? null;
  return {
    ...payload,
    room: payload?.room ? toGroupRoom(payload.room) : ({
      _id: '',
      id: '',
      kind: 'COMMUNITY',
      communityId: '',
      eventId: null,
      title: 'Group chat',
      lastMessageAt: new Date(0).toISOString(),
      canManage: false,
      canPin: false,
      iconImage: '',
      iconKind: 'COMMUNITY',
    }),
    messages: messages.map(toGroupMessage),
    pinned: pinned ? toGroupMessage(pinned) : null,
    pinnedMessages: pinnedMessages.map(toGroupMessage),
    nextCursor: payload?.nextCursor ?? null,
  };
};

export interface GroupPlace { communityId: string; slug: string; name: string; logo: string; member: boolean; events: { eventId: string; title: string }[] }
/** Every community where you have a room: joined ones, and hosts of events you're confirmed for. */
export const myGroupPlaces = (fallback?: () => Promise<GroupPlace[]>) =>
  api<{ places: GroupPlace[] }>('/api/group-chat/mine')
    .then((r) => (Array.isArray(r?.places) ? r.places : []))
    // An older backend has no /mine yet: fall back to the communities you've joined.
    .catch((e) => { if (fallback && isNotFound(e)) return fallback(); throw e; });

export const groupRooms = (communityId: string) =>
  api<{ rooms: GroupRoom[] }>(`/api/group-chat/communities/${enc(communityId)}/rooms`).then((r) => (Array.isArray(r?.rooms) ? r.rooms : []).map(toGroupRoom));

export const openGroupRoom = (roomId: string, options?: { cursor?: string; limit?: number }) => {
  const search = new URLSearchParams();
  if (options?.cursor) search.set('cursor', options.cursor);
  if (options?.limit) search.set('limit', String(options.limit));
  const query = search.toString();
  return api<OpenGroupRoom>(`/api/group-chat/rooms/${enc(roomId)}${query ? `?${query}` : ''}`).then(toOpenGroupRoom);
};

export const sendGroupMessage = (roomId: string, content: string, replyToMessageId?: string) =>
  api<{ message: unknown }>(`/api/group-chat/rooms/${enc(roomId)}/messages`, {
    method: 'POST',
    body: JSON.stringify({ content, replyToMessageId }),
  });

export const reactGroupMessage = (roomId: string, messageId: string, emoji: string) =>
  api<{ ok: boolean }>(`/api/group-chat/rooms/${enc(roomId)}/messages/${enc(messageId)}/react`, {
    method: 'POST',
    body: JSON.stringify({ emoji }),
  });

export const pinGroupMessage = (roomId: string, messageId: string) =>
  api<{ pinnedMessageIds: string[] }>(`/api/group-chat/rooms/${enc(roomId)}/pin`, {
    method: 'POST',
    body: JSON.stringify({ messageId }),
  });

export const unpinGroupMessage = (roomId: string, messageId?: string) =>
  api<{ unpinned?: boolean; pinnedMessageIds: string[] }>(`/api/group-chat/rooms/${enc(roomId)}/pin`, {
    method: 'DELETE',
    body: JSON.stringify(messageId ? { messageId } : {}),
  });

/** The sender changes their own message (up to 24 hours after sending). */
export const editGroupMessage = (roomId: string, messageId: string, content: string) =>
  api<{ edited: boolean }>(`/api/group-chat/rooms/${enc(roomId)}/messages/${enc(messageId)}`, { method: 'PATCH', body: JSON.stringify({ content }) });

export const removeGroupMessage = (roomId: string, messageId: string) =>
  api<{ removed: boolean }>(`/api/group-chat/rooms/${enc(roomId)}/messages/${enc(messageId)}`, { method: 'DELETE' });

export const reportGroupMessage = (roomId: string, messageId: string, reason?: string) =>
  api<{ reported: boolean }>(`/api/group-chat/rooms/${enc(roomId)}/messages/${enc(messageId)}/report`, {
    method: 'POST',
    body: JSON.stringify({ reason: reason ?? '' }),
  });
