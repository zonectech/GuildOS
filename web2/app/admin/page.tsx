'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import * as m from 'motion/react-m';
import { Ban, ClipboardList, RotateCcw, Search, ShieldCheck, Users } from 'lucide-react';
import { Notice, PageHero, Rail } from '@/components/layout/page';
import { ErrorState } from '@/components/ui/error-state';
import { Btn, CountUp } from '@/components/ui/bits';
import { Sheet } from '@/components/ui/sheet';
import { useToast } from '@/components/ui/toast';
import { useLoginGate, useSession } from '@/lib/session';
import { spring } from '@/lib/motion';
import { fmtDate } from '@/lib/format';
import { HELP } from '@/lib/help';
import {
  adminAudit, adminCommunities, adminUsers, blockUser, platformOverview, replySupport, restoreCommunity, setSupportStatus, supportInbox, suspendCommunity, unblockUser,
  type AdminCommunity, type AdminUser, type AuditEntry, type PlatformOverview, type SupportInbox,
} from '@/lib/api/admin';

type Tab = 'overview' | 'support' | 'communities' | 'users' | 'log';
const TABS: { value: Tab; label: string }[] = [{ value: 'overview', label: 'Overview' }, { value: 'support', label: 'Support' }, { value: 'communities', label: 'Communities' }, { value: 'users', label: 'Accounts' }, { value: 'log', label: 'Admin log' }];
const field = 'h-12 w-full border-2 border-line bg-surface pl-11 pr-4 text-[16px] outline-none focus:border-green-text';
const box = 'border-2 border-line bg-surface';

/** The admin console: how the platform is doing, and the few actions admins take. Each one is logged. */
export default function AdminPage() {
  const { user } = useSession();
  const gate = useLoginGate('/admin');
  const [tab, setTab] = useState<Tab>('overview');
  if (!user) return gate;
  if (user.role !== 'ADMIN') return <Notice eyebrow="Organize · Admin" title="Admins only." body="This page is for Kintriva's platform admins." actions={<Btn href="/events">Back to events</Btn>} />;
  return (
    <>
      <PageHero compact width="medium" id="admin-h" eyebrow="Organize · Admin" title={<>Platform <em>admin.</em></>}
        lead="How Kintriva is doing, plus the communities and accounts you look after. Every action here is recorded in the admin log."
        actions={<Btn kind="secondary" href="/review"><ShieldCheck size={16} />Community requests</Btn>} />
      <Rail width="medium" group="organize" />
      <div className="light sticky top-[var(--nav-h)] z-20 border-b-2 border-night bg-sand text-night">
        <nav aria-label="Admin" className="mx-auto flex w-[min(calc(100%-30px),1040px)] gap-6 overflow-x-auto md:w-[min(calc(100%-40px),1040px)]">
          {TABS.map((t) => (
            <button key={t.value} type="button" onClick={() => setTab(t.value)} aria-pressed={tab === t.value} className={`relative shrink-0 py-3.5 font-mono text-[12.5px] whitespace-nowrap ${tab === t.value ? 'font-semibold text-night' : 'text-[#5B4F78] hover:text-night'}`}>
              {t.label}{tab === t.value ? <m.span layoutId="admin-tab" className="absolute inset-x-0 bottom-0 h-[3px] bg-night" transition={spring.snap} /> : null}
            </button>
          ))}
        </nav>
      </div>
      <div className="mx-auto flex w-[min(calc(100%-30px),1040px)] flex-col gap-6 pt-8 pb-16 md:w-[min(calc(100%-40px),1040px)]">
        {tab === 'overview' ? <Overview /> : tab === 'support' ? <Support /> : tab === 'communities' ? <Communities /> : tab === 'users' ? <Accounts selfId={user.id} /> : <Log />}
      </div>
    </>
  );
}

