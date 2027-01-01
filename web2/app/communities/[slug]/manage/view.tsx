'use client';
import { usePageHint } from '@/lib/page-hint';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { HandleField, type HandleState } from '@/components/communities/handle-field';
import { Notice, PageHero, Rail } from '@/components/layout/page';
import { isNotFound } from '@/lib/api/client';
import { NotFoundPanel } from '@/components/ui/not-found-panel';
import { ErrorState } from '@/components/ui/error-state';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as m from 'motion/react-m';
import { AnimatePresence } from 'motion/react';
import { ArrowLeft, CalendarPlus, Check, Megaphone, MessageCircle, CircleCheck, Crown, Download, ImagePlus, ListTodo, Search, Star, UserMinus, UserPlus, X } from 'lucide-react';
import type { Event } from '@/lib/api/types';
import {
  analytics, answerRequest, canChangeRoles, createInviteLink, inviteMembersByEmail, setTitle, TEAM_TITLES, canManage, getCommunity, members, ratings, removeMember, ROLE_LABEL, setRole, transferOwnership, updateCommunity,
  ACCENTS, type Accent, type CommunityPage, type CommunityRole, type MemberAnalytics, type Person,
} from '@/lib/api/communities';
import { hostedEvents } from '@/lib/api/events';
import { cloneEvent } from '@/lib/api/host';
import { uploadImages } from '@/lib/api/review';
import { isCommunityEventCounted, phaseOf } from '@/lib/events';
import { page, rise, spring } from '@/lib/motion';
import { useLoginGate, useSession } from '@/lib/session';
import { CommunityLogo, VerifiedTick } from '@/components/communities/bits';
import { EventTicket } from '@/components/events/views';
import { Avatar } from '@/components/ui/avatar';
import { Btn, Chip, CountUp, SkeletonCard } from '@/components/ui/bits';
import { Sheet } from '@/components/ui/sheet';
import { SwipeRow } from '@/components/ui/swipe-row';
import { ChatIcon } from '@/components/brand/chat-icon';
import { useToast } from '@/components/ui/toast';
import { fmtDate } from '@/lib/format';
import { LogoCropper } from '@/components/ui/logo-cropper';
import { Opt, Req } from '@/components/ui/req';
import { CoverArt } from '@/components/communities/cover-art';
import { SOCIAL_SITES, SocialIcon } from '@/components/brand/social-icon';

type Tab = 'overview' | 'members' | 'events' | 'settings';

/** Community management for Owners and Admins: a calm dashboard, not a heavy admin panel. */
export function ManageView({ slug }: { slug: string }) {
  const router = useRouter();
  const { user, loading } = useSession();
  const [ctx, setCtx] = useState<CommunityPage | null>(null);
  const [events, setEvents] = useState<Event[] | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  usePageHint(`${tab} tab`);
  // ?tab=members|events|settings opens that tab (links from the setup checklist).
  useEffect(() => { const t = new URLSearchParams(window.location.search).get('tab'); if (t === 'members' || t === 'events' || t === 'settings') setTab(t); }, []);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => { setError(null); return getCommunity(slug).then(setCtx).catch(setError); }, [slug]);

  const gate = useLoginGate(`/communities/${slug}/manage`);
  useEffect(() => { if (user) void load(); }, [user, load]);
  const [eventsFailed, setEventsFailed] = useState<unknown>(null);
  const loadEvents = useCallback(() => { if (ctx && canManage(ctx.viewerRole)) { setEventsFailed(null); hostedEvents().then((l) => setEvents(l.filter((e) => e.community.id === ctx.community.id))).catch(setEventsFailed); } }, [ctx]);
  useEffect(loadEvents, [loadEvents]);

  if (!user) return gate;
  if (error && !ctx) return isNotFound(error) ? <NotFoundPanel title="No community at this address" body="It may have been renamed or closed, or the link is mistyped." href="/communities" label="Browse communities" /> : <ErrorState error={error} onRetry={() => void load()} />;
  if (!ctx) return <div className="mx-auto max-w-[1100px] px-4 pt-10"><SkeletonCard /></div>;
  if (!canManage(ctx.viewerRole)) return <Notice eyebrow="Organize · Community" title="Owners and admins only." body="You can see this community’s page, but managing it is for its leaders." actions={<Btn href={`/communities/${slug}`}>Back to the community</Btn>} />;

  const c = ctx.community;
  const owner = ctx.viewerRole === 'FOUNDER';
  const pending = ctx.joinRequests.filter((r) => r.status === 'PENDING');
  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: 'overview', label: 'Overview' }, { value: 'members', label: 'Members', count: pending.length || undefined }, { value: 'events', label: 'Events' }, ...(owner ? [{ value: 'settings' as const, label: 'Settings' }] : []),
  ];

  return (
    <>
    <PageHero compact id="manage-h"
      eyebrow={<Link href={`/communities/${slug}`} className="inline-flex items-center gap-1.5 hover:underline"><ArrowLeft size={15} />Community page</Link>}
      title={<span className="flex items-center gap-4"><CommunityLogo c={c} size={60} /><span className="min-w-0 break-words [overflow-wrap:anywhere]">{c.name}</span>{c.verified ? <VerifiedTick size={24} /> : null}</span>}
      actions={<>
        {c.review === 'pending' || c.review === 'declined'
          ? <Btn disabled title="You can create events once a reviewer approves this community"><CalendarPlus size={16} />Create event</Btn>
          : <Btn href={`/events/new?community=${slug}`}><CalendarPlus size={16} />Create event</Btn>}
        <Btn kind="secondary" href={`/inbox/team/${slug}`}><MessageCircle size={16} />Inbox</Btn>
        <Btn kind="secondary" href={`/inbox/team/${slug}?tab=announcements`}><Megaphone size={16} />Announce</Btn>
      </>} />
    <Rail group="organize" active={`/communities/${slug}/manage`} />
    {c.review === 'pending' || c.review === 'declined' ? (
      <div role="status" className="shell-w pt-6">
        <div className="border-2 border-night bg-[color-mix(in_srgb,var(--gold)_30%,var(--surface))] p-4 text-ink">
          <p className="font-semibold">{c.review === 'pending' ? 'Waiting for review' : 'Not approved'}</p>
          <p className="mt-1 text-[16px] leading-[1.55]">{c.review === 'pending'
            ? 'A reviewer checks every new community once. You can set up your page now, and create events as soon as it’s approved.'
            : 'This community wasn’t approved, so it can’t host events.'}{' '}
            <Link href="/communities/request/status" className="font-semibold underline">See your request</Link></p>
        </div>
      </div>
    ) : null}
    <div className="light border-b-2 border-night bg-sand text-night">
      <nav aria-label="Manage" className="shell-w no-bar flex gap-6 overflow-x-auto">
        {tabs.map((t) => (
          <button key={t.value} type="button" onClick={() => setTab(t.value)} aria-pressed={tab === t.value} className={`relative shrink-0 py-3.5 font-mono text-[12.5px] whitespace-nowrap ${tab === t.value ? 'font-semibold text-night' : 'text-[#5B4F78] hover:text-night'}`}>
            {t.label}{t.count ? <m.span key={t.count} initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={spring.bouncy} className="ml-1.5 inline-grid h-5 min-w-5 place-items-center rounded-none bg-coral px-1.5 text-[11.5px] text-[#190A38]">{t.count}</m.span> : null}
            {tab === t.value ? <m.span layoutId="manage-tab" className="absolute inset-x-0 bottom-0 h-[3px] bg-night" transition={spring.snap} /> : null}
          </button>
        ))}
      </nav>
    </div>
    <div className="shell-w flex min-w-0 flex-col gap-6 pt-8 pb-16">
      <AnimatePresence mode="wait">
        <m.div className="min-w-0" key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={spring.soft}>
          {eventsFailed && events === null ? <ErrorState compact error={eventsFailed} onRetry={loadEvents} title="Your events didn’t load." /> : null}
          {tab === 'overview' ? <Overview ctx={ctx} events={events} pending={pending.length} go={setTab} />
            : tab === 'members' ? <MembersTab ctx={ctx} reload={load} />
            : tab === 'events' ? <EventsTab events={events} slug={slug} />
            : <SettingsTab ctx={ctx} reload={load} />}
        </m.div>
      </AnimatePresence>
    </div>
    </>
  );
}

