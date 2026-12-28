'use client';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import * as m from 'motion/react-m';

import { ArrowLeft, Check, CheckCheck, Copy, Flag, Pencil, RotateCcw, SendHorizontal } from 'lucide-react';
import { Sheet } from '@/components/ui/sheet';
import { editChatMessage, openChat, QUICK_REPLIES, reportMessage, sendMessage, setChatStatus, viewing as heartbeat, type ChatDetail, type Message } from '@/lib/api/inbox';
import { TeamSignature } from '@/components/inbox/signature';
import { usePoll } from '@/lib/poll';
import { spring } from '@/lib/motion';
import { CommunityLogo } from '@/components/communities/bits';
import { Avatar } from '@/components/ui/avatar';
import { Btn } from '@/components/ui/bits';
import { useToast } from '@/components/ui/toast';
import { fmtDate, fmtTime } from '@/lib/format';

const time = (iso: string) => fmtTime(iso);
const day = (iso: string) => fmtDate(iso);

/**
 * One conversation. Checks for new messages every 10 s while open (paused when the tab is hidden).
 * New bubbles spring up from the input; your sent messages get a small tick.
 */
export function ChatPane({ chatId, onBack, onChanged }: { chatId: string; onBack?: () => void; onChanged?: () => void }) {
  const toast = useToast();
  const [chat, setChat] = useState<ChatDetail | null>(null);
  const [draft, setDraft] = useState('');
  const draftKey = `kintriva:chat-draft:${chatId}`;
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const activeChat = useRef(chatId);
  activeChat.current = chatId;
  const [loadedDraftKey, setLoadedDraftKey] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    const next = await openChat(chatId);
    let changed = false;
    // Compare by message ids, so a temporary (sending) message is always swapped for the saved one.
    const key = (c: ChatDetail) => `${c.status}|${c.messages.map((x) => `${x.id}:${x.editedAt ?? ''}`).join(',')}`;
    setChat((cur) => { if (activeChat.current !== chatId) return cur; changed = !cur || key(cur) !== key(next); return changed ? next : cur; });
    return changed;
  }, [chatId]);
  useEffect(() => { setChat(null); void load().then(() => onChanged?.()).catch(() => toast('Unable to open this conversation')); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    try { setDraft(window.localStorage.getItem(draftKey) ?? ''); }
    catch { setDraft(''); }
    setLoadedDraftKey(draftKey);
  }, [draftKey]);
  useEffect(() => {
    if (loadedDraftKey !== draftKey) return;
    try { if (draft) window.localStorage.setItem(draftKey, draft); else window.localStorage.removeItem(draftKey); }
    catch { /* Draft persistence is optional. */ }
  }, [draft, draftKey, loadedDraftKey]);
  usePoll(load, 10_000, Boolean(chat));
  // Team side: tell the others this chat is open (every 8 s while visible), and show who else is looking.
  const [others, setOthers] = useState<string[]>([]);
  // The message being reported (the report sheet). Above the loading return: hooks must run on every render.
  const [reporting, setReporting] = useState<Message | null>(null);
  // Press and hold a message (or right-click it) for its menu, like in group chats.
  const [actionsFor, setActionsFor] = useState<Message | null>(null);
  const hold = useRef<{ id: string; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const endHold = () => { if (hold.current) clearTimeout(hold.current.timer); hold.current = null; };
  const startHold = (msg: Message, e: React.PointerEvent) => {
    if (msg.pending || e.pointerType === 'mouse') return;
    endHold();
    hold.current = { id: msg.id, x: e.clientX, y: e.clientY, timer: setTimeout(() => { hold.current = null; setActionsFor(msg); if (navigator.vibrate) navigator.vibrate(12); }, 450) };
  };
  const moveHold = (e: React.PointerEvent) => { if (hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 10) endHold(); };
  async function copyText(text: string) {
    try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Couldn’t copy on this device'); }
  }
  // Your own message being edited: the box holds its text until you save or cancel.
  const [editing, setEditing] = useState<Message | null>(null);
  const [editText, setEditText] = useState('');
  const teamView = chat?.viewer === 'TEAM';
  useEffect(() => {
    if (!teamView) return;
    const beat = () => { if (document.visibilityState === 'visible') heartbeat(chatId).then(setOthers).catch(() => undefined); };
    beat();
    const t = setInterval(beat, 8000);
    return () => clearInterval(t);
  }, [teamView, chatId]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [chat?.messages.length]);

  if (!chat) return <div className="flex flex-1 flex-col gap-3 p-5">{[0, 1, 2].map((i) => <div key={i} className={`shimmer h-12 w-2/3 rounded-2xl ${i % 2 ? 'self-end' : ''}`} />)}</div>;
  const team = chat.viewer === 'TEAM';
  const mine = (msg: Message) => msg.fromTeam === team;

  async function send(text = draft) {
    const content = text.trim();
    if (!content || !chat || sendingRef.current) return;
    sendingRef.current = true;
    const temp: Message = { id: `tmp-${Date.now()}`, fromTeam: team, content, createdAt: new Date().toISOString(), senderName: 'You', senderAvatar: '', senderPronouns: '', senderTitle: '', former: false, pending: true };
    setChat((c) => (c ? { ...c, messages: [...c.messages, temp] } : c));
    setDraft(''); setSending(true);
    try {
      await sendMessage(chat.id, content);
      try { await load(); onChanged?.(); }
      catch { if (activeChat.current === chatId) toast('Sent, but the conversation could not refresh yet.'); }
    } catch (e) {
      setChat((c) => (c?.id === chatId ? { ...c, messages: c.messages.filter((x) => x.id !== temp.id) } : c));
      if (activeChat.current === chatId) setDraft((current) => current ? `${content}\n${current}` : content);
      else try {
        const saved = window.localStorage.getItem(draftKey);
        window.localStorage.setItem(draftKey, saved ? `${content}\n${saved}` : content);
      } catch { /* Storage unavailable; the error still tells the user the message wasn't sent. */ }
      toast(e instanceof Error ? e.message : 'Not sent');
    } finally { sendingRef.current = false; setSending(false); }
  }
  async function saveEdit() {
    if (!chat || !editing || !editText.trim() || sendingRef.current) return;
    sendingRef.current = true; setSending(true);
    try { await editChatMessage(chat.id, editing.id, editText.trim()); setEditing(null); setEditText(''); await load(); onChanged?.(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Not saved'); }
    finally { sendingRef.current = false; setSending(false); }
  }
  const canEdit = (msg: Message) => Boolean(msg.mine) && !msg.pending && Date.now() - new Date(msg.createdAt).getTime() < 24 * 60 * 60 * 1000;
  async function toggleResolved() {
    if (!chat) return;
    const next = chat.status === 'OPEN' ? 'RESOLVED' : 'OPEN';
    try { await setChatStatus(chat.id, next); setChat({ ...chat, status: next }); toast(next === 'RESOLVED' ? 'Marked resolved' : 'Reopened'); onChanged?.(); } catch (e) { toast(e instanceof Error ? e.message : 'Unable to update'); }
  }
  const report = (msg: Message) => setReporting(msg);
  async function sendReport(reason: string) {
    if (!reporting) return;
    await reportMessage(reporting.id, reason);
    setReporting(null);
    toast('Reported. Thank you');
  }

  let lastDay = '';
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        {onBack ? <button type="button" onClick={onBack} aria-label="Back to conversations" className="grid size-9 place-items-center rounded-full hover:bg-mist lg:hidden"><ArrowLeft size={18} /></button> : null}
        {team ? <Avatar name={chat.student?.name ?? 'Student'} src={chat.student?.avatar} size={38} ring={false} /> : chat.community ? <CommunityLogo c={chat.community} size={38} /> : null}
        <span className="min-w-0 flex-1">{!team && chat.community ? <Link href={`/communities/${chat.community.slug}`} className="block truncate font-semibold hover:underline">{chat.community.name}</Link> : <b className="block truncate">{team ? chat.student?.name : chat.community?.name}</b>}<small className="block truncate text-[12.5px] text-muted">{team ? 'Student' : 'Answered by its leaders'}</small></span>
        {team ? <Btn size="sm" kind="secondary" onClick={() => void toggleResolved()}>{chat.status === 'OPEN' ? <><CheckCheck size={15} />Mark resolved</> : <><RotateCcw size={15} />Reopen</>}</Btn>
          : chat.community ? <Link href={`/communities/${chat.community.slug}`} className="hidden shrink-0 text-[14px] font-semibold text-green-text hover:underline sm:inline">Community</Link> : null}
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-4 py-4" aria-live="polite">
        {chat.messages.map((msg) => {
          const d = day(msg.createdAt); const showDay = d !== lastDay; lastDay = d;
          const own = mine(msg);
          return (
            <div key={msg.id} className="flex flex-col">
              {showDay ? <span className="my-2 self-center rounded-none bg-mist px-3 py-0.5 text-[11.5px] font-semibold text-muted">{d}</span> : null}
              <m.div layout initial={{ opacity: 0, y: 24, scale: 0.92 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={spring.bouncy} className={`group flex max-w-[82%] flex-col ${own ? 'items-end self-end' : 'items-start self-start'}`}>
                {msg.fromTeam && !msg.pending && chat.community ? <TeamSignature community={chat.community} name={msg.senderName} pronouns={msg.senderPronouns} title={msg.senderTitle} former={msg.former} align={own ? 'end' : 'start'} /> : null}
                <span onPointerDown={(e) => startHold(msg, e)} onPointerMove={moveHold} onPointerUp={endHold} onPointerCancel={endHold}
                  onContextMenu={(e) => { if (msg.pending) return; e.preventDefault(); endHold(); setActionsFor(msg); }}
                  className={`rounded-none px-3.5 py-2 text-[16px] leading-snug whitespace-pre-wrap select-none [-webkit-touch-callout:none] sm:select-text ${own ? 'rounded-br-md bg-green text-white' : 'rounded-bl-md border border-line bg-surface'}`}>{msg.content}</span>
                <span className="mt-0.5 flex items-center gap-1 px-1 text-[11px] text-muted">{time(msg.createdAt)}{msg.editedAt ? ' · edited' : ''}
                  {canEdit(msg) ? <button type="button" onClick={() => { setEditing(msg); setEditText(msg.content); }} className="ml-1 inline-flex items-center gap-0.5 font-semibold hover:text-ink"><Pencil size={11} />Edit</button> : null}
                  {own ? (msg.pending ? <span className="size-3 animate-pulse rounded-full bg-line" aria-label="Sending" /> : <m.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={spring.bouncy} aria-label="Sent"><Check size={12} className="text-green-text" /></m.span>) : null}
                  {!own && !team && !msg.pending ? <button type="button" onClick={() => void report(msg)} className="ml-1 hidden items-center gap-0.5 hover:text-coral-text group-hover:inline-flex"><Flag size={11} />Report</button> : null}
                </span>
              </m.div>
            </div>
          );
        })}
        <div ref={end} />
      </div>

      {team && others.length ? <p role="status" className="flex items-center gap-2 border-t border-line bg-[color-mix(in_srgb,var(--gold)_18%,var(--surface))] px-4 py-2 text-[14px] font-semibold"><span className="size-2 animate-pulse rounded-full bg-[var(--stamp-gold)]" />{others.join(', ')} {others.length === 1 ? 'is' : 'are'} viewing. Check before replying.</p> : null}
      {chat.blocked ? <p className="border-t border-line px-4 py-3 text-[15px] text-muted">{team ? 'This student has paused messages from your community.' : 'You paused messages from this community. Unblock it from Announcements to reply.'}</p> : (
        <div className="border-t border-line p-3">
          {team ? <div className="mb-2"><p className="mb-1.5 px-1 text-[11.5px] font-semibold text-muted">Quick reply templates · tap to review before sending</p><div className="no-bar -mx-3 flex gap-2 overflow-x-auto px-3">{QUICK_REPLIES.map((q) => <button key={q} type="button" onClick={() => setDraft(q)} className="shrink-0 rounded-none border-2 border-line px-3 py-1 text-[14px] font-semibold hover:bg-mist">{q}</button>)}</div></div> : null}
          {editing ? (
            <form onSubmit={(e) => { e.preventDefault(); void saveEdit(); }} className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 border-2 border-line bg-mist px-3 py-2 text-[12.5px]"><b className="inline-flex items-center gap-1"><Pencil size={12} />Editing your message</b><button type="button" onClick={() => { setEditing(null); setEditText(''); }} className="px-2 py-1 font-semibold text-muted hover:text-ink">Cancel</button></div>
              <div className="flex items-end gap-2">
                <textarea autoFocus value={editText} onChange={(e) => setEditText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void saveEdit(); } if (e.key === 'Escape') { setEditing(null); setEditText(''); } }} rows={2} maxLength={2000} aria-label="Edit your message"
                  className="max-h-32 min-h-[46px] min-w-0 flex-1 resize-none rounded-none border-2 border-green-text bg-surface px-4 py-3 text-[16px] outline-none" />
                <m.button type="submit" whileTap={{ scale: 0.88 }} disabled={sending || !editText.trim()} aria-label="Save the edited message" className="grid size-[46px] shrink-0 place-items-center rounded-full bg-green text-white disabled:opacity-40"><Check size={19} /></m.button>
              </div>
            </form>
          ) : (
          <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="flex items-end gap-2">
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} rows={1} maxLength={2000} placeholder={team ? 'Reply as the community' : `Message ${chat.community?.name ?? 'the community'}`} aria-label="Message"
              className="max-h-32 min-h-[46px] min-w-0 flex-1 resize-none rounded-none border-2 border-line bg-surface px-4 py-3 text-[16px] outline-none focus:border-green-text" />
            <m.button type="submit" whileTap={{ scale: 0.88 }} disabled={sending || !draft.trim()} aria-label="Send" className="grid size-[46px] shrink-0 place-items-center rounded-full bg-green text-white disabled:opacity-40"><SendHorizontal size={19} /></m.button>
          </form>
          )}
        </div>
      )}

      <Sheet open={Boolean(actionsFor)} onClose={() => setActionsFor(null)} title="Message" mobileMaxHeight={60}>
        {actionsFor ? (() => {
          const target = actionsFor;
          const own = mine(target);
          const close = () => setActionsFor(null);
          const row = 'flex min-h-[52px] w-full items-center gap-3 border-b-2 border-mist px-4 text-left text-[16px] font-semibold last:border-b-0 hover:bg-mist';
          return (
            <div className="space-y-4 px-5 pb-6">
              <p className="line-clamp-2 text-[14px] text-muted"><b className="text-ink">{own ? 'You' : target.senderName || 'Them'}:</b> {target.content}</p>
              <div className="border-2 border-night bg-surface">
                <button type="button" className={row} onClick={() => { close(); void copyText(target.content); }}><Copy size={17} />Copy text</button>
                {canEdit(target) ? <button type="button" className={row} onClick={() => { close(); setEditing(target); setEditText(target.content); }}><Pencil size={17} />Edit message</button> : null}
                {!own && !team ? <button type="button" className={row} onClick={() => { close(); report(target); }}><Flag size={17} />Report this message</button> : null}
              </div>
            </div>
          );
        })() : null}
      </Sheet>
      <ConfirmSheet open={Boolean(reporting)} onClose={() => setReporting(null)} title="Report this message"
        body="It goes to the Kintriva moderators, not to the community." danger={false}
        field={{ label: 'What is wrong with it?', placeholder: 'For example: rude, spam, asks for money', required: true, multiline: true, maxLength: 500 }}
        confirmLabel="Send report" cancelLabel="Cancel" onConfirm={sendReport} />
    </div>
  );
}
