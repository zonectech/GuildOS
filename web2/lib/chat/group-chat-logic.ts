import type { GroupMessage, OpenGroupRoom } from '@/lib/api/inbox';

export type GroupChatRefreshEvent = {
  type?: string;
  communityId?: string;
  roomId?: string;
};

export function shouldRefreshGroupRooms(event: GroupChatRefreshEvent, communityId: string) {
  if (event.type !== 'group-chat:refresh') return false;
  if (event.communityId && event.communityId !== communityId) return false;
  return true;
}

export function shouldRefreshActiveGroupRoom(event: GroupChatRefreshEvent, communityId: string, activeRoomId: string) {
  if (!shouldRefreshGroupRooms(event, communityId)) return false;
  if (event.roomId && activeRoomId && event.roomId !== activeRoomId) return false;
  return true;
}

export function shouldReleaseBottomSnap(scrollTop: number, scrollHeight: number, clientHeight: number, threshold = 28) {
  return scrollHeight - scrollTop - clientHeight <= threshold;
}

export function mergeOlderPage(current: OpenGroupRoom, older: OpenGroupRoom): OpenGroupRoom {
  if (current.room.id !== older.room.id) return older;
  const seen = new Set(current.messages.map((message) => message.id));
  const prepend = older.messages.filter((message) => !seen.has(message.id));
  return {
    ...current,
    room: older.room,
    pinned: older.pinned,
    pinnedMessages: older.pinnedMessages,
    nextCursor: older.nextCursor,
    messages: [...prepend, ...current.messages],
  };
}

/** Refresh the newest page without discarding history the reader already loaded. */
export function mergeLatestPage(current: OpenGroupRoom, latest: OpenGroupRoom): OpenGroupRoom {
  if (current.room.id !== latest.room.id) return latest;
  const newest = new Map(latest.messages.map((message) => [message.id, message]));
  const prior = current.messages.map((message) => newest.get(message.id) ?? message);
  const seen = new Set(current.messages.map((message) => message.id));
  return {
    ...latest,
    nextCursor: current.nextCursor,
    messages: [...prior, ...latest.messages.filter((message) => !seen.has(message.id))],
  };
}

export function normalizePinnedMessages(room: OpenGroupRoom | null) {
  if (!room) return [];
  const source = room.pinnedMessages?.length ? room.pinnedMessages : room.pinned ? [room.pinned] : [];
  const seen = new Set<string>();
  const deduped: typeof source = [];
  for (const message of source) {
    if (!message?.id || seen.has(message.id)) continue;
    seen.add(message.id);
    deduped.push(message);
  }
  return deduped;
}

export type TimelineItem =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'new'; key: string }
  | { kind: 'message'; key: string; message: GroupMessage; continued: boolean };

const GROUP_WINDOW_MS = 5 * 60_000;
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export function dayLabel(date: Date, now = new Date()) {
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (dayKey(date) === dayKey(now)) return 'Today';
  if (dayKey(date) === dayKey(yesterday)) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

/**
 * Lay messages out the way people read a chat: a label for each day, one line where new
 * messages start, and a sender's messages in quick succession shown as one group.
 */
export function buildTimeline(messages: GroupMessage[], newSince: string | null, myId: string | undefined, now = new Date()): TimelineItem[] {
  const items: TimelineItem[] = [];
  const since = newSince ? new Date(newSince).getTime() : null;
  let lastDay = '';
  let newShown = false;
  let prev: GroupMessage | null = null;
  for (const message of messages) {
    const at = new Date(message.createdAt);
    const day = dayKey(at);
    let broke = false;
    if (day !== lastDay) { items.push({ kind: 'day', key: `day:${day}`, label: dayLabel(at, now) }); lastDay = day; broke = true; }
    if (!newShown && since !== null && at.getTime() > since && message.user.id !== myId) {
      items.push({ kind: 'new', key: `new:${message.id}` }); newShown = true; broke = true;
    }
    const continued = Boolean(!broke && prev && prev.user.id === message.user.id && !prev.removed && !message.removed
      && at.getTime() - new Date(prev.createdAt).getTime() < GROUP_WINDOW_MS);
    items.push({ kind: 'message', key: message.id, message, continued });
    prev = message;
  }
  return items;
}

/** How many messages a "new" line covers, for its label. */
export function countNewMessages(messages: GroupMessage[], newSince: string | null, myId: string | undefined) {
  if (!newSince) return 0;
  const since = new Date(newSince).getTime();
  return messages.filter((m) => new Date(m.createdAt).getTime() > since && m.user.id !== myId && !m.removed).length;
}