/* ── Overview ─────────────────────────────────────────────────────── */
function Overview({ ctx, events, pending, go }: { ctx: CommunityPage; events: Event[] | null; pending: number; go: (t: Tab) => void }) {
  const c = ctx.community;
  const [a, setA] = useState<MemberAnalytics | null>(null);
  const [r, setR] = useState<{ averageRating: number; totalRatings: number } | null>(null);
  useEffect(() => { analytics(c.id).then(setA).catch(() => undefined); ratings(c.id).then(setR); }, [c.id]);
  const list = events ?? [];
  const next = list.filter((e) => ['BEFORE', 'LIVE'].includes(phaseOf(e)) && e.status !== 'DRAFT').sort((x, y) => (x.startDate ?? '').localeCompare(y.startDate ?? ''))[0];
  const toFinalize = list.filter((e) => phaseOf(e) === 'AFTER' && e.status !== 'COMPLETED');
  const drafts = list.filter((e) => e.status === 'DRAFT');
  const past = list.filter((e) => phaseOf(e) === 'AFTER').sort((x, y) => (y.startDate ?? '').localeCompare(x.startDate ?? '')).slice(0, 6).reverse();
  const todo: ({ text: string; act: () => void } | { text: string; href: string })[] = [
    ...(pending ? [{ text: `${pending} join request${pending === 1 ? '' : 's'} waiting`, act: () => go('members') }] : []),
    ...toFinalize.map((e) => ({ text: `Finalize attendance for ${e.title}`, href: `/events/${e.slug}/manage` })),
    ...(drafts.length ? [{ text: `${drafts.length} draft event${drafts.length === 1 ? '' : 's'} not published`, act: () => go('events') }] : []),
  ];
  // Setting up the page: each step a leader can tick off, with the ones left shown in the to-do list.
  const setup = [
    { done: Boolean(c.logo), text: 'Add a logo', act: () => go('settings') },
    { done: Boolean(c.cover), text: 'Add a cover image', act: () => go('settings') },
    { done: Boolean(c.description?.trim()), text: 'Write an About section', act: () => go('settings') },
    { done: c.chatLinks.length > 0 || Object.values(c.socials).some(Boolean), text: 'Add your group chat or socials', act: () => go('settings') },
    { done: c.rules.length > 0, text: 'Set community rules', act: () => go('settings') },
    { done: list.some((e) => e.status !== 'DRAFT'), text: 'Publish your first event', href: `/events/new?community=${c.slug}` },
  ];
  const setupDone = setup.filter((x) => x.done).length;
  todo.push(...setup.filter((x) => !x.done).map(({ text, act, href }) => (href ? { text, href } : { text, act: act! })));
  return (
    <m.div variants={page} initial="hidden" animate="show" className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
      <div className="flex min-w-0 flex-col gap-5">
        <m.section variants={rise} className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 [&>div]:min-w-0 [&>div]:p-3 sm:[&>div]:p-4 [&_b]:break-words [&_b]:tabular-nums [&_span]:break-words">
          {[
            ['Members', a?.totalMembers ?? c.memberCount],
            ['Engaged · 60 days', a?.engagedLast60Days ?? 0],
            ['Followers', a?.followerCount ?? 0],
          ].map(([k, v]) => (
            <div key={k as string} className="rounded-2xl border-2 border-line bg-surface p-4"><b className="font-display text-[21px]"><CountUp to={v as number} /></b><span className="block text-[14px] text-muted">{k}</span></div>
          ))}
          <div className="rounded-2xl border-2 border-line bg-surface p-4"><b className="font-display text-[21px]">{events === null ? '—' : <CountUp to={events.filter(isCommunityEventCounted).length} />}</b><span className="block text-[14px] text-muted">Events hosted</span></div>
        </m.section>
        {a ? (
          <m.section variants={rise} className="grid gap-4 rounded-none border-2 border-line bg-surface p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div><h2 className="mb-1 text-[16px] font-extrabold">Member health</h2><p className="text-[14px] text-muted">{a.totalMembers ? Math.round((a.engagedLast60Days / a.totalMembers) * 100) : 0}% engaged recently · {a.newLast30Days} new members · {a.dormantMembers} dormant</p><div className="mt-3 h-3 max-w-xl overflow-hidden rounded-full bg-mist"><m.span initial={{ width: 0 }} animate={{ width: `${a.totalMembers ? Math.round((a.engagedLast60Days / a.totalMembers) * 100) : 0}%` }} transition={spring.soft} className="block h-full rounded-full bg-green-text" /></div></div>
            <div className="flex items-center gap-2 rounded-2xl bg-mist px-4 py-3"><Star size={20} className="fill-gold text-gold" /><span><b className="block font-display text-[19px] leading-none">{r?.totalRatings ? r.averageRating.toFixed(1) : '—'}</b><small className="text-[12px] text-muted">{r?.totalRatings ? `${r.totalRatings} event ratings` : 'No event ratings'}</small></span></div>
          </m.section>
        ) : null}
        {a && a.totalMembers < 5 ? null : <m.section variants={rise} className="rounded-none border-2 border-line bg-surface p-5">
          <h2 className="mb-3 text-[16px] font-extrabold">New members by month</h2>
          {a ? <Bars data={a.joinsByMonth.map((j) => ({ label: new Date(`${j.month}-01T00:00`).toLocaleDateString('en-GB', { month: 'short' }), value: j.count }))} /> : <div className="shimmer h-36 rounded-xl" />}
        </m.section>}
        {past.length ? <m.section variants={rise} className="rounded-none border-2 border-line bg-surface p-5">
          <h2 className="mb-3 text-[16px] font-extrabold">Check-ins per event</h2>
          <Bars data={past.map((e) => ({ label: e.title.replace(/^\[(DEMO|TEST)\]\s*/i, '').slice(0, 14), value: Math.max(e.attendedCount, e.checkedInCount) }))} color="bg-gold" />
        </m.section> : null}
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        <m.section variants={rise} className="flex flex-col gap-3 rounded-none border-2 border-line bg-surface p-5">
          <h2 className="flex items-center gap-2 text-[16px] font-extrabold"><ListTodo size={18} />To do</h2>
          {setupDone < setup.length ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-[14px] text-muted">Page setup · {setupDone} of {setup.length} done</span>
              <div className="h-2.5 overflow-hidden rounded-full bg-mist"><m.span initial={{ width: 0 }} animate={{ width: `${Math.round((setupDone / setup.length) * 100)}%` }} transition={spring.soft} className="block h-full rounded-full bg-coral" /></div>
            </div>
          ) : null}
          {events === null ? <div className="shimmer h-16 rounded-xl" /> : todo.length ? (
            <ul className="flex flex-col gap-1">
              {todo.map((t) => (
                <li key={t.text}>
                  {'href' in t && t.href ? <a href={t.href} className="flex items-center gap-2.5 rounded-xl px-2 py-2 text-[15px] font-semibold hover:bg-mist"><span className="size-2 shrink-0 rounded-full bg-coral" />{t.text}</a>
                    : <button type="button" onClick={'act' in t ? t.act : undefined} className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left text-[15px] font-semibold hover:bg-mist"><span className="size-2 shrink-0 rounded-full bg-coral" />{t.text}</button>}
                </li>
              ))}
            </ul>
          ) : <p className="flex items-center gap-2 text-[15px] text-muted"><CircleCheck size={18} className="text-green-text" />All caught up.</p>}
        </m.section>
        <m.section variants={rise} className="flex flex-col gap-3">
          <h2 className="text-[16px] font-extrabold">Next event</h2>
          {events === null ? <div className="shimmer h-28 rounded-2xl" /> : next ? <EventTicket event={next} /> : <div className="rounded-2xl border-2 border-dashed border-line p-5 text-center text-[15px] text-muted">Nothing scheduled. <Link href={`/events/new?community=${c.slug}`} className="font-semibold text-green-text hover:underline">Create an event</Link></div>}
        </m.section>
      </div>
    </m.div>
  );
}

