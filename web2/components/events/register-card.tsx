'use client';
import { ResendVerification } from '@/components/auth/verify-email';
import { RegistrationConfirmation } from '@/components/events/registration-confirmation';
import { RegistrationForm } from '@/components/events/registration-form';
import { Sheet } from '@/components/ui/sheet';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { Bookmark, BookmarkCheck, ExternalLink, Globe, LogOut, MapPin, Star, Ticket, Video } from 'lucide-react';
import type { EventDetail, Registration, User } from '@/lib/api/types';
import { cancelPlace, getEvent, partnerOpened, rateEvent, register, selfCheckIn, selfCheckOut, toggleSaved, updateRegistrationAnswers } from '@/lib/api/events';
import { dateTile, phaseOf, registrationOpen } from '@/lib/events';
import { spring } from '@/lib/motion';
import { Btn } from '@/components/ui/bits';
import { Stamp } from '@/components/brand/stamp';
import { useToast } from '@/components/ui/toast';
import { attendanceState, WAITING_BODY, WAITING_TITLE, waitingBy } from '@/lib/attendance';
import { fmtTime, fmtWhen } from '@/lib/format';
import { myCertificateName, saveCertificateName } from '@/lib/api/host';

// Holding a place. On a multi-day event a student can reach COMPLETED (enough days) or PARTIAL before
// it is over; they still hold their pass for the remaining days, so those count as holding a place too.
const ACTIVE: Registration['status'][] = ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE'];

/** The QR pass, printed in: it flips down from the top edge like a ticket coming out of a machine. */
export function Pass({ reg, title, name }: { reg: Registration; title: string; name: string }) {
  const [qr, setQr] = useState('');
  useEffect(() => { void import('qrcode').then((Q) => Q.toDataURL(reg.qrToken, { margin: 1, width: 360, color: { dark: '#190A38', light: '#FFFFFF' } }).then(setQr)); }, [reg.qrToken]);
  return (
    <m.div key="pass" initial={{ rotateX: -92, opacity: 0, y: -8 }} animate={{ rotateX: 0, opacity: 1, y: 0, transition: { ...spring.bouncy, delay: 0.05 } }} exit={{ opacity: 0, scale: 0.96 }}
      style={{ transformOrigin: 'top center', transformPerspective: 900 }}
      className="relative overflow-hidden rounded-none border-2 border-line bg-white text-[#190A38] shadow-lift">
      <div className="flex items-center justify-between bg-green px-4 py-2.5 text-white"><span className="flex items-center gap-2 text-[14px] font-semibold"><Ticket size={15} />Your pass</span><span className="text-[12px] font-semibold opacity-85">Show at the door</span></div>
      <div className="flex flex-col items-center gap-2 px-5 pt-4 pb-5">
        {qr ? <img src={qr} alt={`QR pass for ${title}`} width={200} height={200} className="size-[200px]" /> : <div className="shimmer size-[200px] rounded-xl" />}
        {reg.passCode ? <span className="font-mono text-[16px] font-semibold tracking-[.3em]">{reg.passCode}</span> : null}
        <b className="text-center font-display text-[16px] leading-tight">{title}</b>
        <span className="text-[14px] text-[#5B6760]">{name}</span>
      </div>
      {/* Ticket notches */}
      <span className="absolute top-[41px] -left-2.5 size-5 rounded-full bg-paper" /><span className="absolute top-[41px] -right-2.5 size-5 rounded-full bg-paper" />
    </m.div>
  );
}

/** Someone joining online: they attend over the internet, so they check in and out here instead of with a QR pass. */
export function isOnline(event: EventDetail['event'], reg: Registration | null) {
  return event.mode === 'VIRTUAL' || (event.mode === 'HYBRID' && reg?.attendanceMode === 'ONLINE');
}

