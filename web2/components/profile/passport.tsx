'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import * as m from 'motion/react-m';
import { AnimatePresence, useReducedMotion } from 'motion/react';
import { Award, BadgeCheck, Camera, ChevronLeft, ChevronRight, Download, Eye, Flag, Flame, GraduationCap, Link2, Lock, MapPin, Pencil, Share2, Sparkles, CalendarDays } from 'lucide-react';
import type { Stamp as StampT } from '@/lib/api/types';
import { genderLabel, reportIssue, streak, updateProfile, type AttendanceIssue, type MyCertificate, type MyRegistration, type Profile } from '@/lib/api/profile';
import type { MyMembership } from '@/lib/api/communities';
import { API_BASE_URL, enc } from '@/lib/api/client';
import { dateTile, typeStyle } from '@/lib/events';
import { fmtDate, fmtTime } from '@/lib/format';
import { spring } from '@/lib/motion';
import { SealText, Stamp } from '@/components/brand/stamp';
import { CommunityLogo } from '@/components/communities/bits';
import { EventCover } from '@/components/events/cover';
import { Avatar } from '@/components/ui/avatar';
import { Btn, Odometer } from '@/components/ui/bits';
import { Sheet, useIsDesktop } from '@/components/ui/sheet';
import { useToast } from '@/components/ui/toast';

/** Stamps per passport page (a desktop spread shows two pages). */
const PER_PAGE = 4;
/** A stable "random" tilt between −8° and 8° per stamp: hand-pressed, but never jumping between renders. */
const seed = (id: string) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const tiltOf = (id: string) => (seed(id) % 17) - 8;
/** Ink takes a little differently each time: 0.8 to 1 opacity, also stable per event. */
const inkOf = (id: string) => 0.8 + ((seed(id + 'ink') % 21) / 100);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const levelLabel = (l: string) => (/^\d+$/.test(l) ? `${l}L` : l);
const sameDay = (a?: string | null, b?: string | null) => Boolean(a && b && fmtDate(a, null, { year: true }) === fmtDate(b, null, { year: true }));

export interface PassportData {
  profile: Profile;
  stamps: StampT[] | null;
  certificates: MyCertificate[] | null;
  communities: MyMembership[] | null;
  /** Owner only: check-in times per event, and attendance reports. */
  registrations?: MyRegistration[];
  issues?: AttendanceIssue[];
}

/**
 * The passport: who you are, your stamps in a passport book, badges and certificates.
 * `mode` decides what shows: the owner's own view, or the public view (privacy rules applied).
 * Dates: stamps and certificates show the EVENT's date (the same source everywhere).
 */
/** A level from stamps earned, shown beside the count the way a marketplace shows a seller level. */
const LEVELS = [{ need: 25, label: 'Campus star' }, { need: 10, label: 'Dedicated' }, { need: 5, label: 'Regular' }, { need: 1, label: 'Getting started' }];
const levelOf = (n: number) => LEVELS.find((l) => n >= l.need)?.label ?? 'New';
/** Three marks fill at 5, 10 and 25 stamps. */
const marksOf = (n: number) => [5, 10, 25].map((need) => n >= need);
const roleLine = (s: StampT) => (s.role === 'HELPED' ? `On the team${s.duty ? ` · ${s.duty}` : ''}` : s.role === 'HOSTED' ? 'Hosted' : s.role === 'CO_HOSTED' ? 'Co-hosted' : '');

/**
 * The passport, laid out like a marketplace profile: who you are with one proof number and a level,
 * a short About with skills, the events you went to as cards, your record, certificates, and
 * Share (and Edit, for you) beside it on computers or at the bottom on phones. Nothing sits in a box.
 * `mode` decides what shows: the owner's own view, or the public view (privacy rules applied).
 * Dates: stamps and certificates show the EVENT's date (the same source everywhere).
 */
