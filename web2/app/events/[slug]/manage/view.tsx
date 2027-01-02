'use client';
import { usePageHint } from '@/lib/page-hint';
import { API_BASE_URL, isNotFound } from '@/lib/api/client';
import { NotFoundPanel } from '@/components/ui/not-found-panel';
import { ErrorState } from '@/components/ui/error-state';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as m from 'motion/react-m';
import { Notice, PageHero } from '@/components/layout/page';
import { AnimatePresence } from 'motion/react';
import { ArrowLeft, Ban, BellRing, Trash2, Check, ClipboardCheck, Clock3, Copy, CopyPlus, Download, ExternalLink, Globe, FileCheck2, FileSpreadsheet, FileText, FileUp, LockKeyhole, Megaphone, Pencil, QrCode, Search, Sparkles, Star, TrendingUp, UserCheck, UserPlus, Users, X } from 'lucide-react';
import {
  approveAttendee, declineAttendee, deleteDraft, confirmNextWaitlisted, addHelper, applyReport, issueReports, reviewIssue, cancelEvent, cloneEvent, corrections, correctCheckOut, eventAnalytics, eventInviteLink, eventRatings, finalize, helpers, issueCertificates, liveCounts, loadHostEvent, endEventNow, checkOutOnline, extendEventEnd, openAttendance,
  previewReport, registrations, removeHelper, sendUpdate, setRegistrationClosed, assignDuty, markPresent, correctCertificateName, type TeamDays, eventCaptions, saveShareCaption, teamLink, type EventCaptions, addAllVolunteers, copyTeam, teamSources, TEAM_DUTIES, type TeamSource,
  type AttendanceCorrection, type AttendanceRecord, type IssueReport, type AttendanceReport, type AttendeeStatus, type Helper, type LiveCounts, type Ratings,
} from '@/lib/api/host';
import { members } from '@/lib/api/communities';
import { messageAttendee } from '@/lib/api/inbox';
import { usePoll } from '@/lib/poll';
import { spring } from '@/lib/motion';
import { useLoginGate, useSession } from '@/lib/session';
import { Celebration } from '@/components/celebrate/celebration';
import { SealText, Stamp } from '@/components/brand/stamp';
import { Scanner } from '@/components/host/scanner';
import { AttendeeTools } from '@/components/host/attendee-tools';
import { submissionProgress } from '@/lib/attendee-submissions';
import { attendeePage } from '@/lib/attendee-pagination';
import { RegistrationSettings } from '@/components/host/registration-settings';
import { DoorWorkspace } from '@/components/host/door-workspace';
import { DeskGuestList } from '@/components/host/desk-guest-list';
import { EventSpeakers } from '@/components/host/event-speakers';
import { EventSponsors } from '@/components/host/event-sponsors';
import { EventNamedHosts } from '@/components/host/event-named-hosts';
import { EventTeamTools } from '@/components/host/event-team-tools';
import { doorBySlug } from '@/lib/door';
import { isOffline } from '@/lib/offline';
import { Avatar } from '@/components/ui/avatar';
import { Btn, Chip, CountUp, SkeletonCard } from '@/components/ui/bits';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { Sheet } from '@/components/ui/sheet';
import { useToast } from '@/components/ui/toast';
import { fmtAgo, fmtDate, fmtTime, fmtWhen } from '@/lib/format';
import { Req } from '@/components/ui/req';
import { eventShareUrl } from '@/lib/share-link';

type Loaded = Awaited<ReturnType<typeof loadHostEvent>>;
type Phase = 'DRAFT' | 'BEFORE' | 'LIVE' | 'AFTER' | 'CANCELLED';
/** How long before the start the door screen (check-in) shows. */
const DOOR_EARLY_MS = 2 * 60 * 60 * 1000;
const phaseOf = (e: Loaded, now = Date.now()): Phase => {
  if (e.status === 'DRAFT') return 'DRAFT';
  if (e.status === 'ARCHIVED' && e.cancellationReason) return 'CANCELLED';
  if (new Date(e.draft.endDate).getTime() <= now || e.status === 'COMPLETED') return 'AFTER';
  // The door opens early: hosts check people in as they arrive, often well before the start time.
  if (['CHECK_IN', 'CHECK_OUT'].includes(e.status) || new Date(e.draft.startDate).getTime() - DOOR_EARLY_MS <= now) return 'LIVE';
  return 'BEFORE';
};
const PHASE_LABEL: Record<Phase, string> = { DRAFT: 'Draft', BEFORE: 'Upcoming', LIVE: 'Live now', AFTER: 'Ended', CANCELLED: 'Cancelled' };
const STATUS_CHIP: Record<string, [string, string]> = {
  CONFIRMED: ['Registered', 'bg-mist text-muted'], PENDING_APPROVAL: ['Waiting approval', 'bg-mist text-muted'], WAITLISTED: ['Waitlist', 'bg-mist text-muted'],
  CHECKED_IN: ['Checked in', 'bg-tint text-green-text'], CHECKED_OUT: ['Checked out', 'bg-tint text-green-text'], COMPLETED: ['Finalized', 'bg-green text-white'],
  PARTIAL_ATTENDANCE: ['Incomplete', 'bg-[color-mix(in_srgb,var(--gold)_35%,var(--surface))]'], NO_SHOW: ['No-show', 'bg-mist text-muted'], CANCELLED: ['Cancelled', 'bg-mist text-muted'], REJECTED: ['Declined', 'bg-mist text-muted'],
};
const time = (iso: string | null) => (iso ? fmtTime(iso) : '—');

/** The event workspace: what you see depends on where the event is (before, live, after). */
export function Workspace({ slug }: { slug: string }) {
  const router = useRouter();
  const { user, loading } = useSession();
  const [ev, setEv] = useState<Loaded | null>(null);
  const [people, setPeople] = useState<AttendanceRecord[] | null>(null);
  const [peopleError, setPeopleError] = useState<unknown>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => { setError(null); return loadHostEvent(slug).then(setEv).catch(setError); }, [slug]);
  const loadPeople = useCallback(async () => { if (!ev || ev.status === 'DRAFT') return; setPeopleError(null); try { setPeople(await registrations(ev.id)); } catch (e) { setPeopleError(e); } }, [ev]);

  const [tab, setTab] = useState<'overview' | 'people' | 'reports' | 'form' | 'team'>('overview');
  usePageHint(`${tab} tab`);
  // Students' attendance reports: loaded here so the tab can show how many are waiting.
  const [reports, setReports] = useState<IssueReport[] | null>(null);
  const loadReports = useCallback(async () => { if (!ev || ev.status === 'DRAFT') return; try { setReports(await issueReports(ev.id)); } catch { /* the tab just stays hidden */ } }, [ev]);
  // Old links and buttons point at #attendees and #registration: open the matching tab. ?tab= works too.
  useEffect(() => {
    const pick = () => {
      const h = window.location.hash; const q = new URLSearchParams(window.location.search).get('tab');
      if (h === '#attendees' || q === 'people') setTab('people');
      else if (h === '#registration' || q === 'form') setTab('form');
      else if (q === 'team') setTab('team');
      else if (h === '#reports' || q === 'reports') setTab('reports');
    };
    pick(); window.addEventListener('hashchange', pick); return () => window.removeEventListener('hashchange', pick);
  }, []);
  const gate = useLoginGate(`/events/${slug}/manage`);
  useEffect(() => { if (user) void load(); }, [user, load]);
  useEffect(() => { if (ev?.canManage) void loadPeople(); }, [ev?.id, ev?.canManage]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ev?.canManage) void loadReports(); }, [ev?.id, ev?.canManage]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return gate;
  // No connection: the door still opens, from the attendee list saved on this device.
  const savedDoor = error && !ev && isOffline(error) ? doorBySlug(slug) : null;
  if (savedDoor) return <DoorWorkspace offline ev={{ id: savedDoor.event.id, slug, status: savedDoor.event.status, draft: { title: savedDoor.event.title, startDate: savedDoor.event.startDate, timezone: savedDoor.event.timezone } }} />;
  if (error && !ev) return isNotFound(error) ? <NotFoundPanel title="No event at this address" body="It may have been removed, or the link is mistyped." href="/events/hosting" label="Your events" /> : <ErrorState error={error} onRetry={() => void load()} />;
  if (!ev) return <div className="mx-auto max-w-[1100px] px-4 pt-10"><SkeletonCard /></div>;
  // Event Helpers get the door and nothing else.
  if (!ev.canManage && ev.canScan) return <DoorWorkspace ev={ev} />;
  if (!ev.canManage) return <Notice eyebrow="Organize · Event workspace" title="Only the hosts can run this event." body="Community Volunteers and event helpers get the door scanner on event day. Everything else is for the hosting community’s team." actions={<Btn href={`/events/${slug}`}>Back to the event</Btn>} />;

  const phase = phaseOf(ev);
  const external = ev.draft.attendanceSource === 'EXTERNAL';
  const waitingApproval = (people ?? []).filter((p) => p.status === 'PENDING_APPROVAL').length;
  const openReports = (reports ?? []).filter((r) => r.status === 'SENT').length;
  const tabs: { value: typeof tab; label: string; count?: number }[] = [
    { value: 'overview', label: 'Overview' },
    ...(phase !== 'DRAFT' ? [{ value: 'people' as const, label: 'Attendees', count: waitingApproval || undefined }] : []),
    ...(reports?.length ? [{ value: 'reports' as const, label: 'Reports', count: openReports || undefined }] : []),
    { value: 'form', label: 'Registration form' },
    ...(phase !== 'CANCELLED' ? [{ value: 'team' as const, label: 'Team' }] : []),
  ];
  return (
    <>
    <PageHero compact id="workspace-h" eyebrow={<span className="flex flex-wrap items-center gap-3"><Link href={ev.community ? `/communities/${ev.community.slug}/manage?tab=events` : '/events'} className="inline-flex items-center gap-1.5 hover:underline"><ArrowLeft size={17} />{ev.community?.name ?? 'Back'}</Link><span className={`inline-flex items-center gap-1.5 rounded-none px-2.5 py-0.5 text-[12.5px] font-semibold ${phase === 'LIVE' ? 'bg-coral text-[#190A38]' : phase === 'CANCELLED' ? 'bg-mist text-muted' : 'bg-tint text-green-text'}`}> {phase === 'LIVE' ? <span className="size-1.5 animate-pulse rounded-full bg-[#190A38]" /> : null}{phase === 'LIVE' && new Date(ev.draft.startDate).getTime() > Date.now() ? 'Doors open' : PHASE_LABEL[phase]}{external ? ' · external listing' : ''} </span></span>}
      title={ev.draft.title}
      lead={<>{fmtWhen(ev.draft.startDate, ev.draft.timezone)} · {ev.draft.mode === 'VIRTUAL' ? 'Online' : ev.draft.venue}</>}
      actions={<>
          <Btn kind="secondary" href={`/events/${ev.slug}`}><ExternalLink size={15} />View page</Btn>
          {phase !== 'AFTER' && phase !== 'CANCELLED' ? <Btn kind="secondary" href={`/events/${ev.slug}/edit`}><Pencil size={15} />Edit</Btn> : null}
          {/* Running it again matters once it's over; before then it's in Your events too. */}
          {phase === 'AFTER' || phase === 'CANCELLED' ? <CloneButton eventId={ev.id} /> : null}
          <CopyLink slug={ev.slug} />
          {/* Promotion only makes sense while people can still come. */}
          {ev.status !== 'DRAFT' && phase !== 'AFTER' && phase !== 'CANCELLED' ? <WhatsAppShare ev={ev} /> : null}
          {ev.status !== 'DRAFT' && phase !== 'AFTER' && phase !== 'CANCELLED' ? <Captions ev={ev} /> : null}
          {ev.status !== 'DRAFT' ? <ReportDownloads ev={ev} /> : null}
      </>} />
    {/* Tabs, like the community workspace: each part of running an event has its own page. */}
    <div className="light sticky top-[var(--nav-h)] z-20 border-b-2 border-night bg-sand text-night">
      <nav aria-label="Event workspace" className="shell-w no-bar flex gap-6 overflow-x-auto">
        {tabs.map((t) => (
          <button key={t.value} type="button" onClick={() => setTab(t.value)} aria-pressed={tab === t.value} className={`relative shrink-0 py-3.5 font-mono text-[12.5px] whitespace-nowrap ${tab === t.value ? 'font-semibold text-night' : 'text-[#5B4F78] hover:text-night'}`}>
            {t.label}{t.count ? <span className="ml-1.5 inline-grid h-5 min-w-5 place-items-center bg-coral px-1.5 text-[11.5px] text-[#190A38]">{t.count}</span> : null}
            {tab === t.value ? <m.span layoutId="event-tab" className="absolute inset-x-0 bottom-0 h-[3px] bg-night" transition={spring.snap} /> : null}
          </button>
        ))}
      </nav>
    </div>
    <div className="shell-w flex flex-col gap-6 pt-8 pb-20">
      {tab === 'overview' ? <>
      {phase === 'DRAFT' ? <div className="rounded-none border-2 border-dashed border-line p-8 text-center"><p className="text-[16px]">This is a draft. Only your team can see it.</p><div className="mt-4 flex flex-wrap justify-center gap-2"><Btn href={`/events/${ev.slug}/edit`}>Finish and publish</Btn><DeleteEvent ev={ev} draft /></div></div> : null}
      {phase === 'CANCELLED' ? <div className="rounded-none bg-mist p-6"><b>Cancelled.</b> Students see: “{ev.cancellationReason}”</div> : null}
      {phase !== 'DRAFT' ? <EventInsights ev={ev} /> : null}
      {phase === 'BEFORE' && ev.draft.registrationPolicy === 'INVITE' ? <EventInvite ev={ev} /> : null}
      {phase === 'BEFORE' ? <Before ev={ev} people={people} reload={load} /> : null}
      {phase === 'LIVE' && !external ? <Live ev={ev} reloadPeople={loadPeople} reload={load} /> : null}
      {phase === 'LIVE' && external ? <p className="rounded-none bg-mist p-6">Happening now on {ev.draft.partnerRegistrationLabel || 'the partner site'}. Attendance is recorded there; after the event you can upload its report.</p> : null}
      {phase === 'AFTER' ? (external ? <ExternalAfter ev={ev} reload={load} reloadPeople={loadPeople} /> : <After ev={ev} people={people} reload={load} reloadPeople={loadPeople} />) : null}
      {openReports ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-none border-2 border-line bg-surface p-5">
          <div className="min-w-0"><h2 className="text-[16px] font-extrabold">{openReports === 1 ? '1 report from a student' : `${openReports} reports from students`}</h2><p className="mt-1 text-[15px] text-muted">Students who think their attendance record is wrong. Each one waits for your reply.</p></div>
          <Btn onClick={() => setTab('reports')}>Open reports</Btn>
        </section>
      ) : null}
      {phase !== 'DRAFT' && phase !== 'CANCELLED' ? <AutomationStatus ev={ev} phase={phase} /> : null}
      </> : null}
      {tab === 'team' ? <>
      {(phase === 'BEFORE' || phase === 'LIVE' || phase === 'AFTER') && !external ? <Helpers ev={ev} ended={phase === 'AFTER'} reloadPeople={loadPeople} /> : null}
      {phase !== 'CANCELLED' ? <EventTeamTools eventId={ev.id} /> : null}
      {phase !== 'CANCELLED' ? <EventNamedHosts eventId={ev.id} slug={ev.slug} /> : null}
      {phase !== 'CANCELLED' && !external ? <EventSpeakers eventId={ev.id} slug={ev.slug} /> : null}
      {phase !== 'CANCELLED' && !external ? <EventSponsors eventId={ev.id} slug={ev.slug} /> : null}
      </> : null}
      {tab === 'people' ? <>
      {phase !== 'DRAFT' ? <RegistrationManager ev={ev} people={people} phase={phase} reload={load} /> : null}
      {phase !== 'DRAFT' ? peopleError ? <div id="attendees"><ErrorState compact error={peopleError} onRetry={() => void loadPeople()} /></div> : <Attendees ev={ev} people={people} refresh={loadPeople} /> : null}
      </> : null}
      {tab === 'reports' ? <ReportsTab ev={ev} reports={reports ?? []} people={people} reload={loadReports} reloadPeople={loadPeople} openPeople={() => setTab('people')} /> : null}
      {tab === 'form' ? <RegistrationSettings key={ev.id} eventId={ev.id} initial={ev.draft.registrationQuestions} external={external} locked={phase === 'AFTER' || phase === 'CANCELLED'} onSaved={(questions) => setEv((current) => current ? { ...current, draft: { ...current.draft, registrationQuestions: questions } } : current)} /> : null}
    </div>
    </>
  );
}

