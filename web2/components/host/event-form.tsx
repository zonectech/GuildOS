'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as m from 'motion/react-m';
import { AnimatePresence } from 'motion/react';
import { ArrowLeft, ArrowRight, Award, BookmarkPlus, CalendarClock, Check, Copy, Eye, ImagePlus, LayoutTemplate, Link2, MapPin, Share2, Sparkles, Ticket, Video, X } from 'lucide-react';
import type { Event } from '@/lib/api/types';
import { QuestionEditor, registrationQuestionError } from '@/components/host/registration-settings';
import { createDraft, EVENT_TYPES, emptyDraft, importLink, publishEvent, saveDraft, uploadCover, type EventDraft, type HostEvent } from '@/lib/api/host';
import { canManage, myMemberships, type MyMembership } from '@/lib/api/communities';
import { ApiError, mediaUrl } from '@/lib/api/client';
import { placeLabel, shortWhen, typeStyle } from '@/lib/events';
import { eventFormProblems } from '@/lib/event-form-validation';
import { spring } from '@/lib/motion';
import { useLoginGate, useSession } from '@/lib/session';
import { StepFlow } from '@/components/flow/step-flow';
import { Celebration } from '@/components/celebrate/celebration';
import { SealText, Stamp } from '@/components/brand/stamp';
import { EventGigCard } from '@/components/events/views';
import { EventCover } from '@/components/events/cover';
import { CommunityLogo } from '@/components/communities/bits';
import { Btn } from '@/components/ui/bits';
import { Sheet, useIsDesktop } from '@/components/ui/sheet';
import { useToast } from '@/components/ui/toast';
import { CertificateDesigner } from '@/components/host/certificate-designer';
import { Opt, Req, RequiredNote } from '@/components/ui/req';
import { Notice, PageHero, Rail } from '@/components/layout/page';
import { eventShareUrl } from '@/lib/share-link';
import { TagsField } from '@/components/host/tags-field';
import { usePageHint } from '@/lib/page-hint';
import { useBottomBar } from '@/lib/bottom-bar';

const STEPS = ['Basics', 'How students join', 'Certificate', 'Preview'];
const field = 'w-full rounded-2xl border-2 border-line bg-surface px-4 py-3 text-[16px] outline-none transition-colors focus:border-green-text';
const label = 'text-[15px] font-semibold';
/** Africa/Lagos is UTC+1 all year (no daylight saving), so the conversion is a fixed offset. */
const toLagosInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 3600_000).toISOString().slice(0, 16) : '');
const fromLagosInput = (v: string) => (v ? new Date(`${v}:00+01:00`).toISOString() : '');
const typeLabel = (t: string) => typeStyle(t).label;

/** The preview card is the real event card, fed by the form as you type. */
function previewEvent(d: EventDraft, c: MyMembership | undefined, cover: string): Event {
  return {
    id: 'preview', slug: 'preview', title: d.title || 'Your event title', type: d.type === 'OTHER' && d.typeLabel.trim() ? d.typeLabel.trim() : d.type, status: 'PUBLISHED', mode: d.mode, summary: d.shortDescription, description: d.description,
    cover, startDate: d.startDate, endDate: d.endDate, timezone: d.timezone, venue: d.mode === 'VIRTUAL' ? '' : d.venue, state: '',
    community: { id: c?.communityId ?? '', name: c?.name ?? 'Your community', slug: c?.slug ?? '', logo: c?.logo ?? '', verified: true },
    goingCount: 0, checkedInCount: 0, attendedCount: 0, capacity: d.capacity, certificate: d.certificateEnabled && d.certificateAudience !== 'TEAM' ? 'AFTER_EVENT' : 'NONE',
    shareCaption: '', cancellationReason: '', registrationPolicy: d.registrationPolicy, registrationClosed: false, registrationDeadline: d.registrationDeadline,
    externalRegistration: d.attendanceSource === 'EXTERNAL' && d.partnerRegistrationUrl ? { url: d.partnerRegistrationUrl, label: d.partnerRegistrationLabel || 'the partner site' } : null, multiDay: false, external: d.attendanceSource === 'EXTERNAL', finalized: false, finalizesAt: null,
  };
}

type Save = { state: 'idle' | 'saving' | 'saved' | 'error'; at: number; message?: string };
type EventTemplate = { id: string; name: string; draft: EventDraft; savedAt: string };
const TEMPLATE_KEY = 'kintriva:event-templates:v1';

/**
 * Create or edit an event. Feels like editing the real event page: the live card beside the form
 * (a Preview button on phones). Drafts autosave a moment after you stop typing.
 */