/**
 * The online attendee's card. Joining checks them in (the server opens this from 15 minutes before the
 * start, once check-in is open), and it hands back the meeting link. After the end time they check out
 * here, which is what makes the event count, the same rule as the door scanner.
 */
function OnlineJoin({ detail, reg, onChange }: { detail: EventDetail; reg: Registration; onChange: (d: Partial<EventDetail>) => void }) {
  const { event } = detail;
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 20_000); return () => window.clearInterval(t); }, []);
  const start = event.startDate ? new Date(event.startDate).getTime() : NaN;
  const end = event.endDate ? new Date(event.endDate).getTime() : NaN;
  const running = event.status === 'CHECK_IN' || event.status === 'CHECK_OUT';
  const opensAt = start - 15 * 60_000;
  const canJoin = running && (!Number.isFinite(opensAt) || now >= opensAt);
  const ended = Number.isFinite(end) && now >= end;

  async function join() {
    // Phones only allow a new tab straight from the tap, so it opens first and gets its address after.
    const tab = window.open('', '_blank');
    setBusy(true);
    try {
      const r = await selfCheckIn(event.id);
      onChange({ viewerRegistration: r.registration });
      if (r.meetingLink) {
        if (tab) { tab.opener = null; tab.location.href = r.meetingLink; } else window.location.href = r.meetingLink;
        if (!reg.checkInAt) toast('You’re checked in. Enjoy the session.');
      } else {
        tab?.close();
        toast('You’re checked in, but the organizer hasn’t added the meeting link yet. Ask them for it.');
      }
    } catch (e) { tab?.close(); toast(e instanceof Error ? e.message : 'Unable to check in'); }
    finally { setBusy(false); }
  }
  async function leave() {
    setBusy(true);
    try {
      const r = await selfCheckOut(event.id);
      onChange({ viewerRegistration: r });
      toast('You’re checked out. It counts once the organizer finalizes attendance.');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to check out'); }
    finally { setBusy(false); }
  }

  const head = <p className="flex items-center gap-2 text-[15px] font-semibold"><Globe size={17} className="shrink-0" />You&apos;re joining online</p>;
  if (reg.checkOutAt) return <div className="flex flex-col gap-2">{head}<p className="rounded-2xl bg-tint px-4 py-3 text-[15px] text-green-text"><b>You&apos;re checked out.</b> It counts on your profile once the organizer finalizes attendance.</p></div>;
  if (reg.checkInAt) return (
    <div className="flex flex-col gap-3">
      {head}
      <p className="rounded-2xl bg-tint px-4 py-3 text-[15px] text-green-text"><b>You&apos;re checked in.</b> {ended ? 'The session has ended, so check out now to make it count.' : `Come back after it ends at ${fmtTime(event.endDate, event.timezone)} and check out here, so it counts.`}</p>
      {ended
        ? <Btn wide size="lg" onClick={() => void leave()} disabled={busy}><LogOut size={18} />{busy ? 'Checking out…' : 'Check out'}</Btn>
        : <Btn wide size="lg" onClick={() => void join()} disabled={busy}><Video size={18} />{busy ? 'Opening…' : 'Rejoin the meeting'}</Btn>}
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      {head}
      {canJoin
        ? <><Btn wide size="lg" onClick={() => void join()} disabled={busy}><Video size={18} />{busy ? 'Opening…' : 'Check in and join'}</Btn><p className="text-center text-[14px] text-muted">Joining here checks you in and opens the meeting.</p></>
        : <p className="rounded-2xl bg-mist px-4 py-3 text-[15px]">The meeting link opens here{Number.isFinite(opensAt) ? <> at <b>{fmtTime(new Date(opensAt).toISOString(), event.timezone)}</b>, 15 minutes before it starts</> : ' shortly before it starts'}. Joining checks you in.</p>}
    </div>
  );
}

