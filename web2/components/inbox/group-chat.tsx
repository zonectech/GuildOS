'use client';
import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Copy, ExternalLink, Flag, MoreHorizontal, Pencil, Pin, PinOff, Reply, Search, SendHorizontal, Settings2, Trash2, Users } from 'lucide-react';
import { editGroupMessage, groupRooms, openGroupRoom, pinGroupMessage, reactGroupMessage, removeGroupMessage, reportGroupMessage, sendGroupMessage, unpinGroupMessage, type GroupMessage, type GroupRoom, type OpenGroupRoom } from '@/lib/api/inbox';
import { API_BASE_URL, api } from '@/lib/api/client';
import { canManage, getCommunity, updateCommunity, type CommunityPage } from '@/lib/api/communities';
import { chatLabel, ChatIcon } from '@/components/brand/chat-icon';
import { Avatar } from '@/components/ui/avatar';
import { Btn } from '@/components/ui/bits';
import { Sheet, useIsDesktop } from '@/components/ui/sheet';
import { useToast } from '@/components/ui/toast';
import { fmtAgo } from '@/lib/format';
import { GROUP_CHAT_REACTION_EMOJIS, GROUP_CHAT_ROLE_NAMES } from '@/lib/chat/group-chat.constants';
import { buildTimeline, countNewMessages, mergeLatestPage, mergeOlderPage, normalizePinnedMessages, shouldRefreshActiveGroupRoom, shouldRefreshGroupRooms, shouldReleaseBottomSnap } from '@/lib/chat/group-chat-logic';
import { usePoll } from '@/lib/poll';
import { useSession } from '@/lib/session';

const roleKey = (raw: string) => raw.trim().toUpperCase().replace(/\s+/g, '_');
const roleLabel = (raw: string) => GROUP_CHAT_ROLE_NAMES[roleKey(raw)] ?? raw.replace(/_/g, ' ').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const isMemberRole = (raw: string) => roleKey(raw) === 'MEMBER';
const MANAGED_CHAT_PLATFORMS = ['WHATSAPP', 'TELEGRAM', 'DISCORD'] as const;
type ManagedChatPlatform = typeof MANAGED_CHAT_PLATFORMS[number];
const CHAT_REACTIONS = GROUP_CHAT_REACTION_EMOJIS;

const GROUP_CHAT_PAGE_SIZE = 50;
const LONG_PRESS_DELAY_MS = 420;
const SWIPE_REPLY_TRIGGER_PX = 52;
const SWIPE_REPLY_MAX_PX = 76;
const SWIPE_CANCEL_LONG_PRESS_PX = 8;
const SWIPE_VERTICAL_CANCEL_PX = 12;