/** The event's report: everyone as a spreadsheet, or a one-page summary to send a sponsor or faculty. */
function ReportDownloads({ ev }: { ev: Loaded }) {
  const [open, setOpen] = useState(false);
  const base = `${API_BASE_URL}/api/events/${encodeURIComponent(ev.id)}`;
  return (
    <>
      <Btn kind="secondary" size="sm" onClick={() => setOpen(true)}><Download size={15} />Download report</Btn>
      <Sheet open={open} onClose={() => setOpen(false)} title="Download the event report" width={480}>
        <div className="flex flex-col gap-3 px-5 pb-6">
          <a href={`${base}/report.csv`} download className="flex items-start gap-3 border-2 border-line bg-surface p-4 hover:bg-mist">
            <FileSpreadsheet size={22} className="mt-0.5 shrink-0" />
            <span><b className="block text-[16px]">Everyone, as a spreadsheet (CSV)</b><span className="text-[14px] text-muted">Name, email, school, department, answers to your questions, check-in and check-out times, and certificate IDs. Opens in Excel or Google Sheets. It holds personal details, so share it only with your team.</span></span>
          </a>
          <a href={`${base}/report.pdf`} download className="flex items-start gap-3 border-2 border-line bg-surface p-4 hover:bg-mist">
            <FileText size={22} className="mt-0.5 shrink-0" />
            <span><b className="block text-[16px]">One-page summary (PDF)</b><span className="text-[14px] text-muted">Registered, came, stayed to the end, certificates and the average rating, with the top schools and departments. No names, so it&apos;s fine to send a sponsor or your faculty.</span></span>
          </a>
        </div>
      </Sheet>
    </>
  );
}