export function Passport({ data, mode, onIssueSent, preview }: { data: PassportData; mode: 'owner' | 'public'; onIssueSent?: (stamp: StampT, message: string) => void; preview?: boolean }) {
  const { profile: p, stamps, certificates, communities } = data;
  const owner = mode === 'owner';
  const toast = useToast();
  const showHistory = owner || p.showHistory;
  const showCerts = owner || p.showCertificates;
  const attended = (stamps ?? []).filter((s) => s.role === 'ATTENDED');
  const st = streak(stamps ?? []);
  const [open, setOpen] = useState<StampT | null>(null);
  const [book, setBook] = useState(false);
  const [readAll, setReadAll] = useState(false);
  const [allTags, setAllTags] = useState(false);
  const details = [owner || p.showSchool ? p.school : '', p.department, p.level ? levelLabel(p.level) : ''].filter(Boolean).join(' · ');
  const tags = [...new Set([...p.interests, ...p.skills])];
  const latest = useMemo(() => [...(stamps ?? [])].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')), [stamps]);
  const share = async () => {
    if (!p.username) return;
    const url = `${window.location.origin}/${p.username}`;
    try { if (navigator.share) await navigator.share({ url, title: `${p.fullName} on Kintriva` }); else { await navigator.clipboard.writeText(url); toast('Profile link copied'); } } catch { /* closed the share sheet */ }
  };
  const actions = (where: 'side' | 'bar') => (
    <>
      {owner && !preview ? <Btn kind="primary" size={where === 'bar' ? 'md' : 'md'} wide={where === 'side'} className={where === 'bar' ? 'flex-1' : ''} href="/me/edit"><Pencil size={15} />Edit profile</Btn> : null}
      {p.username ? <Btn kind={owner && !preview ? 'secondary' : 'primary'} wide={where === 'side'} className={where === 'bar' ? 'flex-1' : ''} onClick={() => void share()}><Share2 size={15} />{where === 'bar' && owner ? 'Share' : 'Share profile'}</Btn> : null}
      {owner && !preview && p.username && where === 'side' ? <Btn kind="ghost" wide href={`/u/${p.username}?preview=1`}><Eye size={15} />See what others see</Btn> : null}
    </>
  );
  const side: [string, string][] = [
    ...((owner || p.showSchool) && p.school ? [['School', p.school] as [string, string]] : []),
    ...(showHistory ? [['Stamps', String(attended.length)] as [string, string]] : []),
    ...(showCerts ? [['Certificates', String(certificates?.length ?? 0)] as [string, string]] : []),
    ...(owner && communities ? [['Communities', String(communities.length)] as [string, string]] : []),
  ];

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start lg:gap-12">
      <div className="flex min-w-0 flex-col gap-7">
        <header className="flex flex-col gap-2.5">
          <div className="flex items-start gap-4 sm:gap-5">
            <span className="relative shrink-0">
              <Avatar name={p.fullName} src={p.avatar} size={96} className="sm:hidden" />
              <Avatar name={p.fullName} src={p.avatar} size={128} className="max-sm:hidden" />
              {st.thisMonth ? <span title="Went to an event this month" className="absolute right-1.5 bottom-2 size-4 rounded-full border-[3px] border-paper bg-green-text sm:right-3 sm:bottom-3" /> : null}
            </span>
            <div className="min-w-0 pt-1">
              <h1 className="break-words font-display text-[24px] font-extrabold leading-tight tracking-[-.01em] [overflow-wrap:anywhere] sm:text-[30px]">{p.fullName}{p.pronouns ? <span className="ml-2 align-middle whitespace-nowrap text-[15px] font-semibold text-muted">({p.pronouns})</span> : null}</h1>
              <p className="text-[14.5px] text-muted">{[p.username ? `@${p.username}` : '', genderLabel(p.gender)].filter(Boolean).join(' · ')}</p>
              {/* Shown from the start, at 0 and New, so people see what they're working towards. */}
              {showHistory && stamps !== null ? (
                <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14.5px]">
                  <span><b className="text-[15.5px] tabular-nums"><Odometer value={attended.length} /></b> {attended.length === 1 ? 'stamp' : 'stamps'}</span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[12px] font-semibold tracking-[.05em] text-green-text uppercase">{levelOf(attended.length)}
                    {marksOf(attended.length).map((on, i) => <i key={i} aria-hidden className={`inline-block size-[7px] rotate-45 ${on ? 'bg-green-text' : 'border-[1.5px] border-green-text'}`} />)}</span>
                  {st.thisMonth >= 2 ? <span className="inline-flex items-center gap-1 text-[13px] font-semibold"><Flame size={13} className="text-coral-text" />{st.thisMonth} this month</span> : null}
                </p>
              ) : null}
            </div>
          </div>
          <Tagline owner={owner && !preview} initial={p.tagline} />
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13.5px] text-muted">
            {details ? <span className="flex items-start gap-2"><GraduationCap size={17} className="mt-px shrink-0" />{details}</span>
              : owner && !preview ? <Link href="/me/edit" className="flex items-center gap-2 font-semibold text-green-text hover:underline"><GraduationCap size={17} />Add your school and course</Link> : null}
            {p.since ? <span className="flex items-center gap-2"><CalendarDays size={16} className="shrink-0" />On Kintriva since {new Date(p.since).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</span> : null}
          </div>
          {p.links.length ? (
            <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13.5px]" aria-label="Links">
              {p.links.map((l) => { const site = siteOf(l); return (
                <li key={l}>{site.href
                  ? <a href={site.href} target="_blank" rel="noopener noreferrer nofollow ugc" className="flex items-center gap-1.5 font-semibold text-green-text hover:underline"><Link2 size={15} className="shrink-0" />{site.label}</a>
                  : <span className="flex items-center gap-1.5 text-muted"><Link2 size={15} className="shrink-0" />{l}</span>}</li>
              ); })}
            </ul>
          ) : owner && !preview ? <Link href="/me/edit" className="flex w-fit items-center gap-1.5 text-[13.5px] font-semibold text-green-text hover:underline"><Link2 size={15} />Add your links</Link> : null}
        </header>

        <section aria-labelledby="about-h" className="flex flex-col gap-3">
          <h2 id="about-h" className="text-[18px] font-extrabold">About me</h2>
          {p.bio ? (
            <p className={`whitespace-pre-wrap break-words text-[15px] leading-relaxed text-muted ${readAll ? '' : 'line-clamp-4'}`}>{p.bio}</p>
          ) : <p className="text-[15px] text-muted">{owner ? <>Tell people a little about yourself. <Link href="/me/edit" className="font-semibold text-green-text hover:underline">Add a description</Link></> : 'No description yet.'}</p>}
          {p.bio && p.bio.length > 220 ? <button type="button" onClick={() => setReadAll((v) => !v)} className="w-fit text-[14px] font-semibold text-green-text hover:underline">{readAll ? 'Show less' : 'Read more'}</button> : null}
          {tags.length ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {(allTags ? tags : tags.slice(0, 5)).map((t) => <span key={t} className="bg-mist px-3 py-1 text-[13.5px] font-semibold">{t}</span>)}
              {tags.length > 5 && !allTags ? <button type="button" onClick={() => setAllTags(true)} className="px-2 py-1 text-[13.5px] font-semibold text-green-text">+{tags.length - 5}</button> : null}
            </div>
          ) : null}
        </section>

        {showHistory ? (
          <section aria-labelledby="events-h" className="flex flex-col gap-4">
            <h2 id="events-h" className="text-[18px] font-extrabold">{book ? 'Passport' : 'Events I attended'}</h2>
            {stamps === null ? <div className="shimmer h-[260px] rounded-none" /> : !latest.length ? <Sleepy owner={owner} />
              : book ? <Book stamps={stamps} onOpen={setOpen} />
              : <div className="no-bar -mx-4 flex gap-4 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">{latest.slice(0, 3).map((s) => <StampCard key={s.eventId + s.role} s={s} onOpen={setOpen} />)}</div>}
            {latest.length > 3 || (book && latest.length) ? <button type="button" onClick={() => setBook((v) => !v)} className="w-fit font-mono text-[13.5px] font-semibold text-green-text underline underline-offset-4">{book ? 'Show cards' : `Show all ${latest.length} →`}</button> : null}
          </section>
        ) : <p className="flex items-center gap-2 text-[15px] text-muted"><Lock size={16} />{p.fullName.split(' ')[0]} keeps their event history private.</p>}

        {showHistory && stamps ? <Record stamps={stamps} attended={attended.length} /> : null}
        {showCerts ? <Certificates list={certificates} owner={owner} /> : null}

        {owner && communities !== null ? (
          <section aria-labelledby="com-h" className="flex flex-col gap-3">
            <h2 id="com-h" className="text-[18px] font-extrabold">Communities</h2>
            {communities.length ? (
              <div className="flex flex-wrap gap-x-5 gap-y-3">{communities.map((c) => <Link key={c.communityId} href={`/communities/${c.slug}`} className="flex items-center gap-2 text-[15px] font-semibold hover:text-green-text"><CommunityLogo c={c} size={28} />{c.name}</Link>)}</div>
            ) : <p className="text-[15px] text-muted">Not in any yet. <Link href="/communities" className="font-semibold text-green-text hover:underline">Find a community</Link></p>}
          </section>
        ) : null}

        {owner && showHistory && attended.length ? <Recap stamps={attended} /> : null}
        {owner && data.issues?.length ? <Issues issues={data.issues} /> : null}

        {/* Phones: Edit and Share stay in reach above the tab bar. */}
        {p.username || owner ? <div className="glass sticky bottom-[calc(92px+env(safe-area-inset-bottom))] z-10 -mt-4 flex gap-3 border-t border-line px-1 py-3 lg:hidden">{actions('bar')}</div> : null}
      </div>

      <aside aria-label="Profile summary" className="hidden flex-col gap-4 border-l border-line pl-8 lg:sticky lg:top-24 lg:flex">
        <div className="flex items-center gap-3"><Avatar name={p.fullName} src={p.avatar} size={44} /><span className="min-w-0"><b className="block truncate text-[15px]">{p.fullName}</b><small className="text-[12.5px] text-muted">{st.thisMonth ? 'Went to an event this month' : p.username ? `@${p.username}` : ''}</small></span></div>
        {side.length ? <dl className="flex flex-col">{side.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b border-line py-2.5 text-[14px]"><dt className="text-muted">{k}</dt><dd className="min-w-0 truncate text-right font-semibold" title={v}>{v}</dd></div>)}</dl> : null}
        <div className="flex flex-col gap-3 pt-1">{actions('side')}</div>
      </aside>

      <StampRecord stamp={open} onClose={() => setOpen(null)} owner={owner} registration={open ? data.registrations?.find((r) => r.event.id === open.eventId) : undefined}
        reported={Boolean(open && data.issues?.some((i) => i.event?.slug === open.eventSlug && i.status === 'SENT'))} onIssueSent={onIssueSent} />
    </div>
  );
}

