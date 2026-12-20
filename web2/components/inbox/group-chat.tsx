'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Copy, ExternalLink, MoreHorizontal, Pin, PinOff, Reply, Search, SendHorizontal, Settings2, SmilePlus, Users } from 'lucide-react';
import { groupRooms, openGroupRoom, pinGroupMessage, reactGroupMessage, sendGroupMessage, unpinGroupMessage, type GroupMessage, type GroupRoom, type OpenGroupRoom } from '@/lib/api/inbox';
import { API_BASE_URL } from '@/lib/api/client';
import { canManage, getCommunity, updateCommunity, type CommunityPage } from '@/lib/api/communities';
import { chatLabel, ChatIcon } from '@/components/brand/chat-icon';
import { Avatar } from '@/components/ui/avatar';
import { Btn } from '@/components/ui/bits';
import { Sheet, useIsDesktop } from '@/components/ui/sheet';
import { useToast } from '@/components/ui/toast';
import { fmtAgo } from '@/lib/format';
import { GROUP_CHAT_REACTION_EMOJIS, GROUP_CHAT_ROLE_NAMES } from '@/lib/chat/group-chat.constants';
import { mergeOlderPage, normalizePinnedMessages, shouldRefreshActiveGroupRoom, shouldRefreshGroupRooms, shouldReleaseBottomSnap } from '@/lib/chat/group-chat-logic';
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
  const [active, setActive] = useState('');
  const [mobileRoomOpen, setMobileRoomOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [room, setRoom] = useState<OpenGroupRoom | null>(null);
  const [ctx, setCtx] = useState<CommunityPage | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatLinks, setChatLinks] = useState<Record<ManagedChatPlatform, string>>(emptyChatLinks);
  const [savingSettings, setSavingSettings] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<GroupMessage | null>(null);
  const [reactionPickerFor, setReactionPickerFor] = useState('');
  const [messageMenuFor, setMessageMenuFor] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const messagesPane = useRef<HTMLDivElement>(null);
  const messageRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const suppressBottomSnap = useRef(false);
  const composer = useRef<HTMLFormElement>(null);
  const composerInput = useRef<HTMLTextAreaElement>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchGesture = useRef<{ id: string; own: boolean; startX: number; startY: number; active: boolean; longPressFired: boolean } | null>(null);
  const [swipePreview, setSwipePreview] = useState<{ id: string; dx: number } | null>(null);
  const pinnedMessages = useMemo(() => normalizePinnedMessages(room), [room]);
  const pinnedIds = useMemo(() => new Set(pinnedMessages.map((m) => m.id)), [pinnedMessages]);
  const loadRooms = useCallback(() => groupRooms(communityId).then((items) => {
    setRooms(items);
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
    setRoom((current) => {
      if (!options.append || !current || current.room.id !== page.room.id) return page;
      return mergeOlderPage(current, page);
    });
    setNextCursor(page.nextCursor);
  }, [active]);
  useEffect(() => { void loadRooms().catch((e: Error) => toast(e.message)); }, [loadRooms, toast]);
  useEffect(() => { if (active) void loadRoom().catch((e: Error) => toast(e.message)); }, [active, loadRoom, toast]);
  useEffect(() => {
    if (desktop) setMobileRoomOpen(false);
    if (!rooms.length) setMobileRoomOpen(false);
  }, [desktop, rooms.length]);
  useEffect(() => { setReplyingTo(null); setReactionPickerFor(''); setMessageMenuFor(''); setNextCursor(null); suppressBottomSnap.current = false; }, [active]);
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
  useEffect(() => {
    const pane = messagesPane.current;
    if (!pane) return;
    const nearBottom = shouldReleaseBottomSnap(pane.scrollTop, pane.scrollHeight, pane.clientHeight);
    if (suppressBottomSnap.current && !nearBottom) return;
    suppressBottomSnap.current = false;
    end.current?.scrollIntoView({ block: 'end' });
  }, [room?.messages.length]);
  usePoll(async () => {
    await loadRooms();
    if (active) await loadRoom();
    return false;
  }, 10_000, Boolean(communityId));
  useEffect(() => {
    const url = wsUrlFromApiBase(API_BASE_URL);
    if (!url) return;
    let closed = false;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const connect = () => {
      if (closed) return;
      socket = new WebSocket(url);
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
        retry = setTimeout(connect, 1500);
      };
      socket.onerror = () => {
        try { socket?.close(); } catch { /* ignore */ }
      };
    };
    connect();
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
  async function send() {
    if (!draft.trim() || !active) return;
    setBusy(true);
    try { await sendGroupMessage(active, draft.trim(), replyingTo?.id); setDraft(''); setReplyingTo(null); suppressBottomSnap.current = false; }
    catch (e) { toast(e instanceof Error ? e.message : 'Not sent'); }
    finally { setBusy(false); }
  }
  async function react(messageId: string, emoji: string) {
    try { await reactGroupMessage(active, messageId, emoji); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to react'); }
  }
  async function pin(messageId: string) {
    try { await pinGroupMessage(active, messageId); toast('Message pinned'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to pin'); }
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
    setLoadingOlder(true);
    try {
      await loadRoom({ cursor: nextCursor, append: true });
    } catch (e) {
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
      setReactionPickerFor(message.id);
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
        const found = page.messages.some((m) => m.id === targetMessageId);
        setRoom((current) => {
          if (!current || current.room.id !== page.room.id) return page;
          return mergeOlderPage(current, page);
        });
        cursor = page.nextCursor;
        setNextCursor(cursor);
        scans += 1;
        if (found) break;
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
    if (nearBottom) suppressBottomSnap.current = false;
    setMessageMenuFor('');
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
    <div className="grid h-full min-h-0 overflow-hidden rounded-none border-2 border-line bg-surface shadow-lift ring-1 ring-[color-mix(in_srgb,var(--green-text)_10%,transparent)] lg:grid-cols-[320px_minmax(0,1fr)]">
      <aside className={`${desktop || !mobileRoomOpen ? 'flex' : 'hidden'} min-h-0 flex-col border-line lg:border-r`}>
        <div className="border-b border-line bg-[linear-gradient(180deg,color-mix(in_srgb,var(--tint)_42%,transparent),transparent)] px-4 py-3">
          <div className="flex items-center justify-between gap-2"><b className="text-[14px]">Group chats</b><small className="rounded-none bg-mist px-2 py-0.5 text-[10px] font-bold text-muted">{rooms.length}</small></div>
          <p className="mt-0.5 text-[11px] text-muted">Community and event rooms you can access.</p>
          <label className="mt-3 flex items-center gap-2 rounded-xl border-2 border-line bg-paper px-3 py-2 focus-within:border-green-text/45"><Search size={14} className="text-muted" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search rooms" className="w-full bg-transparent text-[12.5px] outline-none" /></label>
        </div>
        <div className="scroll-indicator flex flex-1 flex-col gap-1 overflow-y-scroll bg-[linear-gradient(180deg,color-mix(in_srgb,var(--mist)_55%,transparent),transparent)] p-2 [scrollbar-gutter:stable]">{filteredRooms.length ? filteredRooms.map((item) => <button key={item._id} type="button" onClick={() => { setActive(item._id); if (!desktop) setMobileRoomOpen(true); }} className={`flex items-center gap-3 rounded-2xl px-3 py-3 text-left transition-all duration-200 hover:-translate-y-[1px] hover:bg-mist hover:shadow-card ${active === item._id ? 'bg-tint shadow-card ring-1 ring-[color-mix(in_srgb,var(--green-text)_20%,transparent)]' : ''}`}>{roomAvatar(item)}<span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><b className="truncate text-[13.5px]">{item.title}</b><small className="shrink-0 text-[10px] text-muted">{fmtAgo(item.lastMessageAt)}</small></span><small className="mt-0.5 block truncate text-[11px] text-muted">{item.kind === 'COMMUNITY' ? 'Community room' : 'Event attendees room'}</small></span></button>) : <p className="px-3 py-4 text-[12px] text-muted">{rooms.length ? 'No room matches your search.' : 'No group room yet for your current access.'}</p>}</div>
      </aside>
      <section className={`${desktop || mobileRoomOpen ? 'flex' : 'hidden'} h-full min-h-0 flex-col overflow-hidden bg-[linear-gradient(180deg,var(--paper),var(--surface))]`}>
        {room ? <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <header className="shrink-0 flex items-center justify-between gap-3 border-b border-line bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] px-4 py-3 backdrop-blur-sm">
            <div className="flex min-w-0 items-center gap-3">{!desktop ? <button type="button" onClick={() => setMobileRoomOpen(false)} aria-label="Back to discussions" className="grid size-9 place-items-center rounded-full bg-mist text-muted">&larr;</button> : null}{roomAvatar(room.room)}<div className="min-w-0"><h2 className="truncate text-[17px] font-extrabold">{room.room.title}</h2><p className="text-[11px] text-muted">{room.room.kind === 'COMMUNITY' ? 'Members room' : 'Event attendees room'} · {room.messages.length} message{room.messages.length === 1 ? '' : 's'}</p></div></div>
            <div className="flex items-center gap-2"><Btn kind="secondary" size="sm" onClick={() => setSettingsOpen(true)}><Settings2 size={14} />Settings</Btn></div>
          </header>
          {pinnedMessages.length ? <div className="shrink-0 border-b border-line bg-[linear-gradient(90deg,color-mix(in_srgb,var(--gold)_18%,var(--surface)),color-mix(in_srgb,var(--tint)_35%,var(--surface)))] px-3 py-1.5"><div className="flex items-center gap-2"><button type="button" onClick={() => void jumpToPinned(pinnedMessages[0].id)} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 text-left hover:bg-paper/60" title="Jump to top pinned message"><Pin size={14} className="shrink-0 text-[var(--stamp-gold)]" /><b className="shrink-0 text-[11px] uppercase text-muted">Pinned {pinnedMessages.length}</b><p className="truncate text-[12.5px]">{pinnedMessages[0].content}</p></button>{room.room.canPin ? <button type="button" onClick={() => void unpinGroupMessage(active, pinnedMessages[0].id)} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-mist px-2 text-[10.5px] font-semibold font-mono uppercase tracking-[.02em] text-muted hover:bg-tint"><PinOff size={11} />Unpin</button> : null}</div></div> : null}
          <div ref={messagesPane} onScroll={onMessagesScroll} className="scroll-indicator flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-scroll px-4 py-5 [scrollbar-gutter:stable]" style={{ backgroundImage: 'radial-gradient(color-mix(in_srgb,var(--line)_34%,transparent) 1px, transparent 1px), linear-gradient(180deg, color-mix(in_srgb,var(--mist)_44%,transparent), transparent 35%)', backgroundSize: '14px 14px, 100% 100%' }}>
            {nextCursor ? <div className="mb-1 flex justify-center"><button type="button" onClick={() => void loadOlder()} disabled={loadingOlder} className="rounded-none border-2 border-line bg-surface px-3 py-1 text-[12px] font-semibold text-muted hover:bg-mist disabled:opacity-50">{loadingOlder ? 'Loading…' : 'Load older messages'}</button></div> : null}
            {room.messages.map((message) => {
              const own = Boolean(user?.id && user.id === message.user.id);
              const href = profileHref(message);
              const swipeDx = swipePreview?.id === message.id ? swipePreview.dx : 0;
              const swipeProgress = Math.min(1, Math.abs(swipeDx) / SWIPE_REPLY_TRIGGER_PX);
              return (
                <div key={message.id} ref={(node) => {
                  if (node) messageRefs.current.set(message.id, node);
                  else messageRefs.current.delete(message.id);
                }} className={`group flex items-end gap-1.5 ${own ? 'justify-end' : ''}`}>
                  {!own ? (href ? <Link href={href} className="shrink-0"><Avatar name={message.user.name} src={message.user.avatar} size={34} ring={false} /></Link> : <Avatar name={message.user.name} src={message.user.avatar} size={34} ring={false} className="shrink-0" />) : null}
                  <div
                    onPointerDown={(event) => onMessagePointerDown(message, own, event)}
                    onPointerMove={onMessagePointerMove}
                    onPointerUp={onMessagePointerEnd}
                    onPointerCancel={onMessagePointerEnd}
                    className={`relative max-w-[82%] ${message.reactions?.length ? 'pb-6' : ''}`}
                    style={{ transform: swipePreview?.id === message.id ? `translateX(${swipeDx}px)` : undefined, transition: swipePreview?.id === message.id ? 'none' : 'transform 150ms ease' }}
                  >
                    <span
                      className={`pointer-events-none absolute inset-y-1 z-0 rounded-xl bg-[color-mix(in_srgb,var(--green-text)_10%,var(--surface))] ${own ? '-left-3' : '-right-3'}`}
                      style={{ width: `${24 + (swipeProgress * 24)}px`, opacity: swipeProgress * 0.95 }}
                      aria-hidden="true"
                    />
                    <span
                      className={`pointer-events-none absolute top-1/2 z-10 -translate-y-1/2 text-green-text/75 ${own ? '-left-5' : '-right-5'}`}
                      style={{ opacity: swipeProgress }}
                      aria-hidden="true"
                    >
                      <Reply size={14} className={own ? '-scale-x-100' : ''} />
                    </span>
                    <div className={`${reactionPickerFor === message.id ? 'flex' : 'hidden'} absolute ${own ? 'left-2' : 'right-2'} top-1 z-20 gap-1 rounded-none border-2 border-line bg-paper px-1.5 py-1 shadow-card`}>
                      {CHAT_REACTIONS.map((emoji) => <button key={`${message.id}:add:${emoji}`} type="button" onClick={() => { setReactionPickerFor(''); void react(message.id, emoji); }} className="grid size-7 place-items-center rounded-full text-[14px] hover:bg-mist">{emoji}</button>)}
                    </div>
                    <button type="button" onClick={() => setMessageMenuFor((current) => current === message.id ? '' : message.id)} aria-label="Message actions" className={`absolute ${own ? 'left-1' : 'right-1'} top-1 z-10 grid size-6 place-items-center rounded-full bg-mist/80 text-muted hover:bg-tint`}><MoreHorizontal size={13} /></button>
                    {messageMenuFor === message.id ? <div className={`absolute ${own ? 'left-1' : 'right-1'} top-8 z-30 min-w-[130px] rounded-xl border-2 border-line bg-paper p-1 shadow-card`}>
                      <button type="button" onClick={() => { setReplyingTo(message); setMessageMenuFor(''); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] hover:bg-mist"><Reply size={13} className={own ? '-scale-x-100' : ''} />Reply</button>
                      <button type="button" onClick={() => { setReactionPickerFor((current) => current === message.id ? '' : message.id); setMessageMenuFor(''); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] hover:bg-mist"><SmilePlus size={13} />React</button>
                      <button type="button" onClick={() => { void copyMessage(message.content); setMessageMenuFor(''); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] hover:bg-mist"><Copy size={13} />Copy</button>
                    </div> : null}
                    <div className={`rounded-2xl border-2 px-3 py-2 shadow-card ${own ? 'rounded-br-md border-[color-mix(in_srgb,var(--green-text)_25%,var(--line))] bg-[linear-gradient(180deg,color-mix(in_srgb,var(--green-text)_13%,var(--surface)),var(--surface))]' : 'rounded-bl-md border-line bg-[linear-gradient(180deg,var(--surface),color-mix(in_srgb,var(--mist)_45%,var(--surface)))]'}`}>
                    {!own ? <div className="mb-0.5 flex items-center gap-1.5">{href ? <Link href={href} className="text-[11.5px] font-bold text-green-text hover:underline">{message.user.name}</Link> : <b className="text-[11.5px] text-green-text">{message.user.name}</b>}<span className={`rounded-none px-1.5 py-px text-[9.5px] font-bold ${isMemberRole(message.role) ? 'bg-mist text-muted' : 'bg-tint text-green-text'}`}>{message.title || roleLabel(message.role)}</span></div> : null}
                    {message.replyTo ? <div className="mb-1.5 w-full rounded-xl border-2 border-line bg-mist px-2 py-1 text-left text-[11px] text-muted"><span className="font-semibold">Replying to {message.replyTo.userName}</span><span className="block truncate">{message.replyTo.content}</span></div> : null}
                    <p className="whitespace-pre-wrap break-words pl-7 pr-14 text-[13.5px] leading-relaxed text-ink">{message.content}</p>
                    <div className="mt-1 -mr-1 text-right text-[10px] text-muted">{fmtAgo(message.createdAt)}</div>
                    {room.room.canPin ? <div className={`mt-1.5 flex ${own ? 'justify-end' : ''}`}>{pinnedIds.has(message.id) ? <button type="button" onClick={() => void unpinGroupMessage(active, message.id)} aria-label="Unpin message" className="inline-flex h-6 items-center gap-1 rounded-md bg-mist px-2 text-[10.5px] font-semibold font-mono uppercase tracking-[.02em] text-muted hover:bg-tint"><PinOff size={11} />Unpin</button> : <button type="button" onClick={() => void pin(message.id)} aria-label="Pin message" className="inline-flex h-6 items-center gap-1 rounded-md bg-mist px-2 text-[10.5px] font-semibold font-mono uppercase tracking-[.02em] text-muted hover:bg-tint"><Pin size={11} />Pin</button>}</div> : null}
                    </div>
                    {message.reactions?.length ? <div className={`absolute bottom-0 ${own ? 'right-2' : 'left-2'} z-[1] flex flex-wrap gap-1`}>{message.reactions.map((reaction) => <button key={`${message.id}:${reaction.emoji}`} type="button" onClick={() => void react(message.id, reaction.emoji)} aria-label={`${reaction.emoji} reaction`} className={`inline-flex items-center gap-1 rounded-none border-2 px-2 py-0.5 text-[10px] shadow-sm transition ${reaction.mine ? 'border-green-text/35 bg-[color-mix(in_srgb,var(--green-text)_10%,var(--surface))] text-green-text' : 'border-line/80 bg-paper text-muted hover:bg-mist'}`}>{reaction.emoji}<span className="font-semibold">{reaction.count}</span></button>)}</div> : null}
                  </div>
                  {own ? (href ? <Link href={href} className="shrink-0"><Avatar name={message.user.name} src={message.user.avatar} size={34} ring={false} /></Link> : <Avatar name={message.user.name} src={message.user.avatar} size={34} ring={false} className="shrink-0" />) : null}
                </div>
              );
            })}
            {!room.messages.length ? <p className="m-auto max-w-xs rounded-2xl bg-surface px-4 py-3 text-center text-[13px] text-muted shadow-card">No messages yet. Say hello and kick things off.</p> : null}
            <div ref={end} />
          </div>
          <form ref={composer} onSubmit={(e) => { e.preventDefault(); void send(); }} className="sticky bottom-0 z-10 shrink-0 border-t border-line bg-[color-mix(in_srgb,var(--surface)_95%,transparent)] p-3 backdrop-blur-sm">
            {replyingTo ? <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border-2 border-line bg-paper px-3 py-2 text-[11.5px]"><div className="min-w-0"><b>Replying to {replyingTo.user.name}</b><p className="truncate text-muted">{replyingTo.content}</p></div><button type="button" onClick={() => setReplyingTo(null)} className="rounded-lg px-2 py-1 text-muted hover:bg-mist">Cancel</button></div> : null}
            <div className="flex items-end gap-2 rounded-2xl border-2 border-line bg-paper px-2 py-2"><textarea ref={composerInput} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} maxLength={2000} rows={1} placeholder={replyingTo ? 'Write your reply' : 'Type a message'} aria-label="Group message" className="max-h-32 min-h-[40px] flex-1 resize-none bg-transparent px-2 py-1 text-[14px] outline-none" /><button type="submit" disabled={busy || !draft.trim()} aria-label="Send group message" className="grid size-10 place-items-center rounded-full bg-green text-white transition disabled:opacity-40"><SendHorizontal size={18} /></button></div>
          </form>
        </div> : <div className="grid flex-1 place-items-center p-8 text-center text-muted">{rooms.length ? (!desktop ? 'Pick a discussion to open it.' : 'Choose a room from the left to start chatting.') : 'No group room available for this community yet.'}</div>}
      </section>
      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Room settings">
        <div className="space-y-4 px-5 pb-6">
          <section className="rounded-2xl border-2 border-line bg-surface p-4">
            <p className="text-[12px] font-bold font-mono uppercase tracking-[.08em] text-muted">Room info</p>
            <p className="mt-2 text-[14px]"><b>Type:</b> {room?.room.kind === 'COMMUNITY' ? 'Community thread' : 'Event thread'}</p>
            <p className="mt-1 text-[14px]"><b>Access:</b> {room?.room.kind === 'COMMUNITY' ? 'Members of this community' : 'Confirmed attendees and organizers'}</p>
            {ctx?.community?.chatLinks?.length ? <div className="mt-3 space-y-2">{ctx.community.chatLinks.map((l) => <a key={`${l.platform}:${l.url}`} href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-line bg-mist px-3 text-[13px] font-semibold hover:bg-tint"><ChatIcon platform={l.platform} url={l.url} size={16} />{l.label || chatLabel(l.platform, l.url)}<ExternalLink size={13} className="text-muted" /></a>)}</div> : <p className="mt-2 text-[13px] text-muted">No external chat link yet.</p>}
            {!communitySlug ? <p className="mt-2 text-[13px] text-muted">Open this room from a community page to load full community chat info.</p> : null}
          </section>
          {canEditSettings ? (
            <section className="rounded-2xl border-2 border-line bg-surface p-4">
              <p className="text-[12px] font-bold font-mono uppercase tracking-[.08em] text-muted">Community chat links</p>
              <p className="mt-1 text-[13px] text-muted">Set links members can open from this room.</p>
              {MANAGED_CHAT_PLATFORMS.map((platform) => (
                <label key={platform} className="mt-3 block text-[13px] font-semibold">{platform[0]}{platform.slice(1).toLowerCase()} link
                  <input value={chatLinks[platform]} onChange={(e) => setChatLinks((prev) => ({ ...prev, [platform]: e.target.value }))} placeholder={platform === 'WHATSAPP' ? 'https://chat.whatsapp.com/...' : platform === 'TELEGRAM' ? 'https://t.me/...' : 'https://discord.gg/...'} className="mt-1 h-11 w-full rounded-xl border-2 border-line bg-paper px-3 text-[14px] font-normal outline-none focus:border-green-text" />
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