/** "Write a caption": three ready-to-post texts from the event's details, written by the site's AI (or a template). */
function Captions({ ev }: { ev: Loaded }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [caps, setCaps] = useState<EventCaptions | null>(null);
  const [edit, setEdit] = useState<Record<'whatsapp' | 'x' | 'instagram', string>>({ whatsapp: '', x: '', instagram: '' });
  // The message people send when they share the event from its page; '' means the default one.
  const [shared, setShared] = useState(ev.shareCaption);
  const [saving, setSaving] = useState(false);
  async function saveForSharing(text: string) {
    setSaving(true);
    try { setShared(await saveShareCaption(ev.id, text)); toast(text ? 'People who share your event will now send this message' : 'Sharing is back to the default message'); }
    catch (e) { toast(e instanceof Error ? e.message : 'The message couldn\u2019t be saved'); }
    finally { setSaving(false); }
  }
  async function write() {
    setBusy(true);
    try { const c = await eventCaptions(ev.id); setCaps(c); setEdit({ whatsapp: c.whatsapp, x: c.x, instagram: c.instagram }); }
    catch (e) { toast(e instanceof Error ? e.message : 'The captions couldn\u2019t be written. Try again in a minute.'); }
    finally { setBusy(false); }
  }
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => toast('Caption copied'));
  const rows: [keyof typeof edit, string, number][] = [['whatsapp', 'WhatsApp', 7], ['x', 'X (Twitter)', 4], ['instagram', 'Instagram', 7]];
  return (
    <>
      <Btn kind="secondary" size="sm" onClick={() => { setOpen(true); if (!caps && !busy) void write(); }}><Sparkles size={15} />Write a caption</Btn>
      <Sheet open={open} onClose={() => setOpen(false)} title="Captions for your event" width={560}>
        <div className="flex flex-col gap-4 px-5 pb-6">
          <div className="flex flex-col gap-2 border-b-2 border-line pb-4">
            <p className="text-[14px] text-muted">{shared ? 'When people share your event from its page, they send your saved WhatsApp message below.' : 'When people share your event from its page, they send a standard message: the title, date, place and link. Pick “Use when people share” on the WhatsApp caption to use yours instead.'}</p>
            {shared ? <Btn kind="secondary" size="sm" onClick={() => void saveForSharing('')} disabled={saving}>Use the standard message</Btn> : null}
          </div>
          <p className="text-[14px] text-muted">Written from your event&apos;s title, time, place and description. Check them and change anything before you post.{caps?.source === 'template' ? ' The AI writer isn\u2019t available right now, so these are simple ready-made versions.' : ''}</p>
          {busy && !caps ? [0, 1, 2].map((i) => <div key={i} className="shimmer h-28 rounded-none" />) : caps ? rows.map(([k, label, lines]) => (
            <div key={k} className="flex flex-col gap-2 border-2 border-line bg-surface p-3">
              <div className="flex items-center justify-between gap-2"><b className="text-[15px]">{label}</b>{k === 'x' ? <small className={`font-mono text-[11.5px] ${edit.x.length > 280 ? 'text-coral-text' : 'text-muted'}`}>{edit.x.length}/280</small> : null}</div>
              <textarea value={edit[k]} onChange={(e) => setEdit((x) => ({ ...x, [k]: e.target.value }))} rows={lines} aria-label={`${label} caption`} className="w-full resize-y border-2 border-line bg-paper px-3 py-2 text-[15px] outline-none focus:border-night" />
              <div className="flex flex-wrap gap-2">
                <Btn kind="secondary" size="sm" onClick={() => copy(edit[k])}><Copy size={14} />Copy</Btn>
                {k === 'whatsapp' ? <Btn size="sm" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(edit.whatsapp)}`, '_blank', 'noopener,noreferrer')}><Megaphone size={14} />Post on WhatsApp</Btn> : null}
                {k === 'whatsapp' ? <Btn kind="secondary" size="sm" disabled={saving || !edit.whatsapp.trim() || edit.whatsapp.trim() === shared} onClick={() => void saveForSharing(edit.whatsapp)}>{edit.whatsapp.trim() === shared ? 'Used when people share' : 'Use when people share'}</Btn> : null}
              </div>
            </div>
          )) : null}
          <Btn kind="secondary" onClick={() => void write()} disabled={busy}>{busy ? 'Writing…' : caps ? 'Write new ones' : 'Write captions'}</Btn>
        </div>
      </Sheet>
    </>
  );
}

/** Most campus announcements go out on WhatsApp: a ready-made message with the date, place and link. */
function WhatsAppShare({ ev }: { ev: Loaded }) {
  const href = () => {
    const where = ev.draft.mode === 'VIRTUAL' ? 'Online' : ev.draft.venue;
    const text = [`*${ev.draft.title}*`, [fmtWhen(ev.draft.startDate, ev.draft.timezone), where].filter(Boolean).join(' · '), `Register on Kintriva: ${eventShareUrl(ev.slug)}`].join('\n');
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  };
  return <Btn kind="secondary" size="sm" onClick={() => window.open(href(), '_blank', 'noopener,noreferrer')}><Megaphone size={15} />Share on WhatsApp</Btn>;
}

function CopyLink({ slug }: { slug: string }) {
  const toast = useToast();
  return <Btn kind="secondary" size="sm" onClick={() => void navigator.clipboard.writeText(eventShareUrl(slug)).then(() => toast('Link copied'))}><Copy size={15} />Copy link</Btn>;
}

function CloneButton({ eventId }: { eventId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function clone() {
    setBusy(true);
    try {
      const next = await cloneEvent(eventId);
      router.push(`/events/${next.slug}/edit`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Unable to make a draft');
      setBusy(false);
    }
  }
  return <Btn kind="secondary" size="sm" onClick={() => void clone()} disabled={busy}><CopyPlus size={15} />{busy ? 'Creating…' : 'Run again'}</Btn>;
}

function EventInvite({ ev }: { ev: Loaded }) {
  const toast = useToast();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  async function copy() {
    setBusy(true);
    try {
      const result = await eventInviteLink(ev.id);
      const url = `${window.location.origin}/events/${result.slug}?invite=${result.inviteToken}`;
      setLink(url);
      await navigator.clipboard.writeText(url);
      toast('Private invitation link copied');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to create the link'); }
    finally { setBusy(false); }
  }
  return (
    <section className="flex flex-col gap-3 rounded-none border-2 border-line bg-surface p-5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1"><h2 className="text-[16px] font-extrabold">Invite-only event</h2><p className="mt-1 text-[15px] text-muted">Only people with this private link can register. Share it directly or copy it again later.</p>{link ? <p className="mt-2 truncate font-mono text-[13px] text-muted">{link}</p> : null}</div>
      <Btn kind="secondary" onClick={() => void copy()} disabled={busy}><Copy size={16} />{busy ? 'Creating…' : 'Copy invite link'}</Btn>
    </section>
  );
}

function EventInsights({ ev }: { ev: Loaded }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof eventAnalytics>> | null>(null);
  useEffect(() => { eventAnalytics(ev.id).then(setData).catch(() => undefined); }, [ev.id]);
  if (!data) return null;
  const phase = phaseOf(ev);
  // Before the event with nobody registered, a row of zeros tells the organizer nothing.
  if (phase === 'BEFORE' && !data.registrationCount) return null;
  const registrationRate = ev.draft.capacity ? Math.min(100, Math.round((data.registrationCount / ev.draft.capacity) * 100)) : null;
  const attendanceValue = phase === 'BEFORE' ? 'Not started'
    : phase === 'LIVE' && !data.averageAttendanceDuration ? 'Tracking'
    : `${data.averageAttendanceDuration}m`;
  const attendanceSub = phase === 'BEFORE'
    ? data.waitlistCount ? `${data.waitlistCount} waitlisted` : 'Available after check-in begins'
    : phase === 'LIVE'
      ? `${data.checkedInCount} currently checked in`
      : data.waitlistCount ? `${data.waitlistCount} were waitlisted` : `${data.completedCount} completed`;
  return (
    <section className="rounded-none border-2 border-line bg-surface p-5">
      <div className="mb-4 flex items-center gap-2"><TrendingUp size={18} className="text-green-text" /><h2 className="text-[16px] font-extrabold">Event performance</h2></div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Insight label="Registrations" value={data.registrationCount} sub={registrationRate === null ? 'No capacity limit' : `${registrationRate}% of capacity`} />
        <Insight label="Check-in rate" value={`${data.checkInRate}%`} sub={`${data.checkedInCount} checked in`} />
        <Insight label="Completion rate" value={`${data.completionRate}%`} sub={`${data.completedCount} completed`} />
        <Insight label="Avg. attendance" value={attendanceValue} sub={attendanceSub} />
      </div>
    </section>
  );
}

function AutomationStatus({ ev, phase }: { ev: Loaded; phase: Phase }) {
  const steps = [
    { icon: BellRing, title: 'Registration reminders', body: 'Saved-event and registered-attendee reminders run automatically.', state: phase === 'BEFORE' ? 'active' : 'done' },
    { icon: Clock3, title: 'Last-call and doors open', body: 'Attendees receive a final reminder and online check-in prompt.', state: phase === 'BEFORE' ? 'next' : phase === 'LIVE' ? 'active' : 'done' },
    { icon: FileCheck2, title: 'Attendance review', body: ev.finalizesAt ? `If untouched, attendance is finalized ${fmtWhen(ev.finalizesAt, ev.draft.timezone)}.` : 'External events wait for the attendance report.', state: phase === 'AFTER' && !ev.finalizedAt ? 'active' : phase === 'AFTER' ? 'done' : 'next' },
    { icon: Sparkles, title: 'Attendee wrap-up', body: 'Stamps, certificates, thank-you messages and ratings unlock after finalization.', state: ev.finalizedAt ? 'done' : 'next' },
  ] as const;
  return (
    <details className="group rounded-none border-2 border-line bg-surface open:p-5">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4">
        <span className="grid size-9 place-items-center rounded-full bg-tint text-green-text"><Sparkles size={17} /></span>
        <span className="min-w-0 flex-1"><b className="block text-[16px]">Automations</b><small className="block text-[12.5px] text-muted">Reminder, check-in and wrap-up workflows are active</small></span>
        <span className="rounded-none bg-tint px-2.5 py-1 text-[11.5px] font-semibold text-green-text">Running</span>
      </summary>
      <ol className="mt-5 grid gap-2 sm:grid-cols-2">
        {steps.map(({ icon: Icon, title, body, state }) => (
          <li key={title} className="flex gap-3 rounded-2xl bg-mist p-3.5">
            <span className={`grid size-9 shrink-0 place-items-center rounded-full ${state === 'active' ? 'bg-green text-white' : state === 'done' ? 'bg-tint text-green-text' : 'border border-line bg-surface text-muted'}`}>{state === 'done' ? <Check size={16} /> : <Icon size={16} />}</span>
            <span className="min-w-0"><b className="block text-[15px]">{title}</b><small className="mt-0.5 block text-[12px] leading-snug text-muted">{body}</small></span>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Insight({ label, value, sub }: { label: string; value: number | string; sub: string }) {
  return <div className="min-w-0 rounded-2xl bg-mist p-3.5"><b className="block font-display text-[20px] tabular-nums">{value}</b><span className="block truncate text-[14px] font-semibold">{label}</span><small className="mt-1 block text-[11.5px] text-muted">{sub}</small></div>;
}

function RegistrationManager({ ev, people, phase, reload }: { ev: Loaded; people: AttendanceRecord[] | null; phase: Phase; reload: () => Promise<unknown> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const external = ev.draft.attendanceSource === 'EXTERNAL';
  const list = people ?? [];
  const confirmed = list.filter((p) => ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE'].includes(p.status)).length;
  const pending = list.filter((p) => p.status === 'PENDING_APPROVAL').length;
  const waitlisted = list.filter((p) => p.status === 'WAITLISTED').length;
  const completedRequired = list.filter((p) => ev.draft.registrationQuestions.length ? submissionProgress(p, ev.draft.registrationQuestions).missingRequired === 0 : true).length;
  const hasRequired = ev.draft.registrationQuestions.some((q) => q.required);
  const answerRate = list.length ? Math.round((completedRequired / list.length) * 100) : 0;
  const closed = ev.draft.registrationClosed;
  async function toggle() {
    setBusy(true);
    try { await setRegistrationClosed(ev.id, !closed); toast(closed ? 'Registration reopened' : 'Registration closed'); await reload(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to change registration'); }
    finally { setBusy(false); }
  }
  if (external) return null;
  return (
    <section className="flex flex-col gap-4 rounded-none border-2 border-line bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="flex items-center gap-2 text-[17px] font-extrabold"><ClipboardCheck size={20} />Registration control</h2><p className="mt-1 text-[15px] text-muted">Manage access, queues and submitted answers from one place.</p></div>
        {phase !== 'AFTER' && phase !== 'CANCELLED' ? (
          <button type="button" role="switch" aria-checked={!closed} disabled={busy} onClick={() => void toggle()} className={`inline-flex h-11 items-center gap-2 rounded-2xl px-3.5 text-[15px] font-semibold transition-colors disabled:opacity-50 ${closed ? 'bg-mist text-muted' : 'bg-tint text-green-text'}`}>
            <span className={`relative h-6 w-10 rounded-full ${closed ? 'bg-line' : 'bg-green'}`}><span className={`absolute top-1 size-4 rounded-full bg-white transition-transform ${closed ? 'left-1' : 'left-5'}`} /></span>{busy ? 'Saving…' : closed ? 'Registration closed' : 'Registration open'}
          </button>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Insight label="Confirmed" value={confirmed} sub={ev.draft.capacity ? `${Math.max(0, ev.draft.capacity - confirmed)} places remaining` : 'No capacity limit'} />
        <Insight label="Needs approval" value={pending} sub={pending ? 'Review in attendee queue' : 'Queue is clear'} />
        <Insight label="Waitlisted" value={waitlisted} sub={ev.draft.waitlistEnabled ? 'Waitlist is enabled' : 'Waitlist is disabled'} />
        <Insight label="Required answers" value={hasRequired ? `${answerRate}%` : '—'} sub={hasRequired ? `${completedRequired} complete of ${list.length}` : 'No required questions'} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Btn kind="secondary" size="sm" onClick={() => { window.location.hash = "attendees"; }}><Users size={15} />Review registrations</Btn>
        {pending ? <Btn kind="secondary" size="sm" onClick={() => { window.location.hash = "attendees"; }}><UserCheck size={15} />Approve requests ({pending})</Btn> : null}
        <Btn kind="secondary" size="sm" onClick={() => { window.location.hash = "registration"; }}><ClipboardCheck size={15} />Edit registration form</Btn>
        <Btn kind="secondary" size="sm" href={`/events/${ev.slug}/edit`}><Pencil size={15} />Edit capacity & access</Btn>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-line pt-3 text-[12.5px] text-muted">
        <span className="inline-flex items-center gap-1.5"><LockKeyhole size={14} />{ev.draft.registrationPolicy === 'INVITE' ? 'Invite only' : ev.draft.registrationPolicy === 'APPROVAL' ? 'Approval required' : 'Open registration'}</span>
        <span className="inline-flex items-center gap-1.5"><Clock3 size={14} />{ev.draft.registrationDeadline ? `Closes ${fmtWhen(ev.draft.registrationDeadline, ev.draft.timezone)}` : 'No registration deadline'}</span>
        <span>{ev.draft.registrationQuestions.length} custom question{ev.draft.registrationQuestions.length === 1 ? '' : 's'}</span>
      </div>
    </section>
  );
}

/** A progress ring that fills with a spring. */
function Ring({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max ? Math.min(1, value / max) : 0;
  const r = 52; const c = 2 * Math.PI * r;
  return (
    <div className="relative grid size-[132px] shrink-0 place-items-center">
      <svg viewBox="0 0 120 120" className="absolute inset-0 -rotate-90"><circle cx="60" cy="60" r={r} fill="none" stroke="var(--mist)" strokeWidth="10" />
        <m.circle cx="60" cy="60" r={r} fill="none" stroke="var(--green-text)" strokeWidth="10" strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - (max ? pct : 0.02)) }} transition={spring.soft} /></svg>
      <span className="text-center"><b className="block font-display text-[21px] leading-none"><CountUp to={value} /></b><small className="text-[12px] text-muted">{label}</small></span>
    </div>
  );
}

/**
 * Delete a draft, or a published event nobody has registered for yet. Once someone has registered,
 * organizers cancel instead, so those students are told why.
 */
function DeleteEvent({ ev, draft }: { ev: Loaded; draft?: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn kind="ghost" onClick={() => setOpen(true)}><Trash2 size={16} />{draft ? 'Delete draft' : 'Delete event'}</Btn>
      <ConfirmSheet open={open} onClose={() => setOpen(false)} title={draft ? 'Delete this draft?' : 'Delete this event?'} confirmLabel={draft ? 'Delete draft' : 'Delete event'}
        body={draft ? <>This removes <b>{ev.draft.title}</b> for good.</> : <>Nobody has registered yet, so nobody is told. <b>{ev.draft.title}</b> leaves the events list and your community page for good.</>}
        onConfirm={async () => { await deleteDraft(ev.id); toast(draft ? 'Draft deleted' : 'Event deleted'); router.push('/events/hosting'); }} />
    </>
  );
}

/* ── Before ──────────────────────────────────────────────────────── */
function Before({ ev, people, reload }: { ev: Loaded; people: AttendanceRecord[] | null; reload: () => Promise<unknown> }) {
  const toast = useToast();
  const [sheet, setSheet] = useState<'update' | 'cancel' | null>(null);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const going = people === null ? ev.registrationCount : people.filter((p) => ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE'].includes(p.status)).length;
  async function send() {
    setBusy(true);
    try { const r = await sendUpdate(ev.id, subject.trim(), message.trim()); toast(`Sent to ${r.recipients} registered student${r.recipients === 1 ? '' : 's'}`); setSheet(null); setSubject(''); setMessage(''); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to send'); } finally { setBusy(false); }
  }
  async function cancel() {
    setBusy(true);
    try { await cancelEvent(ev.id, reason.trim()); toast('Event cancelled. Registered students were told why'); setSheet(null); await reload(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to cancel'); } finally { setBusy(false); }
  }
  const field = 'w-full rounded-2xl border-2 border-line bg-surface px-4 py-3 text-[16px] outline-none focus:border-green-text';
  const updateTemplates = [
    ['Reminder', `Reminder: ${ev.draft.title}`, 'A reminder that the event is coming up. Please arrive on time and bring what you need.'],
    ['Venue update', `Venue update: ${ev.draft.title}`, 'The event venue has changed. Check the event page for the latest location before you travel.'],
    ['Registration closing', `Last call: ${ev.draft.title}`, 'Registration is closing soon. If you already confirmed your place, no action is needed.'],
  ] as const;
  return (
    <section className="flex flex-col gap-5 rounded-none border-2 border-line bg-surface p-5 sm:flex-row sm:items-center">
      {ev.draft.attendanceSource === 'GUILDOS' ? <Ring value={going} max={ev.draft.capacity} label={ev.draft.capacity ? `of ${ev.draft.capacity} places` : 'confirmed'} /> : null}
      <div className="flex flex-1 flex-col gap-3">
        <p className="text-[16px]">{ev.draft.attendanceSource === 'EXTERNAL' ? <>Students register on {ev.draft.partnerRegistrationLabel || 'the partner site'}. This page is a listing.</> : <>Registration is open{ev.draft.registrationDeadline ? ` until ${fmtWhen(ev.draft.registrationDeadline)}` : ''}. The door scanner appears here two hours before the start.</>}</p>
        {ev.draft.attendanceSource === 'GUILDOS' ? <p className="text-[14px] text-muted">Automatic reminders are enabled for registered students. Saved-event reminders also run for people who have not registered yet.</p> : null}
        <div className="flex flex-wrap gap-2">
          {ev.draft.attendanceSource === 'GUILDOS' && ev.registrationCount > 0 ? <Btn onClick={() => setSheet('update')}><Megaphone size={16} />Send update to registered students</Btn> : null}
          <Btn kind="secondary" onClick={() => setSheet('cancel')}><Ban size={16} />Cancel event</Btn>
          {ev.registrationCount === 0 ? <DeleteEvent ev={ev} /> : null}
        </div>
      </div>
      <Sheet open={sheet === 'update'} onClose={() => setSheet(null)} title="Send an update">
        <div className="flex flex-col gap-3 px-5 pb-6">
          <p className="text-[15px] text-muted">Goes to everyone registered, as a notification and email. Use it for venue changes and reminders.</p>
          <div><span className="mb-2 block text-[12.5px] font-semibold text-muted">Start from a template</span><div className="flex flex-wrap gap-2">{updateTemplates.map(([label, nextSubject, nextMessage]) => <button key={label} type="button" onClick={() => { setSubject(nextSubject); setMessage(nextMessage); }} className="rounded-none border-2 border-line px-3 py-1.5 text-[14px] font-semibold hover:bg-mist">{label}</button>)}</div></div>
          <input className={field} value={subject} maxLength={120} onChange={(e) => setSubject(e.target.value)} placeholder="Subject, e.g. Venue moved to LT 3" aria-label="Subject" />
          <textarea className={`${field} min-h-[120px]`} value={message} maxLength={2000} onChange={(e) => setMessage(e.target.value)} placeholder="Your message" aria-label="Message" />
          <p className="rounded-xl bg-mist px-3 py-2 text-[12.5px] text-muted">This sends to <b>{going}</b> confirmed registered student{going === 1 ? '' : 's'} by in-app notification and email.</p>
          <Btn wide size="lg" onClick={() => void send()} disabled={busy || subject.trim().length < 3 || message.trim().length < 5}>{busy ? 'Sending…' : 'Send update'}</Btn>
        </div>
      </Sheet>
      <Sheet open={sheet === 'cancel'} onClose={() => setSheet(null)} title="Cancel event">
        <div className="flex flex-col gap-3 px-5 pb-6">
          <p className="text-[16px]">Cancelling tells everyone registered and shows your reason on the event page. It can&apos;t be undone.</p>
          <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Public reason<Req /></span><textarea className={`${field} min-h-[90px]`} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="e.g. The hall booking fell through. We'll share a new date soon." /></label>
          <Btn wide size="lg" onClick={() => void cancel()} disabled={busy || reason.trim().length < 10} className="!bg-[var(--danger)] !shadow-none text-white hover:!bg-[var(--danger-hover)]">{busy ? 'Cancelling…' : 'Cancel event'}</Btn>
        </div>
      </Sheet>
    </section>
  );
}

/* ── Live ────────────────────────────────────────────────────────── */
function Live({ ev, reloadPeople, reload }: { ev: Loaded; reloadPeople: () => Promise<void>; reload: () => Promise<unknown> }) {
  const toast = useToast();
  const [counts, setCounts] = useState<LiveCounts | null>(null);
  const [scanning, setScanning] = useState(false);
  const [mode, setMode] = useState<'in' | 'out'>('in');
  const [extending, setExtending] = useState(false);
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(t); }, []);
  // Same rule as the server: an event over more than one calendar day (in its own time zone) runs day by day.
  const tz = ev.draft.timezone || undefined;
  const dayKey = (v: string) => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(v)); } catch { return new Date(v).toDateString(); } };
  const spanMs = ev.draft.startDate && ev.draft.endDate ? new Date(ev.draft.endDate).getTime() - new Date(ev.draft.startDate).getTime() : 0;
  // Past midnight but under 24 hours is still one event (same rule as the server).
  const multiDay = ((ev.draft as { days?: unknown[] }).days?.length ?? 0) > 1 || (spanMs >= 86_400_000 && dayKey(ev.draft.startDate) !== dayKey(ev.draft.endDate));
  const endMs = new Date(ev.draft.endDate).getTime();
  const running = ['CHECK_IN', 'CHECK_OUT'].includes(ev.status);
  const beforeEnd = now < endMs;
  async function extend(minutes: number) {
    setBusy(true);
    try { await extendEventEnd(ev.id, minutes); await reload(); setExtending(false); toast(`Moved the end time ${minutes} minutes later`); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to extend the event'); }
    finally { setBusy(false); }
  }
  const online = ev.draft.mode === 'VIRTUAL' || ev.draft.mode === 'HYBRID';
  async function endNow() {
    await endEventNow(ev.id); await reload(); await refresh(); setMode('out');
    toast('Event ended. The scanner now checks people out.');
  }
  const refresh = useCallback(async () => {
    const next = await liveCounts(ev.id);
    let changed = false;
    setCounts((cur) => { changed = !cur || cur.checkedIn !== next.checkedIn || cur.checkedOut !== next.checkedOut; return next; });
    return changed;
  }, [ev.id]);
  useEffect(() => { void refresh().catch(() => undefined); }, [refresh]);
  usePoll(refresh, 5000, !scanning); // every 5 s while visible; paused while the tab is hidden

  async function open(status: 'CHECK_IN' | 'CHECK_OUT') {
    try { await openAttendance(ev.id, status); await reload(); await refresh(); setMode(status === 'CHECK_OUT' ? 'out' : 'in'); toast(status === 'CHECK_OUT' ? 'Check-out started. The scanner now checks people out.' : 'Check-in is open'); } catch (e) { toast(e instanceof Error ? e.message : 'Unable to open attendance'); }
  }
  const notOpen = ev.status === 'PUBLISHED';
  return (
    <section className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-3">
        {([['Checked in', counts?.checkedIn], ['Checked out', counts?.checkedOut], ['Not yet arrived', counts?.pendingArrivals]] as const).map(([k, v]) => (
          <div key={k} className="rounded-2xl border-2 border-line bg-surface p-4"><b className="font-display text-[22px] tabular-nums">{v === undefined ? '–' : <CountUp to={v} />}</b><span className="block text-[14px] text-muted">{k}</span></div>
        ))}
      </div>
      {notOpen ? (
        <div className="flex flex-wrap items-center gap-3 rounded-none border-2 border-line bg-surface p-5"><p className="flex-1 text-[16px]">Check-in opens by itself 30 minutes before the start.{online ? ' Online attendees can join from 15 minutes before it.' : ' To let people in sooner, open it now.'}</p><Btn onClick={() => void open('CHECK_IN')}>Open check-in now</Btn></div>
      ) : ev.draft.mode === 'VIRTUAL' ? (
        <p className="flex items-start gap-2.5 border-2 border-line bg-surface p-5 text-[16px]"><Globe size={20} className="mt-0.5 shrink-0" /><span>Online attendees check themselves in when they tap <b>Check in and join</b> on the event page, and check out there after the end time.</span></p>
      ) : (
        <m.button type="button" whileTap={{ scale: 0.97 }} onClick={() => { setMode(ev.status === 'CHECK_OUT' ? 'out' : 'in'); setScanning(true); }} className="flex items-center justify-center gap-3 rounded-none bg-green py-6 text-[17px] font-extrabold text-white shadow-lift"><QrCode size={28} />Open scanner</m.button>
      )}
      {running && !multiDay ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-2 border-line bg-surface px-4 py-3 text-[15px]">
          <span className="inline-flex items-center gap-1.5 text-muted"><Clock3 size={15} />{beforeEnd ? `Ends ${fmtTime(ev.draft.endDate, ev.draft.timezone)}` : `Ended ${fmtTime(ev.draft.endDate, ev.draft.timezone)}`}{beforeEnd && ev.draft.checkOutRequired && ev.status === 'CHECK_IN' ? ' · check-out opens then' : ''}</span>
          {ev.status === 'CHECK_IN' && !(counts?.checkedOut) ? <button type="button" onClick={() => setExtending(true)} className="font-semibold text-green-text hover:underline">Running late? Extend</button> : null}
          {beforeEnd ? <button type="button" onClick={() => setEnding(true)} className="font-semibold text-green-text hover:underline">Finished early? End now</button> : null}
        </div>
      ) : null}
      {ev.status === 'CHECK_IN' && ev.draft.checkOutRequired && (multiDay || !beforeEnd) ? <button type="button" onClick={() => void open('CHECK_OUT')} className="w-fit text-[15px] font-semibold text-green-text hover:underline">Start check-out (people are leaving)</button> : null}
      <Sheet open={extending} onClose={() => setExtending(false)} title="Move the end time later" width={440}>
        <div className="flex flex-col gap-4 px-5 pb-6">
          <p className="text-[15px] text-muted">The event now ends {fmtTime(ev.draft.endDate, ev.draft.timezone)}. Check-out and certificates follow the new time. You can only do this before anyone checks out.</p>
          <div className="grid grid-cols-2 gap-2">
            {[15, 30, 60, 90].map((min) => <Btn key={min} kind="secondary" disabled={busy} onClick={() => void extend(min)}>{min < 60 ? `${min} minutes` : `${min / 60 === 1 ? '1 hour' : '1½ hours'}`}</Btn>)}
          </div>
        </div>
      </Sheet>
      <ConfirmSheet open={ending} onClose={() => setEnding(false)} title="End the event now?" danger={false} confirmLabel="End event now"
        body="The end time becomes now. Check-in closes and check-out starts, so you can scan people out. Use this when the event finished early."
        onConfirm={async () => { await endNow(); setEnding(false); }} />
      <Sheet open={scanning} onClose={() => { setScanning(false); void reloadPeople(); }} title="Scanner" width={520}>
        <div className="flex flex-col gap-4 px-5 pb-6">
          <div role="radiogroup" aria-label="Scan mode" className="flex rounded-none border-2 border-night bg-surface p-1">
            {(['in', 'out'] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={mode === v} onClick={() => setMode(v)} disabled={v === 'out' && ev.status !== 'CHECK_OUT'} className={`relative h-10 flex-1 rounded-none text-[15px] font-semibold disabled:opacity-40 ${mode === v ? 'text-paper' : 'text-muted'}`}>
                {mode === v ? <m.span layoutId="scan-mode" className="absolute inset-0 rounded-none bg-ink" transition={spring.snap} /> : null}<span className="relative">{v === 'in' ? 'Check-in' : 'Check-out'}</span>
              </button>
            ))}
          </div>
          {scanning ? <Scanner eventId={ev.id} mode={mode} onScanned={() => void refresh()} /> : null}
          <p className="text-[14px] text-muted">{counts ? `${counts.checkedIn} in · ${counts.checkedOut} out · ${counts.pendingArrivals} not yet arrived` : ''}</p>
        </div>
      </Sheet>
    </section>
  );
}

/* ── After ───────────────────────────────────────────────────────── */
function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4">
      <m.span animate={{ scale: done ? [1, 1.25, 1] : 1 }} transition={{ duration: 0.35 }} className={`grid size-9 shrink-0 place-items-center rounded-full font-extrabold ${done ? 'bg-green text-white' : 'bg-mist text-muted'}`}>
        <AnimatePresence mode="wait" initial={false}>{done ? <m.span key="d" initial={{ scale: 0, rotate: -45 }} animate={{ scale: 1, rotate: 0 }} transition={spring.bouncy}><Check size={18} strokeWidth={3} /></m.span> : <m.span key="n">{n}</m.span>}</AnimatePresence>
      </m.span>
      <div className="flex min-w-0 flex-1 flex-col gap-2 pb-6"><b className={`text-[16px] ${done ? 'text-muted' : ''}`}>{title}</b>{children}</div>
    </li>
  );
}

function After({ ev, people, reload, reloadPeople }: { ev: Loaded; people: AttendanceRecord[] | null; reload: () => Promise<unknown>; reloadPeople: () => Promise<void> }) {
  const toast = useToast();
  const [fixing, setFixing] = useState<AttendanceRecord | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [party, setParty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<number | null>(null);
  const [ratings, setRatings] = useState<Ratings | null>(null);
  const [audit, setAudit] = useState<AttendanceCorrection[]>([]);
  const finalized = Boolean(ev.finalizedAt);
  const list = people ?? [];
  const incomplete = list.filter((p) => p.checkInAt && !p.checkOutAt && ['CHECKED_IN', 'PARTIAL_ATTENDANCE'].includes(p.status));
  const complete = list.filter((p) => p.checkInAt && (p.checkOutAt || !ev.draft.checkOutRequired) && !['PARTIAL_ATTENDANCE'].includes(p.status) && p.status !== 'CHECKED_IN').length;
  const noShows = list.filter((p) => !p.checkInAt && ['CONFIRMED', 'NO_SHOW', 'WAITLISTED'].includes(p.status)).length;
  const eligible = list.filter((p) => p.certificateEligible).length;
  const alreadyIssued = list.filter((p) => p.certificateIssued).length;
  useEffect(() => { eventRatings(ev.id).then(setRatings).catch(() => undefined); corrections(ev.id).then(setAudit).catch(() => undefined); }, [ev.id]);

  async function doFinalize() {
    setBusy(true);
    try { await finalize(ev.id); setConfirm(false); await reload(); await reloadPeople(); setParty(true); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to finalize'); } finally { setBusy(false); }
  }
  // Online attendees check themselves out; this catches the ones who closed the tab without doing it.
  const onlineOpen = (ev.draft.mode === 'VIRTUAL' || ev.draft.mode === 'HYBRID') && !finalized && ['CHECK_IN', 'CHECK_OUT'].includes(ev.status) && incomplete.length > 0;
  async function outOnline() {
    setBusy(true);
    try { const r = await checkOutOnline(ev.id); await reload(); await reloadPeople(); toast(r.checkedOut ? `Checked out ${r.checkedOut} online ${r.checkedOut === 1 ? 'attendee' : 'attendees'}` : 'Nobody was still checked in online'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to check out online attendees'); }
    finally { setBusy(false); }
  }
  async function issue() {
    setBusy(true);
    try { const r = await issueCertificates(ev.id); setIssued(r.totalCertificates); toast(`${r.issued} certificate${r.issued === 1 ? '' : 's'} issued`); await reloadPeople(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to issue'); } finally { setBusy(false); }
  }
  return (
    <section className="rounded-none border-2 border-line bg-surface p-5 sm:p-6">
      <h2 className="mb-5 text-[17px] font-extrabold">After the event</h2>
      <ol>
        <Step n={1} done={incomplete.length === 0} title="Review incomplete attendance">
          {incomplete.length ? (
            <>
              <p className="text-[15px] text-muted">{incomplete.length} {incomplete.length === 1 ? 'person' : 'people'} checked in but {incomplete.length === 1 ? 'was' : 'were'}n&apos;t scanned out. If you know when they left, correct it; every change is recorded with your reason.</p>
              {onlineOpen ? <div className="flex flex-wrap items-center gap-3 text-[15px]"><span className="flex-1">Online attendees who stayed to the end but didn&apos;t check out can be checked out together.</span><Btn size="sm" kind="secondary" disabled={busy} onClick={() => void outOnline()}>Check out everyone online</Btn></div> : null}
              <ul className="flex flex-col divide-y divide-line rounded-2xl border-2 border-line">
                {incomplete.map((p) => <li key={p.id} className="flex items-center gap-3 px-3 py-2.5"><Avatar name={p.name} size={32} /><span className="min-w-0 flex-1"><b className="block truncate text-[15px]">{p.name}</b><small className="text-muted">In {time(p.checkInAt)} · no check-out</small></span><Btn size="sm" kind="secondary" onClick={() => setFixing(p)}>Correct</Btn></li>)}
              </ul>
            </>
          ) : <p className="text-[15px] text-muted">Everyone who checked in was checked out.</p>}
          {audit.length ? <details className="text-[14px] text-muted"><summary className="cursor-pointer font-semibold">Corrections log ({audit.length})</summary><ul className="mt-2 flex flex-col gap-1">{audit.map((a) => <li key={a.id}>{fmtWhen(a.at)}: {a.kind === 'MANUAL' ? `check-out set to ${time(a.after)}` : 'attendance report applied'} · {a.previousStatus} → {a.status}{a.reason ? ` · “${a.reason}”` : ''}</li>)}</ul></details> : null}
        </Step>
        <Step n={2} done={finalized} title="Finalize attendance">
          {finalized ? <p className="text-[15px] text-muted">Finalized {fmtDate(ev.finalizedAt)}. Stamps are on attendees&apos; passports.</p> : (
            <>
              <p className="text-[15px] text-muted">Attendance only counts once you finalize it. Stamps appear on passports, and certificate eligibility is locked in.</p>
              {ev.finalizesAt ? <p className="text-[15px] font-semibold">If you don&apos;t, it&apos;s finalized automatically on {fmtWhen(ev.finalizesAt, ev.draft.timezone)}.</p> : null}
              <Btn className="self-start" onClick={() => setConfirm(true)}>Review and finalize</Btn>
            </>
          )}
        </Step>
        {ev.draft.certificateEnabled ? (
          <Step n={3} done={finalized && eligible > 0 && (issued ?? alreadyIssued) >= eligible} title="Issue certificates">
            <p className="text-[15px]"><b className="tabular-nums">{eligible}</b> eligible · <b className="tabular-nums"><CountUp to={issued ?? alreadyIssued} /></b> issued</p>
            {finalized && eligible > (issued ?? alreadyIssued) ? <Btn className="self-start" kind="gold" onClick={() => void issue()} disabled={busy}>Issue {eligible - (issued ?? alreadyIssued)} certificate{eligible - (issued ?? alreadyIssued) === 1 ? '' : 's'}</Btn>
              : !finalized ? <p className="text-[14px] text-muted">Finalize attendance first.</p> : null}
          </Step>
        ) : null}
        <Step n={ev.draft.certificateEnabled ? 4 : 3} done={Boolean(ratings?.count)} title="View ratings">
          {ratings?.count ? (
            <div className="flex flex-col gap-2">
              <p className="flex items-center gap-1.5 text-[16px]"><Star size={18} className="fill-gold text-gold" /><b>{ratings.average.toFixed(1)}</b><span className="text-muted">from {ratings.count} rating{ratings.count === 1 ? '' : 's'}</span></p>
              {ratings.comments.filter((c) => c.comment).slice(0, 5).map((c, i) => <blockquote key={i} className="rounded-xl bg-mist px-3 py-2 text-[15px]">“{c.comment}” <span className="text-muted">· {c.rating}★</span></blockquote>)}
            </div>
          ) : <p className="text-[15px] text-muted">Attendees are asked how it went after the event. Ratings show up here.</p>}
        </Step>
      </ol>

      <CorrectSheet ev={ev} person={fixing} onClose={() => setFixing(null)} onDone={async () => { setFixing(null); await reloadPeople(); setAudit(await corrections(ev.id).catch(() => [])); }} />
      <Sheet open={confirm} onClose={() => setConfirm(false)} title="Finalize attendance">
        <div className="flex flex-col gap-4 px-5 pb-6">
          <div className="grid grid-cols-3 gap-2 text-center">
            {([['Complete', complete], ['Incomplete', incomplete.length], ['No-shows', noShows]] as const).map(([k, v]) => <div key={k} className="rounded-2xl bg-mist p-3"><b className="block font-display text-[20px]">{v}</b><small className="text-muted">{k}</small></div>)}
          </div>
          <p className="text-[15px]">Complete attendees get their stamp{ev.draft.certificateEnabled ? ' and become eligible for a certificate' : ''}. Incomplete and no-show records are kept but don&apos;t count. {incomplete.length ? 'Correct missing check-outs first if you know when people left.' : ''}</p>
          <Btn wide size="lg" onClick={() => void doFinalize()} disabled={busy}>{busy ? 'Finalizing…' : 'Finalize attendance'}</Btn>
        </div>
      </Sheet>
            <Celebration open={party} onClose={() => setParty(false)} seal={<Stamp label={ev.draft.title.slice(0, 26)} center={<SealText>{"FINAL"}</SealText>} size={190} tilt={-8} />}
        title="Attendance finalized" body={<>Stamps are on attendees&apos; passports. {ev.draft.certificateEnabled ? 'Certificates go out to everyone who qualified; the Issue certificates step below shows how many.' : ''}</>} action={<Btn kind="gold" size="lg" onClick={() => setParty(false)}>Done</Btn>} />
    </section>
  );
}

function CorrectSheet({ ev, person, onClose, onDone }: { ev: Loaded; person: AttendanceRecord | null; onClose: () => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  // Default: the end time, rounded up to the minute (the input has no seconds; rounding down would land before the end).
  const endLocal = new Date(Math.ceil(new Date(ev.draft.endDate).getTime() / 60000) * 60000 + 3600_000).toISOString().slice(0, 16);
  const [at, setAt] = useState(endLocal);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (person) { setAt(endLocal); setReason(''); } }, [person, endLocal]);
  const field = 'w-full rounded-2xl border-2 border-line bg-surface px-4 py-3 text-[16px] outline-none focus:border-green-text';
  async function save() {
    if (!person) return;
    setBusy(true);
    try { const r = await correctCheckOut(ev.id, person.id, new Date(`${at}:00+01:00`).toISOString(), reason.trim()); toast(r.completed ? `${person.name}: complete` : `${person.name}: saved, still incomplete (left before the end)`); await onDone(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to save'); } finally { setBusy(false); }
  }
  return (
    <Sheet open={Boolean(person)} onClose={onClose} title="Correct check-out">
      <div className="flex flex-col gap-4 px-5 pb-6">
        <p className="text-[16px]"><b>{person?.name}</b> checked in at {time(person?.checkInAt ?? null)}. When did they leave?</p>
        <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Left at (Lagos time)<Req /></span><input type="datetime-local" className={field} value={at} onChange={(e) => setAt(e.target.value)} /></label>
        <label className="flex flex-col gap-1.5"><span className="text-[15px] font-semibold">Reason<Req /></span><textarea className={`${field} min-h-[90px]`} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="e.g. The scanner phone died; they left with everyone at the end." /></label>
        <p className="text-[12.5px] text-muted">Saved with the original record, your name, the reason and the time. Leaving before the end still counts as incomplete.</p>
        <Btn wide size="lg" onClick={() => void save()} disabled={busy || reason.trim().length < 10}>{busy ? 'Saving…' : 'Save correction'}</Btn>
      </div>
    </Sheet>
  );
}

/* ── External: attendance report ─────────────────────────────────── */
function ExternalAfter({ ev, reload, reloadPeople }: { ev: Loaded; reload: () => Promise<unknown>; reloadPeople: () => Promise<void> }) {
  const toast = useToast();
  const [report, setReport] = useState<AttendanceReport | null>(null);
  const [busy, setBusy] = useState(false);
  async function pick(f: File | null) {
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { toast('That file is over 2 MB'); return; }
    setBusy(true);
    try { setReport(await previewReport(ev.id, f.name, await f.text())); } catch (e) { toast(e instanceof Error ? e.message : 'Could not read that report'); } finally { setBusy(false); }
  }
  async function apply() {
    if (!report) return;
    setBusy(true);
    try { const r = await applyReport(ev.id, report.reportId); toast(`${r.applied} matched attendees recorded`); setReport(null); await reloadPeople(); await reload(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to apply'); } finally { setBusy(false); }
  }
  return (
    <section className="flex flex-col gap-4 rounded-none border-2 border-line bg-surface p-5 sm:p-6">
      <h2 className="text-[17px] font-extrabold">Attendance list</h2>
      <p className="text-[15px] text-muted">Upload the attendance export from {ev.draft.partnerRegistrationLabel || 'the partner site'} (CSV with an email column). Only rows whose email matches a student&apos;s <b>verified</b> email are counted. Nobody is guessed; everything else stays unresolved.</p>
      <label className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-2xl border-2 border-line px-4 py-2.5 font-semibold hover:bg-mist"><FileUp size={18} className="text-green-text" />{busy ? 'Reading…' : 'Upload CSV'}<input type="file" accept=".csv,.tsv,text/csv" className="sr-only" onChange={(e) => void pick(e.target.files?.[0] ?? null)} /></label>
      {report ? (
        <div className="flex flex-col gap-3">
          <p className="text-[16px]"><b className="text-green-text">{report.matched} matched</b> · <b>{report.needsReview} unresolved</b> · {report.filename}</p>
          <ul className="max-h-[320px] divide-y divide-line overflow-auto rounded-2xl border-2 border-line text-[15px]">
            {report.rows.map((r, i) => <li key={i} className="flex items-center gap-3 px-3 py-2">{r.matched ? <Check size={16} className="text-green-text" /> : <X size={16} className="text-muted" />}<span className="min-w-0 flex-1 truncate">{r.email}</span>{r.reason ? <small className="text-muted">{r.reason}</small> : <small className="text-green-text">will be recorded</small>}</li>)}
          </ul>
          {report.needsReview ? <p className="border-l-4 border-[var(--deep)] bg-mist px-3 py-2 text-[14px]">For a student who isn&apos;t matched, ask them to register for this event on Kintriva, verify their email, or link the email they used on {ev.draft.partnerRegistrationLabel || 'the other site'} under Settings, Other emails. Then upload the list again: people already recorded stay as they are.</p> : null}
          <div className="flex flex-wrap gap-2"><Btn onClick={() => void apply()} disabled={busy || !report.matched}>Apply {report.matched} match{report.matched === 1 ? '' : 'es'}</Btn><Btn kind="secondary" onClick={() => setReport(null)}>Leave it for now</Btn></div>
        </div>
      ) : null}
      {!ev.finalizedAt ? <FinalizeExternal ev={ev} reload={reload} /> : <p className="text-[15px] text-muted">Attendance finalized.{ev.draft.certificateEnabled ? ' Certificates went to matched students with a verified email. A student who verifies later gets theirs then.' : ''}</p>}
    </section>
  );
}
function FinalizeExternal({ ev, reload }: { ev: Loaded; reload: () => Promise<unknown> }) {
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try { await finalize(ev.id); setConfirm(false); toast('Attendance finalized'); await reload(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to finalize'); } finally { setBusy(false); }
  }
  return (
    <>
      <Btn kind="secondary" className="self-start" onClick={() => setConfirm(true)}>Finalize attendance</Btn>
      <Sheet open={confirm} onClose={() => setConfirm(false)} title="Finalize attendance">
        <div className="flex flex-col gap-4 px-5 pb-6">
          <p className="text-[15px]">This locks attendance for this event. Only people matched from the reports you applied are counted, and <b>it can&apos;t be undone</b>. Apply any remaining report first.</p>
          <Btn wide size="lg" onClick={() => void go()} disabled={busy}>{busy ? 'Finalizing…' : 'Finalize attendance'}</Btn>
          <Btn wide kind="secondary" onClick={() => setConfirm(false)} disabled={busy}>Not yet</Btn>
        </div>
      </Sheet>
    </>
  );
}

/* ── Students' attendance reports ────────────────────────────────── */
const QUICK_REPLIES = [
  'Fixed: we corrected your attendance record.',
  'Thanks. We checked and added your attendance.',
  'We checked the scans and your record stays as it is. Message us if you have proof you were there.',
];

/** Every report in one place: new ones first, the student's record beside each, and one reply for many. */
function ReportsTab({ ev, reports, people, reload, reloadPeople, openPeople }: { ev: Loaded; reports: IssueReport[]; people: AttendanceRecord[] | null; reload: () => Promise<void>; reloadPeople: () => Promise<void>; openPeople: () => void }) {
  const toast = useToast();
  const [view, setView] = useState<'SENT' | 'REVIEWED' | 'ALL'>('SENT');
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<string[]>([]);
  const [bulk, setBulk] = useState('');
  const [busy, setBusy] = useState(false);
  const [fixing, setFixing] = useState<AttendanceRecord | null>(null);
  const open = reports.filter((r) => r.status === 'SENT');
  const reviewed = reports.length - open.length;
  const shown = reports.filter((r) => view === 'ALL' || r.status === view);
  const byReg = new Map((people ?? []).map((p) => [p.id, p]));
  const tz = ev.draft.timezone;

  async function review(ids: string[], text: string) {
    setBusy(true);
    let done = 0;
    for (const id of ids) {
      try { await reviewIssue(ev.id, id, text); done += 1; } catch (e) { toast(e instanceof Error ? e.message : 'A reply didn’t save'); }
    }
    setBusy(false);
    if (done) toast(done === 1 ? 'Marked reviewed. The student sees your reply.' : `${done} reports marked reviewed`);
    setPicked([]); setBulk(''); setReplies((r) => { const next = { ...r }; ids.forEach((id) => delete next[id]); return next; });
    await reload();
  }
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-[17px] font-extrabold">Reports from students</h2>
        <p className="text-[15px] text-muted">Students send these from the stamp on their passport when they think their attendance is wrong. If one is right, fix the record first, then reply. They see your reply on their passport.</p>
      </div>
      <div role="radiogroup" aria-label="Show" className="flex flex-wrap gap-2">
        {([['SENT', `New · ${open.length}`], ['REVIEWED', `Reviewed · ${reviewed}`], ['ALL', `All · ${reports.length}`]] as const).map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => { setView(v); setPicked([]); }} className={`h-10 border-2 px-3.5 font-mono text-[12.5px] font-semibold ${view === v ? 'border-night bg-night text-[#F8F7F0]' : 'border-line bg-surface hover:bg-mist'}`}>{label}</button>
        ))}
      </div>

      {view === 'SENT' && open.length > 1 ? (
        <div className="flex flex-col gap-3 border-2 border-line bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b className="text-[16px]">{picked.length ? `${picked.length} selected` : 'Reply to several at once'}</b>
            <button type="button" onClick={() => setPicked(picked.length === open.length ? [] : open.map((r) => r.id))} className="text-[15px] font-semibold underline">{picked.length === open.length ? 'Clear selection' : `Select all ${open.length}`}</button>
          </div>
          <div className="flex flex-wrap gap-2">{QUICK_REPLIES.map((q) => <button key={q} type="button" onClick={() => setBulk(q)} className="rounded-none border-2 border-line px-3 py-1.5 text-left text-[14px] font-semibold hover:bg-mist">{q}</button>)}</div>
          <div className="flex flex-wrap gap-2">
            <input id="reports-bulk-reply" value={bulk} onChange={(e) => setBulk(e.target.value)} maxLength={600} placeholder="One reply for everyone selected" aria-label="Reply for the selected reports" className="min-w-0 flex-1 rounded-xl border-2 border-line bg-surface px-3 py-2.5 outline-none focus:border-green-text" />
            <Btn disabled={busy || !picked.length || bulk.trim().length < 5} onClick={() => void review(picked, bulk.trim())}>{busy ? 'Saving…' : `Reply to ${picked.length || 'selected'}`}</Btn>
          </div>
        </div>
      ) : null}

      {!shown.length ? (
        <p className="border-2 border-dashed border-line p-8 text-center text-[16px] text-muted">{view === 'SENT' ? 'Nothing waiting. Every report has a reply.' : 'No reports here yet.'}</p>
      ) : (
        <ul className="flex flex-col gap-3">{shown.map((r) => {
          const p = byReg.get(r.registrationId);
          const record = p ? `${p.checkInAt ? `Checked in ${fmtTime(p.checkInAt, tz)}` : 'No check-in scan'} · ${p.checkOutAt ? `left ${fmtTime(p.checkOutAt, tz)}` : 'no check-out scan'}` : '';
          const canFix = Boolean(p?.checkInAt && !p.checkOutAt) && ev.draft.attendanceSource !== 'EXTERNAL' && !ev.finalizedAt;
          return (
            <li key={r.id} className="flex flex-col gap-3 border-2 border-line bg-surface p-4 text-[15px]">
              <div className="flex items-start gap-3">
                {view === 'SENT' && open.length > 1 ? <input type="checkbox" checked={picked.includes(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.studentName}'s report`} className="mt-1 size-5 shrink-0 accent-[#7B5BD6]" /> : null}
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span className="flex flex-wrap items-center justify-between gap-2"><b className="text-[16px]">{r.studentName}</b><span className="text-[12.5px] text-muted">{fmtAgo(r.createdAt)}</span></span>
                  <span>“{r.message}”</span>
                  {record ? <span className="text-[14px] text-muted">Their record: {record}{p?.certificateIssued ? ' · certificate issued' : ''}</span> : null}
                </div>
              </div>
              {r.status === 'REVIEWED' ? <span className="bg-mist px-3 py-2 text-[15px]"><b>Your reply:</b> {r.response}</span> : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {canFix && p ? <Btn size="sm" kind="secondary" onClick={() => setFixing(p)}>Correct check-out</Btn> : <Btn size="sm" kind="secondary" onClick={openPeople}>See in Attendees</Btn>}
                    {QUICK_REPLIES.slice(0, 2).map((q) => <button key={q} type="button" onClick={() => setReplies((x) => ({ ...x, [r.id]: q }))} className="rounded-none border-2 border-line px-2.5 py-1 text-[12.5px] font-semibold hover:bg-mist">{q}</button>)}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input value={replies[r.id] ?? ''} onChange={(e) => setReplies((x) => ({ ...x, [r.id]: e.target.value }))} maxLength={600} placeholder="Reply, e.g. Fixed: we corrected your check-out" aria-label={`Reply to ${r.studentName}`} className="min-w-0 flex-1 rounded-xl border-2 border-line bg-surface px-3 py-2 outline-none focus:border-green-text" />
                    <Btn size="sm" disabled={busy || (replies[r.id] ?? '').trim().length < 5} onClick={() => void review([r.id], (replies[r.id] ?? '').trim())}>Reply and mark reviewed</Btn>
                  </div>
                </>
              )}
            </li>
          );
        })}</ul>
      )}
      <CorrectSheet ev={ev} person={fixing} onClose={() => setFixing(null)} onDone={async () => { setFixing(null); await reloadPeople(); }} />
    </section>
  );
}