function wsUrlFromApiBase(apiBase: string) {
  try {
    const url = new URL(apiBase);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.pathname = '/ws';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

const emptyChatLinks = (): Record<ManagedChatPlatform, string> => ({ WHATSAPP: '', TELEGRAM: '', DISCORD: '' });

export function GroupChats({ communityId, communitySlug, preferredEventId }: { communityId: string; communitySlug?: string; preferredEventId?: string }) {
  const { user } = useSession();
  const desktop = useIsDesktop();
  const toast = useToast();
  const [rooms, setRooms] = useState<GroupRoom[]>([]);
  const [roomsLoaded, setRoomsLoaded] = useState(false);
  const [active, setActive] = useState('');
  const [mobileRoomOpen, setMobileRoomOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [room, setRoom] = useState<OpenGroupRoom | null>(null);
  const [ctx, setCtx] = useState<CommunityPage | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatLinks, setChatLinks] = useState<Record<ManagedChatPlatform, string>>(emptyChatLinks);
  const [savingSettings, setSavingSettings] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<GroupMessage | null>(null);
  // Editing one of your own messages: the composer holds its text until you save or cancel.
  const [editing, setEditing] = useState<GroupMessage | null>(null);
  // One sheet holds every action on a message: reactions, reply, copy, pin, report, remove.
  const [actionsFor, setActionsFor] = useState<GroupMessage | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  // Where "new" starts in the open room, fixed when it opens so a refresh doesn't move it.
  const [newSince, setNewSince] = useState<{ roomId: string; at: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const messagesPane = useRef<HTMLDivElement>(null);
  const messageRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const suppressBottomSnap = useRef(false);
  const prependScroll = useRef<{ roomId: string; top: number; height: number } | null>(null);
  const sendingRef = useRef(false);
  const historyExpanded = useRef(false);
  const draftsRef = useRef<Record<string, string>>({});
  const activeRef = useRef(active);
  activeRef.current = active;
  const composer = useRef<HTMLFormElement>(null);
  const composerInput = useRef<HTMLTextAreaElement>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchGesture = useRef<{ id: string; own: boolean; startX: number; startY: number; active: boolean; longPressFired: boolean } | null>(null);
  const [swipePreview, setSwipePreview] = useState<{ id: string; dx: number } | null>(null);
  const pinnedMessages = useMemo(() => normalizePinnedMessages(room), [room]);
  const pinnedIds = useMemo(() => new Set(pinnedMessages.map((m) => m.id)), [pinnedMessages]);
  const roomNewSince = newSince && room && newSince.roomId === room.room.id ? newSince.at : null;
  const timeline = useMemo(() => buildTimeline(room?.messages ?? [], roomNewSince, user?.id), [room?.messages, roomNewSince, user?.id]);
  const newCount = useMemo(() => countNewMessages(room?.messages ?? [], roomNewSince, user?.id), [room?.messages, roomNewSince, user?.id]);
  const nextCursor = room?.room.id === active ? room.nextCursor : null;
  const loadRooms = useCallback(() => groupRooms(communityId).then((items) => {
    setRooms(items);
    setRoomsLoaded(true);
    setActive((current) => {
      if (current && items.some((item) => item._id === current)) return current;
      if (preferredEventId) {
        const eventRoom = items.find((item) => item.kind === 'EVENT' && item.eventId === preferredEventId);
        if (eventRoom) {
          if (!desktop) setMobileRoomOpen(true);
          return eventRoom._id;
        }
      }
      if (!desktop) return '';
      return items[0]?._id || '';
    });
  }), [communityId, preferredEventId, desktop]);
  const loadRoom = useCallback(async (options: { cursor?: string; append?: boolean } = {}) => {
    if (!active) return;
    const page = await openGroupRoom(active, { cursor: options.cursor, limit: GROUP_CHAT_PAGE_SIZE });
    if (activeRef.current !== active) return;
    if (!options.cursor) setNewSince((cur) => (cur?.roomId === page.room.id ? cur : { roomId: page.room.id, at: page.lastReadAt ?? null }));
    if (options.append) historyExpanded.current = true;
    setRoom((current) => {
      if (!current || current.room.id !== page.room.id) return page;
      if (options.append) return mergeOlderPage(current, page);
      return historyExpanded.current ? mergeLatestPage(current, page) : page;
    });
  }, [active]);
  useEffect(() => { void loadRooms().catch((e: Error) => toast(e.message)); }, [loadRooms, toast]);
  // Opening a room marks it read, so refresh the list's unread counts after.
  useEffect(() => { if (active) void loadRoom().then(() => loadRooms()).catch((e: Error) => toast(e.message)); }, [active, loadRoom, loadRooms, toast]);
  useEffect(() => {
    if (desktop) setMobileRoomOpen(false);
    if (!rooms.length) setMobileRoomOpen(false);
  }, [desktop, rooms.length]);
  useEffect(() => { setReplyingTo(null); setEditing(null); setActionsFor(null); setConfirmRemove(false); prependScroll.current = null; historyExpanded.current = false; suppressBottomSnap.current = false; }, [active]);
  useEffect(() => { setDraft(draftsRef.current[active] ?? ''); }, [active]);
  useEffect(() => {
    if (!communitySlug) return;
    let cancelled = false;
    getCommunity(communitySlug).then((next) => {
      if (cancelled) return;
      setCtx(next);
      const byPlatform = emptyChatLinks();
      for (const p of MANAGED_CHAT_PLATFORMS) {
        const found = next.community.chatLinks.find((l) => l.platform === p);
        if (found) byPlatform[p] = found.url;
      }
      setChatLinks(byPlatform);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [communitySlug]);
  useLayoutEffect(() => {
    const pane = messagesPane.current;
    if (!pane) return;
    const saved = prependScroll.current;
    if (saved && saved.roomId === room?.room.id) {
      pane.scrollTop = saved.top + pane.scrollHeight - saved.height;
      prependScroll.current = null;
      return;
    }
    if (!suppressBottomSnap.current) pane.scrollTop = pane.scrollHeight;
  }, [room?.messages, room?.room.id]);
  usePoll(async () => {
    await loadRooms();
    if (active) await loadRoom();
    return false;
  }, 30_000, Boolean(communityId));
  useEffect(() => {
    const url = wsUrlFromApiBase(API_BASE_URL);
    if (!url) return;
    let closed = false;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const connect = async () => {
      if (closed) return;
      // The live connection goes straight to the backend, which can't see this site's sign-in
      // cookies, so it signs in with a one-minute ticket asked for through this site's own address.
      const ticket = await api<{ ticket: string }>('/api/auth/realtime-ticket').then((r) => r.ticket).catch(() => null);
      if (closed) return;
      if (!ticket) { retry = setTimeout(() => void connect(), 15_000); return; }
      socket = new WebSocket(`${url}?ticket=${encodeURIComponent(ticket)}`);
      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data ?? '')) as { type?: string; communityId?: string; roomId?: string };
          if (shouldRefreshGroupRooms(payload, communityId)) void loadRooms();
          if (shouldRefreshActiveGroupRoom(payload, communityId, active)) void loadRoom();
        } catch {
          // Ignore non-JSON and unrelated frames.
        }
      };
      socket.onclose = () => {
        if (closed) return;
        retry = setTimeout(() => void connect(), 1500);
      };
      socket.onerror = () => {
        try { socket?.close(); } catch { /* ignore */ }
      };
    };
    void connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      if (socket) {
        try { socket.close(); } catch { /* ignore */ }
      }
    };
  }, [active, communityId, loadRoom, loadRooms]);
  useEffect(() => {
    if (!replyingTo) return;
    composer.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
    const timer = setTimeout(() => composerInput.current?.focus(), 120);
    return () => clearTimeout(timer);
  }, [replyingTo]);
  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter((item) => item.title.toLowerCase().includes(q));
  }, [rooms, query]);
  const roomIsCommunity = room?.room.kind === 'COMMUNITY';
  const canEditSettings = Boolean(ctx && canManage(ctx.viewerRole) && roomIsCommunity);
  const roomAvatar = (item: Pick<GroupRoom, 'kind' | 'iconImage' | 'title'>, size = 40) => {
    if (item.iconImage) return <Avatar name={item.title} src={item.iconImage} size={size} ring={false} />;
    return (
      <span className="grid rounded-full bg-mist text-green-text" style={{ width: size, height: size }}>
        <span className="m-auto">{item.kind === 'COMMUNITY' ? <Users size={Math.max(14, Math.floor(size * 0.45))} /> : <CalendarDays size={Math.max(14, Math.floor(size * 0.45))} />}</span>
      </span>
    );
  };
  function startEdit(target: GroupMessage) {
    setReplyingTo(null);
    setEditing(target);
    setDraft(target.content);
    setTimeout(() => { const el = composerInput.current; if (!el) return; el.focus(); el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 128)}px`; }, 60);
  }
  function stopEdit() { setEditing(null); setDraft(draftsRef.current[active] ?? ''); }
  async function saveEdit() {
    if (!editing || !draft.trim() || sendingRef.current) return;
    sendingRef.current = true;
    setBusy(true);
    try {
      await editGroupMessage(active, editing.id, draft.trim());
      setEditing(null);
      setDraft(draftsRef.current[active] ?? '');
      await Promise.all([loadRoom(), loadRooms()]).catch(() => undefined);
    } catch (e) { toast(e instanceof Error ? e.message : 'Not saved'); }
    finally { sendingRef.current = false; setBusy(false); }
  }
  async function send() {
    if (editing) { await saveEdit(); return; }
    if (!draft.trim() || !active || sendingRef.current) return;
    const sent = draft;
    const targetRoom = active;
    const sentReply = replyingTo?.id;
    sendingRef.current = true;
    setBusy(true);
    try {
      await sendGroupMessage(targetRoom, sent.trim(), sentReply);
      if (draftsRef.current[targetRoom] === sent) delete draftsRef.current[targetRoom];
      if (activeRef.current === targetRoom) {
        setDraft((current) => current === sent ? '' : current);
        setReplyingTo((current) => current?.id === sentReply ? null : current);
        suppressBottomSnap.current = false;
        await Promise.all([loadRoom(), loadRooms()]).catch(() => undefined);
      }
    }
    catch (e) { toast(e instanceof Error ? e.message : 'Not sent'); }
    finally { sendingRef.current = false; setBusy(false); }
  }
  async function react(messageId: string, emoji: string) {
    try { await reactGroupMessage(active, messageId, emoji); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to react'); }
  }
  async function pin(messageId: string) {
    try { await pinGroupMessage(active, messageId); toast('Message pinned'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to pin'); }
  }
  async function removeMessage(messageId: string) {
    try { await removeGroupMessage(active, messageId); toast('Message removed'); await Promise.all([loadRoom(), loadRooms()]); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to remove the message'); }
  }
  async function reportMessage(messageId: string) {
    try { await reportGroupMessage(active, messageId); toast('Reported. The room’s leaders will take a look.'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to report the message'); }
  }
  async function copyMessage(content: string) {
    const text = content.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast('Message copied');
    } catch {
      toast('Unable to copy message');
    }
  }
  async function loadOlder() {
    if (!active || !nextCursor || loadingOlder) return;
    suppressBottomSnap.current = true;
    const pane = messagesPane.current;
    if (pane) prependScroll.current = { roomId: active, top: pane.scrollTop, height: pane.scrollHeight };
    setLoadingOlder(true);
    try {
      await loadRoom({ cursor: nextCursor, append: true });
    } catch (e) {
      prependScroll.current = null;
      toast(e instanceof Error ? e.message : 'Unable to load older messages');
    } finally {
      setLoadingOlder(false);
    }
  }
  const scrollToMessage = useCallback((messageId: string) => {
    const node = messageRefs.current.get(messageId);
    if (!node) return false;
    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return true;
  }, []);
  const clearLongPressTimer = useCallback(() => {
    if (!longPressTimer.current) return;
    clearTimeout(longPressTimer.current);
    longPressTimer.current = null;
  }, []);
  const clearGesture = useCallback(() => {
    clearLongPressTimer();
    touchGesture.current = null;
    setSwipePreview(null);
  }, [clearLongPressTimer]);
  const onMessagePointerDown = useCallback((message: GroupMessage, own: boolean, event: React.PointerEvent<HTMLDivElement>) => {
    if (desktop || event.pointerType !== 'touch') return;
    touchGesture.current = {
      id: message.id,
      own,
      startX: event.clientX,
      startY: event.clientY,
      active: true,
      longPressFired: false,
    };
    setSwipePreview({ id: message.id, dx: 0 });
    clearLongPressTimer();
    longPressTimer.current = setTimeout(() => {
      const current = touchGesture.current;
      if (!current || current.id !== message.id || !current.active) return;
      current.longPressFired = true;
      if (!message.removed) setActionsFor(message);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(12);
      }
    }, LONG_PRESS_DELAY_MS);
  }, [clearLongPressTimer, desktop]);
  const onMessagePointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (desktop) return;
    const current = touchGesture.current;
    if (!current || !current.active || event.pointerType !== 'touch') return;
    const rawDy = event.clientY - current.startY;
    const rawDx = event.clientX - current.startX;
    if (Math.abs(rawDy) > SWIPE_VERTICAL_CANCEL_PX && Math.abs(rawDy) > Math.abs(rawDx)) {
      clearGesture();
      return;
    }
    const directionalDx = current.own ? Math.min(0, rawDx) : Math.max(0, rawDx);
    const limitedDx = Math.max(-SWIPE_REPLY_MAX_PX, Math.min(SWIPE_REPLY_MAX_PX, directionalDx));
    if (Math.abs(limitedDx) > SWIPE_CANCEL_LONG_PRESS_PX) clearLongPressTimer();
    setSwipePreview({ id: current.id, dx: limitedDx });
  }, [clearGesture, clearLongPressTimer, desktop]);
  const onMessagePointerEnd = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (desktop) return;
    const current = touchGesture.current;
    if (!current || event.pointerType !== 'touch') return;
    const dx = swipePreview?.id === current.id ? swipePreview.dx : 0;
    const swipeTriggered = current.own ? dx <= -SWIPE_REPLY_TRIGGER_PX : dx >= SWIPE_REPLY_TRIGGER_PX;
    const shouldReply = swipeTriggered && !current.longPressFired;
    const targetId = current.id;
    clearGesture();
    if (!shouldReply || !room) return;
    const target = room.messages.find((m) => m.id === targetId);
    if (!target) return;
    // Replying ends an edit in progress (state setters and refs only, so the deps stay the same).
    setEditing((cur) => { if (cur) setDraft(draftsRef.current[activeRef.current] ?? ''); return null; });
    setReplyingTo(target);
  }, [clearGesture, desktop, room, swipePreview]);
  const jumpToPinned = useCallback(async (targetMessageId: string) => {
    if (!active || !targetMessageId || loadingOlder) return;
    suppressBottomSnap.current = true;
    if (scrollToMessage(targetMessageId)) return;
    setLoadingOlder(true);
    try {
      let cursor = nextCursor;
      let scans = 0;
      while (cursor && scans < 10) {
        const page = await openGroupRoom(active, { cursor, limit: GROUP_CHAT_PAGE_SIZE });
        if (activeRef.current !== active) return;
        historyExpanded.current = true;
        const found = page.messages.some((m) => m.id === targetMessageId);
        setRoom((current) => {
          if (!current || current.room.id !== page.room.id) return page;
          return mergeOlderPage(current, page);
        });
        cursor = page.nextCursor;
        scans += 1;
        if (found || !page.messages.length) break;
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Unable to load pinned message');
    } finally {
      setLoadingOlder(false);
      requestAnimationFrame(() => {
        if (!scrollToMessage(targetMessageId)) toast('Pinned message is outside the loaded history.');
      });
    }
  }, [active, loadingOlder, scrollToMessage, nextCursor, toast]);
  const onMessagesScroll = useCallback(() => {
    const pane = messagesPane.current;
    if (!pane) return;
    const nearBottom = shouldReleaseBottomSnap(pane.scrollTop, pane.scrollHeight, pane.clientHeight);
    suppressBottomSnap.current = !nearBottom;
    clearLongPressTimer();
  }, [clearLongPressTimer]);
  useEffect(() => () => clearLongPressTimer(), [clearLongPressTimer]);
  async function saveSettings() {
    if (!ctx || !canEditSettings) return;
    for (const p of MANAGED_CHAT_PLATFORMS) {
      const url = chatLinks[p].trim();
      if (url && !/^https?:\/\/\S+\.\S+/i.test(url)) {
        toast(`Use a full URL for ${p.toLowerCase()} like https://...`);
        return;
      }
    }
    setSavingSettings(true);
    try {
      const keep = ctx.community.chatLinks.filter((l) => !MANAGED_CHAT_PLATFORMS.includes(l.platform as ManagedChatPlatform));
      const nextLinks = [...MANAGED_CHAT_PLATFORMS
        .map((platform) => ({ platform, url: chatLinks[platform].trim() }))
        .filter((l) => Boolean(l.url)), ...keep];
      const updated = await updateCommunity(ctx.community.id, { chatLinks: nextLinks.map((l) => ({ platform: l.platform, url: l.url })) });
      setCtx({ ...ctx, community: updated });
      const byPlatform = emptyChatLinks();
      for (const p of MANAGED_CHAT_PLATFORMS) {
        const found = updated.chatLinks.find((l) => l.platform === p);
        if (found) byPlatform[p] = found.url;
      }
      setChatLinks(byPlatform);
      toast('Room settings saved');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Unable to save settings');
    } finally {
      setSavingSettings(false);
    }
  }
  const profileHref = (message: GroupMessage) => {
    const handle = (message.user.username ?? '').trim();
    return handle ? `/u/${encodeURIComponent(handle)}` : null;
  };
  return (
    <div className="grid h-full min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] overflow-hidden rounded-none border-2 border-line bg-surface shadow-lift ring-1 ring-[color-mix(in_srgb,var(--green-text)_10%,transparent)] lg:grid-cols-[320px_minmax(0,1fr)]">
      <aside className={`${desktop || !mobileRoomOpen ? 'flex' : 'hidden'} min-h-0 flex-col border-line lg:border-r`}>
        <div className="border-b border-line bg-[linear-gradient(180deg,color-mix(in_srgb,var(--tint)_42%,transparent),transparent)] px-4 py-3">
          <Link href="/inbox?tab=groups" className="mb-2 inline-flex text-[12px] font-semibold text-muted underline-offset-2 hover:text-ink hover:underline">← All group chats</Link><div className="flex items-center justify-between gap-2"><b className="text-[15px]">Group chats</b><small className="rounded-none bg-mist px-2 py-0.5 text-[10px] font-semibold text-muted">{rooms.length}</small></div>
          <p className="mt-0.5 text-[11px] text-muted">Community and event rooms you can access.</p>
          <label className="mt-3 flex items-center gap-2 rounded-none border-2 border-line bg-paper px-3 py-2 focus-within:border-green-text/45"><Search size={14} className="text-muted" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search rooms" className="w-full bg-transparent text-[12.5px] outline-none" /></label>
        </div>
        <div className="scroll-indicator flex flex-1 flex-col gap-1 overflow-y-scroll bg-[linear-gradient(180deg,color-mix(in_srgb,var(--mist)_55%,transparent),transparent)] p-2 [scrollbar-gutter:stable]">{filteredRooms.length ? filteredRooms.map((item) => <button key={item._id} type="button" onClick={() => { setActive(item._id); if (!desktop) setMobileRoomOpen(true); }} className={`flex items-center gap-3 rounded-2xl px-3 py-3 text-left transition-all duration-200 hover:-translate-y-[1px] hover:bg-mist hover:shadow-card ${active === item._id ? 'bg-tint shadow-card ring-1 ring-[color-mix(in_srgb,var(--green-text)_20%,transparent)]' : ''}`}>{roomAvatar(item)}<span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><b className="truncate text-[14px]">{item.title}</b>{item.lastMessage ? <small className="shrink-0 text-[10.5px] text-muted">{fmtAgo(item.lastMessage.createdAt)}</small> : null}</span><span className="mt-0.5 flex items-center justify-between gap-2"><small className="block min-w-0 truncate text-[12px] text-muted">{item.lastMessage ? <><b className="font-semibold text-ink">{item.lastMessage.mine ? 'You' : item.lastMessage.userName.split(' ')[0]}:</b> {item.lastMessage.content}</> : item.kind === 'COMMUNITY' ? 'No messages yet' : 'Event room · no messages yet'}</small>{item.unreadCount ? <span aria-label={`${item.unreadCount > 99 ? '99+' : item.unreadCount} unread`} className="grid h-5 min-w-5 shrink-0 place-items-center border-2 border-night bg-gold px-1 text-[10.5px] font-semibold text-[#190A38]">{item.unreadCount > 99 ? '99+' : item.unreadCount}</span> : null}</span></span></button>) : <p className="px-3 py-4 text-[12px] text-muted">{!roomsLoaded ? 'Loading rooms…' : rooms.length ? 'No room matches your search.' : 'No group room yet for your current access.'}</p>}</div>
      </aside>
      <section className={`${desktop || mobileRoomOpen ? 'flex' : 'hidden'} h-full min-h-0 min-w-0 flex-col overflow-hidden bg-[linear-gradient(180deg,var(--paper),var(--surface))]`}>
        {room ? <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <header className="shrink-0 flex items-center justify-between gap-3 border-b border-line bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] px-4 py-3 backdrop-blur-sm">
            <div className="flex min-w-0 flex-1 items-center gap-2">{!desktop ? <button type="button" onClick={() => setMobileRoomOpen(false)} aria-label="Back to discussions" className="grid size-9 shrink-0 place-items-center rounded-full bg-mist text-muted">&larr;</button> : null}<span className="shrink-0">{roomAvatar(room.room, 36)}</span><div className="min-w-0"><h2 title={room.room.title} className="truncate text-[16px] font-extrabold sm:text-[16px]">{room.room.title}</h2><p className="truncate text-[11px] text-muted">{room.room.kind === 'COMMUNITY' ? 'Community room · members only' : 'Event room · people going and organizers'}</p></div></div>
            <button type="button" aria-label="Room settings" onClick={() => setSettingsOpen(true)} className="grid size-10 shrink-0 place-items-center border-2 border-line bg-surface text-ink hover:bg-mist"><Settings2 size={17} /></button>
          </header>
          {pinnedMessages.length ? <div className="shrink-0 border-b border-line bg-[linear-gradient(90deg,color-mix(in_srgb,var(--gold)_18%,var(--surface)),color-mix(in_srgb,var(--tint)_35%,var(--surface)))] px-3 py-1.5"><div className="flex items-center gap-2"><button type="button" onClick={() => void jumpToPinned(pinnedMessages[0].id)} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 text-left hover:bg-paper/60" title="Jump to top pinned message"><Pin size={14} className="shrink-0 text-[var(--stamp-gold)]" /><b className="shrink-0 text-[11px] uppercase text-muted">Pinned {pinnedMessages.length}</b><p className="truncate text-[12.5px]">{pinnedMessages[0].content}</p></button>{room.room.canPin ? <button type="button" onClick={() => void unpinGroupMessage(active, pinnedMessages[0].id)} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-mist px-2 text-[11.5px] font-semibold font-mono uppercase tracking-[.02em] text-muted hover:bg-tint"><PinOff size={11} />Unpin</button> : null}</div></div> : null}
          <div ref={messagesPane} onScroll={onMessagesScroll} className="scroll-indicator flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-x-hidden overflow-y-auto px-2 py-4 sm:px-4 [scrollbar-gutter:stable]" style={{ backgroundImage: 'radial-gradient(color-mix(in_srgb,var(--line)_34%,transparent) 1px, transparent 1px), linear-gradient(180deg, color-mix(in_srgb,var(--mist)_44%,transparent), transparent 35%)', backgroundSize: '14px 14px, 100% 100%' }}>
            {nextCursor ? <div className="mb-1 flex justify-center"><button type="button" onClick={() => void loadOlder()} disabled={loadingOlder} className="rounded-none border-2 border-line bg-surface px-3 py-1 text-[12px] font-semibold text-muted hover:bg-mist disabled:opacity-50">{loadingOlder ? 'Loading…' : 'Load older messages'}</button></div> : null}
            {timeline.map((item) => {
              if (item.kind === 'day') return <div key={item.key} className="my-2 self-center border-2 border-night bg-mist px-2.5 py-0.5 font-mono text-[11.5px] font-semibold uppercase tracking-[.06em] text-ink">{item.label}</div>;
              if (item.kind === 'new') return <div key={item.key} role="separator" aria-label="New messages" className="my-2 flex items-center gap-2 text-ink"><span className="h-[2px] flex-1 bg-gold" /><span className="font-mono text-[11.5px] font-semibold uppercase tracking-[.06em]">{newCount > 0 ? `${newCount} new` : 'New'}</span><span className="h-[2px] flex-1 bg-gold" /></div>;
              const { message, continued } = item;
              const own = Boolean(user?.id && user.id === message.user.id);
              const href = profileHref(message);
              const swipeDx = swipePreview?.id === message.id ? swipePreview.dx : 0;
              const swipeProgress = Math.min(1, Math.abs(swipeDx) / SWIPE_REPLY_TRIGGER_PX);
              const avatar = continued ? <span aria-hidden="true" className="w-[34px] shrink-0" /> : href ? <Link href={href} className="shrink-0"><Avatar name={message.user.name} src={message.user.avatar} size={34} ring={false} /></Link> : <Avatar name={message.user.name} src={message.user.avatar} size={34} ring={false} className="shrink-0" />;
              const leader = !isMemberRole(message.role);
              return (
                <div key={message.id} ref={(node) => {
                  if (node) messageRefs.current.set(message.id, node);
                  else messageRefs.current.delete(message.id);
                }} className={`group flex min-w-0 shrink-0 items-end gap-1.5 ${own ? 'justify-end' : ''} ${continued ? '-mt-1' : 'mt-1'}`}>
                  {!own ? avatar : null}
                  <div
                    onPointerDown={(event) => onMessagePointerDown(message, own, event)}
                    onPointerMove={onMessagePointerMove}
                    onPointerUp={onMessagePointerEnd}
                    onPointerCancel={onMessagePointerEnd}
                    className={`relative flex min-w-0 max-w-[calc(100%-40px)] flex-col gap-1 lg:max-w-[min(60%,560px)] ${own ? 'items-end' : 'items-start'}`}
                    style={{ transform: swipePreview?.id === message.id ? `translateX(${swipeDx}px)` : undefined, transition: swipePreview?.id === message.id ? 'none' : 'transform 150ms ease' }}
                  >
                    <span className={`pointer-events-none absolute top-1/2 z-10 -translate-y-1/2 text-green-text/75 ${own ? '-left-5' : '-right-5'}`} style={{ opacity: swipeProgress }} aria-hidden="true"><Reply size={14} className={own ? '-scale-x-100' : ''} /></span>
                    {!own && !continued ? <div className="flex min-w-0 flex-wrap items-center gap-1.5 px-0.5">{href ? <Link href={href} className="break-words text-[12px] font-semibold text-green-text hover:underline">{message.user.name}</Link> : <b className="break-words text-[12px] font-semibold text-green-text">{message.user.name}</b>}{leader ? <span className="bg-green px-1.5 py-px font-mono text-[9.5px] font-semibold uppercase text-[#F8F7F0]">{message.title || roleLabel(message.role)}</span> : null}</div> : null}
                    <div className="flex max-w-full items-start gap-1">
                      {own && !message.removed ? <button type="button" onClick={() => setActionsFor(message)} aria-label="Message actions" className="mt-1 hidden size-7 shrink-0 place-items-center text-muted opacity-0 transition hover:bg-mist focus:opacity-100 group-hover:opacity-100 pointer-fine:grid"><MoreHorizontal size={15} /></button> : null}
                      {message.removed ? (
                        <p className="border-2 border-dashed border-line/50 px-3 py-2 text-[14px] italic text-muted">Message removed</p>
                      ) : (
                        <div className={`min-w-0 border-2 px-3 py-2 ${own ? 'border-night bg-green text-[#F8F7F0]' : 'border-night bg-surface text-ink'}`}>
                          {message.replyTo ? <button type="button" onClick={() => void jumpToPinned(message.replyTo!.id)} className={`mb-1.5 block w-full px-2 py-1 text-left text-[12px] ${own ? 'bg-[#4F3094] text-[#D9CFF2]' : 'bg-mist text-muted'}`}><b className={own ? 'text-[#CFE86A]' : 'text-green-text'}>{message.replyTo.userName}</b><span className="block truncate">{message.replyTo.content}</span></button> : null}
                          <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed [overflow-wrap:anywhere]">{message.content}</p>
                        </div>
                      )}
                      {!own && !message.removed ? <button type="button" onClick={() => setActionsFor(message)} aria-label="Message actions" className="mt-1 hidden size-7 shrink-0 place-items-center text-muted opacity-0 transition hover:bg-mist focus:opacity-100 group-hover:opacity-100 pointer-fine:grid"><MoreHorizontal size={15} /></button> : null}
                    </div>
                    <div className={`flex flex-wrap items-center gap-1.5 px-0.5 ${own ? 'justify-end' : ''}`}>
                      {message.reactions?.map((reaction) => <button key={`${message.id}:${reaction.emoji}`} type="button" onClick={() => void react(message.id, reaction.emoji)} aria-label={`${reaction.emoji} ${reaction.count}${reaction.mine ? ', including you' : ''}`} aria-pressed={reaction.mine} className={`inline-flex min-h-7 items-center gap-1 border-2 px-2 text-[12px] ${reaction.mine ? 'border-green-text bg-tint font-semibold text-ink' : 'border-night bg-surface text-ink hover:bg-mist'}`}>{reaction.emoji}<span>{reaction.count}</span></button>)}
                      {pinnedIds.has(message.id) ? <span className="inline-flex items-center gap-1 text-[10.5px] text-muted"><Pin size={11} />Pinned</span> : null}
                      <span className="text-[10.5px] text-muted">{fmtAgo(message.createdAt)}{message.editedAt && !message.removed ? ' · edited' : ''}</span>
                    </div>
                  </div>
                  {own ? avatar : null}
                </div>
              );
            })}
            {!room.messages.length ? <p className="m-auto max-w-xs rounded-2xl bg-surface px-4 py-3 text-center text-[14px] text-muted shadow-card">No messages yet. Say hello and kick things off.</p> : null}
            <div ref={end} />
          </div>
          <form ref={composer} onSubmit={(e) => { e.preventDefault(); void send(); }} className="sticky bottom-0 z-10 shrink-0 border-t border-line bg-[color-mix(in_srgb,var(--surface)_95%,transparent)] p-3 backdrop-blur-sm">
            {editing ? <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border-2 border-line bg-paper px-3 py-2 text-[11.5px]"><div className="min-w-0"><b className="inline-flex items-center gap-1"><Pencil size={12} />Editing your message</b><p className="truncate text-muted">{editing.content}</p></div><button type="button" onClick={stopEdit} className="rounded-lg px-2 py-1 text-muted hover:bg-mist">Cancel</button></div> : null}
            {replyingTo ? <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border-2 border-line bg-paper px-3 py-2 text-[11.5px]"><div className="min-w-0"><b>Replying to {replyingTo.user.name}</b><p className="truncate text-muted">{replyingTo.content}</p></div><button type="button" onClick={() => setReplyingTo(null)} className="rounded-lg px-2 py-1 text-muted hover:bg-mist">Cancel</button></div> : null}
            <div className="flex items-end gap-2 rounded-2xl border-2 border-line bg-paper px-2 py-2"><textarea ref={composerInput} value={draft} onChange={(e) => { if (!editing) draftsRef.current[active] = e.target.value; setDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 128)}px`; }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } if (e.key === 'Escape' && editing) { e.preventDefault(); stopEdit(); } }} maxLength={2000} rows={1} placeholder={editing ? 'Edit your message' : replyingTo ? 'Write your reply' : 'Type a message'} aria-label="Group message" className="max-h-32 min-h-[40px] min-w-0 flex-1 resize-none bg-transparent px-2 py-1 text-[15px] outline-none" /><button type="submit" disabled={busy || !draft.trim()} aria-label={editing ? 'Save the edited message' : 'Send group message'} className="grid size-10 place-items-center rounded-full bg-green text-white transition disabled:opacity-40"><SendHorizontal size={18} /></button></div>
          </form>
        </div> : <div className="grid flex-1 place-items-center p-8 text-center text-muted">{rooms.length ? (!desktop ? 'Pick a discussion to open it.' : 'Choose a room from the left to start chatting.') : 'No group room available for this community yet.'}</div>}
      </section>
      <Sheet open={Boolean(actionsFor)} onClose={() => { setActionsFor(null); setConfirmRemove(false); }} title={confirmRemove ? 'Remove this message?' : 'Message'} mobileMaxHeight={72}>
        {actionsFor ? (() => {
          const target = actionsFor;
          const mine = Boolean(user?.id && user.id === target.user.id);
          const canModerate = Boolean(room?.room.canModerate ?? room?.room.canPin);
          const close = () => { setActionsFor(null); setConfirmRemove(false); };
          const row = 'flex min-h-[52px] w-full items-center gap-3 border-b-2 border-mist px-4 text-left text-[16px] font-semibold last:border-b-0 hover:bg-mist';
          if (confirmRemove) return (
            <div className="space-y-4 px-5 pb-6">
              <p className="text-[15px] text-muted">Everyone in this room will see “Message removed” in its place. This can’t be undone.</p>
              <div className="flex gap-3"><Btn kind="secondary" onClick={() => setConfirmRemove(false)}>Keep it</Btn><Btn onClick={() => { close(); void removeMessage(target.id); }}>Remove</Btn></div>
            </div>
          );
          return (
            <div className="space-y-4 px-5 pb-6">
              <p className="line-clamp-2 text-[14px] text-muted"><b className="text-ink">{mine ? 'You' : target.user.name}:</b> {target.content}</p>
              <div className="flex justify-between gap-2">{CHAT_REACTIONS.map((emoji) => {
                const on = Boolean(target.reactions?.find((r) => r.emoji === emoji)?.mine);
                return <button key={emoji} type="button" onClick={() => { close(); void react(target.id, emoji); }} aria-label={`React with ${emoji}`} aria-pressed={on} className={`grid h-12 flex-1 place-items-center border-2 text-[18px] ${on ? 'border-green-text bg-tint' : 'border-night bg-surface hover:bg-mist'}`}>{emoji}</button>;
              })}</div>
              <div className="border-2 border-night bg-surface">
                <button type="button" className={row} onClick={() => { if (editing) stopEdit(); setReplyingTo(target); close(); }}><Reply size={17} />Reply</button>
                <button type="button" className={row} onClick={() => { void copyMessage(target.content); close(); }}><Copy size={17} />Copy text</button>
                {mine && Date.now() - new Date(target.createdAt).getTime() < 24 * 60 * 60 * 1000 ? <button type="button" className={row} onClick={() => { close(); startEdit(target); }}><Pencil size={17} />Edit message</button> : null}
                {room?.room.canPin ? <button type="button" className={row} onClick={() => { close(); void (pinnedIds.has(target.id) ? unpinGroupMessage(active, target.id) : pin(target.id)); }}>{pinnedIds.has(target.id) ? <><PinOff size={17} />Unpin</> : <><Pin size={17} />Pin for everyone</>}</button> : null}
                {!mine ? <button type="button" className={row} onClick={() => { close(); void reportMessage(target.id); }}><Flag size={17} />Report to the room’s leaders</button> : null}
                {mine || canModerate ? <button type="button" className={`${row} text-[#A12A1E]`} onClick={() => setConfirmRemove(true)}><Trash2 size={17} />Remove message</button> : null}
              </div>
            </div>
          );
        })() : null}
      </Sheet>
      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Room settings" mobileMaxHeight={72}>
        <div className="space-y-4 px-5 pb-6">
          <section className="rounded-2xl border-2 border-line bg-surface p-4">
            <p className="text-[13px] font-semibold font-mono uppercase tracking-[.08em] text-muted">Room info</p>
            <p className="mt-2 text-[15px]"><b>Type:</b> {room?.room.kind === 'COMMUNITY' ? 'Community thread' : 'Event thread'}</p>
            <p className="mt-1 text-[15px]"><b>Access:</b> {room?.room.kind === 'COMMUNITY' ? 'Members of this community' : 'Confirmed attendees and organizers'}</p>
            {ctx?.community?.chatLinks?.length ? <div className="mt-3 space-y-2">{ctx.community.chatLinks.map((l) => <a key={`${l.platform}:${l.url}`} href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-line bg-mist px-3 text-[14px] font-semibold hover:bg-tint"><ChatIcon platform={l.platform} url={l.url} size={16} />{l.label || chatLabel(l.platform, l.url)}<ExternalLink size={13} className="text-muted" /></a>)}</div> : <p className="mt-2 text-[14px] text-muted">No external chat link yet.</p>}
            {!communitySlug ? <p className="mt-2 text-[14px] text-muted">Open this room from a community page to load full community chat info.</p> : null}
          </section>
          {canEditSettings ? (
            <section className="rounded-2xl border-2 border-line bg-surface p-4">
              <p className="text-[13px] font-semibold font-mono uppercase tracking-[.08em] text-muted">Community chat links</p>
              <p className="mt-1 text-[14px] text-muted">Set links members can open from this room.</p>
              {MANAGED_CHAT_PLATFORMS.map((platform) => (
                <label key={platform} className="mt-3 block text-[14px] font-semibold">{platform[0]}{platform.slice(1).toLowerCase()} link
                  <input value={chatLinks[platform]} onChange={(e) => setChatLinks((prev) => ({ ...prev, [platform]: e.target.value }))} placeholder={platform === 'WHATSAPP' ? 'https://chat.whatsapp.com/...' : platform === 'TELEGRAM' ? 'https://t.me/...' : 'https://discord.gg/...'} className="mt-1 h-11 w-full rounded-xl border-2 border-line bg-paper px-3 text-[15px] font-normal outline-none focus:border-green-text" />
                </label>
              ))}
              <div className="mt-3 flex justify-end"><Btn size="sm" onClick={() => void saveSettings()} disabled={savingSettings}>{savingSettings ? 'Saving…' : 'Save link'}</Btn></div>
            </section>
          ) : null}
        </div>
      </Sheet>
    </div>
  );
}