/** A small bar chart: bars grow with a spring, one after another. */
function Bars({ data, color = 'bg-green-text' }: { data: { label: string; value: number }[]; color?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex h-44 min-w-0 items-end gap-1 sm:gap-2" role="img" aria-label={data.map((d) => `${d.label}: ${d.value}`).join(', ')}>
      {data.map((d, i) => (
        <div key={`${d.label}-${i}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
          <span className="text-[11.5px] font-semibold text-muted tabular-nums">{d.value || ''}</span>
          <div className="flex min-h-0 w-full flex-1 items-end justify-center"><m.span className={`w-full max-w-10 origin-bottom rounded-t-lg ${color}`} style={{ height: `${Math.max(3, (d.value / max) * 100)}%` }} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ ...spring.soft, delay: i * 0.04 }} /></div>
          <span className="w-full truncate text-center text-[11px] text-muted">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

/* ── Members ──────────────────────────────────────────────────────── */
const ROLE_FILTER: { value: string; label: string; raw?: string }[] = [{ value: '', label: 'Everyone' }, { value: 'OWNER', label: 'Owner', raw: 'FOUNDER' }, { value: 'ADMIN', label: 'Admins' }, { value: 'HELPER', label: 'Volunteers', raw: 'VOLUNTEER' }, { value: 'MEMBER', label: 'Members', raw: 'MEMBER' }];

function MembersTab({ ctx, reload }: { ctx: CommunityPage; reload: () => Promise<unknown> }) {
  const toast = useToast();
  const c = ctx.community;
  const mayEdit = canChangeRoles(ctx.viewerRole);
  // Only the Owner gives titles; members never set their own.
  const owner = ctx.viewerRole === 'FOUNDER';
  const [q, setQ] = useState('');
  const [role, setRoleFilter] = useState('');
  const [list, setList] = useState<Person[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [removing, setRemoving] = useState<Person | null>(null);
  const [busy, setBusy] = useState('');
  const [inviting, setInviting] = useState(false);
  const pending = ctx.joinRequests.filter((r) => r.status === 'PENDING');
  const raw = ROLE_FILTER.find((r) => r.value === role)?.raw;

  const fetchPage = useCallback(() => members(c.id, { q, role: raw }).then((r) => { setList(role === 'ADMIN' ? r.people.filter((p) => p.role === 'ADMIN') : r.people); setCursor(r.nextCursor); setTotal(r.total); }).catch(() => setList([])), [c.id, q, raw, role]);
  useEffect(() => { const t = setTimeout(() => void fetchPage(), 250); return () => clearTimeout(t); }, [fetchPage]);

  async function answer(id: string, approve: boolean) {
    setBusy(id);
    try { await answerRequest(c.id, id, approve); toast(approve ? 'Approved' : 'Declined'); await reload(); await fetchPage(); } catch (e) { toast(e instanceof Error ? e.message : 'Unable to answer'); } finally { setBusy(''); }
  }
  const [customFor, setCustomFor] = useState<Person | null>(null);
  async function changeTitle(p: Person, value: string) {
    if (value === '__custom') { setCustomFor(p); return; }
    const title = value;
    setList((l) => l?.map((x) => (x.membershipId === p.membershipId ? { ...x, title } : x)) ?? l);
    try { await setTitle(c.id, p.membershipId, title); toast(title ? `${p.name} is now ${title}` : 'Title removed'); }
    catch (e) { setList((l) => l?.map((x) => (x.membershipId === p.membershipId ? { ...x, title: p.title } : x)) ?? l); toast(e instanceof Error ? e.message : 'Unable to set the title'); }
  }
  async function changeRole(p: Person, next: Exclude<CommunityRole, 'OWNER'>) {
    // Show the new role straight away; put the old one back if the server refuses.
    const swap = (role: CommunityRole) => setList((l) => l?.map((x) => (x.membershipId === p.membershipId ? { ...x, role } : x)) ?? l);
    swap(next);
    setBusy(p.membershipId);
    try { await setRole(c.id, p.membershipId, next); toast(`${p.name} is now ${next === 'ADMIN' ? 'an Admin' : `a ${ROLE_LABEL[next]}`}`); } catch (e) { swap(p.role); toast(e instanceof Error ? e.message : 'Unable to change the role'); } finally { setBusy(''); }
  }
  async function remove() {
    if (!removing) return;
    setBusy(removing.membershipId);
    try { await removeMember(removing.membershipId); toast(`${removing.name} was removed`); setRemoving(null); await reload(); await fetchPage(); } catch (e) { toast(e instanceof Error ? e.message : 'Unable to remove'); } finally { setBusy(''); }
  }
  /** Every member as a CSV (all pages), for the leaders' own records. */
  async function exportCsv() {
    const rows: Person[] = [];
    let next: string | null | undefined;
    do { const r = await members(c.id, { cursor: next ?? undefined }); rows.push(...r.people); next = r.nextCursor; } while (next);
    const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
    const csv = '﻿' + [['Name', 'Username', 'Role', 'School', 'Joined'], ...rows.map((p) => [p.name, p.username, ROLE_LABEL[p.role], p.school, p.joinedAt ? fmtDate(p.joinedAt, null, { weekday: false, year: true }) : ''])].map((r) => r.map(cell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: `${c.slug}-members.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="flex flex-col gap-6">
      {pending.length ? (
        <section className="flex flex-col gap-3 rounded-none border-2 border-line bg-surface p-5" aria-labelledby="req-h">
          <h2 id="req-h" className="text-[16px] font-extrabold">Join requests <span className="text-muted tabular-nums">{pending.length}</span></h2>
          <p className="text-[12.5px] text-muted sm:hidden">Swipe right to approve, left to decline.</p>
          <ul className="flex flex-col gap-2">
            <AnimatePresence initial={false}>
              {pending.map((r) => (
                <m.li key={r.id} layout exit={{ opacity: 0, x: 60 }}>
                  <SwipeRow onApprove={() => void answer(r.id, true)} onDecline={() => void answer(r.id, false)}>
                    <div className="flex items-center gap-3 rounded-none border-2 border-line bg-raised p-3">
                      <Avatar name={r.user?.fullName ?? 'Student'} src={r.user?.avatar} size={40} />
                      <span className="min-w-0 flex-1"><b className="block truncate">{r.user?.fullName ?? 'Student'}</b><small className="text-[12.5px] text-muted">Asked {fmtDate(r.requestedAt, null, { weekday: false })}</small></span>
                      <button type="button" disabled={busy === r.id} onClick={() => void answer(r.id, true)} aria-label="Approve" className="grid size-10 place-items-center rounded-full bg-green text-white"><Check size={18} strokeWidth={3} /></button>
                      <button type="button" disabled={busy === r.id} onClick={() => void answer(r.id, false)} aria-label="Decline" className="grid size-10 place-items-center rounded-full bg-mist text-muted"><X size={18} /></button>
                    </div>
                  </SwipeRow>
                </m.li>
              ))}
            </AnimatePresence>
          </ul>
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-11 flex-1 items-center gap-2 rounded-2xl border-2 border-line bg-surface px-3.5 focus-within:border-green-text sm:max-w-xs">
            <Search size={17} className="text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search members" aria-label="Search members" className="w-full bg-transparent text-[16px] outline-none placeholder:text-muted" />
          </label>
          <Btn kind="secondary" onClick={() => void exportCsv()}><Download size={16} />Export CSV</Btn>
          <Btn kind="secondary" onClick={() => setInviting(true)}><UserPlus size={16} />Invite members</Btn>
        </div>
        <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">{ROLE_FILTER.map((r) => <Chip key={r.value} on={role === r.value} onClick={() => setRoleFilter(r.value)}>{r.label}</Chip>)}</div>
        {list === null ? <SkeletonCard /> : (
          <ul className="flex flex-col divide-y divide-line rounded-none border-2 border-line bg-surface">
            {list.map((p) => (
              <m.li key={p.membershipId} layout className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Avatar name={p.name} src={p.avatar} size={40} />
                <span className="min-w-0 flex-1"><b className="flex items-center gap-1.5 truncate">{p.name}{p.role === 'OWNER' ? <Crown size={14} className="text-[var(--stamp-gold)]" /> : null}</b><small className="block truncate text-[12.5px] text-muted">{p.username ? `@${p.username} · ` : ''}{p.joinedAt ? `joined ${new Date(p.joinedAt).toLocaleDateString('en-NG', { month: 'short', year: 'numeric' })}` : ''}</small>
                  {p.role !== 'MEMBER' ? (owner ? (
                    <select aria-label={`Title for ${p.name}`} value={TEAM_TITLES.includes(p.title) || !p.title ? p.title : '__current'} onChange={(e) => void changeTitle(p, e.target.value)} className="mt-1 h-8 max-w-full rounded-lg border-2 border-line bg-surface px-2 text-[12.5px] font-semibold outline-none focus:border-green-text">
                      <option value="">No title</option>
                      {TEAM_TITLES.map((t) => <option key={t} value={t}>{t}</option>)}
                      {p.title && !TEAM_TITLES.includes(p.title) ? <option value="__current">{p.title}</option> : null}
                      <option value="__custom">Custom…</option>
                    </select>
                  ) : p.title ? <span className="mt-1 inline-block rounded-none bg-tint px-2 py-0.5 text-[11.5px] font-semibold text-green-text">{p.title}</span> : null) : null}
                </span>
                {mayEdit && p.role !== 'OWNER' ? (
                  <span className="flex items-center gap-1.5">
                    <select aria-label={`Role for ${p.name}`} value={p.role} disabled={busy === p.membershipId} onChange={(e) => void changeRole(p, e.target.value as Exclude<CommunityRole, 'OWNER'>)}
                      className="h-9 rounded-xl border-2 border-line bg-surface px-2.5 text-[14px] font-semibold outline-none focus:border-green-text">
                      <option value="ADMIN">Admin</option><option value="HELPER">Volunteer</option><option value="MEMBER">Member</option>
                    </select>
                    <button type="button" onClick={() => setRemoving(p)} aria-label={`Remove ${p.name}`} className="grid size-9 place-items-center rounded-xl text-muted hover:bg-mist hover:text-coral-text"><UserMinus size={17} /></button>
                  </span>
                ) : <span className={`rounded-none px-2.5 py-0.5 text-[12px] font-semibold ${p.role === 'MEMBER' ? 'bg-mist text-muted' : 'bg-tint text-green-text'}`}>{ROLE_LABEL[p.role]}</span>}
              </m.li>
            ))}
            {!list.length ? <li className="px-4 py-8 text-center text-muted">Nobody matches.</li> : null}
          </ul>
        )}
        {cursor && list ? <Btn kind="secondary" className="self-center" onClick={() => members(c.id, { q, role: raw, cursor }).then((r) => { setList((x) => [...(x ?? []), ...r.people]); setCursor(r.nextCursor); })}>Load more ({total - list.length} more)</Btn> : null}
        {!mayEdit ? <p className="text-[14px] text-muted">Changing roles and removing members is for the Owner and senior Admins.</p> : null}
      </section>

      <Sheet open={Boolean(removing)} onClose={() => setRemoving(null)} title="Remove member">
        <div className="flex flex-col gap-4 px-5 pb-6">
          <p className="text-[16px]">Remove <b>{removing?.name}</b> from {c.name}? Their stamps and certificates from your events stay on their profile.</p>
          <Btn wide size="lg" onClick={() => void remove()} disabled={Boolean(busy)} className="!bg-[var(--danger)] !shadow-none text-white hover:!bg-[var(--danger-hover)]">Remove member</Btn>
        </div>
      </Sheet>
      <InviteMembersSheet open={inviting} onClose={() => setInviting(false)} communityId={c.id} canCreateLink={owner} />
      <ConfirmSheet open={Boolean(customFor)} onClose={() => setCustomFor(null)} title={`Title for ${customFor?.name ?? ''}`}
        body="Shown next to their name when they reply to students." danger={false}
        field={{ label: 'Title', placeholder: 'For example: Head of Outreach', initial: customFor?.title ?? '', required: true, maxLength: 60 }}
        confirmLabel="Save title" cancelLabel="Cancel" onConfirm={async (t) => { const p = customFor; setCustomFor(null); if (p) await changeTitle(p, t); }} />
    </div>
  );
}

function InviteMembersSheet({ open, onClose, communityId, canCreateLink }: { open: boolean; onClose: () => void; communityId: string; canCreateLink: boolean }) {
  const toast = useToast();
  const [emails, setEmails] = useState('');
  const [busy, setBusy] = useState(false);
  const parsed = [...new Set(emails.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  async function send() {
    setBusy(true);
    try {
      const result = await inviteMembersByEmail(communityId, parsed);
      toast(`${result.sent} invite${result.sent === 1 ? '' : 's'} sent${result.failed.length ? ` · ${result.failed.length} failed` : ''}`);
      setEmails('');
      onClose();
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to send invitations'); }
    finally { setBusy(false); }
  }
  async function copyLink() {
    if (!canCreateLink) return;
    setBusy(true);
    try {
      const result = await createInviteLink(communityId);
      await navigator.clipboard.writeText(`${window.location.origin}${result.inviteLink}`);
      toast('Community invitation link copied');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to create a link'); }
    finally { setBusy(false); }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Invite members" width={480}>
      <div className="flex flex-col gap-4 px-5 pb-6">
        <p className="text-[15px] text-muted">Paste up to 50 email addresses. Existing members are skipped, and every invitation uses the community&apos;s branded join flow.</p>
        <textarea value={emails} onChange={(e) => setEmails(e.target.value)} maxLength={6000} placeholder={'student1@example.com\nstudent2@example.com'} aria-label="Email addresses" className="min-h-[150px] w-full rounded-2xl border-2 border-line bg-surface px-4 py-3 text-[16px] outline-none focus:border-green-text" />
        <p className="text-[12.5px] text-muted">{parsed.length}/50 unique addresses</p>
        <Btn wide size="lg" onClick={() => void send()} disabled={busy || !parsed.length || parsed.length > 50}>{busy ? 'Working…' : `Send ${parsed.length || ''} invitation${parsed.length === 1 ? '' : 's'}`}</Btn>
        {canCreateLink ? <><div className="flex items-center gap-3 text-[12px] font-semibold text-muted"><span className="h-px flex-1 bg-line" />OR<span className="h-px flex-1 bg-line" /></div><Btn wide kind="secondary" onClick={() => void copyLink()} disabled={busy}>Copy shareable join link</Btn></> : null}
      </div>
    </Sheet>
  );
}

/* ── Events ───────────────────────────────────────────────────────── */
function EventsTab({ events, slug }: { events: Event[] | null; slug: string }) {
  const router = useRouter();
  const toast = useToast();
  const [cloning, setCloning] = useState('');
  const [sub, setSub] = useState<'DRAFTS' | 'UPCOMING' | 'PAST'>('UPCOMING');
  const groups = useMemo(() => {
    const l = events ?? [];
    return {
      DRAFTS: l.filter((e) => e.status === 'DRAFT'),
      UPCOMING: l.filter((e) => e.status !== 'DRAFT' && ['BEFORE', 'LIVE'].includes(phaseOf(e))).sort((a, b) => (a.startDate ?? '').localeCompare(b.startDate ?? '')),
      PAST: l.filter((e) => e.status !== 'DRAFT' && ['AFTER', 'CANCELLED'].includes(phaseOf(e))).sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? '')),
    };
  }, [events]);
  if (events === null) return <SkeletonCard />;
  const list = groups[sub];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">{(['DRAFTS', 'UPCOMING', 'PAST'] as const).map((k) => <Chip key={k} on={sub === k} onClick={() => setSub(k)}>{k === 'DRAFTS' ? 'Drafts' : k === 'UPCOMING' ? 'Upcoming' : 'Past'} {groups[k].length}</Chip>)}</div>
        <Btn href={`/events/new?community=${slug}`}>New event</Btn>
      </div>
      {list.length ? list.map((e) => (
        <div key={e.id} className="flex flex-col gap-1.5">
          <EventTicket event={e} />
          <div className="flex flex-wrap gap-2 pl-1 text-[14px]">
            <span className={`rounded-none px-2 py-0.5 font-semibold ${e.status === 'DRAFT' ? 'bg-[color-mix(in_srgb,var(--gold)_30%,var(--surface))]' : phaseOf(e) === 'AFTER' && e.status !== 'COMPLETED' ? 'bg-[color-mix(in_srgb,var(--coral)_22%,var(--surface))]' : 'bg-mist text-muted'}`}>
              {e.status === 'DRAFT' ? 'Draft' : phaseOf(e) === 'LIVE' ? 'Live' : phaseOf(e) === 'CANCELLED' ? 'Cancelled' : phaseOf(e) === 'AFTER' ? (e.status === 'COMPLETED' ? 'Attendance finalized' : 'Attendance to finalize') : 'Published'}
            </span>
            <Link href={`/events/${e.slug}/edit`} className="font-semibold text-green-text hover:underline">Edit</Link>
            <Link href={`/events/${e.slug}/manage`} className="font-semibold text-green-text hover:underline">Open workspace</Link>
            <button type="button" disabled={Boolean(cloning)} onClick={() => { setCloning(e.id); cloneEvent(e.id).then((draft) => router.push(`/events/${draft.slug}/edit`)).catch((error: Error) => { toast(error.message); setCloning(''); }); }} className="font-semibold text-green-text hover:underline disabled:opacity-50">{cloning === e.id ? 'Creating draft…' : 'Run again'}</button>
          </div>
        </div>
      )) : <p className="py-10 text-center text-muted">Nothing here.</p>}
    </div>
  );
}

/* ── Settings (Owner) ─────────────────────────────────────────────── */
function SettingsTab({ ctx, reload }: { ctx: CommunityPage; reload: () => Promise<unknown> }) {
  const toast = useToast();
  const c = ctx.community;
  const [name, setName] = useState(c.name);
  const [handle, setHandle] = useState(c.slug);
  const [handleState, setHandleState] = useState<HandleState>('ok');
  const [summary, setSummary] = useState(c.summary);
  const [parentOrg, setParentOrg] = useState(c.parentOrganization);
  const [description, setDescription] = useState(c.description);
  const [rules, setRules] = useState(c.rules.join('\n'));
  const [open, setOpen] = useState(c.visibility === 'PUBLIC' && c.autoApprove);
  const [replyIdentity, setReplyIdentity] = useState(c.replyIdentity);
  const [chat, setChat] = useState(c.chatLinks[0]?.url ?? '');
  const [accent, setAccent] = useState<Accent>(c.accent);
  const [socials, setSocials] = useState(c.socials);
  const [logo, setLogo] = useState<File | null>(null);
  const [logoUrl, setLogoUrl] = useState(c.logo);
  const [coverUrl, setCoverUrl] = useState(c.cover);
  const [rawLogo, setRawLogo] = useState<File | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  // Show a picked file straight away; after saving, go back to the saved image.
  useEffect(() => { if (!logo) { setLogoUrl(c.logo); return; } const u = URL.createObjectURL(logo); setLogoUrl(u); return () => URL.revokeObjectURL(u); }, [logo, c.logo]);
  useEffect(() => { if (!cover) { setCoverUrl(c.cover); return; } const u = URL.createObjectURL(cover); setCoverUrl(u); return () => URL.revokeObjectURL(u); }, [cover, c.cover]);
  const [busy, setBusy] = useState(false);
  const [admins, setAdmins] = useState<Person[]>([]);
  const [handTo, setHandTo] = useState<Person | null>(null);
  const [confirmName, setConfirmName] = useState('');
  useEffect(() => { members(c.id, {}).then((r) => setAdmins(r.people.filter((p) => p.role === 'ADMIN'))).catch(() => undefined); }, [c.id]);

  const field = 'w-full rounded-2xl border-2 border-line bg-surface px-4 py-3 text-[16px] outline-none focus:border-green-text';
  async function save() {
    setBusy(true);
    try {
      const images = logo || cover ? await uploadImages(logo, cover) : null;
      const platform = /whatsapp/i.test(chat) ? 'WHATSAPP' : /discord/i.test(chat) ? 'DISCORD' : /t\.me|telegram/i.test(chat) ? 'TELEGRAM' : 'OTHER';
      const nextHandle = handle.replace(/-+$/, '');
      if (nextHandle !== c.slug && handleState === 'bad') throw new Error('Pick a free handle first');
      await updateCommunity(c.id, {
        ...(name.trim() !== c.name ? { name: name.trim() } : {}),
        ...(nextHandle !== c.slug ? { handle: nextHandle } : {}),
        shortDescription: summary.trim(), description: description.trim(), parentOrganization: parentOrg.trim(),
        rules: rules.split('\n').map((r) => r.trim()).filter(Boolean),
        visibility: c.visibility, autoApprove: open, accentColor: accent, replyIdentity, socialLinks: Object.fromEntries(Object.entries(socials).map(([k, v]) => [k, v.trim()])),
        ...(chat.trim() ? { chatLinks: [{ platform, url: chat.trim() }] } : {}),
        ...(images?.logo ? { logo: images.logo } : {}), ...(images?.coverImage ? { coverImage: images.coverImage } : {}),
      });
      toast('Community settings saved'); setLogo(null); setCover(null);
      // A new handle is a new address: move this page there (the old one keeps working for others).
      if (nextHandle !== c.slug) { window.location.replace(`/communities/${nextHandle}/manage?tab=settings`); return; }
      await reload();
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to save'); }
    finally { setBusy(false); }
  }
  async function handover() {
    if (!handTo) return;
    setBusy(true);
    try { await transferOwnership(c.id, handTo.membershipId); toast(`${handTo.name} is now the Owner`); setHandTo(null); await reload(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to hand over'); }
    finally { setBusy(false); }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
    <div className="flex min-w-0 max-w-2xl flex-col gap-6">
      <section className="flex flex-col gap-4 rounded-none border-2 border-line bg-surface p-5">
        <h2 className="text-[16px] font-extrabold">Profile</h2>
        {/* A live look at your community header, with the logo and cover you pick. */}
        <div className="overflow-hidden rounded-2xl border-2 border-line">
          {coverUrl ? <img src={coverUrl} alt="" className="h-24 w-full object-cover" /> : <div className="h-24 bg-mist" />}
          <div className="flex items-end gap-3 bg-surface px-4 pb-3">
            <span className="-mt-9 shrink-0 rounded-full bg-surface p-1">
              {logoUrl
                ? <img src={logoUrl} alt="" className="size-16 rounded-full border-2 border-line object-cover" />
                : <span className="grid size-16 place-items-center rounded-full border-2 border-line bg-mist text-green-text"><ImagePlus size={22} /></span>}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 pb-1"><b className="block truncate text-[16px]">{name || 'Community name'}</b>{c.verified ? <VerifiedTick size={18} /> : null}</span>
          </div>
        </div>
        <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Name<Req /></span><input className={field} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
        <div className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Handle</span>
          <HandleField value={handle} onChange={setHandle} exceptId={c.id} onState={setHandleState} />
          <small className="text-[14px] text-muted">You can change it once every 30 days. Old links keep working.</small></div>
        <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Short bio<Opt /></span><textarea className={`${field} min-h-[80px]`} maxLength={160} value={summary} onChange={(e) => setSummary(e.target.value)} /></label>
        <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Campus chapter of<Opt /></span><input className={field} maxLength={80} value={parentOrg} onChange={(e) => setParentOrg(e.target.value)} placeholder="Leave empty for a club of your own, e.g. Google Developer Groups" /><small className="text-[13px] text-muted">Fill this in if your community belongs to a bigger organization. The page then shows it as that organization's campus chapter.</small></label>
        <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">About<Opt /></span><textarea className={`${field} min-h-[120px]`} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          {([['Logo', setLogo, logo, logoUrl], ['Cover', setCover, cover, coverUrl]] as const).map(([label, set, f, url]) => (
            <label key={label} className="flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-line p-3 hover:bg-mist">
              {url ? <img src={url} alt="" className={`shrink-0 border-2 border-line object-cover ${label === 'Logo' ? 'size-11 rounded-full' : 'h-11 w-16'}`} /> : <ImagePlus size={20} className="text-green-text" />}
              <span className="min-w-0"><b className="block text-[15px]">{label}</b><small className="block truncate text-[12.5px] text-muted">{f ? f.name : url ? 'Tap to change' : 'Upload one'}</small></span>
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { (label === 'Logo' ? setRawLogo : set)(e.target.files?.[0] ?? null); e.target.value = ''; }} />
            </label>
          ))}
        </div>
        <LogoCropper file={rawLogo} onDone={(f) => { setLogo(f); setRawLogo(null); }} onCancel={() => setRawLogo(null)} />
        <div className="flex flex-col gap-2">
          <span className="text-[15px] font-semibold">Accent colour</span>
          <div role="radiogroup" aria-label="Accent colour" className="flex flex-wrap gap-2.5">
            {(Object.keys(ACCENTS) as Accent[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={accent === k} aria-label={k} onClick={() => setAccent(k)}
                className={`grid size-10 place-items-center rounded-full ring-offset-2 ring-offset-[var(--surface)] transition-transform active:scale-90 ${accent === k ? 'ring-2 ring-[var(--ink)]' : ''}`} style={{ background: ACCENTS[k] }}>
                {accent === k ? <m.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={spring.bouncy}><Check size={18} strokeWidth={3} className="text-white" /></m.span> : null}
              </button>
            ))}
          </div>
          <small className="text-[12.5px] text-muted">Used for your crest ring and page header.</small>
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-none border-2 border-line bg-surface p-5">
        <h2 className="text-[16px] font-extrabold">Links</h2>
        <label className="flex flex-col gap-1.5"><span className="flex items-center gap-1.5 text-[15px] font-semibold">Group chat link{chat ? <ChatIcon url={chat} size={16} /> : null}</span><input className={field} inputMode="url" value={chat} onChange={(e) => setChat(e.target.value)} placeholder="https://chat.whatsapp.com/…" /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          {SOCIAL_SITES.map(({ site, label, hint }) => (
            <label key={site} className="flex flex-col gap-1.5"><span className="flex items-center gap-2 text-[15px] font-semibold"><SocialIcon site={site} size={16} />{label}</span><input className={field} value={socials[site]} onChange={(e) => setSocials((cur) => ({ ...cur, [site]: e.target.value }))} placeholder={hint} /></label>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-none border-2 border-line bg-surface p-5">
        <h2 className="text-[16px] font-extrabold">Joining and rules</h2>
        <div className="flex flex-col gap-2"><span className="text-[15px] font-semibold">How replies appear</span>
          <div role="radiogroup" aria-label="How replies appear" className="grid gap-2 sm:grid-cols-2">
            {([['NAME_AND_TITLE', 'Name and title', 'e.g. Amina Yusuf · Publicity Secretary'], ['TITLE_ONLY', 'Title only', 'e.g. Publicity Secretary']] as const).map(([v, t, s]) => (
              <button key={v} type="button" role="radio" aria-checked={replyIdentity === v} onClick={() => setReplyIdentity(v)} className={`flex flex-col items-start gap-1 rounded-2xl border-2 p-3 text-left ${replyIdentity === v ? 'border-green-text bg-tint' : 'border-line'}`}><b>{t}</b><small className="text-[14px] text-muted">{s}</small></button>
            ))}
          </div>
          <small className="text-[12.5px] text-muted">For chats and announcements students see. Your team always sees who really replied.</small>
        </div>
        <div role="radiogroup" aria-label="Joining policy" className="grid gap-2 sm:grid-cols-2">
          {([[true, 'Open', 'Anyone can join instantly.'], [false, 'By approval', 'You approve each request.']] as const).map(([v, t, s]) => (
            <button key={t} type="button" role="radio" aria-checked={open === v} onClick={() => setOpen(v)} className={`flex flex-col items-start gap-1 rounded-2xl border-2 p-3 text-left ${open === v ? 'border-green-text bg-tint' : 'border-line'}`}><b>{t}</b><small className="text-[14px] text-muted">{s}</small></button>
          ))}
        </div>
        <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Community rules</span><small className="text-[12.5px] text-muted">One rule per line.</small><textarea className={`${field} min-h-[110px]`} value={rules} onChange={(e) => setRules(e.target.value)} placeholder={'Be kind and respectful.\nNo spam or self-promotion.'} /></label>
      </section>
      <Btn size="lg" onClick={() => void save()} disabled={busy} className="self-start">{busy ? 'Saving…' : 'Save changes'}</Btn>

      <section className="flex flex-col gap-3 rounded-none border-2 border-line bg-surface p-5">
        <h2 className="flex items-center gap-2 text-[16px] font-extrabold"><Crown size={18} className="text-[var(--stamp-gold)]" />Hand over leadership</h2>
        <p className="text-[15px] text-muted">At the end of your term, make another Admin the Owner. Members, events, history and everyone&apos;s stamps stay as they are; you stay on as an Admin.</p>
        {admins.length ? (
          <div className="flex flex-wrap gap-2">{admins.map((p) => <Btn key={p.membershipId} kind="secondary" size="sm" onClick={() => { setHandTo(p); setConfirmName(''); }}><Avatar name={p.name} src={p.avatar} size={22} ring={false} />{p.name}</Btn>)}</div>
        ) : <p className="text-[15px]">Make someone an Admin first (Members tab), then hand over to them.</p>}
      </section>

    </div>
      {/* A live look at the top of the community page, so leaders see what members will see. */}
      <aside aria-label="Preview" className="hidden flex-col gap-2 lg:sticky lg:top-[calc(var(--nav-h)+24px)] lg:flex">
        <span className="eyebrow">Preview</span>
        <div className="overflow-hidden border-2 border-night bg-surface shadow-[6px_6px_0_var(--maroon)]">
          <div className="relative aspect-[8/3] overflow-hidden" style={coverUrl ? undefined : { background: ACCENTS[accent] }}>{coverUrl ? <CoverArt src={coverUrl} local /> : null}</div>
          <div className="flex flex-col gap-1.5 px-4 pb-4">
            <span className="relative z-10 -mt-8 block size-16 overflow-hidden rounded-full border-4 bg-surface" style={{ borderColor: ACCENTS[accent] }}>{logoUrl ? <img src={logoUrl} alt="" className="size-full object-cover" /> : <span className="grid size-full place-items-center font-display text-[16px] font-extrabold">{name.trim().slice(0, 2).toUpperCase() || '?'}</span>}</span>
            <b className="font-display text-[16px] leading-tight font-extrabold break-words">{name.trim() || 'Community name'}</b>
            <span className="text-[14px] text-muted">{summary.trim() || 'Your short bio shows here.'}</span>
          </div>
        </div>
      </aside>
      <Sheet open={Boolean(handTo)} onClose={() => setHandTo(null)} title="Hand over leadership">
        <div className="flex flex-col gap-4 px-5 pb-6">
          <p className="text-[16px]">Make <b>{handTo?.name}</b> the Owner of {c.name}? Only they can hand it back.</p>
          <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Type the community name to confirm<Req /></span><input className={field} value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={c.name} /></label>
          <Btn wide size="lg" onClick={() => void handover()} disabled={busy || confirmName.trim() !== c.name} className="!bg-[var(--danger)] !shadow-none text-white hover:!bg-[var(--danger-hover)]">Hand over</Btn>
        </div>
      </Sheet>
    </div>
  );
}
