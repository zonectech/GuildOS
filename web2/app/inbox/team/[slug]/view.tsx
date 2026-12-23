'use client';
import { ErrorState } from '@/components/ui/error-state';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import * as m from 'motion/react-m';
import { CalendarDays, Clock3, ImagePlus, Megaphone, MessageCircle, Send, Trash2, Users, X } from 'lucide-react';
import type { Event } from '@/lib/api/types';
import { audienceCount, cancelScheduledAnnouncement, communityAnnouncements, postAnnouncement, scheduleAnnouncement, scheduledAnnouncements, teamChats, type Announcement, type Audience, type Conversation, type ScheduledAnnouncement } from '@/lib/api/inbox';
import { canManage, getCommunity, members, ROLE_LABEL, type CommunityPage } from '@/lib/api/communities';
import { hostedEvents } from '@/lib/api/events';
import { uploadImages } from '@/lib/api/review';
import { mediaUrl } from '@/lib/api/client';
import { phaseOf } from '@/lib/events';
import { usePoll } from '@/lib/poll';
import { spring } from '@/lib/motion';
import { useLoginGate, useSession } from '@/lib/session';
import { ChatPane } from '@/components/inbox/chat';
import { GroupChats } from '@/components/inbox/group-chat';
import { AnnouncementCard } from '@/components/inbox/announcement';
import { CommunityLogo } from '@/components/communities/bits';
import { Avatar } from '@/components/ui/avatar';
import { Btn, Chip } from '@/components/ui/bits';
import { useToast } from '@/components/ui/toast';
import { fmtAgo, fmtWhen } from '@/lib/format';
import { Req } from '@/components/ui/req';
import { Notice, PageHero, Rail } from '@/components/layout/page';

const ago = (iso: string) => fmtAgo(iso);