export function EventForm({ existing }: { existing?: HostEvent & { community: { id: string; name: string; slug: string; logo: string } | null } }) {
  const router = useRouter();
  const toast = useToast();
  const { user, loading } = useSession();
  const [led, setLed] = useState<MyMembership[] | null>(null);
  // Phones show a floating Preview button at the bottom, so Ask steps aside there.
  const desktop = useIsDesktop();
  useBottomBar(!desktop);
  const [communityId, setCommunityId] = useState(existing?.communityId ?? '');
  const [draft, setDraft] = useState<EventDraft>(existing?.draft ?? emptyDraft());
  const [ev, setEv] = useState<HostEvent | null>(existing ?? null);
  // The saved event, read by saves that started before React re-rendered with it.
  const evRef = useRef<HostEvent | null>(existing ?? null);
  // One save at a time: a change made while a save is running is saved right after it, so a new draft is created once.
  const inFlight = useRef<Promise<void> | null>(null);
  const queued = useRef<EventDraft | null>(null);
  const [step, setStep] = useState(0);
  usePageHint(`step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`);
  const [dir, setDir] = useState<1 | -1>(1);
  const [save, setSave] = useState<Save>({ state: existing ? 'saved' : 'idle', at: Date.now() });
  const [now, setNow] = useState(Date.now());
  const [showPreview, setShowPreview] = useState(false);
  const [templates, setTemplates] = useState<EventTemplate[]>([]);
  const [templateSheet, setTemplateSheet] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [published, setPublished] = useState<HostEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = useRef(false);
  // Focus the event-type box only right after Other is picked, not when an existing event opens.
  const pickedOtherType = useRef(false);
  const latest = useRef(draft);
  latest.current = draft;
  const published0 = Boolean(existing && existing.status !== 'DRAFT');

  const gate = useLoginGate(typeof window === 'undefined' ? '/events/new' : window.location.pathname + window.location.search);
  useEffect(() => {
    if (!user) return;
    myMemberships(user.id).then((ms) => {
      const mine = ms.filter((x) => canManage(x.role));
      setLed(mine);
      const want = new URLSearchParams(window.location.search).get('community');
      // Start on the community asked for, else one that can already host events.
      setCommunityId((cur) => cur || mine.find((x) => x.slug === want)?.communityId || mine.find((x) => x.review !== 'pending' && x.review !== 'declined')?.communityId || mine[0]?.communityId || '');
    }).catch(() => setLed([]));
  }, [user]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(TEMPLATE_KEY) ?? '[]') as EventTemplate[];
      if (Array.isArray(saved)) setTemplates(saved.filter((t) => t?.id && t?.name && t?.draft));
    } catch { /* Ignore a damaged optional local template cache. */ }
  }, []);

  const community = useMemo(() => led?.find((x) => x.communityId === communityId) ?? (existing?.community ? { communityId: existing.community.id, name: existing.community.name, slug: existing.community.slug, logo: existing.community.logo, role: '', membershipId: '' } : undefined), [led, communityId, existing]);
  const set = <K extends keyof EventDraft>(k: K, v: EventDraft[K]) => { dirty.current = true; if (published0) setSave({ state: 'idle', at: Date.now() }); setDraft((d) => ({ ...d, [k]: v })); };

  /* Autosave: a draft is created once there is a title, then patched 1.2 s after the last change. */
  const persist = useCallback(async (d: EventDraft): Promise<void> => {
    if (inFlight.current) { queued.current = d; return inFlight.current; }
    const run = persistNow(d).finally(() => {
      inFlight.current = null;
      const next = queued.current;
      queued.current = null;
      if (next) void persistRef.current(next);
    });
    inFlight.current = run;
    return run;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [communityId]);
  async function persistNow(d: EventDraft) {
    if (!communityId || d.title.trim().length < 3) return;
    const questionError = d.attendanceSource === 'EXTERNAL' ? '' : registrationQuestionError(d.registrationQuestions);
    if (questionError) {
      setSave({ state: 'error', at: Date.now(), message: questionError });
      return;
    }
    setSave({ state: 'saving', at: Date.now() });
    try {
      const body = { ...d, shortDescription: d.shortDescription || d.description.slice(0, 240) };
      const cur = evRef.current;
      const next = cur ? await saveDraft(cur.id, body) : await createDraft(communityId, body);
      if (!cur) window.history.replaceState(null, '', `/events/${next.slug}/edit`);
      evRef.current = next;
      setEv(next);
      setSave({ state: 'saved', at: Date.now() });
    } catch (e) {
      // New events are limited to one a minute per organizer: wait, then save again by itself.
      if (e instanceof ApiError && e.status === 429) {
        setSave({ state: 'error', at: Date.now(), message: 'saving again in a minute (one new event a minute)' });
        setTimeout(() => { dirty.current = false; void persistRef.current(latest.current); }, 61_000);
        return;
      }
      setSave({ state: 'error', at: Date.now(), message: e instanceof Error ? e.message : 'Not saved' });
    }
  }
  const persistRef = useRef(persist);
  persistRef.current = persist;
  useEffect(() => {
    if (!dirty.current || published0) return;
    const t = setTimeout(() => { dirty.current = false; void persist(draft); }, 1200);
    return () => clearTimeout(t);
  }, [draft, persist, published0]);

  const cover = mediaUrl(draft.bannerImage);
  const preview = useMemo(() => previewEvent(draft, community, cover), [draft, community, cover]);
  const go = (n: number) => { setDir(n > step ? 1 : -1); setStep(n); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const questionProblem = draft.attendanceSource === 'EXTERNAL' ? '' : registrationQuestionError(draft.registrationQuestions);
  const problems = eventFormProblems(draft, { questionError: questionProblem, originalStart: published0 ? existing?.draft.startDate : undefined });

  async function publish() {
    const problem = eventFormProblems(draft, { questionError: questionProblem, originalStart: published0 ? existing?.draft.startDate : undefined })[0];
    if (problem) { toast(problem.message); go(problem.step); return; }
    setBusy(true);
    try {
      dirty.current = false;
      queued.current = null;
      // Let a save that is already running finish first, so publishing never creates a second copy.
      if (inFlight.current) await inFlight.current.catch(() => undefined);
      const body = { ...draft, shortDescription: draft.shortDescription || draft.description.slice(0, 240) };
      const cur = evRef.current;
      const saved = cur ? await saveDraft(cur.id, body) : await createDraft(communityId, body);
      const done = published0 ? saved : await publishEvent(saved.id);
      evRef.current = done;
      setEv(done);
      if (published0) { toast('Changes saved'); router.push(`/events/${done.slug}/manage`); return; }
      setPublished(done);
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to publish'); }
    finally { setBusy(false); }
  }

  if (!user && gate) return gate;
  if (!user || led === null) return <div className="mx-auto max-w-[1200px] px-4 pt-10"><div className="shimmer h-[420px] rounded-none" /></div>;
  if (!existing && !led.length) {
    return (
      <Notice eyebrow="Organize · New event" title={<>Events are run by <em>communities.</em></>}
        body="Lead or help run a verified community to create events. Start one, or ask your club’s Owner to make you an Admin."
        actions={<><Btn href="/communities/request">Start a community</Btn><Btn kind="secondary" href="/communities">Find your club</Btn></>} />
    );
  }
  // A community still waiting for its review can't save events, so say so before anyone types.
  if (!existing && community && (community.review === 'pending' || community.review === 'declined')) {
    const others = led.filter((x) => x.communityId !== community.communityId && x.review !== 'pending' && x.review !== 'declined');
    return (
      <Notice eyebrow="Organize · New event"
        title={community.review === 'pending' ? <>Waiting for <em>review.</em></> : <>Not <em>approved.</em></>}
        body={community.review === 'pending'
          ? <>{community.name} is waiting for a reviewer. You can create events as soon as it’s approved, and you’ll get an alert when it is.</>
          : <>{community.name} wasn’t approved, so it can’t host events. Your request page says why.</>}
        actions={<><Btn href="/communities/request/status">See your request</Btn>{others.map((o) => <Btn key={o.communityId} kind="secondary" onClick={() => setCommunityId(o.communityId)}>Use {o.name}</Btn>)}</>} />
    );
  }

  const saveLabel = published0 && draft !== existing?.draft ? 'Unsaved changes' : save.state === 'saving' ? 'Saving…' : save.state === 'error' ? `Not saved: ${save.message}` : save.state === 'saved' ? `Saved · ${now - save.at < 45000 ? 'just now' : `${Math.round((now - save.at) / 60000)} min ago`}` : draft.title.trim().length < 3 ? 'Add a title to save a draft' : '';
  function applyTemplate(id: string) {
    const template = templates.find((t) => t.id === id);
    if (!template) return;
    dirty.current = true;
    setDraft((current) => ({
      ...template.draft,
      startDate: current.startDate,
      endDate: current.endDate,
      attendanceSource: current.attendanceSource,
    }));
    toast(`Loaded “${template.name}”`);
  }
  function saveTemplate() {
    const name = templateName.trim();
    if (!name) return;
    const next = [{ id: crypto.randomUUID(), name, draft, savedAt: new Date().toISOString() }, ...templates].slice(0, 20);
    window.localStorage.setItem(TEMPLATE_KEY, JSON.stringify(next));
    setTemplates(next);
    setTemplateSheet(false);
    setTemplateName('');
    toast('Event template saved on this device');
  }

  return (
    <>
    <PageHero compact id="event-form-h" eyebrow={<Link href={ev && published0 ? `/events/${ev.slug}/manage` : community ? `/communities/${community.slug}/manage?tab=events` : '/events'} className="inline-flex items-center gap-1.5 font-mono text-[13.5px] text-[#F8F7F0]/80 hover:text-[#F8F7F0] hover:underline"><ArrowLeft size={17} />{published0 ? 'Event workspace' : 'Back'}</Link>}
      title={existing ? (published0 ? <>Edit <em>event.</em></> : <>Finish your <em>draft.</em></>) : <>Create an <em>event.</em></>}
      lead={published0 ? 'Review your changes, then save them on the final step.' : 'Drafts save as you type. Nothing goes live until you publish.'}
      actions={<>
        {templates.length ? <label className="flex h-10 items-center gap-2 rounded-2xl border-2 border-line bg-surface px-3 text-[14px] font-semibold"><LayoutTemplate size={15} className="text-green-text" /><select aria-label="Use an event template" defaultValue="" onChange={(e) => { applyTemplate(e.target.value); e.target.value = ''; }} className="max-w-[240px] bg-transparent outline-none"><option value="" disabled>Use a saved template</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label> : null}
        <Btn kind="secondary" size="sm" onClick={() => { setTemplateName(draft.title.trim() || 'Event template'); setTemplateSheet(true); }}><BookmarkPlus size={15} />Save as template</Btn>
      </>} />
    <Rail group="organize" active="/events/hosting" aside={<span aria-live="polite" className={`inline-flex items-center gap-1.5 text-[14px] font-semibold ${save.state === 'error' ? 'text-coral-text' : 'text-muted'}`}>
          {save.state === 'saved' ? <m.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={spring.bouncy}><Check size={14} className="text-green-text" /></m.span> : null}{saveLabel}
        </span>} />
    <div className="shell-w flex flex-col gap-6 pt-8 pb-28">
      <div className="sm:hidden"><span aria-live="polite" className={`inline-flex items-center gap-1.5 text-[14px] font-semibold ${save.state === 'error' ? 'text-coral-text' : 'text-muted'}`}> {save.state === 'saved' ? <m.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={spring.bouncy}><Check size={14} className="text-green-text" /></m.span> : null}{saveLabel} </span></div>
      <RequiredNote />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          <StepFlow steps={STEPS} current={step} direction={dir}>
            {step === 0 ? (
              <div className="flex flex-col gap-5">
                {led.length > 1 && !existing ? (
                  <div className="flex flex-col gap-2"><span className={label}>Hosted by<Req /></span>
                    <div className="flex flex-wrap gap-2">{led.map((c) => (
                      <button key={c.communityId} type="button" onClick={() => setCommunityId(c.communityId)} aria-pressed={communityId === c.communityId} className={`flex items-center gap-2 rounded-2xl border-2 py-1.5 pr-3.5 pl-1.5 text-[15px] font-semibold ${communityId === c.communityId ? 'border-green-text bg-tint' : 'border-line'}`}><CommunityLogo c={c} size={28} />{c.name}</button>
                    ))}</div>
                  </div>
                ) : null}
                {!existing ? <ImportBox communityId={communityId} onImport={(d) => { dirty.current = true; setDraft((cur) => ({ ...cur, ...Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined && v !== '' && v !== null)), attendanceSource: d.partnerRegistrationUrl ? 'EXTERNAL' : cur.attendanceSource })); }} /> : null}
                <label className="flex flex-col gap-1.5"><span className={label}>Title<Req /></span><input className={`${field} text-[17px] font-semibold`} value={draft.title} maxLength={120} onChange={(e) => set('title', e.target.value)} placeholder="Intro to Machine Learning" /></label>
                <CoverPicker draft={draft} onUpload={(p) => set('bannerImage', p)} onClear={() => set('bannerImage', '')} onType={(t) => { pickedOtherType.current = t === 'OTHER'; set('type', t); }} />
                {draft.type === 'OTHER' ? <input autoFocus={pickedOtherType.current} className={field} value={draft.typeLabel} maxLength={40} onChange={(e) => set('typeLabel', e.target.value)} placeholder="What kind of event is it? e.g. Career fair" aria-label="Event type" /> : null}
                <label className="flex flex-col gap-1.5"><span className={label}>Description<Req /></span><textarea className={`${field} min-h-[150px]`} value={draft.description} maxLength={8000} onChange={(e) => set('description', e.target.value)} placeholder="What will students do and learn? Who is it for? What should they bring?" /></label>
                <label className="flex flex-col gap-1.5"><span className={label}>What to bring<Opt /></span><textarea className={field} rows={2} value={draft.whatToBring} maxLength={1000} onChange={(e) => set('whatToBring', e.target.value)} placeholder="e.g. A charged laptop, your student ID and a notebook" /></label>
                <div className="flex flex-col gap-1.5"><span className={label}>Tags<Opt /></span><span className="text-[14px] text-muted">Up to 5 topics, so students who browse by topic can find your event.</span><TagsField value={draft.tags} onChange={(v) => set('tags', v)} className={field} /></div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5"><span className={label}>Starts<Req /></span><input type="datetime-local" className={field} value={toLagosInput(draft.startDate)} onChange={(e) => { const s = fromLagosInput(e.target.value); if (!s) return; const len = new Date(draft.endDate).getTime() - new Date(draft.startDate).getTime(); dirty.current = true; setDraft((d) => ({ ...d, startDate: s, endDate: new Date(new Date(s).getTime() + Math.max(len, 3600_000)).toISOString() })); }} /></label>
                  <label className="flex flex-col gap-1.5"><span className={label}>Ends<Req /></span><input type="datetime-local" className={field} value={toLagosInput(draft.endDate)} onChange={(e) => { const s = fromLagosInput(e.target.value); if (s) set('endDate', s); }} /></label>
                </div>
                <p className="-mt-2 flex items-center gap-1.5 text-[12.5px] text-muted"><CalendarClock size={14} />Times are in Lagos time (WAT).</p>
                <div className="flex flex-col gap-2"><span className={label}>Where<Req /></span>
                  <div role="radiogroup" aria-label="Where" className="grid grid-cols-3 gap-2">
                    {([['PHYSICAL', 'In person', MapPin], ['VIRTUAL', 'Online', Video], ['HYBRID', 'Both', Sparkles]] as const).map(([v, t, Icon]) => (
                      <button key={v} type="button" role="radio" aria-checked={draft.mode === v} onClick={() => set('mode', v)} className={`flex flex-col items-center gap-1 rounded-2xl border-2 p-3 text-[15px] font-semibold ${draft.mode === v ? 'border-green-text bg-tint' : 'border-line'}`}><Icon size={18} />{t}</button>
                    ))}
                  </div>
                  {draft.mode !== 'VIRTUAL' ? <input className={field} value={draft.venue} onChange={(e) => set('venue', e.target.value)} placeholder="Venue, e.g. LT 2, Faculty of Engineering" aria-label="Venue" /> : null}
                  {draft.mode !== 'VIRTUAL' ? <label className="flex flex-col gap-1.5"><span className="text-[14px] font-semibold">How to find it <span className="font-normal text-muted">(optional)</span></span><textarea className={`${field} min-h-[84px] resize-y`} maxLength={400} value={draft.address} onChange={(e) => set('address', e.target.value)} placeholder="If the map can’t find the place: e.g. Enter by the main gate, walk past the library, it’s the blue building on your left, first floor." /></label> : null}
                  {draft.mode !== 'PHYSICAL' ? <input className={field} inputMode="url" value={draft.meetingLink} onChange={(e) => set('meetingLink', e.target.value)} placeholder="Online link (shared with registered students)" aria-label="Online link" /> : null}
                </div>
              </div>
            ) : step === 1 ? (
              <JoinStep draft={draft} set={set} school={community ? '' : ''} />
            ) : step === 2 ? (
              <CertificateStep draft={draft} set={set} />
            ) : (
              <div className="flex flex-col gap-5">
                <div className="max-w-[320px] lg:hidden"><EventGigCard event={preview} /></div>
                <ul className="flex flex-col gap-2 rounded-none border-2 border-line bg-surface p-5 text-[15px]">
                  <li><b>{draft.type === 'OTHER' && draft.typeLabel.trim() ? draft.typeLabel.trim() : typeLabel(draft.type)}</b> · {draft.mode === 'PHYSICAL' ? draft.venue || 'Venue not set' : draft.mode === 'VIRTUAL' ? 'Online' : `${draft.venue || 'Venue not set'} + online`}</li>
                  <li>{draft.attendanceSource === 'EXTERNAL' ? <>Listing only: students register on <b>{draft.partnerRegistrationLabel || 'the partner site'}</b>. No Kintriva check-in at the door.</> : <>Register on Kintriva · {draft.capacity ? `${draft.capacity} places` : 'no limit'} · {draft.audience === 'SCHOOL' ? 'my school only' : 'open to everyone'} · guest list {draft.guestListVisible ? 'visible' : 'hidden'} · {draft.qrEnabled ? `${draft.mode === 'VIRTUAL' ? 'online' : 'QR'} check-in${draft.checkOutRequired ? ' and check-out' : ''}` : 'no check-in'}</>}</li>
                  <li>{draft.visibility === 'UNLISTED' ? 'Only with the link: not in the events list, and nobody is told' : 'Listed in the events list, and your members are told'}</li>
                  <li>{draft.certificateEnabled ? (draft.certificateMode === 'CUSTOM' ? 'Your own certificate artwork' : 'Kintriva participation certificate') + ' for eligible, finalized attendees' : 'No certificate'}</li>
                </ul>
                {problems.length ? (
                  <div className="rounded-2xl bg-[color-mix(in_srgb,var(--gold)_22%,var(--surface))] p-4 text-[15px]"><b>{published0 ? 'Before you save' : 'Before you publish'}</b><ul className="mt-1 list-disc pl-5">{problems.map((p) => <li key={p.message}><button type="button" className="text-left underline underline-offset-2" onClick={() => go(p.step)}>{p.message}</button></li>)}</ul></div>
                ) : null}
              </div>
            )}
          </StepFlow>
          <div className="mt-8 flex items-center justify-between gap-3">
            {step > 0 ? <Btn kind="secondary" onClick={() => go(step - 1)}><ArrowLeft size={17} />Back</Btn> : <span />}
            {step < STEPS.length - 1 ? <Btn onClick={() => go(step + 1)}>Next<ArrowRight size={17} /></Btn>
              : <Btn size="lg" onClick={() => void publish()} disabled={busy}>{busy ? (published0 ? 'Saving…' : 'Publishing…') : published0 ? 'Save changes' : 'Publish event'}</Btn>}
          </div>
        </div>

        <aside className="hidden lg:block" aria-label="Live preview">
          <div className="sticky top-[calc(var(--nav-h)+24px)] flex flex-col gap-3">
            <p className="flex items-center gap-1.5 text-[14px] font-semibold tracking-[.08em] text-muted font-mono uppercase"><Eye size={15} />Live preview</p>
            <EventGigCard event={preview} />
            <p className="text-[12.5px] text-muted">This is how your event appears on Events and on {community?.name ?? 'your community'}&apos;s page.</p>
          </div>
        </aside>
      </div>

      <button type="button" onClick={() => setShowPreview(true)} className="fixed right-4 bottom-[calc(84px+env(safe-area-inset-bottom))] z-30 inline-flex h-11 items-center gap-2 rounded-none bg-ink px-4 text-[15px] font-semibold text-paper shadow-lift lg:hidden"><Eye size={17} />Preview</button>
      <Sheet open={showPreview} onClose={() => setShowPreview(false)} title="Preview"><div className="mx-auto max-w-[340px] px-5 pb-6"><EventGigCard event={preview} /></div></Sheet>
      <Sheet open={templateSheet} onClose={() => setTemplateSheet(false)} title="Save event template">
        <div className="flex flex-col gap-4 px-5 pb-6">
          <p className="text-[15px] text-muted">Keep the event description, registration rules, questions and certificate setup for the next edition. Templates stay on this device; event dates are always set fresh.</p>
          <label className="flex flex-col gap-1.5"><span className={label}>Template name<Req /></span><input autoFocus className={field} value={templateName} onChange={(e) => setTemplateName(e.target.value)} maxLength={80} placeholder="e.g. Monthly design meetup" /></label>
          <Btn wide size="lg" onClick={saveTemplate} disabled={!templateName.trim()}>Save template</Btn>
        </div>
      </Sheet>

      <Celebration open={Boolean(published)} onClose={() => router.push(`/events/${published?.slug}/manage`)}
      seal={<Stamp label={community?.name ?? 'Published'} status={draft.attendanceSource === 'EXTERNAL' ? 'Listed on Kintriva' : 'Published on Kintriva'} center={<SealText>{"LIVE"}</SealText>} size={190} tilt={-10} />}
        title="Your event is published"
        body={<PublishedBody event={published} community={community} preview={preview} unlisted={draft.visibility === 'UNLISTED'} />}
        action={<Btn kind="gold" size="lg" href={published ? `/events/${published.slug}/manage` : '/events'}>Open event workspace</Btn>} />
    </div>
    </>
  );
}