function Rate({ eventId, initial, initialComment = '' }: { eventId: string; initial: number; initialComment?: string }) {
  const [rating, setRating] = useState(initial);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState(initialComment);
  const [sentComment, setSentComment] = useState(initialComment);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const save = (n: number) => { setRating(n); rateEvent(eventId, n, sentComment).then(() => toast('Thanks! The organizer will see your rating.')).catch((e: Error) => toast(e.message)); };
  async function send() {
    setBusy(true);
    try { await rateEvent(eventId, rating, comment.trim()); setSentComment(comment.trim()); toast('Thanks! The organizer will see your review.'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to send your review'); }
    finally { setBusy(false); }
  }
  return (
    <div className="flex w-full flex-col items-center gap-1.5">
      <b className="text-[16px]">{rating ? 'Your rating' : 'How was it?'}</b>
      <div role="radiogroup" aria-label="Rate this event" className="flex" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <m.button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n === 1 ? '' : 's'}`} onMouseEnter={() => setHover(n)} onClick={() => save(n)}
            whileTap={{ scale: 0.8, rotate: -12 }} transition={spring.snap} className="p-1">
            <Star size={28} className={n <= (hover || rating) ? 'fill-gold text-gold' : 'text-line'} />
          </m.button>
        ))}
      </div>
      {/* After the stars: a few words for the organizer, kept with the rating. */}
      {rating ? (
        <div className="mt-1 flex w-full flex-col gap-2 text-left">
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold">Your review <span className="font-normal text-muted">(optional)</span></span>
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} rows={3} placeholder="What went well? What could be better?"
              className="w-full resize-y rounded-none border-2 border-line bg-surface px-3 py-2 text-[15px] outline-none focus:border-green-text" />
          </label>
          <span className="flex items-center justify-between gap-3">
            <small className="text-[12.5px] text-muted">{comment.length}/500 · the organizer sees it with your rating</small>
            <Btn size="sm" kind="secondary" onClick={() => void send()} disabled={busy || comment.trim() === sentComment}>{busy ? 'Sending…' : sentComment ? 'Update review' : 'Send review'}</Btn>
          </span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The register card: sticky on the right on desktop, a bar at the bottom on phones.
 * `onRegistered` lets the guest list fly the student's face into the stack.
 */
export function RegisterCard({ detail, viewer, onChange, onRegistered, compact }: {
  detail: EventDetail; viewer: User | null; onChange: (d: Partial<EventDetail>) => void; onRegistered: () => void; compact?: boolean;
}) {
  const { event } = detail;
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [inviteToken, setInviteToken] = useState('');
  useEffect(() => setInviteToken(new URLSearchParams(window.location.search).get('invite') ?? ''), []);
  const phase = phaseOf(event);
  // Stamp, "attended" and the certificate button all hang off this one state.
  const state = attendanceState(event, detail.viewerAttended);
  const reg = detail.viewerRegistration;
  const active = Boolean(reg && ACTIVE.includes(reg.status));
  const spots = event.capacity ? Math.max(0, event.capacity - event.goingCount) : null;
  const ext = event.externalRegistration;
  const canEditAnswers = Boolean(viewer && reg && !event.external && !event.finalized && Boolean(event.startDate && new Date(event.startDate).getTime() > Date.now()) && ['PUBLISHED', 'ANNOUNCED', 'POSTPONED'].includes(event.status) && phase === 'BEFORE' && !reg.checkInAt && ['CONFIRMED', 'PENDING_APPROVAL', 'WAITLISTED'].includes(reg.status) && (detail.registrationQuestions.length || reg.answers?.length));

  const [registrationForm, setRegistrationForm] = useState<'register' | 'edit' | null>(null);
  // A hybrid event asks how they'll attend; in person keeps the QR pass, online checks in from this page.
  const [joinMode, setJoinMode] = useState<'PHYSICAL' | 'ONLINE'>('PHYSICAL');
  const online = isOnline(event, reg ?? null);
  const [saving, setSaving] = useState(false);
  async function flipSaved() {
    setSaving(true);
    try {
      const r = await toggleSaved(event.id);
      onChange({ saved: r.bookmarked });
      toast(r.bookmarked ? 'Saved. Find it under Saved in My events.' : 'Removed from saved');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to save'); }
    finally { setSaving(false); }
  }
  const closeRegistration = useCallback(() => { if (!busy) setRegistrationForm(null); }, [busy]);
  async function saveAnswers(answers: Record<string, string>) {
    setBusy(true);
    try {
      const updated = await updateRegistrationAnswers(event.id, answers);
      onChange({ viewerRegistration: updated });
      setRegistrationForm(null);
      toast('Your registration answers were updated.');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to save answers'); }
    finally { setBusy(false); }
  }
  async function go(answers: Record<string, string> = {}) {
    if (!viewer) return;
    // The partner site opens straight from the tap; phones block tabs opened after waiting on the network.
    if (ext) window.open(ext.url, '_blank', 'noopener');
    setBusy(true);
    try {
      const r = await register(event.id, answers, inviteToken, event.mode === 'HYBRID' ? joinMode : undefined);
      setRegistrationForm(null);
      // Show the pass as soon as the server says yes, then refresh the rest (counts, guest list) in the
      // background, so the Register button never comes back while that second request runs.
      onChange({ viewerRegistration: r, event: { ...event, goingCount: event.goingCount + (r.status === 'CONFIRMED' ? 1 : 0) } });
      if (ext) void partnerOpened(event.id).catch(() => undefined);
      void getEvent(event.slug).then((fresh) => onChange(fresh)).catch(() => undefined);
      if (r.status === 'CONFIRMED') onRegistered();
      else toast(r.status === 'WAITLISTED' ? 'You joined the waitlist. Your place is not confirmed yet.' : 'Your request was sent to the organizer.');
      if (navigator.vibrate) navigator.vibrate(18);
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to register'); }
    finally { setBusy(false); }
  }
  const [asking, setAsking] = useState(false);
  const leave = () => setAsking(true);
  async function giveUp() {
    setAsking(false);
    setBusy(true);
    try { await cancelPlace(event.id); const fresh = await getEvent(event.slug).catch(() => null); onChange(fresh ?? { viewerRegistration: null, event: { ...event, goingCount: Math.max(0, event.goingCount - (active ? 1 : 0)) } }); toast(reg?.status === 'WAITLISTED' ? 'You left the waitlist.' : reg?.status === 'PENDING_APPROVAL' ? 'Your request was withdrawn.' : 'Your place is cancelled.'); }
    catch (e) { toast(e instanceof Error ? e.message : 'Unable to cancel'); }
    finally { setBusy(false); }
  }

  let body: React.ReactNode;
  if (detail.canManage) {
    body = <><p className="text-[15px] text-muted">You&apos;re running this event.</p><Btn wide href={`/events/${event.slug}/manage`}>Open event workspace</Btn></>;
  } else if (phase === 'CANCELLED') {
    body = <p className="rounded-2xl bg-mist px-4 py-3 text-[15px] font-semibold">This event was cancelled.</p>;
  } else if (phase === 'AFTER') {
    const held = Boolean(reg && !['CANCELLED', 'REJECTED', 'WAITLISTED', 'PENDING_APPROVAL'].includes(reg.status));
    body = state === 'ATTENDED' ? (
      <div className="flex flex-col items-center gap-3 text-center">
        <m.div initial={{ scale: 1.6, opacity: 0, rotate: -30 }} animate={{ scale: 1, opacity: 1, rotate: -8, transition: spring.bouncy }}>
          <Stamp label={event.title} date={dateTile(event.startDate, event.timezone)} size={150} />
        </m.div>
        <p className="text-[16px]"><b>You attended.</b> It counts on your profile.</p>
        {detail.viewerCertificateSerial ? <Btn wide kind="gold" href={`/certificates/${detail.viewerCertificateSerial}`}>View your certificate</Btn>
          : event.certificate !== 'NONE' && viewer?.emailVerified === false ? <p className="rounded-2xl bg-[color-mix(in_srgb,var(--gold)_30%,var(--surface))] px-4 py-3 text-[15px]">Your certificate is waiting: verify your email and it&apos;s issued straight away. <ResendVerification email={viewer.email} /></p> : null}
        {!event.multiDay ? <Rate eventId={event.id} initial={detail.viewerRating?.rating ?? 0} initialComment={detail.viewerRating?.comment ?? ''} /> : null}
      </div>
    ) : !held ? (
      <p className="rounded-2xl bg-mist px-4 py-3 text-[15px]">This event has ended.</p>
    ) : event.external ? (
      // An external listing: we never scanned anyone, so we never say whether it "counts" until a report is finalized.
      <p className="rounded-2xl bg-mist px-4 py-3 text-[15px]">{event.finalized
        ? `Attendance for this event came from the organizer's report from ${ext?.label ?? 'the other site'}, and it didn't include you.`
        : <>Registration and attendance for this event were on {ext?.label ?? 'another site'}. Nothing is recorded here until the organizer shares their attendance list, matched by email. Used a different email there? <Link href="/me/edit#other-emails" className="font-semibold underline">Link it to your account</Link> before they do.</>}</p>
    ) : state === 'AWAITING_FINALIZE' ? (
      // Over, not finalized: nothing is decided yet, so nothing is said to count or not count.
      <div className="flex flex-col items-center gap-3 text-center">
        <Stamp state="pending" label={event.title} size={120} title="Attendance not finalized yet" />
        <p className="text-[16px]"><b>{WAITING_TITLE}</b></p>
        <p className="text-[15px] text-muted">{WAITING_BODY}</p>
        {waitingBy(event) ? <p className="text-[14px] font-semibold">{waitingBy(event)}</p> : null}
        {online && reg?.checkInAt && !reg.checkOutAt && (event.status === 'CHECK_IN' || event.status === 'CHECK_OUT') ? <div className="w-full"><OnlineJoin detail={detail} reg={reg} onChange={onChange} /></div>
          : !reg?.checkInAt ? <p className="rounded-2xl bg-mist px-4 py-3 text-left text-[14px]">We don&apos;t have a check-in for you yet. If you were there, tell the organizer before they finalize.</p>
          : !reg.checkOutAt ? <p className="rounded-2xl bg-mist px-4 py-3 text-left text-[14px]">We have your check-in but no check-out. If you stayed to the end, tell the organizer: they can correct it before finalizing.</p>
          : null}
      </div>
    ) : (
      // Finalized and not counted: say why, in the past tense.
      <p className="rounded-2xl bg-mist px-4 py-3 text-[15px]">{reg?.checkInAt ? 'You were scanned in but not out, so this event doesn’t count on your profile.'
        : 'You registered but weren’t scanned in, so this event doesn’t count on your profile.'}</p>
    );
  } else if (reg && reg.status === 'PENDING_APPROVAL') {
    body = <><p className="rounded-2xl bg-tint px-4 py-3 text-[15px] font-semibold text-green-text">Your request was received. Your place is not confirmed yet. We’ll notify you when the organizer approves or declines.</p><Btn kind="secondary" onClick={leave} disabled={busy}>Withdraw request</Btn></>;
  } else if (reg && reg.status === 'REJECTED') {
    body = <p className="rounded-2xl bg-mist px-4 py-3 text-[15px]">The organizer declined your request for this event. Contact the organizer if you need help.</p>;
  } else if (reg && reg.status === 'WAITLISTED') {
    body = <><p className="rounded-2xl bg-mist px-4 py-3 text-[15px]"><b>You’re on the waitlist.</b> Your place is not confirmed, and you don’t have a pass yet. We’ll notify you here and by email if an eligible place opens.</p><Btn kind="secondary" onClick={leave} disabled={busy}>Leave waitlist</Btn></>;
  } else if (active && ext) {
    body = (
      <>
        <p className="rounded-2xl bg-tint px-4 py-3 text-[15px] font-semibold text-green-text">You&apos;re registered here. Finish registering on {ext.label} with the same email.</p>
        <p className="text-center text-[14px] text-muted">Your attendance comes from {ext.label}&apos;s list, matched by email. Using a different email there? <Link href="/me/edit#other-emails" className="font-semibold underline">Link it to your account</Link>.</p>
        <Btn wide href={ext.url}>Open {ext.label}<ExternalLink size={16} /></Btn>
        <button type="button" onClick={leave} disabled={busy} className="text-[14px] font-semibold text-muted hover:text-ink">Cancel my place</button>
      </>
    );
  } else {
    body = (
      <AnimatePresence mode="popLayout" initial={false}>
        {active && reg && viewer ? (
          <div key="has" className="flex flex-col gap-3">
            <RegistrationConfirmation event={event} online={online} />
            {event.external
              ? <p className="flex items-start gap-2.5 rounded-2xl bg-mist px-4 py-3 text-[15px]"><ExternalLink size={17} className="mt-0.5 shrink-0 text-muted" /><span>Your ticket and check-in are on {ext?.label ?? 'the partner site'}. {ext ? <a href={ext.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-green-text underline underline-offset-4">Open {ext.label}</a> : null}</span></p>
              : online ? <OnlineJoin detail={detail} reg={reg} onChange={onChange} />
              : <>{event.mode === 'HYBRID' ? <p className="flex items-center gap-2 text-[15px] font-semibold"><MapPin size={17} className="shrink-0" />You&apos;re attending in person</p> : null}<Pass reg={reg} title={event.title} name={viewer.fullName} /></>}
            {!reg.checkInAt ? <button type="button" onClick={leave} disabled={busy} className="text-[14px] font-semibold text-muted hover:text-ink">Cancel my place</button> : null}
          </div>
        ) : (
          <m.div key="ask" exit={{ scaleY: 0.2, opacity: 0, transition: { duration: 0.18 } }} style={{ transformOrigin: 'bottom' }} className="flex flex-col gap-2">
            {event.registrationPolicy === 'INVITE' && !inviteToken ? <p className="rounded-2xl bg-mist px-4 py-3 text-center text-[15px]">This event is invite-only. Open the private invitation link shared by the organizer.</p>
              : !viewer ? <Btn wide size="lg" href={`/login?next=${encodeURIComponent(`/events/${event.slug}${inviteToken ? `?invite=${inviteToken}` : ''}`)}`}>Sign in to register</Btn>
              : registrationOpen(event) && (spots !== 0 || (!event.external && event.waitlistEnabled)) ? <Btn wide size="lg" data-register-start="" onClick={() => ext ? void go() : setRegistrationForm('register')} disabled={busy}>{busy ? 'Registering…' : ext ? <>Register on {ext.label}<ExternalLink size={17} /></> : event.registrationPolicy === 'APPROVAL' ? 'Request a place' : spots === 0 && event.waitlistEnabled ? 'Join waitlist' : 'Register'}</Btn>
              : <p className="rounded-2xl bg-mist px-4 py-3 text-center text-[15px] font-semibold">{spots === 0 ? 'All spots are taken.' : 'Registration is not open right now.'}</p>}
          </m.div>
        )}
      </AnimatePresence>
    );
  }

  // The event team (community Volunteers and this event's helpers): their job and the way to the door,
  // above whatever else the card says. The big scanner button is for the Door duty (or no duty yet);
  // others get a small link, since anyone on the team may be pulled to a busy door.
  const myDuty = detail.viewerDuty;
  const onDoor = !myDuty?.duty || myDuty.duty === 'Door';
  const helperDoor = detail.viewerIsHelper && (phase === 'BEFORE' || phase === 'LIVE') ? (
    <div className="flex flex-col gap-2 rounded-2xl bg-tint p-3">
      {myDuty?.duty
        ? <p className="text-[15px] text-green-text">Your duty: <b className="text-[16px]">{myDuty.duty}</b></p>
        : <p className="text-[15px] font-semibold text-green-text">{detail.viewerIsCommunityVolunteer ? <>You&apos;re a Volunteer in {event.community.name}, so you can scan this event.</> : <>You&apos;re an event helper for this event.</>}</p>}
      {myDuty?.reportAt ? <p className="text-[14px]">Arrive by <b>{fmtWhen(myDuty.reportAt, event.timezone)}</b></p> : null}
      {myDuty?.note ? <p className="break-words text-[14px] text-muted">From the organizer: “{myDuty.note}”</p> : null}
      {myDuty?.duty === 'Registration desk'
        ? <><Btn wide href={`/events/${event.slug}/manage#guests`}>Open the guest list</Btn><Link href={`/events/${event.slug}/manage`} className="text-[14px] font-semibold text-green-text underline">Door scanner, if you're needed there</Link></>
        : onDoor
        ? <Btn wide href={`/events/${event.slug}/manage`}>Open the door scanner</Btn>
        : <Link href={`/events/${event.slug}/manage`} className="text-[14px] font-semibold text-green-text underline">Door scanner, if you're needed there</Link>}
    </div>
  ) : null;
  return (
    <div className={`flex flex-col gap-3 ${compact ? '' : 'overflow-hidden border-2 border-night bg-surface p-5 shadow-lift'}`}>
      {helperDoor}
      {!compact && phase === 'BEFORE' && !active ? (
        <div className="-mx-5 -mt-5 mb-1 flex items-start justify-between gap-3 border-b border-line bg-tint px-5 py-4">
          <span><b className="block text-[16px]">Registration</b><small className="mt-0.5 block text-[12.5px] text-muted">{event.registrationDeadline ? `Closes ${fmtWhen(event.registrationDeadline, event.timezone)}` : 'Registration is open now'}</small></span>
          {spots !== null ? <span className="rounded-none bg-surface px-2.5 py-1 text-[12.5px] font-semibold">{spots ? `${spots} left` : 'Full'}</span> : <span className="rounded-none bg-surface px-2.5 py-1 text-[12.5px] font-semibold">Open</span>}
        </div>
      ) : null}
      {body}
      {viewer && active && phase !== 'AFTER' && event.certificate !== 'NONE' ? <CertificateNameLine /> : null}
      {!active && phase === 'BEFORE' && event.certificate !== 'NONE' ? <p className="flex items-center justify-center gap-1.5 text-center text-[12.5px] text-muted"><Ticket size={14} />{event.external ? `Your stamp and certificate come after the organizer shares ${ext?.label ?? 'the other site'}'s attendance list.` : 'Verified attendance unlocks your event stamp and certificate.'}</p> : null}
      {canEditAnswers ? <Btn wide kind="secondary" onClick={() => setRegistrationForm('edit')} disabled={busy}>Edit registration answers</Btn> : null}
      {viewer && !active && phase === 'BEFORE' && !compact ? <Btn wide kind="secondary" onClick={() => void flipSaved()} disabled={saving} aria-pressed={detail.saved}>{detail.saved ? <><BookmarkCheck size={17} />Saved</> : <><Bookmark size={17} />Save for later</>}</Btn> : null}
      <Sheet open={Boolean(registrationForm)} onClose={closeRegistration} title={registrationForm === 'edit' ? 'Edit registration answers' : 'Register for this event'}>
        {registrationForm === 'register' && event.mode === 'HYBRID' ? (
          <div role="radiogroup" aria-label="How will you attend?" className="flex flex-col gap-1.5 px-5 pb-4">
            <span className="text-[14px] font-semibold">How will you attend?</span>
            <div className="grid grid-cols-2 gap-2">
              {([['PHYSICAL', 'In person', <MapPin key="p" size={16} />], ['ONLINE', 'Online', <Globe key="o" size={16} />]] as const).map(([v, label, icon]) => (
                <button key={v} type="button" role="radio" aria-checked={joinMode === v} onClick={() => setJoinMode(v)}
                  className={`flex h-11 items-center justify-center gap-2 border-2 text-[15px] font-semibold ${joinMode === v ? 'border-night bg-night text-paper' : 'border-line bg-surface text-ink'}`}>{icon}{label}</button>
              ))}
            </div>
          </div>
        ) : null}
        {viewer ? <RegistrationForm questions={detail.registrationQuestions} viewer={viewer} busy={busy} onSubmit={registrationForm === 'edit' ? saveAnswers : go} editing={registrationForm === 'edit'} submitLabel={event.registrationPolicy === 'APPROVAL' ? 'Send request' : spots === 0 && event.waitlistEnabled ? 'Join waitlist' : 'Confirm registration'} initialAnswers={registrationForm === 'edit' ? reg?.answers : undefined} /> : null}
      </Sheet>
      <ConfirmSheet open={asking} onClose={() => setAsking(false)} title={reg?.status === 'WAITLISTED' ? 'Leave the waitlist?' : reg?.status === 'PENDING_APPROVAL' ? 'Withdraw your request?' : 'Give up your place?'}
        body={reg?.status === 'WAITLISTED' || reg?.status === 'PENDING_APPROVAL' ? <>Your request for <b>{event.title}</b> will be cancelled. Rejoining puts you at the end of the queue.</> : <>Your pass for <b>{event.title}</b> stops working{event.capacity ? ' and the place goes to someone else' : ''}. You can register again while registration is open.</>}
        confirmLabel={reg?.status === 'WAITLISTED' ? 'Leave waitlist' : reg?.status === 'PENDING_APPROVAL' ? 'Withdraw request' : 'Give up my place'} cancelLabel={active ? 'Keep my place' : 'Keep waiting'} onConfirm={giveUp} />
    </div>
  );
}

/** "Your certificate will read: …", so students fix their name before the certificate is issued. */
function CertificateNameLine() {
  const toast = useToast();
  const [names, setNames] = useState<{ certificateName: string; fullName: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { myCertificateName().then(setNames).catch(() => undefined); }, []);
  if (!names) return null;
  const shown = names.certificateName || names.fullName;
  async function save() {
    setBusy(true);
    try { const r = await saveCertificateName(value); setNames(r); setEditing(false); toast('Saved. Your certificates will use this name.'); }
    catch (e) { toast(e instanceof Error ? e.message : 'That didn\u2019t work'); }
    finally { setBusy(false); }
  }
  return editing ? (
    <div className="flex flex-col gap-2 rounded-2xl border-2 border-line bg-surface p-3">
      <label htmlFor="cert-name" className="text-[14px] font-semibold">Name on your certificates</label>
      <input id="cert-name" value={value} onChange={(e) => setValue(e.target.value)} maxLength={100} placeholder={names.fullName} className="h-11 rounded-2xl border-2 border-line bg-surface px-3 outline-none focus:border-green-text" />
      <p className="text-[12.5px] text-muted">Use your full name as it should appear, for example on school records. Leave it empty to use your account name.</p>
      <div className="flex gap-2"><Btn size="sm" onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn><Btn size="sm" kind="secondary" onClick={() => setEditing(false)}>Cancel</Btn></div>
    </div>
  ) : (
    <p className="text-center text-[14px] text-muted">Your certificate will read <b className="text-ink">{shown}</b>. <button type="button" onClick={() => { setValue(names.certificateName || names.fullName); setEditing(true); }} className="font-semibold underline">Change</button></p>
  );
}
