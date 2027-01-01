'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as m from 'motion/react-m';
import { AnimatePresence } from 'motion/react';
import { Bookmark, CalendarPlus, CloudOff, ExternalLink, Settings2, Ticket, Users } from 'lucide-react';
import type { Event } from '@/lib/api/types';
import { calendarFeedUrl, goingEvents, hostedEvents, myDuties, savedEvents, toggleSaved, type GoingRow, type MyDuty } from '@/lib/api/events';
import { cloneEvent } from '@/lib/api/host';
import { isOffline, saveGoing, savedGoing } from '@/lib/offline';
import { Pass } from '@/components/events/register-card';
import { Sheet } from '@/components/ui/sheet';
import { phaseOf } from '@/lib/events';
import { attendanceState } from '@/lib/attendance';
import { fmtWhen } from '@/lib/format';
import { spring } from '@/lib/motion';
import { useLoginGate, useSession } from '@/lib/session';
import { Band, PageHero, Rail, type Group } from '@/components/layout/page';
import { EventTicket } from '@/components/events/views';
import { Stamp } from '@/components/brand/stamp';
import { Btn, Chip } from '@/components/ui/bits';
import { ErrorState } from '@/components/ui/error-state';
import { useToast } from '@/components/ui/toast';

/** Page frame shared by Going, Saved and Hosting: a hero, its group's rail, then the list on paper. Signed-in only. */
function Frame({ next, group, eyebrow, title, lead, actions, children }: { next: string; group: Group; eyebrow: string; title: React.ReactNode; lead: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  const { user } = useSession();
  const gate = useLoginGate(next);
  return (
    <>
      <PageHero width="medium" eyebrow={eyebrow} title={title} lead={lead} actions={user ? actions : undefined} />
      <Rail width="medium" group={group} />
      <Band width="medium" tight inner="flex flex-col gap-6 pb-10">{user ? children : gate}</Band>
    </>
  );
}
const Loading = () => <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <div key={i} className="shimmer h-[120px] rounded-none" />)}</div>;
function Empty({ title, body, action }: { title: string; body: string; action: React.ReactNode }) {
  return <div className="flex flex-col items-center gap-3 rounded-none border-2 border-dashed border-line px-6 py-14 text-center"><Stamp state="empty" size={110} tilt={-6} /><b className="text-[16px]">{title}</b><p className="max-w-sm text-muted">{body}</p>{action}</div>;
}
const List = ({ items }: { items: { key: string; node: React.ReactNode }[] }) => (
  <div className="flex flex-col gap-3">
    <AnimatePresence initial={false}>{items.map((x, i) => (
      <m.div key={x.key} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -40 }} transition={{ ...spring.soft, delay: Math.min(i, 10) * 0.03 }}>{x.node}</m.div>
    ))}</AnimatePresence>
  </div>
);