/** After publishing: the card flies into the community's Upcoming list, then share options. */
function PublishedBody({ event, community, preview, unlisted }: { event: HostEvent | null; community?: MyMembership; preview: Event; unlisted?: boolean }) {
  const toast = useToast();
  if (!event) return null;
  const url = typeof window !== 'undefined' ? eventShareUrl(event.slug) : '';
  return (
    <div className="flex flex-col gap-4 text-left">
      <span>{unlisted ? <>It&apos;s live but not listed: only people with the link can find it, and nobody was told. Share the link below with the people you want there.</> : <>It&apos;s now on Events and in {community?.name ?? 'your community'}&apos;s Upcoming list. Members who follow you get a notification.</>}</span>
      {unlisted ? null : (
      <m.div initial={{ y: -90, scale: 0.85, rotate: -4, opacity: 0 }} animate={{ y: 0, scale: 1, rotate: 0, opacity: 1 }} transition={{ ...spring.bouncy, delay: 0.5 }} className="pointer-events-none">
          <div className="flex items-center gap-3.5 text-ink">
            <span className="relative block aspect-square w-[92px] shrink-0 overflow-hidden border-2 border-night bg-night"><EventCover src={preview.cover} title={preview.title} type={preview.type} sizes="92px" /></span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[12.5px] font-semibold text-muted">Upcoming · {community?.name}</span>
              <b className="line-clamp-2 text-[15.5px] leading-snug font-semibold">{preview.title}</b>
              <span className="text-[13.5px] font-bold">{shortWhen(preview)}</span>
              <span className="line-clamp-1 text-[13px] text-muted">{placeLabel(preview)}</span>
            </span>
          </div>
        </m.div>
      )}
      <div className="flex flex-wrap gap-2">
        <Btn kind="secondary" size="sm" onClick={() => void navigator.clipboard.writeText(url).then(() => toast('Link copied'))}><Copy size={15} />Copy event link</Btn>
        <Btn kind="secondary" size="sm" onClick={() => void (navigator.share ? navigator.share({ url, title: event.draft.title }).catch(() => undefined) : navigator.clipboard.writeText(url).then(() => toast('Link copied')))}><Share2 size={15} />Share</Btn>
      </div>
    </div>
  );
}