/** A link's site name for the profile ("LinkedIn", "GitHub"…), or its address for anything else. A bare @handle gets no link. */
const SITES: [RegExp, string][] = [[/(^|\.)linkedin\.com$/, 'LinkedIn'], [/(^|\.)github\.com$/, 'GitHub'], [/(^|\.)(x|twitter)\.com$/, 'X'], [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)tiktok\.com$/, 'TikTok'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)facebook\.com$/, 'Facebook'], [/(^|\.)behance\.net$/, 'Behance'], [/(^|\.)dribbble\.com$/, 'Dribbble'], [/(^|\.)medium\.com$/, 'Medium']];
function siteOf(raw: string): { href: string; label: string } {
  if (raw.startsWith('@')) return { href: '', label: raw };
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return { href: '', label: raw };
    const host = url.hostname.replace(/^www\./, '');
    return { href: url.href, label: SITES.find(([re]) => re.test(host))?.[1] ?? host };
  } catch { return { href: '', label: raw }; }
}

/** The one line under the name. On your own profile a pen opens it for editing (or adding) in place. */
const TAGLINE_MAX = 80;
function Tagline({ owner, initial }: { owner: boolean; initial: string }) {
  const toast = useToast();
  const [text, setText] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setText(initial); }, [initial]);
  async function save() {
    const next = draft.replace(/\s+/g, ' ').trim().slice(0, TAGLINE_MAX);
    setBusy(true);
    try { const p = await updateProfile({ tagline: next }); setText(p.tagline ?? next); setEditing(false); toast(next ? 'Tagline saved' : 'Tagline removed'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to save'); } finally { setBusy(false); }
  }
  if (editing) {
    return (
      <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="flex flex-col gap-2">
        <label htmlFor="tagline-input" className="sr-only">Tagline</label>
        <input id="tagline-input" autoFocus value={draft} maxLength={TAGLINE_MAX} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false); }}
          placeholder="e.g. Product design student who never misses a meetup" className="w-full border-b-2 border-line bg-transparent py-1.5 text-[16px] outline-none focus:border-green-text" />
        <div className="flex items-center gap-3">
          <Btn size="sm" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn>
          <Btn size="sm" kind="ghost" type="button" onClick={() => setEditing(false)}>Cancel</Btn>
          <small className="ml-auto text-[12.5px] text-muted tabular-nums">{draft.length}/{TAGLINE_MAX}</small>
        </div>
      </form>
    );
  }
  if (!text && !owner) return null;
  return (
    <p className="flex items-start gap-2 text-[15.5px]">
      {text ? <span className="min-w-0 break-words">{text}</span> : <button type="button" onClick={() => { setDraft(''); setEditing(true); }} className="inline-flex items-center gap-1.5 font-semibold text-green-text hover:underline"><Pencil size={15} />Add a tagline</button>}
      {owner && text ? <button type="button" onClick={() => { setDraft(text); setEditing(true); }} aria-label={text ? 'Edit your tagline' : 'Add a tagline'} className="-mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-mist hover:text-ink"><Pencil size={15} /></button> : null}
    </p>
  );
}