/* ── Overview ── */
function Overview() {
  const [data, setData] = useState<PlatformOverview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => { setError(null); platformOverview().then(setData).catch(setError); }, []);
  useEffect(load, [load]);
  if (error) return <ErrorState compact error={error} onRetry={load} />;
  if (!data) return <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="shimmer h-24" />)}</div>;
  const t = data.totals;
  const tiles: [string, number, string][] = [
    ['Accounts', t.users, `${t.activeUsers7d} active this week`], ['Communities', t.communities, 'Verified and running'],
    ['Events', t.events, 'All time'], ['Check-ins', t.checkIns, `${t.certificates} certificates issued`],
  ];
  const charts: [string, number[], string][] = [['Check-ins', data.series.attendance, 'bg-coral'], ['Events', data.series.events, 'bg-gold'], ['New members', data.series.memberships, 'bg-green-text'], ['Certificates', data.series.certificates, 'bg-[#D9CFF2]']];
  return (
    <>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(([k, v, sub]) => <div key={k} className={`${box} min-w-0 p-4`}><b className="block font-display text-[22px] leading-none tabular-nums"><CountUp to={v} /></b><span className="mt-1.5 block text-[15px] font-semibold">{k}</span><small className="block text-[12.5px] text-muted">{sub}</small></div>)}
      </section>
      <section className="grid gap-4 sm:grid-cols-2">
        {charts.map(([title, values, color]) => {
          const max = Math.max(1, ...values);
          return (
            <div key={title} className={`${box} p-5`}>
              <h2 className="mb-4 flex items-baseline justify-between gap-2 text-[16px] font-extrabold">{title}<span className="text-[14px] font-semibold text-muted">last {data.labels.length} months</span></h2>
              <div className="flex h-28 items-end gap-2" role="img" aria-label={`${title}: ${data.labels.map((l, i) => `${l} ${values[i] ?? 0}`).join(', ')}`}>
                {data.labels.map((l, i) => (
                  <div key={l} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                    <span className="text-[11px] tabular-nums text-muted">{values[i] || ''}</span>
                    <m.span className={`block w-full ${color}`} initial={{ height: 0 }} animate={{ height: `${Math.max(3, ((values[i] ?? 0) / max) * 80)}px` }} transition={{ ...spring.soft, delay: i * 0.04 }} />
                    <span className="truncate text-[11px] text-muted">{l}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </section>
    </>
  );
}

/* ── Communities ── */
function Communities() {
  const toast = useToast();
  const [list, setList] = useState<AdminCommunity[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'all' | 'suspended'>('all');
  const [target, setTarget] = useState<AdminCommunity | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { setError(null); adminCommunities().then(setList).catch(setError); }, []);
  useEffect(load, [load]);
  const shown = useMemo(() => (list ?? []).filter((c) => (show === 'all' || c.suspended) && `${c.name} ${c.university} ${c.founderName}`.toLowerCase().includes(q.trim().toLowerCase())), [list, q, show]);
  async function act(c: AdminCommunity) {
    setBusy(true);
    try {
      if (c.suspended) { await restoreCommunity(c.id); toast(`${c.name} is restored`); }
      else { await suspendCommunity(c.id, reason.trim()); toast(`${c.name} is suspended`); }
      setTarget(null); setReason(''); load();
    } catch (e) { toast(e instanceof Error ? e.message : 'That didn’t work'); } finally { setBusy(false); }
  }
  if (error) return <ErrorState compact error={error} onRetry={load} />;
  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1"><Search size={18} className="absolute top-1/2 left-4 -translate-y-1/2 text-muted" /><input className={field} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, school or founder" aria-label="Search communities" /></label>
        <div role="radiogroup" aria-label="Show" className="flex gap-2">
          {(['all', 'suspended'] as const).map((v) => <button key={v} type="button" role="radio" aria-checked={show === v} onClick={() => setShow(v)} className={`h-12 border-2 px-4 font-mono text-[12.5px] font-semibold ${show === v ? 'border-night bg-night text-[#F8F7F0]' : 'border-line bg-surface hover:bg-mist'}`}>{v === 'all' ? `All ${list?.length ?? ''}` : `Suspended ${list?.filter((c) => c.suspended).length ?? ''}`}</button>)}
        </div>
      </div>
      {list === null ? <div className="shimmer h-40" /> : shown.length === 0 ? <p className="py-12 text-center text-muted">No communities match.</p> : (
        <ul className={`${box} divide-y-2 divide-line`}>
          {shown.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 p-4">
              <span className="min-w-0 flex-1">
                <Link href={`/communities/${c.slug}`} className="block truncate text-[16px] font-semibold hover:underline">{c.name}</Link>
                <small className="block truncate text-[14px] text-muted">{c.university || 'No school'} · {c.memberCount} members · {c.eventCount} events{c.founderName ? ` · founded by ${c.founderName}` : ''}</small>
                {c.suspended ? <small className="mt-1 block text-[12.5px] font-semibold text-[var(--danger)]">Suspended{c.archiveReason ? `: ${c.archiveReason}` : ''}</small> : null}
              </span>
              <Btn size="sm" kind="secondary" onClick={() => { setTarget(c); setReason(''); }}>{c.suspended ? <><RotateCcw size={15} />Restore</> : <><Ban size={15} />Suspend</>}</Btn>
            </li>
          ))}
        </ul>
      )}
      <Sheet open={Boolean(target)} onClose={() => setTarget(null)} title={target?.suspended ? 'Restore community' : 'Suspend community'}>
        <div className="flex flex-col gap-3 px-5 pb-6">
          {target?.suspended ? <p className="text-[16px]">Restore <b>{target?.name}</b>? Its page and events show again.</p> : <>
            <p className="text-[16px]">Suspend <b>{target?.name}</b>? Its page and events are hidden until you restore it. Members keep their stamps.</p>
            <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Reason, kept in the admin log</span><textarea className="min-h-[90px] w-full border-2 border-line bg-surface px-4 py-3 text-[16px] outline-none focus:border-green-text" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></label>
          </>}
          <Btn wide size="lg" disabled={busy || (!target?.suspended && reason.trim().length < 5)} onClick={() => target && void act(target)} className={target?.suspended ? '' : '!bg-[var(--danger)] !shadow-none text-white hover:!bg-[var(--danger-hover)]'}>{busy ? 'Working…' : target?.suspended ? 'Restore' : 'Suspend'}</Btn>
        </div>
      </Sheet>
    </>
  );
}

/* ── Accounts ── */
function Accounts({ selfId }: { selfId: string }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [data, setData] = useState<{ users: AdminUser[]; total: number } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [target, setTarget] = useState<AdminUser | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback((search: string) => { setError(null); adminUsers(search).then(setData).catch(setError); }, []);
  // Search as you type, but only once typing pauses, so each key doesn't cost a request.
  useEffect(() => { const t = setTimeout(() => load(q.trim().length >= 2 ? q.trim() : ''), 350); return () => clearTimeout(t); }, [q, load]);
  async function act(u: AdminUser) {
    setBusy(true);
    try {
      if (u.blocked) { await unblockUser(u.id); toast(`${u.fullName} can sign in again`); }
      else { await blockUser(u.id, reason.trim()); toast(`${u.fullName} is blocked`); }
      setTarget(null); setReason(''); load(q.trim().length >= 2 ? q.trim() : '');
    } catch (e) { toast(e instanceof Error ? e.message : 'That didn’t work'); } finally { setBusy(false); }
  }
  return (
    <>
      <label className="relative"><Search size={18} className="absolute top-1/2 left-4 -translate-y-1/2 text-muted" /><input className={field} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, email or username" aria-label="Search accounts" /></label>
      {error ? <ErrorState compact error={error} onRetry={() => load(q)} /> : data === null ? <div className="shimmer h-40" /> : (
        <>
          <p className="flex items-center gap-2 text-[14px] text-muted"><Users size={15} />{q.trim().length >= 2 ? `${data.total} match${data.total === 1 ? '' : 'es'}` : `${data.total} accounts · newest first`}</p>
          <ul className={`${box} divide-y-2 divide-line`}>
            {data.users.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-3 p-4">
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[16px]">{u.fullName}{u.username ? <span className="ml-1.5 font-normal text-muted">@{u.username}</span> : null}</b>
                  <small className="block truncate text-[14px] text-muted">{u.email} · joined {fmtDate(u.createdAt, null, { year: true })}{u.emailVerified ? '' : ' · email not verified'}</small>
                  <span className="mt-1.5 flex flex-wrap gap-1.5">
                    <span className="bg-mist px-2 py-0.5 text-[11.5px] font-semibold text-muted">{u.role.replace('_', ' ').toLowerCase()}</span>
                    {u.blocked ? <span className="bg-[color-mix(in_srgb,var(--danger)_20%,var(--surface))] px-2 py-0.5 text-[11.5px] font-semibold">Blocked{u.blockReason ? `: ${u.blockReason}` : ''}</span> : null}
                    {u.deleted ? <span className="bg-mist px-2 py-0.5 text-[11.5px] font-semibold text-muted">Deleted</span> : null}
                  </span>
                </span>
                {u.id !== selfId && !u.deleted ? <Btn size="sm" kind="secondary" onClick={() => { setTarget(u); setReason(''); }}>{u.blocked ? <><RotateCcw size={15} />Unblock</> : <><Ban size={15} />Block</>}</Btn> : null}
              </li>
            ))}
          </ul>
        </>
      )}
      <Sheet open={Boolean(target)} onClose={() => setTarget(null)} title={target?.blocked ? 'Unblock account' : 'Block account'}>
        <div className="flex flex-col gap-3 px-5 pb-6">
          {target?.blocked ? <p className="text-[16px]">Let <b>{target?.fullName}</b> sign in again?</p> : <>
            <p className="text-[16px]">Block <b>{target?.fullName}</b>? They&apos;re signed out and can&apos;t sign in until you unblock them. Their records stay.</p>
            <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Reason, kept with the account</span><textarea className="min-h-[90px] w-full border-2 border-line bg-surface px-4 py-3 text-[16px] outline-none focus:border-green-text" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></label>
          </>}
          <Btn wide size="lg" disabled={busy || (!target?.blocked && reason.trim().length < 5)} onClick={() => target && void act(target)} className={target?.blocked ? '' : '!bg-[var(--danger)] !shadow-none text-white hover:!bg-[var(--danger-hover)]'}>{busy ? 'Working…' : target?.blocked ? 'Unblock' : 'Block'}</Btn>
        </div>
      </Sheet>
    </>
  );
}