/** The community's shared inbox (Owner and Admins), and announcements. */
function Team({ slug }: { slug: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const { user, loading } = useSession();
  const [ctx, setCtx] = useState<CommunityPage | null>(null);
  const [tab, setTab] = useState<'chats' | 'announcements' | 'groups'>(params.get('tab') === 'announcements' ? 'announcements' : params.get('tab') === 'groups' ? 'groups' : 'chats');
  const [status, setStatus] = useState<'OPEN' | 'RESOLVED'>('OPEN');
  const [chats, setChats] = useState<Conversation[] | null>(null);
  const [chatId, setChatId] = useState<string | null>(params.get('chat'));
  const gate = useLoginGate(`/inbox/team/${slug}`);
  const [failed, setFailed] = useState<unknown>(null);
  const [chatsFailed, setChatsFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { if (user) { setFailed(null); getCommunity(slug).then(setCtx).catch(setFailed); } }, [user, slug, attempt]);
  const cid = ctx?.community.id;
  const load = useCallback(async () => {
    if (!cid) return false;
    const next = await teamChats(cid, status);
    let changed = false;
    setChats((cur) => { changed = JSON.stringify(cur?.map((c) => [c.id, c.lastMessageAt, c.unread])) !== JSON.stringify(next.map((c) => [c.id, c.lastMessageAt, c.unread])); return next; });
    return changed;
  }, [cid, status]);
  useEffect(() => { setChats(null); setChatsFailed(null); void load().catch(setChatsFailed); }, [load, attempt]);
  usePoll(load, 10_000, Boolean(cid) && tab === 'chats');

  if (!user) return gate ?? <div className="mx-auto max-w-[1100px] px-4 pt-10"><div className="shimmer h-[520px] rounded-none" /></div>;
  if (failed && !ctx) return <ErrorState error={failed} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!ctx) return <div className="mx-auto max-w-[1100px] px-4 pt-10"><div className="shimmer h-[520px] rounded-none" /></div>;
  if (!canManage(ctx.viewerRole)) return <Notice eyebrow="Community inbox" title="Owners and admins only." body="The community inbox is for its leaders." actions={<Btn kind="secondary" href={`/communities/${slug}`}>Back to the community</Btn>} />;
  const c = ctx.community;
  return (
    <>
    <PageHero compact id="team-h" eyebrow="Inbox · Community" title={<span className="flex items-center gap-4"><CommunityLogo c={c} size={56} /><span>{c.name}</span></span>} lead="Private messages, group rooms and announcements for your community."
      actions={<Btn kind="secondary" href={`/communities/${slug}/manage`}>Manage community</Btn>} />
    <Rail group="inbox" />
    <div className="shell-w flex flex-col gap-5 pt-8 pb-24">
      <nav aria-label="Inbox" className="no-bar flex gap-7 overflow-x-auto border-b border-line">
        {([['chats', 'Private messages', MessageCircle], ['groups', 'Group chats', Users], ['announcements', 'Announcements', Megaphone]] as const).map(([v, label, Icon]) => (
          <button key={v} type="button" onClick={() => setTab(v)} aria-pressed={tab === v} className={`relative flex items-center gap-1.5 pb-3 text-[15px] font-semibold ${tab === v ? 'text-ink' : 'text-muted hover:text-ink'}`}>
            <Icon size={16} />{label}{tab === v ? <m.span layoutId="team-tab" className="absolute inset-x-0 -bottom-px h-[2.5px] rounded-full bg-ink" transition={spring.snap} /> : null}
          </button>
        ))}
      </nav>

      {tab === 'chats' ? (
        <div className="grid min-h-[560px] overflow-hidden rounded-none border-2 border-line bg-surface lg:grid-cols-[340px_minmax(0,1fr)]">
          <div className={`flex flex-col border-line lg:border-r ${chatId ? 'hidden lg:flex' : ''}`}>
            <div className="flex gap-2 border-b border-line p-3">{(['OPEN', 'RESOLVED'] as const).map((s) => <Chip key={s} on={status === s} onClick={() => setStatus(s)}>{s === 'OPEN' ? 'Open' : 'Resolved'}</Chip>)}</div>
            <ul className="flex flex-col divide-y divide-line overflow-y-auto">
              {chatsFailed && chats === null ? <li className="p-3"><ErrorState compact error={chatsFailed} onRetry={() => setAttempt((n) => n + 1)} /></li> : chats === null ? [0, 1, 2].map((i) => <li key={i} className="p-4"><div className="shimmer h-12 rounded-xl" /></li>)
                : chats.length ? chats.map((t) => (
                  <li key={t.id}><button type="button" onClick={() => setChatId(t.id)} className={`flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-mist ${chatId === t.id ? 'bg-mist' : ''}`}>
                    <Avatar name={t.student?.name ?? 'Student'} src={t.student?.avatar} size={42} ring={false} />
                    <span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><b className={`truncate text-[15px] ${t.unread ? 'font-extrabold' : ''}`}>{t.student?.name}</b><small className="shrink-0 text-[12px] text-muted">{ago(t.lastMessageAt)}</small></span>
                      <span className="flex items-center gap-2"><span className={`truncate text-[13.5px] ${t.unread ? 'font-semibold' : 'text-muted'}`}>{t.lastMessage}</span>{t.unread ? <span className="ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-none bg-coral px-1 text-[11px] font-bold text-[#190A38]">{t.unread}</span> : null}</span>
                      <span className="flex flex-wrap items-center gap-1.5 text-[11.5px]">{t.repliedBy ? <span className="text-muted">Replied by <b className="font-semibold text-ink">{t.repliedBy}</b></span> : <span className="font-semibold text-coral-text">Not replied yet</span>}{t.viewing.length ? <span className="inline-flex items-center gap-1 rounded-none bg-[color-mix(in_srgb,var(--gold)_25%,var(--surface))] px-1.5 font-semibold"><span className="size-1.5 animate-pulse rounded-full bg-[var(--stamp-gold)]" />{t.viewing[0]} is viewing</span> : null}</span></span>
                  </button></li>
                )) : <li className="p-8 text-center text-muted">{status === 'OPEN' ? 'No open messages. Students reach you with “Contact the host”.' : 'Nothing resolved yet.'}</li>}
            </ul>
          </div>
          <section className={`min-h-[560px] flex-col ${chatId ? 'flex' : 'hidden lg:flex'}`} aria-label="Conversation">
            {chatId ? <ChatPane key={chatId} chatId={chatId} onBack={() => setChatId(null)} onChanged={() => void load()} />
              : <div className="grid flex-1 place-items-center p-8 text-center text-muted"><span className="flex flex-col items-center gap-2"><MessageCircle size={30} />Pick a conversation. Every admin sees the same inbox, and replies show who answered.</span></div>}
          </section>
        </div>
      ) : tab === 'groups' ? <div className="h-[min(72dvh,780px)] min-h-[480px]"><GroupChats communityId={c.id} communitySlug={slug} /></div> : <Announcements ctx={ctx} />}
    </div>
    </>
  );
}