/** One event on the profile: its flyer with the stamp pressed on it, the host, the title, the date and any role. */
function StampCard({ s, onOpen }: { s: StampT; onOpen: (s: StampT) => void }) {
  const role = roleLine(s);
  return (
    <button type="button" onClick={() => onOpen(s)} className="group flex w-[250px] shrink-0 flex-col gap-2 text-left md:w-auto" aria-label={`${s.eventTitle}, ${fmtDate(s.date, null, { year: true })}`}>
      <span className="relative block aspect-[16/10] w-full overflow-hidden border-2 border-night bg-night">
        <span className="absolute inset-0 transition-transform duration-700 ease-out-soft group-hover:scale-105"><EventCover src={s.eventCover} title={s.eventTitle} type={s.eventType} sizes="(min-width: 768px) 30vw, 250px" /></span>
        <span className="absolute top-1.5 right-1.5" style={{ opacity: inkOf(s.eventId) }}><Stamp label={s.communityName || s.eventTitle} date={dateTile(s.date)} ink={s.role === 'ATTENDED' ? 'green' : s.role === 'HELPED' ? 'coral' : 'gold'} size={56} tilt={tiltOf(s.eventId)} /></span>
      </span>
      {s.communityName ? <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold"><CommunityLogo c={{ name: s.communityName, logo: s.communityLogo }} size={22} /><span className="truncate">{s.communityName}</span></span> : null}
      <b className="line-clamp-2 text-[15px] leading-snug group-hover:text-green-text">{s.eventTitle}</b>
      <small className="text-[13px] text-muted">{fmtDate(s.date, null, { year: true }) || 'Date not set'}{s.eventType ? ` · ${typeStyle(s.eventType).label}` : ''}</small>
      {s.certificateSerial || role ? <span className="flex flex-wrap gap-x-3 font-mono text-[11.5px] font-semibold tracking-[.04em] uppercase">{s.certificateSerial ? <span className="text-coral-text">★ Certificate</span> : null}{role ? <span className="text-green-text">{role}</span> : null}</span> : null}
    </button>
  );
}

/** My record: the stamp count, with bars for each kind of event and for time on event teams. */
function Record({ stamps, attended }: { stamps: StampT[]; attended: number }) {
  const rows = useMemo(() => {
    const byType = new Map<string, number>();
    for (const s of stamps) if (s.role === 'ATTENDED') { const k = typeStyle(s.eventType).label; byType.set(k, (byType.get(k) ?? 0) + 1); }
    const list = [...byType].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => [k.endsWith('s') ? k : `${k}s`, n] as [string, number]);
    const helped = stamps.filter((s) => s.role === 'HELPED').length;
    const hosted = stamps.filter((s) => s.role === 'HOSTED' || s.role === 'CO_HOSTED').length;
    if (helped) list.push(['On event teams', helped]);
    if (hosted) list.push(['Hosted', hosted]);
    // Before the first stamp, the usual kinds at zero, so the record reads the same for everyone.
    return list.length ? list : [['Workshops', 0], ['Seminars', 0], ['Meetups', 0], ['On event teams', 0]] as [string, number][];
  }, [stamps]);
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <section aria-labelledby="record-h" className="flex flex-col gap-4">
      <h2 id="record-h" className="text-[18px] font-extrabold">My record</h2>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-6">
        <div><b className="block font-display text-[44px] leading-none font-extrabold tabular-nums">{attended}</b><small className="text-[13px] text-muted">verified {attended === 1 ? 'stamp' : 'stamps'}</small></div>
        <table className="w-full text-[13.5px]"><tbody>{rows.map(([k, n]) => (
          <tr key={k}><th scope="row" className="w-px py-1 pr-3 text-left font-semibold whitespace-nowrap">{k}</th>
            <td className="py-1"><span className="block h-2 bg-mist"><span className="block h-full bg-coral" style={{ width: `${(n / max) * 100}%` }} /></span></td>
            <td className="w-9 py-1 pl-3 text-right text-muted tabular-nums">{n}</td></tr>
        ))}</tbody></table>
      </div>
    </section>
  );
}