/* ── Admin log ── */
const ACTION: Record<string, string> = {
  SUPPORT_REPLIED: 'Replied to a support message', SUPPORT_DONE: 'Marked a support message done', SUPPORT_REOPENED: 'Reopened a support message',
  COMMUNITY_SUSPEND: 'Suspended a community', COMMUNITY_RESTORE: 'Restored a community', COMMUNITY_VERIFY: 'Approved a community', COMMUNITY_REJECT: 'Declined a community',
  COMMUNITY_REQUEST_INFO: 'Asked a community for more details', EVENT_TAKEDOWN: 'Took down an event', BROADCAST: 'Sent a broadcast',
  USER_BLOCK: 'Blocked an account', USER_UNBLOCK: 'Unblocked an account', USER_ROLE: 'Changed an account role', USER_DELETE: 'Deleted an account', USER_RESTORE: 'Restored an account',
};
function Log() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ entries: AuditEntry[]; pages: number; total: number } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => { setError(null); adminAudit(page).then(setData).catch(setError); }, [page]);
  useEffect(load, [load]);
  if (error) return <ErrorState compact error={error} onRetry={load} />;
  if (!data) return <div className="shimmer h-40" />;
  if (!data.entries.length) return <p className="py-12 text-center text-muted">No admin actions recorded yet.</p>;
  return (
    <>
      <p className="flex items-center gap-2 text-[14px] text-muted"><ClipboardList size={15} />{data.total} actions, newest first</p>
      <ol className={`${box} divide-y-2 divide-line`}>
        {data.entries.map((e) => (
          <li key={e.id} className="flex flex-col gap-0.5 p-4">
            <b className="text-[16px]">{ACTION[e.action] ?? e.action.replace(/_/g, ' ').toLowerCase()}</b>
            <small className="text-[14px] text-muted">{e.admin} · {fmtDate(e.createdAt, null, { year: true })} · {e.targetType.toLowerCase()} {e.targetId.slice(-6)}</small>
            {e.note ? <small className="text-[14px]">“{e.note}”</small> : null}
          </li>
        ))}
      </ol>
      {data.pages > 1 ? (
        <div className="flex items-center justify-between gap-3">
          <Btn kind="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Newer</Btn>
          <span className="text-[14px] text-muted">Page {page} of {data.pages}</span>
          <Btn kind="secondary" size="sm" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)}>Older</Btn>
        </div>
      ) : null}
    </>
  );
}