function ImportBox({ communityId, onImport }: { communityId: string; onImport: (d: Partial<EventDraft>) => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(() => new URLSearchParams(window.location.search).has('import'));
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  async function run() {
    setBusy(true);
    try { const r = await importLink(communityId, url.trim()); onImport(r.draft); setWarnings(r.warnings); toast('Imported. Check the details'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not read that page'); }
    finally { setBusy(false); }
  }
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="inline-flex w-fit items-center gap-2 rounded-none border-2 border-dashed border-line px-3.5 py-2 text-[14px] font-semibold text-muted hover:border-green-text hover:text-ink"><Link2 size={15} />Import from a Luma or Eventbrite link</button>;
  return (
    <div className="flex flex-col gap-2 rounded-2xl border-2 border-line bg-surface p-4">
      <span className={label}>Event page link</span>
      <div className="flex gap-2"><input className={field} inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://lu.ma/…" /><Btn onClick={() => void run()} disabled={busy || !/^https?:\/\//.test(url.trim())}>{busy ? 'Reading…' : 'Import'}</Btn></div>
      <p className="text-[12.5px] text-muted">We read the public page and fill in the basics. It becomes a listing that links to that page; review everything before publishing.</p>
      {warnings.length ? <ul className="list-disc pl-5 text-[12.5px] text-muted">{warnings.map((w) => <li key={w}>{w}</li>)}</ul> : null}
    </div>
  );
}

/** The flyer standard: square, at least 800 × 800 pixels (as Luma asks). A little either way still counts as square. */
const FLYER = { minSide: 800, minRatio: 0.95, maxRatio: 1.05, maxBytes: 5 * 1024 * 1024 };
/** Reads the picture's size in the browser; returns why it's outside the standard, or '' when it fits. */
async function flyerCheck(f: File): Promise<string> {
  const size = await new Promise<{ w: number; h: number } | null>((resolve) => {
    const url = URL.createObjectURL(f);
    const img = new window.Image();
    img.onload = () => { resolve({ w: img.naturalWidth, h: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = () => { resolve(null); URL.revokeObjectURL(url); };
    img.src = url;
  });
  if (!size) return '';
  const { w, h } = size;
  const r = w / h;
  const issues: string[] = [];
  if (Math.min(w, h) < FLYER.minSide) issues.push(`It's small (${w} × ${h}), so it may look blurry. Aim for at least 800 × 800.`);
  if (r > FLYER.maxRatio) issues.push(`It's wide (${w} × ${h}), not square. Event lists show flyers as squares, so it will show smaller there, with empty bands above and below.`);
  else if (r < FLYER.minRatio) issues.push(`It's tall (${w} × ${h}), not square. Event lists show flyers as squares, so it will show smaller there, with empty bands at the sides.`);
  return issues.join(' ');
}

function CoverPicker({ draft, onUpload, onClear, onType }: { draft: EventDraft; onUpload: (path: string) => void; onClear: () => void; onType: (t: EventDraft['type']) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // A flyer outside the standard waits here until they choose to use it anyway or pick another.
  const [held, setHeld] = useState<{ file: File; why: string } | null>(null);
  async function upload(f: File) {
    setHeld(null); setBusy(true);
    try { onUpload(await uploadCover(f)); } catch (e) { toast(e instanceof Error ? e.message : 'Upload failed'); } finally { setBusy(false); }
  }
  async function pick(f: File | null) {
    if (!f) return;
    if (f.size > FLYER.maxBytes) { toast('That image is over 5 MB. Try a smaller copy.'); return; }
    const why = await flyerCheck(f);
    if (why) { setHeld({ file: f, why }); return; }
    void upload(f);
  }
  return (
    <div className="flex flex-col gap-2">
      <span className={label}>Event type<Req /> and cover<Opt /></span>
      <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        {EVENT_TYPES.map((t) => {
          const st = typeStyle(t);
          return (
            <m.button key={t} type="button" whileTap={{ scale: 0.94 }} onClick={() => onType(t)} aria-pressed={draft.type === t}
              className={`flex shrink-0 items-center gap-2 rounded-full border-2 py-1 pr-3 pl-1 text-[14px] font-semibold ${draft.type === t ? 'border-green-text' : 'border-transparent bg-mist'}`}>
              <span className="size-6 rounded-full" style={{ background: `radial-gradient(circle at 30% 30%, ${st.accent}, ${st.bg})` }} />{st.label}
            </m.button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className={`inline-flex cursor-pointer items-center gap-2 rounded-2xl border-2 border-line px-3.5 py-2.5 text-[15px] font-semibold hover:bg-mist ${busy ? 'opacity-60' : ''}`}>
          <ImagePlus size={17} className="text-green-text" />{busy ? 'Uploading…' : draft.bannerImage ? 'Change photo' : 'Upload a flyer or photo'}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void pick(e.target.files?.[0] ?? null)} disabled={busy} />
        </label>
        {draft.bannerImage ? <button type="button" onClick={onClear} className="inline-flex items-center gap-1 text-[14px] font-semibold text-muted hover:text-ink"><X size={14} />Use the {typeStyle(draft.type).label.toLowerCase()} pattern instead</button> : null}
      </div>
      <span className="text-[12.5px] text-muted">Best: a square flyer, at least 800 × 800 pixels (JPG, PNG or WebP, up to 5 MB). Event lists and the event page show all of it, never cropped. No photo? The cover uses a pattern for the type you pick.</span>
      {held ? (
        <div role="alert" className="flex flex-col gap-2.5 border-l-4 border-coral py-1 pl-3">
          <p className="text-[14.5px]">{held.why}</p>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" onClick={() => void upload(held.file)} className="inline-flex items-center border-2 border-night bg-surface px-3 py-1.5 font-mono text-[13px] font-semibold">Use anyway</button>
            <label className="inline-flex cursor-pointer items-center border-2 border-night bg-coral px-3 py-1.5 font-mono text-[13px] font-semibold text-night">Choose another
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void pick(e.target.files?.[0] ?? null)} />
            </label>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Toggle({ on, onChange, title, body }: { on: boolean; onChange: (v: boolean) => void; title: string; body: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-4 rounded-2xl border-2 border-line p-4 text-left hover:bg-mist">
      <span><b className="block text-[16px]">{title}</b><small className="text-[14px] text-muted">{body}</small></span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-green' : 'bg-line'}`}><m.span layout transition={spring.snap} className={`absolute top-1 size-5 rounded-full bg-white shadow ${on ? 'right-1' : 'left-1'}`} /></span>
    </button>
  );
}

function JoinStep({ draft, set }: { draft: EventDraft; set: <K extends keyof EventDraft>(k: K, v: EventDraft[K]) => void; school: string }) {
  const external = draft.attendanceSource === 'EXTERNAL';
  return (
    <div className="flex flex-col gap-5">
      <div role="radiogroup" aria-label="How students join" className="grid gap-2 sm:grid-cols-2">
        {([['GUILDOS', 'On Kintriva', 'Students register here, check in (with a QR pass at the door, or from the event page online), and earn a stamp when attendance is finalized.', Ticket], ['EXTERNAL', 'External link', 'Students register on Luma, Eventbrite or another site. A listing only.', Link2]] as const).map(([v, t, s, Icon]) => (
          <button key={v} type="button" role="radio" aria-checked={draft.attendanceSource === v} onClick={() => set('attendanceSource', v)} className={`flex flex-col items-start gap-1.5 rounded-2xl border-2 p-4 text-left ${draft.attendanceSource === v ? 'border-green-text bg-tint' : 'border-line'}`}>
            <Icon size={20} className="text-green-text" /><b className="text-[16px]">{t}</b><small className="text-[14px] text-muted">{s}</small>
          </button>
        ))}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <m.div key={draft.attendanceSource} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={spring.soft} className="flex flex-col gap-4">
          {external ? (
            <>
              <label className="flex flex-col gap-1.5"><span className={label}>Official registration link<Req /></span><input className={field} inputMode="url" value={draft.partnerRegistrationUrl} onChange={(e) => set('partnerRegistrationUrl', e.target.value)} placeholder="https://lu.ma/your-event" /></label>
              <label className="flex flex-col gap-1.5"><span className={label}>Organizer or site name<Opt /></span><input className={field} value={draft.partnerRegistrationLabel} maxLength={60} onChange={(e) => set('partnerRegistrationLabel', e.target.value)} placeholder="Luma" /></label>
              <p className="rounded-2xl bg-mist p-4 text-[15px]">This is a listing only. Kintriva doesn&apos;t see who registers or attends there, so the event page won&apos;t claim verified attendance, and there are no stamps or certificates. <b>Pilot:</b> after the event you can upload that site&apos;s attendance report; only people whose verified email matches are counted.</p>
            </>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5"><span className={label}>Capacity<Opt /></span><input type="number" min={0} className={field} value={draft.capacity || ''} onChange={(e) => set('capacity', Number(e.target.value) || 0)} placeholder="No limit" /></label>
                <label className="flex flex-col gap-1.5"><span className={label}>Registration closes<Opt /></span><input type="datetime-local" className={field} value={toLagosInput(draft.registrationDeadline)} onChange={(e) => set('registrationDeadline', fromLagosInput(e.target.value) || null)} /></label>
              </div>
              <div className="flex flex-col gap-2"><span className={label}>Registration access<Req /></span>
                <div role="radiogroup" aria-label="Registration access" className="grid gap-2 sm:grid-cols-3">
                  {([['OPEN', 'Open', 'Anyone can register'], ['APPROVAL', 'Approval', 'Review each request'], ['INVITE', 'Invite only', 'Private registration link']] as const).map(([v, t, sub]) => (
                    <button key={v} type="button" role="radio" aria-checked={draft.registrationPolicy === v} onClick={() => set('registrationPolicy', v)} className={`flex flex-col items-start rounded-2xl border-2 p-3 text-left ${draft.registrationPolicy === v ? 'border-green-text bg-tint' : 'border-line'}`}>
                      <span className="text-[15px] font-semibold">{t}</span><span className="text-[12.5px] text-muted">{sub}</span>
                    </button>
                  ))}
                </div>
                {draft.registrationPolicy === 'INVITE' ? <p className="text-[12.5px] text-muted">After publishing, copy the private registration link from the event workspace.</p> : null}
              </div>
              <div className="flex flex-col gap-2"><span className={label}>Who can attend<Req /></span>
                <div role="radiogroup" aria-label="Who can attend" className="grid grid-cols-2 gap-2">
                  {([['EVERYONE', 'Everyone'], ['SCHOOL', 'My school only']] as const).map(([v, t]) => (
                    <button key={v} type="button" role="radio" aria-checked={draft.audience === v} onClick={() => set('audience', v)} className={`rounded-2xl border-2 p-3 text-[15px] font-semibold ${draft.audience === v ? 'border-green-text bg-tint' : 'border-line'}`}>{t}</button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-2"><span className={label}>Who can find it<Req /></span>
                <div role="radiogroup" aria-label="Who can find it" className="grid grid-cols-2 gap-2">
                  {([['PUBLIC', 'Listed', 'In the events list; your members are told'], ['UNLISTED', 'Only with the link', 'Not listed, nobody is told']] as const).map(([v, t, sub]) => (
                    <button key={v} type="button" role="radio" aria-checked={draft.visibility === v} onClick={() => set('visibility', v)} className={`flex flex-col items-start rounded-2xl border-2 p-3 text-left ${draft.visibility === v ? 'border-green-text bg-tint' : 'border-line'}`}>
                      <span className="text-[15px] font-semibold">{t}</span><span className="text-[12.5px] text-muted">{sub}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-3 rounded-2xl border-2 border-line p-4"><h3 className="font-semibold">Registration questions</h3><p className="text-[15px] text-muted">Name, email, school and department come from the attendee’s account. Add up to 8 extra questions.</p><QuestionEditor questions={draft.registrationQuestions} onChange={(questions) => set('registrationQuestions', questions)} /></div>
              <Toggle on={draft.waitlistEnabled} onChange={(v) => set('waitlistEnabled', v)} title="Allow a waitlist when full" body="Students can queue when all places are taken. The next eligible student is confirmed when a place opens." />
              <Toggle on={draft.guestListVisible} onChange={(v) => set('guestListVisible', v)} title="Show the guest list" body="Attendees see who else is going. Each student can still hide themselves." />
              <Toggle on={draft.qrEnabled} onChange={(v) => set('qrEnabled', v)} title={draft.mode === 'VIRTUAL' ? 'Check-in' : 'QR check-in'} body={draft.mode === 'VIRTUAL' ? 'Attendees check in with Check in and join on the event page. Attendance only counts for people who checked in.' : draft.mode === 'HYBRID' ? 'Scan passes at the door; online attendees check in from the event page. Attendance only counts for people who checked in.' : 'Scan passes at the door. Attendance only counts for scanned students.'} />
              {draft.qrEnabled ? <Toggle on={draft.checkOutRequired} onChange={(v) => set('checkOutRequired', v)} title="Check-out too" body={draft.mode === 'VIRTUAL' ? 'Attendees press Check out on the event page after the end time, to confirm they stayed to the end.' : 'Scan again when people leave (online attendees press Check out on the event page), to confirm they stayed to the end.'} /> : null}
            </>
          )}
        </m.div>
      </AnimatePresence>
    </div>
  );
}

function CertificateStep({ draft, set }: { draft: EventDraft; set: <K extends keyof EventDraft>(k: K, v: EventDraft[K]) => void }) {
  return (
    <div className="flex flex-col gap-4">
      <div role="radiogroup" aria-label="Certificate" className="grid gap-2 sm:grid-cols-2">
        {([[true, 'Give certificates', 'For attendees you verify, your event team, or both. Use the Kintriva design or your own artwork.'], [false, 'No certificate', draft.attendanceSource === 'EXTERNAL' ? 'Listings get no stamps: attendance happens on the other site.' : 'Attendees still get their stamp.']] as const).map(([v, t, s]) => (
          <button key={t} type="button" role="radio" aria-checked={draft.certificateEnabled === v} onClick={() => set('certificateEnabled', v)} className={`flex flex-col items-start gap-1.5 rounded-2xl border-2 p-4 text-left ${draft.certificateEnabled === v ? 'border-green-text bg-tint' : 'border-line'}`}>
            {v ? <Award size={20} className="text-[var(--stamp-gold)]" /> : <X size={20} className="text-muted" />}<b className="text-[16px]">{t}</b><small className="text-[14px] text-muted">{s}</small>
          </button>
        ))}
      </div>
      {draft.certificateEnabled ? <CertificateDesigner draft={draft} set={set} /> : null}
      {draft.certificateEnabled ? (
        <div className="rounded-2xl border-2 border-line bg-surface p-5 text-[15px]">
          <b>{draft.certificateAudience === 'TEAM' ? 'How helpers qualify' : 'How attendees qualify'}</b>
          <ul className="mt-2 flex flex-col gap-1.5">
            {(draft.certificateAudience === 'TEAM' ? ['On the event team for this event', 'Marked as here on the day', 'You finalize attendance after the event'] : draft.attendanceSource === 'EXTERNAL' ? ['Matched by verified email from the attendance list you upload after the event', 'You finalize attendance'] : [draft.qrEnabled ? (draft.mode === 'VIRTUAL' ? 'Checked in with Check in and join' : draft.mode === 'HYBRID' ? 'Scanned in at the door, or checked in online' : 'Scanned in at the door') : 'Checked in (turn on check-in in the previous step)', ...(draft.qrEnabled && draft.checkOutRequired ? [draft.mode === 'VIRTUAL' ? 'Checked out at or after the end time' : 'Scanned out (or checked out online) at or after the end time'] : []), 'You finalize attendance after the event', ...(draft.certificateAudience === 'ALL' ? ['Helpers qualify when you mark them as here'] : [])]).map((r) => <li key={r} className="flex items-start gap-2"><Check size={16} className="mt-0.5 shrink-0 text-green-text" />{r}</li>)}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