/* ── Event team: community Volunteers and event helpers, each with a duty ───────────────── */
/** Africa/Lagos is UTC+1 all year, so the arrival-time box converts with a fixed offset. */
const fromLagosBox = (v: string) => (v ? new Date(`${v}:00+01:00`).toISOString() : null);

/**
 * The event team. Community Volunteers can scan every event (they join when they first scan, or all
 * at once with "Add all Volunteers"); event helpers are members added for this event. Organizers give
 * one person or many a duty, with a note and an arrival time: each gets an alert and an email.
 * "Copy team" brings people and duties over from a past event. After the event the list stays,
 * read-only, so organizers can see (and thank) who helped.
 */
function Helpers({ ev, ended = false, reloadPeople }: { ev: Loaded; ended?: boolean; reloadPeople?: () => Promise<void> }) {
  const toast = useToast();
  const [list, setList] = useState<Helper[]>([]);
  const [days, setDays] = useState<TeamDays | null>(null);
  // Multi-day events: which day the Here marks are for (today, or a past day picked to catch up).
  const [markDay, setMarkDay] = useState(0);
  const [q, setQ] = useState('');
  const [pool, setPool] = useState<{ userId: string; name: string; role: string }[]>([]);
  const [busy, setBusy] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [duty, setDuty] = useState('');
  const [other, setOther] = useState('');
  const [note, setNote] = useState('');
  const [arrive, setArrive] = useState('');
  const [sources, setSources] = useState<TeamSource[]>([]);
  const [shareToken, setShareToken] = useState<string | null>(null);
  useEffect(() => { teamLink(ev.id, 'get').then((r) => setShareToken(r.token)).catch(() => undefined); }, [ev.id]);
  const teamUrl = (token: string) => `${window.location.origin}/events/${ev.slug}/team?k=${encodeURIComponent(token)}`;
  const ensureToken = async () => shareToken ?? (await teamLink(ev.id, 'create').then((r) => { setShareToken(r.token); return r.token; }));
  const shortOf = (full: string) => { const p = full.trim().split(/\s+/).filter(Boolean); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0].toUpperCase()}.` : (p[0] ?? 'Team member'); };
  async function shareTeamOnWhatsApp() {
    // Open the window first (inside the tap) so phones don't block it, then fill it once the link exists.
    const win = window.open('', '_blank');
    try {
      const token = await ensureToken();
      if (!token) throw new Error('No link');
      const groups = new Map<string, Helper[]>();
      for (const h of list) groups.set(h.duty || 'No duty yet', [...(groups.get(h.duty || 'No duty yet') ?? []), h]);
      const lines = [`*Team for ${ev.draft.title}*${ev.draft.startDate ? ` (${fmtDate(ev.draft.startDate, ev.draft.timezone)})` : ''}`, ''];
      for (const [d, people] of groups) {
        const times = [...new Set(people.map((h) => (h.reportAt ? fmtTime(h.reportAt, ev.draft.timezone) : '')).filter(Boolean))];
        const notes = [...new Set(people.map((h) => h.note).filter(Boolean))];
        lines.push(`• *${d}*: ${people.map((h) => shortOf(h.name)).join(', ')}${times.length === 1 ? ` · arrive ${times[0]}` : ''}${notes.length === 1 ? ` · "${notes[0]}"` : ''}`);
      }
      lines.push('', `Find your name and duty: ${teamUrl(token)}`);
      const href = `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
      if (win) win.location.href = href; else window.location.href = href;
    } catch (e) { win?.close(); toast(e instanceof Error && e.message !== 'No link' ? e.message : 'The team link couldn\u2019t be made. Try again.'); }
  }
  const copyTeamLink = () => run('teamlink', async () => { const token = await ensureToken(); if (!token) throw new Error('The team link couldn\u2019t be made'); await navigator.clipboard.writeText(teamUrl(token)); return 'Team link copied'; });
  const resetTeamLink = () => run('teamlink', async () => { const r = await teamLink(ev.id, 'reset'); setShareToken(r.token); return 'New team link made. The old one no longer opens.'; });
  const offTeamLink = () => run('teamlink', async () => { await teamLink(ev.id, 'off'); setShareToken(null); return 'Team link switched off'; });
  const load = useCallback(() => helpers(ev.id).then(({ list: l, days: d }) => {
    setList(l); setDays(d);
    setMarkDay((cur) => cur || (d ? d.today || (ended ? d.total : 0) : 0));
    setPicked((p) => p.filter((id) => l.some((h) => h.id === id)));
  }).catch(() => undefined), [ev.id, ended]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!ended) teamSources(ev.id).then(setSources).catch(() => undefined); }, [ev.id, ended]);
  useEffect(() => {
    if (!ev.community || ended) return;
    const id = ev.community.id;
    const t = setTimeout(() => {
      members(id, { q: q.trim() || undefined })
        .then((r) => setPool(r.people.map((p) => ({ userId: p.id, name: p.name, role: p.role }))))
        .catch(() => undefined);
    }, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [ev.community, q, ended]);
  // Volunteers, Admins and the Owner can already scan, so only ordinary members are offered as helpers.
  const free = pool.filter((p) => p.role === 'MEMBER' && !list.some((h) => h.userId === p.userId)).slice(0, 12);
  const allPicked = list.length > 0 && picked.length === list.length;
  const chosenDuty = duty === 'OTHER' ? other.trim() : duty;
  const byDuty = useMemo(() => {
    const m = new Map<string, number>();
    for (const h of list) m.set(h.duty || 'No duty yet', (m.get(h.duty || 'No duty yet') ?? 0) + 1);
    return [...m.entries()];
  }, [list]);

  async function run(key: string, job: () => Promise<string>) {
    setBusy(key);
    // The team is registered for the event, so the Attendees tab changes with every team change.
    try { toast(await job()); await load(); void reloadPeople?.(); }
    catch (e) { toast(e instanceof Error ? e.message : 'That didn\u2019t work'); }
    finally { setBusy(''); }
  }
  const add = (p: { userId: string; name: string }) => run(p.userId, async () => { await addHelper(ev.id, p.userId); return `${p.name} is on the door. They got an alert and an email.`; });
  const addAll = () => run('all', async () => {
    const r = await addAllVolunteers(ev.id);
    return r.volunteers === 0 ? 'Your community has no Volunteers yet. Give members the Volunteer role on the community\u2019s Manage page.'
      : r.added ? `Added ${r.added} Volunteer${r.added === 1 ? '' : 's'}. Tick them and give each a duty.` : 'All your Volunteers are already on this team.';
  });
  const copy = (from: string) => from && run('copy', async () => {
    const r = await copyTeam(ev.id, from);
    return `Copied ${r.copied} ${r.copied === 1 ? 'person' : 'people'} with their duties${r.skipped ? `. ${r.skipped} left the community and were skipped` : ''}.`;
  });
  const assign = () => run('assign', async () => {
    const r = await assignDuty(ev.id, picked, chosenDuty, note.trim(), fromLagosBox(arrive));
    setPicked([]);
    if (!chosenDuty) return r.updated ? `Duty cleared for ${r.updated}.` : 'Nothing changed.';
    return r.updated ? `${chosenDuty}: ${r.updated} ${r.updated === 1 ? 'person' : 'people'}. Each got an alert and an email.` : 'They already have that duty.';
  });
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  // From the morning of the event, organizers mark who came (as they hand out tags). Only marked people get the team stamp.
  const dayOf = !ev.draft.startDate || Date.now() >= new Date(ev.draft.startDate).getTime() - 6 * 60 * 60_000;
  // On a multi-day event "here" is per day; the chosen day decides what the buttons show.
  const dayKey = days && markDay ? days.keys[markDay - 1] ?? '' : '';
  const isHere = (h: Helper) => (days ? Boolean(dayKey) && h.presentDays.includes(dayKey) : h.present);
  const latestDay = days ? (ended ? days.total : days.today) : 0;
  const canMark = dayOf && (!days || markDay > 0);
  const hereCount = list.filter(isHere).length;
  const setHere = (ids: string[], present: boolean, label: string) => run(`here:${ids.join(',')}`, async () => {
    const r = await markPresent(ev.id, ids, present, days ? markDay : undefined);
    if (ids.length > 1) setPicked([]);
    const on = days ? ` for day ${markDay}` : '';
    return present ? (r.updated ? `${label} marked as here${on}.` : `Already marked as here${on}.`) : `${label} no longer marked as here${on}.`;
  });

  return (
    <section className="flex flex-col gap-4 rounded-none border-2 border-line bg-surface p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-[16px] font-extrabold">Event team</h2>
        <span className="font-mono text-[13px] text-muted">{canMark && list.length ? `${hereCount} of ${list.length} here${days ? ` on day ${markDay}` : ''}` : `${list.length} on this event`}</span>
      </div>
      {days && dayOf && latestDay > 0 && list.length ? (
        <div role="radiogroup" aria-label="Which day to mark" className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-semibold">Marking for</span>
          {Array.from({ length: latestDay }, (_, i) => i + 1).map((n) => (
            <button key={n} type="button" role="radio" aria-checked={markDay === n} onClick={() => setMarkDay(n)}
              className={`inline-flex h-8 items-center border-2 px-3 text-[14px] font-semibold ${markDay === n ? 'border-night bg-night text-[#F8F7F0]' : 'border-line bg-surface hover:bg-mist'}`}>
              Day {n}{n === days.today ? ' (today)' : ''}
            </button>
          ))}
        </div>
      ) : null}
      <p className="text-[15px] text-muted">{ended
        ? 'The people on the team for this event. Only people marked as here count as attending and get the team stamp, so mark anyone who came and isn\u2019t marked yet.'
        : <>Your community&apos;s <b>Volunteers</b> can scan every event it hosts, and join this list the first time they scan. Add <b>event helpers</b> for anyone else. Everyone you add is registered for the event without taking an attendee&apos;s seat. Give each person a <b>duty</b>: they get an alert and an email saying what to do and when to arrive. Everyone on the team can scan if the door gets busy; nobody here can edit the event or finalize attendance.</>}</p>

      {canMark && list.length && !ended ? (
        <p className="border-l-4 border-[var(--deep)] bg-mist px-3 py-2 text-[14px]">As you hand each person their tag, tap <b>Mark here</b>. That checks them in, and they&apos;re checked out when you finalize. Anyone who scans at the door is marked by themselves. Only people marked here get the team stamp and, if the event gives one, a volunteer certificate.{days ? <> On a multi-day event, mark them on each day they come. They get the team stamp and certificate when they&apos;re marked on as many days as attendees must come. Missed someone yesterday? Pick that day above.</> : null}</p>
      ) : null}

      {!ended ? (
        <div className="flex flex-wrap items-center gap-2">
          <Btn kind="secondary" size="sm" onClick={() => void addAll()} disabled={busy === 'all'}><Users size={15} />{busy === 'all' ? 'Adding…' : 'Add all Volunteers'}</Btn>
          {sources.length ? (
            <label className="inline-flex items-center gap-2 border-2 border-line bg-surface px-3 py-1.5 text-[14px] font-semibold">
              <CopyPlus size={15} className="text-muted" />
              <select aria-label="Copy the team from a past event" value="" disabled={busy === 'copy'} onChange={(e) => void copy(e.target.value)} className="max-w-[240px] bg-transparent outline-none">
                <option value="">{busy === 'copy' ? 'Copying…' : 'Copy team from…'}</option>
                {sources.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.count}){s.startDate ? ` · ${fmtDate(s.startDate, ev.draft.timezone)}` : ''}</option>)}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}

      {byDuty.length > 1 || (byDuty.length === 1 && byDuty[0][0] !== 'No duty yet') ? (
        <p className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[13px] text-muted">{byDuty.map(([d, n]) => <span key={d}>{d} · {n}</span>)}</p>
      ) : null}

      {list.length ? (
        <div className="flex flex-col border-2 border-line">
          {!ended ? (
            <label className="flex items-center gap-3 border-b border-line bg-mist px-3 py-2 text-[14px] font-semibold">
              <input type="checkbox" checked={allPicked} onChange={() => setPicked(allPicked ? [] : list.map((h) => h.id))} className="size-4 accent-[var(--deep)]" />
              {picked.length ? `${picked.length} chosen` : 'Choose everyone'}
            </label>
          ) : null}
          {list.map((h) => (
            <div key={h.id} className={`flex items-start gap-3 border-b border-line px-3 py-2.5 last:border-b-0 ${picked.includes(h.id) ? 'bg-tint' : ''}`}>
              {!ended ? <input type="checkbox" aria-label={`Choose ${h.name}`} checked={picked.includes(h.id)} onChange={() => toggle(h.id)} className="mt-1.5 size-4 accent-[var(--deep)]" /> : null}
              <Avatar name={h.name} size={32} ring={false} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">{h.name}<span className="font-mono text-[11.5px] font-semibold text-muted uppercase">{h.volunteer ? 'Volunteer' : 'Helper'}</span></p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px]">
                  {h.duty ? <span className={`px-2 py-0.5 font-semibold ${h.duty === 'Door' ? 'bg-[var(--deep)] text-white' : 'bg-tint text-green-text'}`}>{h.duty}</span> : <span className="text-muted">No duty yet</span>}
                  {h.reportAt ? <span className="text-muted">Arrive {fmtTime(h.reportAt, ev.draft.timezone)}</span> : null}
                  {h.note ? <span className="min-w-0 break-words text-muted">“{h.note}”</span> : null}
                </p>
              </div>
              {canMark ? (
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <button type="button" aria-pressed={isHere(h)} disabled={busy === `here:${h.id}`} onClick={() => void setHere([h.id], !isHere(h), h.name)}
                    className={`inline-flex h-8 items-center gap-1 border-2 px-2.5 text-[12.5px] font-semibold ${isHere(h) ? 'border-night bg-coral text-night' : 'border-line bg-surface hover:bg-mist'}`}>
                    {isHere(h) ? <><Check size={14} />Here</> : 'Mark here'}
                  </button>
                  {days ? <small className="font-mono text-[11px] text-muted">{h.presentDays.length} of {days.total} days</small> : null}
                </span>
              ) : null}
              {ended || h.volunteer ? null : <button type="button" aria-label={`Remove ${h.name}`} onClick={() => void run(h.id, async () => { await removeHelper(ev.id, h.id); return `${h.name} removed`; })} className="grid size-7 shrink-0 place-items-center hover:bg-mist"><X size={14} /></button>}
            </div>
          ))}
        </div>
      ) : <p className="text-[15px] text-muted">{ended ? 'Nobody was on the team for this event.' : 'No one yet. Add all your Volunteers, copy a past team, or add helpers below.'}</p>}

      {list.length ? (
        <div className="flex flex-col gap-2 border-2 border-line bg-paper p-4">
          <p className="text-[15px] font-semibold">Share the team</p>
          <p className="text-[14px] text-muted">Send everyone the list of who does what. The link shows first names and last initials, duties, notes and arrival times, and anyone can search their name or save it as a PDF.{shareToken ? ' The link is on.' : ''}</p>
          <div className="flex flex-wrap gap-2">
            <Btn size="sm" onClick={() => void shareTeamOnWhatsApp()}><Megaphone size={15} />Share on WhatsApp</Btn>
            <Btn kind="secondary" size="sm" disabled={busy === 'teamlink'} onClick={() => void copyTeamLink()}><Copy size={15} />Copy team link</Btn>
            {shareToken ? <a href={teamUrl(shareToken)} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 border-2 border-line bg-surface px-3 text-[14px] font-semibold hover:bg-mist"><ExternalLink size={15} />Open</a> : null}
            {shareToken ? <Btn kind="secondary" size="sm" disabled={busy === 'teamlink'} onClick={() => void resetTeamLink()}>New link</Btn> : null}
            {shareToken ? <Btn kind="secondary" size="sm" disabled={busy === 'teamlink'} onClick={() => void offTeamLink()}>Switch off</Btn> : null}
          </div>
        </div>
      ) : null}

      {!ended && picked.length ? (
        <div className="flex flex-col gap-3 border-2 border-night bg-tint p-4">
          <p className="text-[15px] font-semibold">Give {picked.length === 1 ? 'this person' : `these ${picked.length} people`} a duty</p>
          <div className="flex flex-wrap gap-2">
            {TEAM_DUTIES.map((d) => <Chip key={d} on={duty === d} onClick={() => setDuty(d)}>{d}</Chip>)}
            <Chip on={duty === 'OTHER'} onClick={() => setDuty('OTHER')}>Other…</Chip>
            <Chip on={duty === ''} onClick={() => setDuty('')}>No duty</Chip>
          </div>
          {duty === 'OTHER' ? <input value={other} onChange={(e) => setOther(e.target.value)} maxLength={40} placeholder="The duty, e.g. Refreshments" aria-label="Your own duty" className="border-2 border-line bg-surface px-3 py-2 text-[15px] outline-none focus:border-night" /> : null}
          {chosenDuty ? (
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px]">
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="A note for them (optional), e.g. Meet at the main gate" aria-label="A note for them" className="border-2 border-line bg-surface px-3 py-2 text-[15px] outline-none focus:border-night" />
              <input type="datetime-local" value={arrive} onChange={(e) => setArrive(e.target.value)} aria-label="Arrive by (optional)" title="Arrive by (optional)" className="border-2 border-line bg-surface px-3 py-2 text-[15px] outline-none focus:border-night" />
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Btn size="sm" onClick={() => void assign()} disabled={busy === 'assign' || (duty === 'OTHER' && !other.trim())}>{busy === 'assign' ? 'Saving…' : chosenDuty ? `Give ${chosenDuty}` : 'Clear their duty'}</Btn>
            {canMark ? <Btn kind="secondary" size="sm" disabled={busy.startsWith('here:')} onClick={() => void setHere(picked, true, `${picked.length} ${picked.length === 1 ? 'person' : 'people'}`)}><Check size={15} />Mark as here</Btn> : null}
            <Btn kind="secondary" size="sm" onClick={() => setPicked([])}>Cancel</Btn>
          </div>
        </div>
      ) : null}

      {ev.community && !ended ? (
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <p className="text-[14px] font-semibold">Add an event helper</p>
          <label className="flex items-center gap-2 border-2 border-line bg-surface px-3 py-2 focus-within:border-night">
            <Search size={16} className="text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a member" aria-label="Find a community member to add as an event helper" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
          </label>
          {free.length ? (
            <div className="flex flex-wrap items-center gap-2"><UserPlus size={16} className="text-muted" />
              {free.map((p) => <button key={p.userId} type="button" disabled={busy === p.userId} onClick={() => void add(p)} className="rounded-none border-2 border-line px-3 py-1 text-[14px] font-semibold hover:bg-mist disabled:opacity-50">+ {p.name}</button>)}
            </div>
          ) : <p className="text-[14px] text-muted">{q ? 'No member by that name. They need to join your community first.' : 'Everyone else in your community can already scan, or is already a helper here.'}</p>}
          <p className="text-[12.5px] text-muted">Helpers start on the Door; change it above.</p>
        </div>
      ) : null}
    </section>
  );
}

/* ── Attendee list ───────────────────────────────────────────────── */
const FILTERS: { v: string; label: string; match: (s: AttendeeStatus) => boolean }[] = [
  { v: '', label: 'Everyone', match: (s) => !['CANCELLED', 'REJECTED'].includes(s) },
  { v: 'REG', label: 'Registered', match: (s) => ['CONFIRMED', 'WAITLISTED', 'PENDING_APPROVAL'].includes(s) },
  { v: 'WAIT', label: 'Waitlisted', match: (s) => s === 'WAITLISTED' },
  { v: 'PENDING', label: 'Waiting approval', match: (s) => s === 'PENDING_APPROVAL' },
  { v: 'IN', label: 'Checked in', match: (s) => s === 'CHECKED_IN' },
  { v: 'OUT', label: 'Checked out', match: (s) => s === 'CHECKED_OUT' },
  { v: 'INC', label: 'Incomplete', match: (s) => s === 'PARTIAL_ATTENDANCE' },
  { v: 'FIN', label: 'Finalized', match: (s) => s === 'COMPLETED' },
];
function Attendees({ ev, people, refresh }: { ev: Loaded; people: AttendanceRecord[] | null; refresh: () => Promise<void> }) {
  const router = useRouter();
  const [selected, setSelected] = useState<AttendanceRecord | null>(null);
  const [queueBusy, setQueueBusy] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [messageBusy, setMessageBusy] = useState(false);
  const toast = useToast();
  async function manageQueue(action: 'next' | 'approve' | 'decline') {
    setQueueBusy(true);
    try {
      if (action === 'next') await confirmNextWaitlisted(ev.id);
      else if (selected) await (action === 'approve' ? approveAttendee(ev.id, selected.id) : declineAttendee(ev.id, selected.id));
      setDeclining(false); setSelected(null); await refresh(); toast(action === 'decline' ? 'Request declined. The attendee will be notified.' : 'Queue updated. Confirmed attendees will be notified.');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to update the queue'); }
    finally { setQueueBusy(false); }
  }
  async function sendPrivateMessage() {
    if (!selected || !ev.community || messageText.trim().length < 2) return;
    setMessageBusy(true);
    try {
      const chatId = await messageAttendee(ev.community.id, ev.id, selected.userId, messageText.trim());
      router.push(`/inbox/team/${ev.community.slug}?chat=${chatId}`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to send message'); }
    finally { setMessageBusy(false); }
  }
  const waitlisted = (people ?? []).filter((p) => p.status === 'WAITLISTED');
  const [q, setQ] = useState('');
  const [f, setF] = useState('');
  const [page, setPage] = useState(0);
  const match = FILTERS.find((x) => x.v === f)!.match;
  const shown = useMemo(() => (people ?? []).filter((p) => match(p.status) && (!q.trim() || `${p.name} ${p.email} ${p.code}`.toLowerCase().includes(q.trim().toLowerCase()))), [people, q, match]);
  const current = attendeePage(shown.length, page);
  const visible = shown.slice(current.start, current.end);
  return (
    <section id="attendees" className="scroll-mt-24 flex flex-col gap-3" aria-labelledby="att-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="att-h" className="text-[17px] font-extrabold">Attendees <span className="text-muted tabular-nums">{(people ?? []).filter((p) => FILTERS[0].match(p.status)).length}</span></h2>
        {people !== null ? <AttendeeTools people={people} filteredPeople={shown} questions={ev.draft.registrationQuestions} slug={ev.slug} external={ev.draft.attendanceSource === 'EXTERNAL'} onRefresh={refresh} /> : null}
      </div>
      {people?.length && ev.draft.attendanceSource !== 'EXTERNAL' ? <DeskGuestList title={ev.draft.title} startDate={ev.draft.startDate} timezone={ev.draft.timezone}
        entries={people.filter((p) => !['CANCELLED', 'REJECTED', 'WAITLISTED', 'PENDING_APPROVAL'].includes(p.status)).map((p) => ({ id: p.id, name: p.name, in: Boolean(p.checkInAt), out: Boolean(p.checkOutAt) }))} /> : null}
      {waitlisted.length && ev.draft.attendanceSource !== 'EXTERNAL' ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-line bg-tint p-4"><div><b>{waitlisted.length} on the waitlist</b><p className="mt-1 text-[14px] text-muted">Places go to the oldest eligible attendee when registration is open. Capacity and section limits still apply.</p></div><Btn size="sm" onClick={() => void manageQueue('next')} disabled={queueBusy || !ev.draft.waitlistEnabled || ['AFTER', 'CANCELLED'].includes(phaseOf(ev))}>{queueBusy ? 'Updating…' : !ev.draft.waitlistEnabled ? 'Waitlist paused' : ['AFTER', 'CANCELLED'].includes(phaseOf(ev)) ? 'Queue closed' : 'Confirm next eligible'}</Btn></div> : null}
      <label className="flex h-11 items-center gap-2 rounded-2xl border-2 border-line bg-surface px-3.5 focus-within:border-green-text sm:max-w-sm"><Search size={17} className="text-muted" /><input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Search name, email or code" aria-label="Search attendees" className="w-full bg-transparent text-[16px] outline-none" /></label>
      <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">{FILTERS.map((x) => <Chip key={x.v} on={f === x.v} onClick={() => { setF(x.v); setPage(0); }}>{x.label}</Chip>)}</div>
      {people === null ? <SkeletonCard /> : (
        <ul className="flex flex-col divide-y divide-line rounded-none border-2 border-line bg-surface">
          {visible.map((p) => {
            const progress = submissionProgress(p, ev.draft.registrationQuestions);
            const [chip, cls] = STATUS_CHIP[p.status] ?? [p.status, 'bg-mist text-muted'];
            return (
              <li key={p.id}><button type="button" onClick={() => setSelected(p)} aria-label={`View details for ${p.name}`} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-mist focus-visible:outline-green-text">
                <Avatar name={p.name} size={38} />
                <span className="min-w-0 flex-1"><b className="flex items-center gap-2 truncate">{p.name}{p.team ? <span className="shrink-0 bg-mist px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-muted uppercase">Team</span> : null}</b><small className="block truncate text-[12.5px] text-muted">{p.code ? <span className="font-mono">{p.code}</span> : null}{p.department ? ` · ${p.department}` : ''}{p.checkInAt ? ` · in ${time(p.checkInAt)}` : ''}{p.checkOutAt ? ` · out ${time(p.checkOutAt)}` : ''}</small>{progress.total ? <small className="mt-1 block text-[12px] text-muted">{progress.answered}/{progress.total} current questions answered{progress.earlier ? ` · ${progress.earlier} earlier answer${progress.earlier === 1 ? '' : 's'}` : ''}</small> : null}</span>
                <m.span layout key={p.status} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring.snap} className={`shrink-0 rounded-none px-2.5 py-0.5 text-[12px] font-semibold ${cls}`}>{chip}</m.span>
              </button></li>
            );
          })}
          {!shown.length ? <li className="px-4 py-8 text-center text-muted">{people.length ? 'Nobody matches.' : 'No registrations yet.'}</li> : null}
        </ul>
      )}
      {people !== null && (current.hasPrevious || current.hasNext) ? <nav aria-label="Attendee pages" className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[14px] text-muted" role="status">Showing {current.start + 1}–{current.end} of {shown.length} matching attendees</p>
        <div className="flex gap-2">
          <Btn kind="secondary" size="sm" disabled={!current.hasPrevious} onClick={() => setPage(current.page - 1)}>Previous</Btn>
          <Btn kind="secondary" size="sm" disabled={!current.hasNext} onClick={() => setPage(current.page + 1)}>Next</Btn>
        </div>
      </nav> : null}
      <p className="text-[14px] text-muted">Select an attendee to see their contact details, registration answers and attendance record.</p>
      <Sheet open={Boolean(selected)} onClose={() => setSelected(null)} title="Attendee details">
        {selected ? <div className="flex flex-col gap-5 px-5 pb-6">
          <div><Avatar name={selected.name} size={48} /><h3 className="mt-3 break-words text-[18px] font-extrabold">{selected.name}</h3><p className="mt-1 text-[14px] text-muted">Information shared for this event. Only event managers can access this panel.</p></div>
          {['WAITLISTED', 'PENDING_APPROVAL'].includes(selected.status) && ev.draft.attendanceSource !== 'EXTERNAL' ? <div className="flex flex-wrap gap-2">{selected.status === 'PENDING_APPROVAL' ? <Btn size="sm" onClick={() => void manageQueue('approve')} disabled={queueBusy}>Approve request</Btn> : <p className="text-[14px] text-muted">Use “Confirm next eligible” in the queue to fill an available place in order.</p>}<Btn kind="secondary" size="sm" onClick={() => setDeclining(true)} disabled={queueBusy}>Decline request</Btn></div> : null}
          <dl className="flex flex-col gap-3 text-[15px]">{[
            ['Email', selected.email || 'Not available'], ['School', selected.school || 'Not provided'], ['Department', selected.department || 'Not provided'], ['Faculty', selected.faculty || 'Not provided'],
            ['Status', STATUS_CHIP[selected.status]?.[0] ?? selected.status], ['Registered', selected.registeredAt ? fmtWhen(selected.registeredAt) : 'Not available'],
            ['Pass code', selected.code || 'Not issued'], ['Checked in', selected.checkInAt ? fmtWhen(selected.checkInAt) : 'Not checked in'],
            ['Checked out', selected.checkOutAt ? fmtWhen(selected.checkOutAt) : 'Not checked out'], ['Attendance time', selected.minutes ? selected.minutes + ' minutes' : 'Not recorded'],
            ['Certificate', selected.certificateIssued ? 'Issued' : selected.certificateEligible ? 'Eligible' : 'Not issued'],
          ].map(([label, value]) => <div key={label} className="border-b border-line pb-2"><dt className="text-muted">{label}</dt><dd className="mt-1 break-words font-semibold">{value}</dd></div>)}</dl>
          {selected.certificateIssued ? <FixCertificateName key={selected.userId} eventId={ev.id} userId={selected.userId} name={selected.name} /> : null}
          <div className="rounded-xl bg-mist p-3 text-[14px]"><b>Submission summary</b><p className="mt-1">{submissionProgress(selected, ev.draft.registrationQuestions).answered} of {ev.draft.registrationQuestions.length} current questions answered · {selected.answers.filter((a) => a.value.trim()).length} total saved answers</p>{submissionProgress(selected, ev.draft.registrationQuestions).missingRequired ? <p className="mt-2 text-muted">{submissionProgress(selected, ev.draft.registrationQuestions).missingRequired} current required answer(s) not recorded. These questions may have been added after this person registered; their registration status stays the same.</p> : null}</div>
          <div><h4 className="font-semibold">Registration answers</h4>{selected.answers.length ? <dl className="mt-3 flex flex-col gap-3">{selected.answers.map((a) => <div key={a.key}><dt className="text-[15px] text-muted">{a.label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-[16px]">{a.value}</dd></div>)}</dl> : <p className="mt-2 text-[15px] text-muted">No extra answers were submitted with this registration.</p>}</div>
          {ev.community ? <div className="flex flex-col gap-2 rounded-2xl border-2 border-line p-3"><h4 className="font-semibold">Private message</h4><p className="text-[12.5px] text-muted">Starts a support conversation in the community inbox. The student can reply there.</p><textarea value={messageText} onChange={(e) => setMessageText(e.target.value)} maxLength={2000} placeholder={`Message ${selected.name}…`} aria-label={`Message ${selected.name}`} className="min-h-[90px] rounded-xl border-2 border-line bg-surface px-3 py-2 text-[15px] outline-none focus:border-green-text" /><Btn size="sm" className="self-start" onClick={() => void sendPrivateMessage()} disabled={messageBusy || messageText.trim().length < 2}>{messageBusy ? 'Sending…' : 'Send private message'}</Btn></div> : null}
        </div> : null}
      </Sheet>
      <ConfirmSheet open={declining} onClose={() => setDeclining(false)} title="Decline this request?" body={<>This removes <b>{selected?.name}</b> from the queue for this event. They will be notified, and cannot rejoin this registration themselves.</>} confirmLabel="Decline request" onConfirm={() => manageQueue('decline')} />
    </section>
  );
}

/** Organizer corrects the name printed on someone's certificate (a typo, or their full official name). */
function FixCertificateName({ eventId, userId, name }: { eventId: string; userId: string; name: string }) {
  const toast = useToast();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { const r = await correctCertificateName(eventId, userId, value); setValue(''); toast(`The certificate now reads "${r.attendeeName}". They got an alert.`); }
    catch (e) { toast(e instanceof Error ? e.message : 'That didn\u2019t work'); }
    finally { setBusy(false); }
  }
  return (
    <div className="flex flex-col gap-2 rounded-2xl border-2 border-line p-3">
      <h4 className="font-semibold">Name on the certificate</h4>
      <p className="text-[12.5px] text-muted">Fix a typo or use their full official name. The certificate keeps the same link, and they&apos;re told.</p>
      <div className="flex flex-wrap gap-2">
        <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={100} placeholder={name} aria-label="Correct name on the certificate" className="h-11 min-w-0 flex-1 rounded-2xl border-2 border-line bg-surface px-3 outline-none focus:border-green-text" />
        <Btn size="sm" onClick={() => void save()} disabled={busy || value.trim().length < 2}>{busy ? 'Saving…' : 'Correct name'}</Btn>
      </div>
    </div>
  );
}
