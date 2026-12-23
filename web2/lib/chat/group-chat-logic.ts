import type { OpenGroupRoom } from '@/lib/api/inbox';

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