const QUESTION_OF = new Map(HELP.flatMap((g) => g.items.map((i) => [i.key, i.q] as const)));

/** Support inbox: help-center questions and site feedback in one list, answered by email or marked done. No boxes. */
function Support() {
  const toast = useToast();
  const [filter, setFilter] = useState<'open' | 'done' | 'all'>('open');
  const [data, setData] = useState<SupportInbox | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { setError(null); supportInbox(filter).then((d) => { setData(d); setCurrent((c) => (c && d.items.some((i) => i.id === c) ? c : d.items[0]?.id ?? null)); }).catch(setError); }, [filter]);
  useEffect(load, [load]);
  const item = data?.items.find((i) => i.id === current) ?? null;
  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try { await fn(); toast(done); setReply(''); load(); } catch (e) { toast(e instanceof Error ? e.message : 'Something went wrong'); } finally { setBusy(false); }
  }
  if (error) return <ErrorState compact error={error} onRetry={load} />;
  return (
    <>
      <div className="flex gap-5 border-b border-line">
        {(['open', 'done', 'all'] as const).map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={`-mb-px border-b-[3px] py-2.5 font-mono text-[13px] font-semibold ${filter === f ? 'border-green-text text-ink' : 'border-transparent text-muted'}`}>
            {f === 'open' ? 'Open' : f === 'done' ? 'Done' : 'All'}{f === 'open' && data?.open ? <span className="ml-1.5 bg-[var(--gold)] px-1.5 text-[11px] text-night">{data.open}</span> : null}
          </button>
        ))}
      </div>
      {!data ? <div className="shimmer h-40" /> : !data.items.length ? <p className="py-10 text-center text-muted">{filter === 'open' ? 'Nothing waiting. Questions from the help center and feedback show up here.' : 'Nothing here yet.'}</p> : (
        <div className="grid gap-6 md:grid-cols-[360px_minmax(0,1fr)] md:items-start md:gap-10">
          <div className="flex flex-col">
            {data.items.map((i) => (
              <button key={i.id} type="button" onClick={() => { setCurrent(i.id); setReply(''); }} aria-current={i.id === current}
                className={`border-b border-line px-1 py-3.5 text-left ${i.id === current ? 'bg-mist' : 'hover:bg-mist/60'}`}>
                <span className="flex justify-between gap-3 text-[14.5px] font-bold"><span className="min-w-0 truncate">{i.name || i.email || 'Someone signed out'}</span><small className="shrink-0 font-normal text-muted">{fmtDate(i.createdAt)}</small></span>
                <span className={`mt-1 inline-block font-mono text-[10.5px] font-bold tracking-[.05em] uppercase ${i.status === 'DONE' ? 'text-green-text' : i.kind === 'FEEDBACK' ? 'text-muted' : 'text-[var(--gold)]'}`}>{i.status === 'DONE' ? 'Done' : i.kind === 'QUESTION' ? 'Question' : 'Feedback'}{i.topic ? ` · ${i.topic}` : ''}</span>
                <p className="mt-1 line-clamp-2 text-[14px] text-muted">{i.message}</p>
              </button>
            ))}
          </div>
          {item ? (
            <div className="border-t-2 border-night pt-4 md:border-t-0 md:pt-0">
              <h2 className="text-[19px] font-extrabold">{item.topic || (item.kind === 'FEEDBACK' ? 'Feedback' : 'Question')}</h2>
              <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
                {item.name ? <span>{item.name}</span> : null}<span>{item.email || 'No email given'}</span>{item.page ? <span>From {item.page}</span> : null}<span>{fmtDate(item.createdAt, null, { year: true })}</span>
              </p>
              <p className="my-4 text-[15.5px] leading-relaxed whitespace-pre-wrap">{item.message}</p>
              {item.reply ? <p className="border-t border-line pt-3.5 text-[14px] text-muted"><b className="text-ink">You replied:</b> {item.reply}</p> : null}
              {item.status === 'DONE' ? <button type="button" disabled={busy} onClick={() => void act(() => setSupportStatus(item.id, 'OPEN'), 'Moved back to Open')} className="mt-3 text-[14px] font-semibold text-green-text underline underline-offset-4">Reopen</button> : (
                <>
                  {item.email ? <>
                    <label htmlFor="support-reply" className="mb-1.5 block text-[14px] font-semibold">Reply by email</label>
                    <textarea id="support-reply" value={reply} onChange={(e) => setReply(e.target.value)} maxLength={4000} placeholder={`Write your answer. It goes to ${item.email}.`}
                      className="min-h-[110px] w-full border-b-2 border-line bg-transparent px-0.5 py-2 text-[15px] outline-none focus:border-green-text" />
                  </> : <p className="text-[14px] text-muted">They didn’t leave an email, so you can’t reply. Mark it done when you’ve read it.</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-4">
                    {item.email ? <Btn disabled={busy || reply.trim().length < 2} onClick={() => void act(() => replySupport(item.id, reply.trim()), `Reply sent to ${item.email}`)}>{busy ? 'Sending…' : 'Send reply'}</Btn> : null}
                    <button type="button" disabled={busy} onClick={() => void act(() => setSupportStatus(item.id, 'DONE'), 'Marked done')} className="text-[14px] font-semibold text-green-text underline underline-offset-4">{item.email ? 'Mark done without replying' : 'Mark done'}</button>
                  </div>
                </>
              )}
            </div>
          ) : null}
        </div>
      )}
      {data?.votes.length ? (
        <section className="mt-6 border-t border-line pt-5">
          <h2 className="text-[16px] font-extrabold">Help answers people said didn’t help</h2>
          <ul className="mt-2 flex flex-col">{data.votes.map((v) => <li key={v.key} className="flex justify-between gap-4 border-b border-line py-2 text-[14px]"><span className="min-w-0">{QUESTION_OF.get(v.key) ?? v.key}</span><span className="shrink-0 text-muted tabular-nums">{v.no} no · {v.yes} yes</span></li>)}</ul>
        </section>
      ) : null}
    </>
  );
}