/* ── Going ── */
const HOW: Record<string, [string, string]> = {
  CONFIRMED: ['Registered', 'bg-mist text-muted'], WAITLISTED: ['Waitlist', 'bg-mist text-muted'], PENDING_APPROVAL: ['Waiting for approval', 'bg-mist text-muted'],
  CHECKED_IN: ['Checked in', 'bg-tint text-green-text'], CHECKED_OUT: ['Checked out', 'bg-tint text-green-text'], COMPLETED: ['Checked out', 'bg-tint text-green-text'],
  PARTIAL_ATTENDANCE: ['Incomplete', 'bg-[color-mix(in_srgb,var(--gold)_35%,var(--surface))]'], NO_SHOW: ['Missed', 'bg-mist text-muted'],
};
/** How one of your registrations reads, from the shared attendance state (never from the status alone). */
function howItWent(r: { event: Event; status: string; attended: boolean }): [string, string] {
  const state = attendanceState(r.event, r.attended);
  if (state === 'ATTENDED') return ['Attended · stamp earned', 'bg-green text-white'];
  if (state === 'AWAITING_FINALIZE') return [r.event.finalizesAt ? `Waiting to be finalized · by ${fmtWhen(r.event.finalizesAt, r.event.timezone)}` : 'Waiting for the organizer to finalize', 'bg-[color-mix(in_srgb,var(--gold)_35%,var(--surface))]'];
  if (state === 'NOT_ATTENDED') return [r.status === 'NO_SHOW' ? 'Missed' : r.status === 'PARTIAL_ATTENDANCE' ? 'Incomplete · not counted' : 'Not counted', 'bg-mist text-muted'];
  if (state === 'EXTERNAL') return [`Registration on ${r.event.externalRegistration?.label ?? 'another site'}`, 'bg-mist text-muted'];
  if (state === 'CANCELLED') return ['Cancelled', 'bg-mist text-muted'];
  return HOW[r.status] ?? [r.status, 'bg-mist text-muted'];
}
export function GoingView() {
  const toast = useToast();
  const [rows, setRows] = useState<GoingRow[] | null>(null);
  // Set when the list shown is the copy saved on this device (no connection): when it was saved.
  const [offlineAt, setOfflineAt] = useState<string | null>(null);
  const [showing, setShowing] = useState<GoingRow | null>(null);
  const [when, setWhen] = useState<'UPCOMING' | 'PAST'>('UPCOMING');
  const { user } = useSession();
  const [failed, setFailed] = useState<unknown>(null);
  // Jobs on event teams (Volunteer or event helper), shown above the registrations.
  const [duties, setDuties] = useState<MyDuty[]>([]);
  const load = useCallback(() => {
    if (!user) return;
    setFailed(null);
    myDuties().then(setDuties).catch(() => undefined);
    // Show the copy kept on this device at once; the fresh list replaces it a moment later.
    setRows((cur) => cur ?? savedGoing(user.id).going);
    goingEvents()
      .then((r) => {
        setRows(r); setOfflineAt(null);
        // Kept on this device, so your list and passes open with no connection.
        saveGoing(user.id, r);
        // The QR maker loads only when needed: fetch it now, while online, so it's there offline too.
        if (r.some((x) => x.pass)) void import('qrcode');
      })
      .catch((e) => {
        const saved = isOffline(e) ? savedGoing(user.id) : null;
        if (saved?.going) { setRows(saved.going); setOfflineAt(saved.savedAt); } else setFailed(e);
      });
  }, [user]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const again = () => load(); window.addEventListener('online', again); return () => window.removeEventListener('online', again); }, [load]);
  const split = useMemo(() => {
    const l = rows ?? [];
    const up = l.filter((r) => ['BEFORE', 'LIVE'].includes(phaseOf(r.event))).sort((a, b) => (a.event.startDate ?? '').localeCompare(b.event.startDate ?? ''));
    const past = l.filter((r) => !['BEFORE', 'LIVE'].includes(phaseOf(r.event))).sort((a, b) => (b.event.startDate ?? '').localeCompare(a.event.startDate ?? ''));
    return { UPCOMING: up, PAST: past };
  }, [rows]);
  const list = split[when];
  const [syncBusy, setSyncBusy] = useState(false);
  async function syncCalendar() {
    setSyncBusy(true);
    try {
      const url = await calendarFeedUrl();
      await navigator.clipboard.writeText(url);
      toast('Calendar subscription link copied. Paste it into Google, Apple or Outlook calendar.');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to create a calendar link'); }
    finally { setSyncBusy(false); }
  }
  return (
    <Frame next="/events/going" group="you" eyebrow="You · My events" title={<>Events you&apos;re <em>going to.</em></>}
      lead="Your registrations and passes. Show the pass at the door, get scanned in and out, and the stamp is yours."
      // Syncing only helps once there is something coming up.
      actions={split.UPCOMING.length ? <Btn kind="secondary" onClick={() => void syncCalendar()} disabled={syncBusy}><CalendarPlus size={16} />{syncBusy ? 'Creating link…' : 'Sync my calendar'}</Btn> : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">{(['UPCOMING', 'PAST'] as const).map((k) => <Chip key={k} on={when === k} onClick={() => setWhen(k)}>{k === 'UPCOMING' ? 'Upcoming' : 'Past'} {rows ? split[k].length : ''}</Chip>)}</div>
      </div>
      {offlineAt ? <p role="status" className="flex items-start gap-2.5 rounded-2xl bg-mist px-4 py-3 text-[15px]"><CloudOff size={17} className="mt-0.5 shrink-0 text-muted" /><span><b>You&apos;re offline.</b> This is your list as saved on this device {fmtWhen(offlineAt)}. Your passes still work at the door.</span></p> : null}
      {when === 'UPCOMING' && duties.length ? (
        <section aria-labelledby="duties-h" className="flex flex-col gap-2 border-2 border-night bg-tint p-4">
          <h2 id="duties-h" className="flex items-center gap-2 text-[16px] font-extrabold"><Users size={17} />Your duties</h2>
          <ul className="flex flex-col divide-y divide-line">
            {duties.map((d) => (
              <li key={d.event.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                <span className="min-w-0">
                  <Link href={`/events/${d.event.slug}`} className="font-semibold hover:underline">{d.event.title}</Link>
                  <span className="block text-[14px] text-muted">{fmtWhen(d.event.startDate, d.event.timezone)}{d.reportAt ? ` · arrive by ${fmtWhen(d.reportAt, d.event.timezone)}` : ''}{d.note ? ` · “${d.note}”` : ''}</span>
                </span>
                <span className={`shrink-0 px-2.5 py-0.5 text-[12.5px] font-semibold ${d.duty === 'Door' ? 'bg-[var(--deep)] text-white' : d.duty ? 'bg-surface text-green-text' : 'bg-surface text-muted'}`}>{d.duty || (d.volunteer ? 'Volunteer' : 'Event helper')}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {failed && rows === null ? <ErrorState compact error={failed} onRetry={load} /> : rows === null ? <Loading /> : list.length ? (
        <List items={list.map((r) => ({ key: r.event.id, node: (
          <div className="flex flex-col gap-1.5">
            <EventTicket event={r.event} attended={attendanceState(r.event, r.attended) === 'ATTENDED'} />
            <span className="flex flex-wrap items-center gap-2">
              <span className={`ml-1 w-fit rounded-none px-2.5 py-0.5 text-[12px] font-semibold ${howItWent(r)[1]}`}>{howItWent(r)[0]}</span>
              {/* Events run on another site have their ticket there, so no Kintriva pass. */}
              {r.event.externalRegistration && when === 'UPCOMING' ? <a href={r.event.externalRegistration.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-none border-2 border-line bg-surface px-3 py-1 text-[14px] font-semibold hover:bg-mist"><ExternalLink size={14} />Ticket on {r.event.externalRegistration.label}</a>
                : r.pass && when === 'UPCOMING' && !r.event.external ? <button type="button" onClick={() => setShowing(r)} className="inline-flex items-center gap-1.5 rounded-none border-2 border-line bg-surface px-3 py-1 text-[14px] font-semibold hover:bg-mist"><Ticket size={14} />Show pass</button> : null}
            </span>
          </div>
        ) }))} />
      ) : when === 'UPCOMING'
        ? <Empty title="Nothing on your calendar" body="Register for an event and it shows up here, with your pass." action={<Btn href="/events">Find an event</Btn>} />
        : <Empty title="No past events yet" body="Events you went to land here, with the stamps you earned." action={<Btn href="/events">Find an event</Btn>} />}
      {/* The pass right here, so it opens even when the event's page can't load. */}
      <Sheet open={Boolean(showing)} onClose={() => setShowing(null)} title="Show this at the door" width={420}>
        {showing?.pass ? (
          <div className="px-5 pb-6">
            <Pass reg={{ id: '', status: showing.status as never, qrToken: showing.pass.qrToken, passCode: showing.pass.passCode, checkInAt: showing.checkInAt, checkOutAt: null }} title={showing.event.title} name={user?.fullName ?? ''} />
            <p className="mt-3 text-center text-[14px] text-muted">{fmtWhen(showing.event.startDate, showing.event.timezone)}{showing.event.venue ? ` · ${showing.event.venue}` : ''}</p>
          </div>
        ) : null}
      </Sheet>
    </Frame>
  );
}

/* ── Saved ── */
export function SavedView() {
  const toast = useToast();
  const { user } = useSession();
  const [list, setList] = useState<Event[] | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const load = useCallback(() => { setFailed(null); savedEvents().then((l) => setList(l.sort((a, b) => (a.startDate ?? '').localeCompare(b.startDate ?? '')))).catch(setFailed); }, []);
  useEffect(() => { if (user) load(); }, [user, load]);
  async function unsave(e: Event) {
    setList((l) => l?.filter((x) => x.id !== e.id) ?? l);
    try { await toggleSaved(e.id); toast('Removed from saved'); } catch { setList((l) => (l ? [...l, e] : l)); toast('Unable to remove'); }
  }
  return (
    <Frame next="/events/saved" group="you" eyebrow="You · My events" title={<>Saved for <em>later.</em></>} lead="Events you bookmarked. Register before they fill up." actions={<Btn kind="secondary" href="/events">Find more</Btn>}>
      {failed && list === null ? <ErrorState compact error={failed} onRetry={load} /> : list === null ? <Loading /> : list.length ? (
        <List items={list.map((e) => ({ key: e.id, node: (
          <div className="relative">
            <EventTicket event={e} />
            <button type="button" onClick={() => void unsave(e)} aria-label={`Remove ${e.title} from saved`} className="absolute top-3 right-3 grid size-9 place-items-center rounded-full bg-surface/90 shadow-card backdrop-blur hover:bg-mist"><Bookmark size={16} className="fill-green-text text-green-text" /></button>
          </div>
        ) }))} />
      ) : <Empty title="Nothing saved yet" body="Tap the bookmark on any event to keep it here for later." action={<Btn href="/events">Browse events</Btn>} />}
    </Frame>
  );
}

/* ── Hosting ── */
export function HostingView() {
  const router = useRouter();
  const toast = useToast();
  const { user } = useSession();
  const [list, setList] = useState<Event[] | null>(null);
  const [sub, setSub] = useState<'DRAFTS' | 'UPCOMING' | 'PAST'>('UPCOMING');
  const [reviewOnly, setReviewOnly] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);
  const load = useCallback(() => { setFailed(null); hostedEvents().then(setList).catch(setFailed); }, []);
  useEffect(() => { if (user) load(); }, [user, load]);
  const groups = useMemo(() => {
    const l = list ?? [];
    return {
      DRAFTS: l.filter((e) => e.status === 'DRAFT'),
      UPCOMING: l.filter((e) => e.status !== 'DRAFT' && ['BEFORE', 'LIVE'].includes(phaseOf(e))).sort((a, b) => (a.startDate ?? '').localeCompare(b.startDate ?? '')),
      PAST: l.filter((e) => e.status !== 'DRAFT' && !['BEFORE', 'LIVE'].includes(phaseOf(e))).sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? '')),
    };
  }, [list]);
  const reviewEvents = groups.PAST.filter((e) => phaseOf(e) === 'AFTER' && !e.finalized && e.status !== 'ARCHIVED');
  const shown = reviewOnly ? reviewEvents : groups[sub];
  const urgent = reviewEvents.length;
  const [cloning, setCloning] = useState('');
  async function runAgain(id: string) {
    setCloning(id);
    try { const draft = await cloneEvent(id); router.push(`/events/${draft.slug}/edit`); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to create a draft'); setCloning(''); }
  }
  return (
    <Frame next="/events/hosting" group="organize" eyebrow="Organize" title={<>Events you <em>run.</em></>}
      lead="Edit details, set registration questions, run the door and finalize attendance, across all your communities."
      actions={<Btn href="/events/new"><CalendarPlus size={16} />New event</Btn>}>
      {(urgent || groups.DRAFTS.length) ? <section className="grid gap-3 rounded-none border-2 border-line bg-tint p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"><div><b className="text-[16px]">{urgent ? `${urgent} event${urgent === 1 ? '' : 's'} need attendance review` : `${groups.DRAFTS.length} draft${groups.DRAFTS.length === 1 ? '' : 's'} ready to finish`}</b><p className="mt-1 text-[14px] text-muted">{urgent ? 'Finalize the records so stamps, certificates and wrap-up messages can continue automatically.' : 'Finish and publish before sharing the event.'}</p></div><Btn size="sm" onClick={() => { if (urgent) { setSub('PAST'); setReviewOnly(true); } else { setReviewOnly(false); setSub('DRAFTS'); } }}>{urgent ? 'Review events' : 'Open drafts'}</Btn></section> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">{(['DRAFTS', 'UPCOMING', 'PAST'] as const).map((k) => <Chip key={k} on={!reviewOnly && sub === k} onClick={() => { setReviewOnly(false); setSub(k); }}>{k === 'DRAFTS' ? 'Drafts' : k === 'UPCOMING' ? 'Upcoming' : 'Past'} {list ? groups[k].length : ''}</Chip>)}</div>
      </div>
      {reviewOnly ? <div className="flex flex-wrap items-center justify-between gap-2 border-l-4 border-gold bg-tint px-4 py-3"><p className="text-[15px] font-semibold">Showing {shown.length} event{shown.length === 1 ? '' : 's'} awaiting attendance review.</p><button type="button" onClick={() => setReviewOnly(false)} className="text-[14px] font-semibold text-green-text underline underline-offset-2">Show all past events</button></div> : null}
      {failed && list === null ? <ErrorState compact error={failed} onRetry={load} /> : list === null ? <Loading /> : shown.length ? (
        <List items={shown.map((e) => ({ key: e.id, node: (
          <div className="flex flex-col gap-1.5">
            <EventTicket event={e} href={`/events/${e.slug}/${e.status === 'DRAFT' ? 'edit' : 'manage'}`} actionLabel={e.status === 'DRAFT' ? 'Finish draft' : 'Manage event'} />
            <span className="flex flex-wrap gap-3 pl-1 text-[14px]">
              {e.status === 'DRAFT' ? <Link href={`/events/${e.slug}/edit`} className="font-semibold text-green-text hover:underline">Finish draft</Link> : <Link href={`/events/${e.slug}/manage`} className="inline-flex items-center gap-1 font-semibold text-green-text hover:underline"><Settings2 size={13} />Manage event</Link>}
              {e.status !== 'DRAFT' ? <Link href={`/events/${e.slug}`} className="font-semibold text-muted hover:text-ink hover:underline">View event page</Link> : null}
              {e.status !== 'DRAFT' ? <button type="button" onClick={() => void runAgain(e.id)} disabled={Boolean(cloning)} className="font-semibold text-muted hover:text-ink hover:underline disabled:opacity-50">{cloning === e.id ? 'Creating draft…' : 'Run again'}</button> : null}
            </span>
          </div>
        ) }))} />
      ) : reviewOnly ? <Empty title="No events need review" body="All ended events are finalized. Their stamps and certificates are up to date." action={<button type="button" onClick={() => setReviewOnly(false)} className="text-[15px] font-semibold text-green-text underline underline-offset-2">Show all past events</button>} /> : list.length === 0
        ? <Empty title="You're not hosting anything" body="Events you run with your communities show up here, drafts included." action={<Btn href="/events/new">Create an event</Btn>} />
        : <p className="py-10 text-center text-muted">Nothing here.</p>}
    </Frame>
  );
}