function Certificates({ list, owner }: { list: MyCertificate[] | null; owner: boolean }) {
  const toast = useToast();
  async function share(c: MyCertificate) {
    const url = `${window.location.origin}/certificates/${c.serial}`;
    try { if (navigator.share) await navigator.share({ url, title: c.eventTitle }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch { /* dismissed */ }
  }
  return (
    <section aria-labelledby="cert-h" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="cert-h" className="text-[18px] font-extrabold">Certificates{list?.length ? <span className="ml-1.5 text-[16px] font-semibold text-muted">{list.length}</span> : null}</h2>
        {owner && list?.length ? <Link href="/me/certificates" className="font-mono text-[13px] font-semibold text-green-text underline underline-offset-4">Open gallery</Link> : null}
      </div>
      {list === null ? <div className="shimmer h-20 rounded-none" /> : list.length ? (
        <ul className="flex flex-col divide-y divide-line border-y border-line">{(owner ? list.slice(0, 3) : list).map((c) => (
          <li key={c.serial} className="flex items-center gap-3 py-3">
            <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--stamp-gold)] text-night"><Award size={17} /></span>
            <Link href={`/certificates/${c.serial}`} className="min-w-0 flex-1 hover:text-green-text">
              <b className="block truncate text-[15.5px]">{c.eventTitle}</b>
              <small className="block text-[12.5px] text-muted">{c.communityName}{c.eventDate ? ` · ${fmtDate(c.eventDate, null, { year: true })}` : ''}{c.eventDate && !sameDay(c.eventDate, c.issuedAt) ? ` · issued ${fmtDate(c.issuedAt, null, { year: true })}` : ''}</small>
            </Link>
            {c.status === 'VERIFIED' ? <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-semibold tracking-[.04em] text-green-text uppercase max-sm:hidden"><BadgeCheck size={13} />Verified</span> : null}
            <button type="button" onClick={() => void share(c)} aria-label={`Share ${c.eventTitle} certificate`} className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-mist hover:text-ink"><Share2 size={16} /></button>
            <a href={`${API_BASE_URL}/api/certificates/${enc(c.serial)}/pdf`} aria-label={`Download ${c.eventTitle} certificate`} className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-mist hover:text-ink"><Download size={16} /></a>
          </li>
        ))}</ul>
      ) : <p className="text-[15px] text-muted">No certificates yet. They come from events that offer one, once attendance is finalized.</p>}
    </section>
  );
}

/** One passport page: paper, stamps at their tilt, dashed "Your next stamp" slots, a page number. */
function Page({ stamps, number, side, onOpen, firstEmpty }: { stamps: StampT[]; number: number; side: 'left' | 'right' | 'single'; onOpen: (s: StampT) => void; firstEmpty: number }) {
  const slots = Array.from({ length: PER_PAGE }, (_, i) => stamps[i] ?? null);
  return (
    <div className={`relative grid flex-1 grid-cols-2 content-start gap-x-2 gap-y-4 px-4 pt-6 pb-9 sm:px-6 ${side === 'left' ? 'rounded-l-none' : side === 'right' ? 'rounded-r-none' : 'rounded-none'}`}>
      {slots.map((s, i) => s ? (
        <m.button key={s.eventId + s.role} type="button" onClick={() => onOpen(s)} initial={{ scale: 1.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...spring.bouncy, delay: 0.1 + i * 0.05 }}
          className="flex flex-col items-center gap-1.5 rounded-2xl p-1 text-center hover:bg-[color-mix(in_srgb,var(--ink)_5%,transparent)]" aria-label={`${s.eventTitle}, ${fmtDate(s.date, null, { year: true })}`}>
          <span style={{ opacity: inkOf(s.eventId) }}><Stamp label={s.communityName || s.eventTitle} date={dateTile(s.date)} ink={s.role === 'ATTENDED' ? 'green' : s.role === 'HELPED' ? 'coral' : 'gold'} size={96} tilt={tiltOf(s.eventId)} /></span>
          <small className="line-clamp-2 text-[12px] font-semibold">{s.eventTitle}</small>
        </m.button>
      ) : (number - 1) * PER_PAGE + i === firstEmpty ? (
        <span key={`empty-${i}`} className="flex flex-col items-center gap-1.5 p-1 text-center opacity-80">
          <Stamp state="empty" size={96} tilt={0} />
          <small className="text-[12px] font-semibold text-muted">Your next stamp</small>
        </span>
      ) : (
        <span key={`empty-${i}`} aria-hidden className="flex justify-center p-1"><span className="size-[88px] rounded-full border-2 border-dashed border-[color-mix(in_srgb,var(--line)_70%,transparent)] opacity-60" /></span>
      ))}
      <span className={`absolute bottom-3 text-[11.5px] font-semibold text-muted tabular-nums ${side === 'left' ? 'left-5' : 'right-5'}`}>{number}</span>
    </div>
  );
}

/**
 * The passport book: open like a real passport (paper, centre fold, page edges). Desktop shows a
 * two-page spread, phones one page. Swipe or use the arrows; pages flip in 3D (a slide with reduced motion).
 */
function Book({ stamps, onOpen }: { stamps: StampT[]; onOpen: (s: StampT) => void }) {
  const reduce = useReducedMotion();
  const desktop = useIsDesktop('(min-width: 768px)');
  const perView = desktop ? PER_PAGE * 2 : PER_PAGE;
  const pages = useMemo(() => {
    const n = Math.max(1, Math.ceil(stamps.length / PER_PAGE) + (stamps.length % PER_PAGE === 0 ? 1 : 0));
    return Array.from({ length: desktop ? n + (n % 2) : n }, (_, i) => stamps.slice(i * PER_PAGE, (i + 1) * PER_PAGE));
  }, [stamps, desktop]);
  const views = Math.ceil(pages.length / (perView / PER_PAGE));
  const [[view, dir], set] = useState<[number, number]>([0, 1]);
  useEffect(() => { set(([v, d]) => [Math.min(v, views - 1), d]); }, [views]);
  const go = (d: number) => { const n = view + d; if (n >= 0 && n < views) set([n, d]); };
  const first = view * (perView / PER_PAGE);
  const paper = 'bg-[radial-gradient(circle_at_20%_10%,color-mix(in_srgb,var(--gold)_7%,transparent),transparent_55%),repeating-linear-gradient(0deg,transparent_0_27px,color-mix(in_srgb,var(--line)_45%,transparent)_27px_28px),color-mix(in_srgb,var(--surface)_92%,var(--gold))]';
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative w-full [perspective:1600px]">
        {/* Page edges: the stacked pages peeking out under the open book. */}
        <span aria-hidden className="absolute inset-x-2 -bottom-1.5 h-full rounded-none border-2 border-line bg-surface" />
        <span aria-hidden className="absolute inset-x-4 -bottom-3 h-full rounded-none border-2 border-line bg-surface opacity-70" />
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          <m.div key={view} custom={dir}
            variants={reduce
              ? { enter: (d: number) => ({ x: d * 60, opacity: 0 }), center: { x: 0, opacity: 1 }, exit: (d: number) => ({ x: d * -60, opacity: 0 }) }
              : { enter: (d: number) => ({ rotateY: d * 70, opacity: 0, transformOrigin: d > 0 ? 'left center' : 'right center' }), center: { rotateY: 0, opacity: 1 }, exit: (d: number) => ({ rotateY: d * -70, opacity: 0, transformOrigin: d > 0 ? 'left center' : 'right center' }) }}
            initial="enter" animate="center" exit="exit" transition={{ type: 'spring', stiffness: 160, damping: 22 }}
            drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={0.25} onDragEnd={(_, i) => { if (i.offset.x < -60) go(1); else if (i.offset.x > 60) go(-1); }}
            className={`relative flex min-h-[340px] cursor-grab touch-pan-y rounded-none border-2 border-line shadow-card active:cursor-grabbing ${paper}`}>
            {desktop ? (
              <>
                <Page stamps={pages[first] ?? []} number={first + 1} side="left" onOpen={onOpen} firstEmpty={stamps.length} />
                {/* The centre fold. */}
                <span aria-hidden className="w-6 shrink-0 bg-[linear-gradient(90deg,transparent,color-mix(in_srgb,var(--ink)_10%,transparent)_45%,color-mix(in_srgb,var(--ink)_16%,transparent)_50%,color-mix(in_srgb,var(--ink)_10%,transparent)_55%,transparent)]" />
                <Page stamps={pages[first + 1] ?? []} number={first + 2} side="right" onOpen={onOpen} firstEmpty={stamps.length} />
              </>
            ) : <Page stamps={pages[first] ?? []} number={first + 1} side="single" onOpen={onOpen} firstEmpty={stamps.length} />}
          </m.div>
        </AnimatePresence>
      </div>
      {views > 1 ? (
        <div className="mt-2 flex items-center gap-3">
          <button type="button" onClick={() => go(-1)} disabled={view === 0} aria-label="Previous pages" className="grid size-10 place-items-center rounded-full border-2 border-line disabled:opacity-30"><ChevronLeft size={18} /></button>
          <span className="text-[14px] font-semibold text-muted tabular-nums">{desktop ? `Pages ${first + 1}–${first + 2}` : `Page ${first + 1}`} of {pages.length}</span>
          <button type="button" onClick={() => go(1)} disabled={view === views - 1} aria-label="Next pages" className="grid size-10 place-items-center rounded-full border-2 border-line disabled:opacity-30"><ChevronRight size={18} /></button>
        </div>
      ) : null}
    </div>
  );
}