/** Compose an announcement: audience, text, optional image or event card, preview, send. */
function Announcements({ ctx }: { ctx: CommunityPage }) {
  const toast = useToast();
  const c = ctx.community;
  const [events, setEvents] = useState<Event[]>([]);
  const [sent, setSent] = useState<Announcement[] | null>(null);
  const [aud, setAud] = useState<'ALL' | 'REGISTERED' | 'ATTENDED'>('ALL');
  const [audEvent, setAudEvent] = useState('');
  const [text, setText] = useState('');
  const [image, setImage] = useState('');
  const [imagePath, setImagePath] = useState('');
  const [attach, setAttach] = useState('');
  const [reach, setReach] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [delivered, setDelivered] = useState<number | null>(null);
  const [sendAt, setSendAt] = useState('');
  const [scheduled, setScheduled] = useState<ScheduledAnnouncement[]>([]);
  const draftKey = `kintriva:announcement-draft:${c.id}`;
  type SavedMessage = { id: string; name: string; text: string };
  const messageKey = `kintriva:announcement-templates:${c.id}`;
  const [templates, setTemplates] = useState<SavedMessage[]>([]);
  useEffect(() => {
    try { const saved = window.localStorage.getItem(draftKey); if (saved) setText(saved); }
    catch { /* Draft persistence is optional. */ }
  }, [draftKey]);
  useEffect(() => {
    try { if (text) window.localStorage.setItem(draftKey, text); else window.localStorage.removeItem(draftKey); }
    catch { /* Draft persistence is optional. */ }
  }, [draftKey, text]);
  useEffect(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem(messageKey) ?? '[]') as SavedMessage[];
      if (Array.isArray(stored)) setTemplates(stored.filter((t) => t?.id && t?.name && t?.text));
    } catch { /* Optional local templates can be rebuilt from the composer. */ }
  }, [messageKey]);
  function saveTemplate() {
    const body = text.trim();
    if (body.length < 3) return;
    const name = body.length > 42 ? `${body.slice(0, 42).trim()}…` : body;
    const next = [{ id: crypto.randomUUID(), name, text: body }, ...templates].slice(0, 20);
    window.localStorage.setItem(messageKey, JSON.stringify(next));
    setTemplates(next);
    toast('Announcement saved as a local template');
  }
  // The preview is signed the way the real post will be: your name and your team title.
  const { user: me } = useSession();
  const [myTitle, setMyTitle] = useState('');
  useEffect(() => {
    if (!me) return;
    members(c.id, { q: me.fullName }).then((r) => { const p = r.people.find((x) => x.id === me.id); if (p) setMyTitle(p.title || ROLE_LABEL[p.role]); }).catch(() => undefined);
  }, [c.id, me]);
  useEffect(() => { hostedEvents().then((l) => setEvents(l.filter((e) => e.community.id === c.id && e.status !== 'DRAFT'))).catch(() => undefined); communityAnnouncements(c.id).then(setSent).catch(() => setSent([])); }, [c.id]);
  useEffect(() => { scheduledAnnouncements(c.id).then(setScheduled).catch(() => undefined); }, [c.id]);
  const audience: Audience | null = aud === 'ALL' ? { kind: 'ALL' } : audEvent ? { kind: aud, eventId: audEvent } : null;
  useEffect(() => { setReach(null); if (audience) audienceCount(c.id, audience).then(setReach).catch(() => setReach(null)); }, [c.id, aud, audEvent]); // eslint-disable-line react-hooks/exhaustive-deps
  const eventFor = (id: string) => events.find((e) => e.id === id);
  const preview = useMemo<Announcement>(() => {
    const e = eventFor(attach);
    return { sender: { name: me?.fullName ?? '', pronouns: '', avatar: '', title: myTitle, former: false }, id: 'preview', text: text || 'Your announcement', image, createdAt: new Date().toISOString(), deliveredCount: 0, audience: { kind: aud }, reactions: [], community: { id: c.id, name: c.name, slug: c.slug, logo: c.logo, verified: c.verified }, event: e ? { id: e.id, title: e.title, slug: e.slug, startDate: e.startDate, venue: e.venue, cover: e.cover, type: e.type } : null };
  }, [text, image, attach, aud, c, events]); // eslint-disable-line react-hooks/exhaustive-deps

  async function pick(f: File | null) {
    if (!f) return;
    try { const r = await uploadImages(null, f); setImagePath(r.coverImage); setImage(mediaUrl(r.coverImage)); } catch (e) { toast(e instanceof Error ? e.message : 'Upload failed'); }
  }
  async function send() {
    if (!audience) return;
    setBusy(true);
    try {
      const r = await postAnnouncement(c.id, { text: text.trim(), image: imagePath || undefined, eventId: attach || undefined, audience });
      setDelivered(r.deliveredCount); setText(''); setImage(''); setImagePath(''); setAttach('');
      setSent(await communityAnnouncements(c.id).catch(() => sent ?? []));
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to send'); } finally { setBusy(false); }
  }
  async function schedule() {
    if (!audience || !sendAt) return;
    setBusy(true);
    try {
      const job = await scheduleAnnouncement(c.id, { text: text.trim(), image: imagePath || undefined, eventId: attach || undefined, audience, scheduledAt: new Date(sendAt).toISOString() });
      setScheduled((items) => [...items, job].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)));
      setText(''); setImage(''); setImagePath(''); setAttach(''); setSendAt('');
      toast(`Scheduled for ${fmtWhen(job.scheduledAt)}`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to schedule'); }
    finally { setBusy(false); }
  }
  const pastEvents = events.filter((e) => phaseOf(e) === 'AFTER');
  const field = 'w-full rounded-2xl border-2 border-line bg-surface px-4 py-3 text-[15.5px] outline-none focus:border-green-text';
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
      <section className="flex flex-col gap-4 rounded-none border-2 border-line bg-surface p-5">
        <div className="flex items-start justify-between gap-3"><div><h2 className="text-[20px] font-extrabold">New announcement</h2><p className="mt-1 text-[13px] text-muted">Drafts stay on this device until you send them.</p></div>{text ? <button type="button" onClick={() => setText('')} className="text-[12.5px] font-semibold text-muted hover:text-ink">Clear draft</button> : null}</div>
        {templates.length ? <label className="flex items-center gap-2 rounded-2xl border-2 border-line px-3 py-2.5 text-[13.5px] font-semibold"><span className="shrink-0 text-muted">Template</span><select defaultValue="" aria-label="Saved announcement template" onChange={(e) => { const found = templates.find((t) => t.id === e.target.value); if (found) setText(found.text); e.target.value = ''; }} className="min-w-0 flex-1 bg-transparent outline-none"><option value="" disabled>Choose a saved message</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label> : null}
        <div className="flex flex-col gap-2"><span className="text-[14px] font-semibold">Send to<Req /></span>
          <div role="radiogroup" aria-label="Send to" className="grid gap-2 sm:grid-cols-3">
            {([['ALL', 'All members'], ['REGISTERED', 'Registered for…'], ['ATTENDED', 'Attended…']] as const).map(([v, t]) => (
              <button key={v} type="button" role="radio" aria-checked={aud === v} onClick={() => { setAud(v); setAudEvent(''); }} className={`rounded-2xl border-2 p-3 text-[14px] font-semibold ${aud === v ? 'border-green-text bg-tint' : 'border-line'}`}>{t}</button>
            ))}
          </div>
          {aud !== 'ALL' ? (
            <select aria-label="Event" value={audEvent} onChange={(e) => setAudEvent(e.target.value)} className={field}>
              <option value="">Choose an event</option>
              {(aud === 'ATTENDED' ? pastEvents : events).map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
            </select>
          ) : null}
          <small className="text-[13px] text-muted">{reach === null ? ' ' : `Reaches ${reach} ${reach === 1 ? 'person' : 'people'}. People who paused your community are left out.`}</small>
        </div>
        <label className="flex flex-col gap-1.5"><span className="text-[14px] font-semibold">Message<Req /></span><textarea className={`${field} min-h-[130px]`} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. The workshop moves to LT 3 tomorrow. Bring your laptop!" /></label>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-2xl border-2 border-line px-3.5 py-2 text-[14px] font-semibold hover:bg-mist"><ImagePlus size={16} className="text-green-text" />{image ? 'Change image' : 'Add an image'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void pick(e.target.files?.[0] ?? null)} /></label>
          {image ? <button type="button" onClick={() => { setImage(''); setImagePath(''); }} className="inline-flex items-center gap-1 text-[13.5px] font-semibold text-muted"><X size={14} />Remove image</button> : null}
          <label className="inline-flex items-center gap-2 rounded-2xl border-2 border-line px-3 py-1.5 text-[14px] font-semibold"><CalendarDays size={16} className="text-green-text" /><select aria-label="Attach an event" value={attach} onChange={(e) => setAttach(e.target.value)} className="bg-transparent outline-none"><option value="">Attach an event</option>{events.filter((e) => phaseOf(e) !== 'AFTER').map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label>
        </div>
        <div className="rounded-2xl bg-tint px-4 py-3 text-[13.5px]"><b>Review before sending</b><p className="mt-1 text-muted">{reach === null ? 'Choose an audience to calculate delivery.' : `${reach} recipient${reach === 1 ? '' : 's'} · ${aud === 'ALL' ? 'all active members' : aud === 'REGISTERED' ? 'registered attendees' : 'verified attendees'}.`}</p></div>
        <label className="flex flex-col gap-1.5"><span className="flex items-center gap-1.5 text-[14px] font-semibold"><Clock3 size={15} />Send later <span className="font-normal text-muted">(optional)</span></span><input type="datetime-local" value={sendAt} onChange={(e) => setSendAt(e.target.value)} min={new Date(Date.now() + 60_000).toISOString().slice(0, 16)} className={field} /></label>
        <div className="flex flex-wrap gap-2"><Btn size="lg" onClick={() => void (sendAt ? schedule() : send())} disabled={busy || text.trim().length < 3 || !audience}><Send size={17} />{busy ? 'Saving…' : sendAt ? `Schedule for ${reach ?? ''}` : `Send to ${reach === null ? 'audience' : reach}`}</Btn><Btn kind="secondary" size="lg" onClick={saveTemplate} disabled={text.trim().length < 3}>Save message template</Btn></div>
        {delivered !== null ? <m.p initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring.bouncy} className="rounded-2xl bg-tint px-4 py-3 font-semibold text-green-text">Delivered to {delivered} {delivered === 1 ? 'member' : 'members'}</m.p> : null}
        <p className="text-[12.5px] text-muted">Limit: one announcement every 10 minutes, 10 a day.</p>
      </section>
      <aside className="flex flex-col gap-4">
        <p className="text-[13px] font-bold tracking-[.08em] text-muted font-mono uppercase">Preview</p>
        <AnnouncementCard a={preview} preview />
        <h2 className="mt-2 text-[18px] font-extrabold">Sent</h2>
        {sent === null ? <div className="shimmer h-28 rounded-2xl" /> : sent.length ? sent.slice(0, 10).map((a) => (
          <div key={a.id} className="rounded-2xl border-2 border-line bg-surface p-3 text-[14px]"><p className="line-clamp-2">{a.text}</p><small className="text-muted">{fmtWhen(a.createdAt)} · delivered to {a.deliveredCount} · {a.reactions.reduce((n, r) => n + r.count, 0)} reactions</small></div>
        )) : <p className="text-[14px] text-muted">Nothing sent yet.</p>}
        {scheduled.length ? <section className="flex flex-col gap-2"><h2 className="mt-2 text-[18px] font-extrabold">Scheduled</h2>{scheduled.map((job) => <div key={job._id} className="rounded-2xl border-2 border-line bg-surface p-3 text-[14px]"><div className="flex items-start gap-2"><div className="min-w-0 flex-1"><b className="block text-[13px] text-muted">{fmtWhen(job.scheduledAt)}</b><p className="mt-1 line-clamp-2">{job.payload.text}</p>{job.lastError ? <small className="mt-1 block text-coral-text">{job.lastError}</small> : null}</div><button type="button" aria-label="Cancel scheduled announcement" onClick={() => void cancelScheduledAnnouncement(c.id, job._id).then(() => setScheduled((items) => items.filter((x) => x._id !== job._id))).catch((e: Error) => toast(e.message))} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-mist hover:text-coral-text"><Trash2 size={15} /></button></div></div>)}</section> : null}
      </aside>
    </div>
  );
}

export function TeamInbox({ slug }: { slug: string }) {
  return <Suspense fallback={null}><Team slug={slug} /></Suspense>;
}