/** The sleepy stamp: an empty passport. */
function Sleepy({ owner }: { owner: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <m.span animate={{ rotate: [-6, 4, -6], y: [0, -4, 0] }} transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }} className="relative">
        <Stamp state="empty" size={120} tilt={0} center={<SealText>{"– –"}</SealText>} />
        <span aria-hidden className="absolute -top-2 -right-3 font-display text-[18px] font-extrabold text-muted">z<span className="text-[16px]">z</span></span>
      </m.span>
      <b className="text-[16px]">{owner ? 'Your first stamp is one event away' : 'No stamps yet.'}</b>
      {owner ? <p className="max-w-[40ch] text-[15px] text-muted">Register for an event and get scanned in at the door. The stamp lands here, with badges and certificates as you go.</p> : null}
      {owner ? <Btn href="/events">Find an event</Btn> : null}
    </div>
  );
}

/** Tapping a stamp: the event record. Owners can report an attendance issue for past events. */
function StampRecord({ stamp, onClose, owner, registration, reported, onIssueSent }: { stamp: StampT | null; onClose: () => void; owner: boolean; registration?: MyRegistration; reported: boolean; onIssueSent?: (stamp: StampT, message: string) => void }) {
  const toast = useToast();
  const [writing, setWriting] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setWriting(false); setMsg(''); }, [stamp]);
  async function send() {
    if (!stamp) return;
    setBusy(true);
    try { await reportIssue(stamp.eventId, msg.trim()); toast('Sent to the organizers'); setWriting(false); onIssueSent?.(stamp, msg.trim()); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to send'); } finally { setBusy(false); }
  }
  return (
    <Sheet open={Boolean(stamp)} onClose={onClose} title="Event record">
      {stamp ? (
        <div className="flex flex-col gap-4 px-5 pb-6">
          <div className="flex items-center gap-4">
            <Stamp label={stamp.communityName || stamp.eventTitle} date={dateTile(stamp.date)} ink={stamp.role === 'ATTENDED' ? 'green' : stamp.role === 'HELPED' ? 'coral' : 'gold'} size={96} tilt={tiltOf(stamp.eventId)} />
            <div className="min-w-0"><b className="block text-[16px]">{stamp.eventTitle}</b><small className="text-muted">{stamp.role === 'ATTENDED' ? 'Attended' : stamp.role === 'HOSTED' ? 'Hosted' : stamp.role === 'HELPED' ? `On the event team${stamp.duty ? ` · ${stamp.duty}` : ''}` : 'Co-hosted'}</small></div>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[15px]">
            <dt className="text-muted">Date</dt><dd>{fmtDate(stamp.date, null, { year: true }) || '—'}</dd>
            {stamp.communityName ? <><dt className="text-muted">Community</dt><dd><Link href={`/communities/${stamp.communitySlug}`} className="font-semibold text-green-text hover:underline">{stamp.communityName}</Link></dd></> : null}
            {registration ? <><dt className="text-muted">Checked in</dt><dd>{fmtTime(registration.checkInAt) || '—'}</dd><dt className="text-muted">Checked out</dt><dd>{fmtTime(registration.checkOutAt) || '—'}</dd></> : null}
          </dl>
          {stamp.role === 'ATTENDED' ? <p className="rounded-2xl bg-tint px-4 py-3 text-[16px] font-semibold text-green-text">{stamp.attendedWith ? `You attended with ${plural(stamp.attendedWith, 'other')}` : 'You were there'}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Btn kind="secondary" size="sm" href={`/events/${stamp.eventSlug}`}><MapPin size={15} />Event page</Btn>
            {stamp.role !== 'CO_HOSTED' ? <Btn kind="secondary" size="sm" href={`/events/${stamp.eventSlug}#memories`}><Camera size={15} />Photos</Btn> : null}
            {stamp.certificateSerial ? <Btn kind="secondary" size="sm" href={`/certificates/${stamp.certificateSerial}`}><Award size={15} />Certificate</Btn> : null}
          </div>
          {owner && stamp.role === 'ATTENDED' ? (
            reported ? <p className="text-[14px] text-muted">You reported an issue for this event. Status: <b>Sent</b>.</p>
            : writing ? (
              <div className="flex flex-col gap-2 rounded-2xl border-2 border-line p-4">
                <b className="text-[16px]">Report an attendance issue</b>
                <textarea value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={600} className="min-h-[90px] rounded-xl border-2 border-line bg-surface px-3 py-2 text-[16px] outline-none focus:border-green-text" placeholder="e.g. I stayed to the end but wasn't scanned out." aria-label="What happened" />
                <Btn onClick={() => void send()} disabled={busy || msg.trim().length < 10}>{busy ? 'Sending…' : 'Send to the organizers'}</Btn>
              </div>
            ) : <button type="button" onClick={() => setWriting(true)} className="inline-flex w-fit items-center gap-1.5 text-[14px] font-semibold text-muted hover:text-ink"><Flag size={14} />Report an attendance issue</button>
          ) : null}
        </div>
      ) : null}
    </Sheet>
  );
}

const RECAP_AT = 3;
/** Semester recap entry: the full recap from 3 events this semester; before that, progress towards it. */
function Recap({ stamps }: { stamps: StampT[] }) {
  const [open, setOpen] = useState(false);
  const now = new Date();
  // Nigerian semesters roughly: Sept–Jan and Feb–Jul.
  const from = now.getMonth() >= 8 ? new Date(now.getFullYear(), 8, 1) : now.getMonth() === 0 ? new Date(now.getFullYear() - 1, 8, 1) : new Date(now.getFullYear(), 1, 1);
  const term = stamps.filter((s) => s.date && new Date(s.date) >= from);
  const top = [...term.reduce((m0, s) => m0.set(s.communityName, (m0.get(s.communityName) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0];
  return (
    <section className="flex flex-wrap items-center gap-5 border-y border-line py-5">
      <Sparkles size={28} className="text-green-text" />
      <div className="min-w-0 flex-1"><b className="block font-display text-[17px]">This semester so far</b>
        <p className="text-[16px] text-muted">{term.length ? <>{plural(term.length, 'event')} attended{top?.[0] ? <>, most with <b className="text-ink">{top[0]}</b></> : null}.</> : 'Nothing yet this semester.'}</p>
        {term.length < RECAP_AT ? (
          <div className="mt-2 flex items-center gap-3">
            <span className="h-2 w-32 overflow-hidden rounded-full bg-mist"><m.span className="block h-full origin-left rounded-full bg-green-text" initial={{ scaleX: 0 }} animate={{ scaleX: term.length / RECAP_AT }} transition={spring.soft} /></span>
            <small className="text-[14px] text-muted"><b className="text-ink">{term.length} of {RECAP_AT}</b> events · your full recap unlocks at the end of the semester</small>
          </div>
        ) : null}</div>
      {term.length >= RECAP_AT ? <Btn onClick={() => setOpen(true)}>See your recap</Btn> : null}
      <Sheet open={open} onClose={() => setOpen(false)} title="Your semester so far">
        <div className="flex flex-col gap-4 px-5 pb-6">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-tint p-4"><b className="block font-display text-[22px]">{term.length}</b><small className="text-muted">events attended</small></div>
            <div className="rounded-2xl bg-mist p-4"><b className="block font-display text-[22px]">{new Set(term.map((t) => t.communitySlug)).size}</b><small className="text-muted">communities</small></div>
          </div>
          {top?.[0] ? <p className="text-[16px]">You went to <b>{top[0]}</b> most ({plural(top[1], 'event')}).</p> : null}
          <ul className="flex flex-col divide-y divide-line">{term.map((t) => <li key={t.eventId} className="flex items-center justify-between gap-3 py-2 text-[15px]"><span className="truncate">{t.eventTitle}</span><small className="shrink-0 text-muted">{fmtDate(t.date)}</small></li>)}</ul>
        </div>
      </Sheet>
    </section>
  );
}

function Issues({ issues }: { issues: AttendanceIssue[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-[18px] font-extrabold">Your attendance reports</h2>
      <ul className="flex flex-col gap-3">{issues.map((i) => (
        <li key={i.id} className="flex flex-col gap-1.5 border-b border-line py-3 text-[15px]">
          <span className="flex items-center justify-between gap-2"><b className="truncate">{i.event?.title ?? 'Event'}</b>
            <span className="flex items-center gap-1 text-[12px] font-semibold">{(['SENT', 'REVIEWED'] as const).map((s, k) => <span key={s} className={`rounded-none px-2 py-0.5 ${i.status === s || (k === 0) ? 'bg-green text-white' : 'bg-surface text-muted'}`}>{s === 'SENT' ? 'Sent' : 'Reviewed'}</span>)}</span></span>
          <span className="text-muted">“{i.message}”</span>
          {i.response ? <span><b>Organizers:</b> {i.response}</span> : null}
          <small className="text-[12px] text-muted">Sent {fmtDate(i.createdAt)}{i.reviewedAt ? ` · reviewed ${fmtDate(i.reviewedAt)}` : ''}</small>
        </li>
      ))}</ul>
    </section>
  );
}
