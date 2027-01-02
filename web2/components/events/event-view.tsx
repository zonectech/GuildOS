'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { PageHero } from '@/components/layout/page';
import Image from 'next/image';
import * as m from 'motion/react-m';
import { useScroll, useTransform } from 'motion/react';
import { ArrowRight, Award, BadgeCheck, CloudOff, ExternalLink, Flag, Globe, LifeBuoy, Mail, MapPin, MessageCircle, Phone, ShieldCheck, Ticket, Users } from 'lucide-react';
import type { EventDetail } from '@/lib/api/types';
import { getEvent } from '@/lib/api/events';
import { NAMED_HOST_LABEL, respondCommunityPartnership, respondPersonHost } from '@/lib/api/host';
import { isNotFound } from '@/lib/api/client';
import { ErrorState } from '@/components/ui/error-state';
import { NotFoundPanel } from '@/components/ui/not-found-panel';
import { phaseOf, placeLabel, registrationOpen, shortWhen, typeStyle, whenLabel } from '@/lib/events';
import { renderMarkdown } from '@/lib/markdown';
import { page, rise, spring } from '@/lib/motion';
import { usePoll } from '@/lib/poll';
import { useSession } from '@/lib/session';
import { Avatar } from '@/components/ui/avatar';
import { CommunityLogo } from '@/components/communities/bits';
import { ContactButton } from '@/components/inbox/contact';
import { DateTile } from '@/components/ui/bits';
import { useToast } from '@/components/ui/toast';
import { BRAND as BRAND_NAME } from '@/lib/brand';
import { EventCover } from './cover';
import { categoryLabel, categoryOf } from './browse-sections';
import { GuestSection } from './guest-list';
import { LiveBadge } from './event-card';
import { RegisterCard } from './register-card';
import { VenueMap } from './venue-map';
import { MemoriesSection } from './memories';
import { fmtWhen } from '@/lib/format';
import { attendanceState } from '@/lib/attendance';
import { isOffline, savedPass } from '@/lib/offline';
import type { GoingRow } from '@/lib/api/events';
import { Pass } from './register-card';
import { Btn } from '@/components/ui/bits';
import { EventReviewsSection } from '@/components/communities/reviews';
import { SHOW_COMMUNITY_RATINGS } from '@/lib/flags';

const Row = ({ icon, title, sub, children }: { icon: React.ReactNode; title: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) => (
  <m.div variants={rise} className="flex items-center gap-3.5">
    {icon}
    <div className="min-w-0"><b className="block text-[16px] leading-snug">{title}</b>{sub ? <span className="block text-[15px] text-muted">{sub}</span> : null}</div>
    {children}
  </m.div>
);
const IconTile = ({ children }: { children: React.ReactNode }) => <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-mist text-muted">{children}</span>;

/**
 * One event, as a full page.
 * `scroller` is a scroll box other than the window, if the view is ever shown inside one (for the cover parallax).
 */
export function EventView({ slug, scroller, initial = null }: { slug: string; scroller?: React.RefObject<HTMLElement | null>; initial?: EventDetail | null }) {
  const { user, loading } = useSession();
  const toast = useToast();
  // `initial` is the public copy the server rendered the page with (what a visitor sees).
  const [detail, setDetail] = useState<EventDetail | null>(initial);
  // The page only animates in when it had to be loaded here; a server-rendered page shows at once.
  const [arrived] = useState(() => !initial);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [me, setMe] = useState(false);
  // Whose personal copy is loaded. Until it matches the signed-in person, their own register card and
  // guest list stay as placeholders, so nobody who already has a place is offered Register.
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  // No connection, and this page couldn't load: the pass saved on this device, shown on its own.
  const [offlineOnly, setOfflineOnly] = useState<GoingRow | null>(null);
  const [offline, setOffline] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  // The flyer's own shape (width ÷ height), once it loads: square and tall flyers get a taller box.
  const [coverRatio, setCoverRatio] = useState<number | null>(null);
  const lastToast = useRef(0);

  // Wait for the session (the answer depends on who asks), then load once. A visitor already has the
  // server's copy, so only signed-in people (their pass, saved state) and a page with no copy fetch.
  // Someone signed in on this device is known before the server confirms it, so their copy starts
  // loading at once instead of after that check (one round trip less before the register card shows).
  const fetched = useRef('');
  useEffect(() => {
    if (loading && !user) return;
    if (!user && initial && attempt === 0) return;
    const key = `${user?.id ?? ''}:${attempt}`;
    if (fetched.current === key) return;
    fetched.current = key;
    setError(null);
    getEvent(slug).then((d) => { setLoadedFor(user?.id ?? null); setOffline(false); setDetail(d); setMe(Boolean(d.viewerRegistration && ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE'].includes(d.viewerRegistration.status))); }).catch((e) => {
      // Offline: your saved pass for this event, if you hold a place (saved from your Going list).
      const saved = user && isOffline(e) ? savedPass(user.id, slug) : null;
      setLoadedFor(user?.id ?? null);
      if (!saved?.pass) { setError(e); return; }
      setOffline(true);
      const reg = { id: '', status: saved.status as never, qrToken: saved.pass.qrToken, passCode: saved.pass.passCode, checkInAt: saved.checkInAt, checkOutAt: null };
      setDetail((d) => (d ? { ...d, viewerRegistration: reg } : d));
      setMe(true);
      setOfflineOnly((cur) => cur ?? saved);
    });
  }, [slug, user?.id, loading, attempt]); // eslint-disable-line react-hooks/exhaustive-deps -- `initial` only matters on the first load

  // While the page is open, check for new guests. Join notices: never name hidden or anonymous guests,
  // at most one every 30 seconds, and bursts grouped ("5 people just joined").
  const check = useCallback(async () => {
    if (!detail) return false;
    const fresh = await getEvent(slug);
    const before = detail.event.goingCount;
    const after = fresh.event.goingCount;
    setDetail((d) => (d ? { ...d, ...fresh } : d));
    setMe(Boolean(fresh.viewerRegistration && ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE'].includes(fresh.viewerRegistration.status)));
    // An end time moved by the organizer (Extend, End now) or a status change counts as news, so the
    // page keeps checking often and an online attendee's Check out button appears within seconds.
    const moved = fresh.event.endDate !== detail.event.endDate || fresh.event.status !== detail.event.status;
    if (after <= before) return moved || fresh.event.checkedInCount !== detail.event.checkedInCount;
    const joined = after - before;
    if (Date.now() - lastToast.current >= 30_000) {
      // No names: people who hide from guest lists must not be announced either.
      toast(joined > 1 ? `${joined} people just joined` : 'Someone just joined', <Users size={16} className="text-green-text" />);
      lastToast.current = Date.now();
    }
    return true;
  }, [detail, slug, toast]);
  const phase = detail ? phaseOf(detail.event) : 'BEFORE';
  usePoll(check, 15_000, Boolean(detail) && (phase === 'BEFORE' || phase === 'LIVE'));

  if (!detail && offlineOnly?.pass) return (
    <div className="mx-auto flex max-w-[420px] flex-col gap-4 px-4 pt-8 pb-20">
      <p role="status" className="flex items-start gap-2.5 rounded-2xl bg-mist px-4 py-3 text-[15px]"><CloudOff size={17} className="mt-0.5 shrink-0 text-muted" /><span><b>You&apos;re offline.</b> Here&apos;s your pass, saved on this device. It works at the door.</span></p>
      <Pass reg={{ id: '', status: offlineOnly.status as never, qrToken: offlineOnly.pass.qrToken, passCode: offlineOnly.pass.passCode, checkInAt: offlineOnly.checkInAt, checkOutAt: null }} title={offlineOnly.event.title} name={user?.fullName ?? ''} />
      <p className="text-center text-[14px] text-muted">{fmtWhen(offlineOnly.event.startDate, offlineOnly.event.timezone)}{offlineOnly.event.venue ? ` · ${offlineOnly.event.venue}` : ''}</p>
    </div>
  );
  if (error && !detail) return isNotFound(error)
    ? <NotFoundPanel title="No event at this address" body="It may have been removed, or the link is mistyped." />
    : <ErrorState error={error} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!detail) return <ViewSkeleton />;

  const { event } = detail;
  async function answerInvite(kind: 'person' | 'community', accept: boolean) {
    setInviteBusy(true);
    try {
      if (kind === 'person' && detail?.viewerPersonHostInvite) await respondPersonHost(event.id, detail.viewerPersonHostInvite.id, accept);
      if (kind === 'community' && detail?.viewerPartnershipInvite) await respondCommunityPartnership(detail.viewerPartnershipInvite.partnershipId, accept);
      const fresh = await getEvent(slug);
      setDetail(fresh);
      toast(accept ? kind === 'person' ? 'Host invitation accepted' : 'Community co-host invitation accepted' : 'Invitation declined');
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to answer invitation'); }
    finally { setInviteBusy(false); }
  }
  // Once it is over (or called off), the page speaks in the past tense and the cover is muted.
  const ended = phase === 'AFTER';
  const cancelled = phase === 'CANCELLED';
  const past = ended || cancelled;
  // The one source for anything about attendance on this page.
  const state = attendanceState(event, detail.viewerAttended);
  const viewerReady = user ? loadedFor === user.id : !loading;
  const ext = event.external ? (event.externalRegistration?.label ?? 'another site') : '';
  const when = whenLabel(event, past);
  const st = typeStyle(event.type);
  const startFromBar = () => {
    const card = document.getElementById('register');
    const start = card?.querySelector<HTMLElement>('[data-register-start]') ?? card?.querySelector<HTMLElement>('a[href^="/login"]');
    if (start && !start.hasAttribute('disabled')) { start.click(); return; }
    card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const merge = (patch: Partial<EventDetail>) => { setDetail((d) => (d ? { ...d, ...patch } : d)); if ('viewerRegistration' in patch) setMe(Boolean(patch.viewerRegistration && ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE'].includes(patch.viewerRegistration.status))); };
  const eligibility = past ? [] : [
    event.registrationPolicy === 'APPROVAL' ? 'The organizer approves each registration.' : '',
    event.registrationPolicy === 'INVITE' ? 'Invite only.' : '',
    // An open registration shows the spots left on the register card, so the limit is only said here otherwise.
    event.capacity && !registrationOpen(event) ? `Limited to ${event.capacity} spots.` : '',
  ].filter(Boolean);
  const contact = detail.contacts.find((c) => c.email || c.phone);
  const status = cancelled ? 'Cancelled' : ended ? 'Ended' : phase === 'LIVE' ? 'Happening now' : event.externalRegistration ? `Registration on ${event.externalRegistration.label}` : registrationOpen(event) ? 'Registration open' : 'Registration not open';
  const statusSub = cancelled
    ? (event.cancellationReason && !/^Cancelled by the organizers$/i.test(event.cancellationReason) ? `Reason from the organizer: ${event.cancellationReason}` : 'Everyone registered was told.')
    : ended
      ? ext ? `Registration was on ${ext}`
        // "Attended" is only said once the organizer has finalized.
        : event.finalized ? ([event.attendedCount ? `${event.attendedCount} attended` : '', event.goingCount ? `${event.goingCount} registered` : ''].filter(Boolean).join(' · ') || 'No attendance was recorded.')
          : [event.goingCount ? `${event.goingCount} registered` : '', 'attendance not finalized yet'].filter(Boolean).join(' · ')
      : phase === 'BEFORE' && event.registrationDeadline ? `Closes ${fmtWhen(event.registrationDeadline, event.timezone)}` : undefined;
  const placeSub = cancelled
    ? (event.mode === 'VIRTUAL' ? 'Was planned online' : event.mode === 'HYBRID' ? 'Was planned in person and online' : 'Was planned in person')
    : ended
      ? (event.mode === 'VIRTUAL' ? 'Held online' : event.mode === 'HYBRID' ? 'Held in person and online' : 'Held in person')
      : event.mode === 'HYBRID' ? 'In person and online' : event.mode === 'VIRTUAL' ? (ext ? `Join details are on ${ext}` : 'Join link unlocks when you check in') : undefined;
  const pastChip = past ? <span className={`absolute top-4 left-4 rounded-none px-3 py-1.5 text-[14px] font-extrabold backdrop-blur ${cancelled ? 'bg-ink text-paper' : 'bg-[rgb(17_23_20/.72)] text-white'}`}>{cancelled ? 'Cancelled' : 'Past event'}</span> : null;

  const details = <>
            <Row icon={<DateTile value={event.startDate} tz={event.timezone} />} title={when.day} sub={when.time} />
            <Row icon={<IconTile>{event.mode === 'VIRTUAL' ? <Globe size={20} /> : <MapPin size={20} />}</IconTile>} title={placeLabel(event)} sub={placeSub}>
            </Row>
            <VenueMap event={event} />
            {/* Open registration here is on the register card already, so this row only says other states. */}
            {status === 'Registration open' ? null : <Row icon={<IconTile><Ticket size={20} /></IconTile>} title={status} sub={statusSub} />}
            {/* Events run on another site can still give certificates: the organizer brings its attendance list here. */}
            {!cancelled && (event.certificate !== 'NONE' || event.finalized) ? (
              <Row icon={<IconTile><Award size={20} className={event.certificate !== 'NONE' ? 'text-[var(--stamp-gold)]' : ''} /></IconTile>}
                title={event.certificate !== 'NONE' ? (event.finalized ? 'Certificates issued' : 'Certificate available') : 'No certificate'}
                sub={event.certificate !== 'NONE'
                  ? (event.finalized ? 'To everyone whose attendance the organizer finalized'
                    : ext ? `Given after the organizer brings the attendance list from ${ext}. Use the same email on both sites.` : 'Issued to attendees after the organizer finalizes attendance')
                  : event.finalized ? 'Attendance still counted on profiles' : 'Attendance still counts on your profile once the organizer finalizes it'} />
            ) : null}
            {ext && !cancelled ? (
              <m.p variants={rise} className="flex items-start gap-2.5 rounded-2xl bg-mist px-4 py-3 text-[15px]"><ExternalLink size={17} className="mt-0.5 shrink-0 text-muted" /><span>{event.certificate !== 'NONE' || event.finalized
                ? <><b>Registration and check-in {past ? 'were' : 'are'} on {ext}.</b> Afterwards the organizer brings the attendance list to {BRAND_NAME}, so it counts on your profile when your email matches.</>
                : <><b>This is a listing.</b> Registration and attendance {past ? 'were' : 'are'} handled on {ext}, not here. {BRAND_NAME} doesn&apos;t scan or verify attendance for this event.</>}</span></m.p>
            ) : null}
  </>;

  return (
    <>
    {/* Category and type over the title, then the host and the flyer. The date has its own block below. */}
    <PageHero id="event-h" compact eyebrow={<span className="flex flex-wrap items-center gap-x-3 gap-y-1">{categoryOf(event) !== 'other' ? <><span className="text-[#F5A060]">{categoryLabel(categoryOf(event))}</span><span aria-hidden>·</span></> : null}<span className={categoryOf(event) !== 'other' ? '' : 'text-[#F5A060]'}>{st.label}</span></span>}
      title={event.title}
      lead={<Link href={event.community.slug ? `/communities/${event.community.slug}` : '/communities'} className="inline-flex items-center gap-3 hover:underline"><CommunityLogo c={event.community} size={36} className="ring-2 ring-cream" /><span>Hosted by <b className="inline-flex items-center gap-1 text-cream">{event.community.name}{event.community.verified ? <BadgeCheck size={16} aria-label="Verified community" /> : null}</b></span></Link>}
      aside={<div className={`w-full ${coverRatio && coverRatio < 1.2 ? 'lg:w-[380px]' : 'lg:w-[460px]'}`}>
        <div className="border-2 border-night"><ParallaxCover scroller={scroller} ratio={coverRatio} muted={past} badge={<>{phase === 'LIVE' ? <span className="absolute top-4 left-4"><LiveBadge /></span> : pastChip}</>}>
          <EventCover src={event.cover} title={event.title} type={event.type} sizes="(min-width: 1080px) 1040px, 100vw" priority caption={event.title} onRatio={setCoverRatio} whole />
        </ParallaxCover></div>
      </div>} />
    <m.div variants={page} initial={arrived ? 'hidden' : false} animate="show" className="shell-w pt-8 pb-10">
      {detail.viewerPersonHostInvite || detail.viewerPartnershipInvite ? (
        <section className="mb-4 flex flex-col gap-3 rounded-none border-2 border-line bg-tint p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1"><b className="text-[16px]">{detail.viewerPersonHostInvite ? 'You have been invited to be a host' : 'Your community has a co-host invitation'}</b><p className="mt-1 text-[15px] text-muted">{detail.viewerPersonHostInvite ? 'Accept to appear publicly as a host on this event. This does not grant event-management access.' : `${detail.viewerPartnershipInvite?.communityName ?? 'Your community'} can accept to share management of this event.`}</p></div>
          <div className="flex gap-2"><Btn kind="secondary" size="sm" onClick={() => void answerInvite(detail.viewerPersonHostInvite ? 'person' : 'community', false)} disabled={inviteBusy}>Decline</Btn><Btn size="sm" onClick={() => void answerInvite(detail.viewerPersonHostInvite ? 'person' : 'community', true)} disabled={inviteBusy}>{inviteBusy ? 'Saving…' : 'Accept'}</Btn></div>
        </section>
      ) : null}
      {offline ? <p role="status" className="mb-4 flex items-start gap-2.5 rounded-2xl bg-mist px-4 py-3 text-[15px]"><CloudOff size={17} className="mt-0.5 shrink-0 text-muted" /><span><b>You&apos;re offline.</b> Your pass below is the one saved on this device; it works at the door.</span></p> : null}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-10">
        <div className="flex min-w-0 flex-col gap-6">

          {/* Phones: the key details lead. Desktops have them in the right column. */}
          <div className="flex flex-col gap-4 lg:hidden">{details}</div>

          {/* What the event is, before asking anyone to register. */}
          {event.description || event.summary ? (
            <m.section variants={rise} aria-labelledby="about-h">
              <h2 id="about-h" className="mb-3 border-b border-[color-mix(in_srgb,currentColor_18%,transparent)] pb-2 text-[15.5px] font-semibold text-muted">About</h2>
              <div className="prose-ev">{event.description ? renderMarkdown(event.description) : <p>{event.summary}</p>}</div>
            </m.section>
          ) : null}

          {/* The organizer's tags: each one opens the events with that tag. */}
          {event.tags?.length ? (
            <m.ul variants={rise} aria-label="Tags" className="flex flex-wrap gap-2">
              {event.tags.map((t) => <li key={t}><Link href={`/events?tag=${encodeURIComponent(t)}`} className="inline-block bg-mist px-3 py-1 text-[13.5px] font-semibold hover:text-green-text">#{t}</Link></li>)}
            </m.ul>
          ) : null}

          {event.whatToBring ? (
            <m.section variants={rise} aria-labelledby="bring-h">
              <h2 id="bring-h" className="mb-3 border-b border-[color-mix(in_srgb,currentColor_18%,transparent)] pb-2 text-[15.5px] font-semibold text-muted">What to bring</h2>
              <p className="whitespace-pre-wrap break-words text-[15px]">{event.whatToBring}</p>
            </m.section>
          ) : null}

          {/* Phones: the register card follows the About; desktops have it on the right. */}
          <div id="register" className="scroll-mt-24 lg:hidden">{viewerReady ? <RegisterCard detail={detail} viewer={user} onChange={merge} onRegistered={() => setMe(true)} /> : <div className="shimmer h-[230px]" />}</div>

          {/* The guest list sits after registering. */}
          <m.div variants={rise}>{viewerReady ? <GuestSection event={event} viewer={user} me={me} /> : <div className="shimmer h-[92px]" />}</m.div>

          {eligibility.length ? <m.p variants={rise} className="flex items-start gap-2.5 rounded-2xl bg-mist px-4 py-3 text-[15px]"><ShieldCheck size={18} className="mt-0.5 shrink-0 text-green-text" />{eligibility.join(' ')}</m.p> : null}

          {detail.speakers.length ? (
            <m.section variants={rise} aria-labelledby="speakers-h">
              <h2 id="speakers-h" className="mb-3 border-b border-[color-mix(in_srgb,currentColor_18%,transparent)] pb-2 text-[15.5px] font-semibold text-muted">Speakers</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {detail.speakers.map((s) => (
                  <div key={s.id} className="flex items-center gap-3">
                    <Avatar name={s.name} src={s.photo} size={48} />
                    <span className="min-w-0"><b className="block truncate">{s.name}</b>{s.role ? <small className="block truncate font-mono text-[12px] font-semibold tracking-[.06em] text-green-text uppercase">{s.role}</small> : null}<small className="block truncate text-[14px] text-muted">{[s.title, s.organization].filter(Boolean).join(', ')}</small></span>
                  </div>
                ))}
              </div>
            </m.section>
          ) : null}

          {detail.sponsors.length || (detail.chapterSponsor && !detail.chapterSponsor.hidden) ? (() => {
            const chapter = detail.chapterSponsor && !detail.chapterSponsor.hidden ? detail.chapterSponsor : null;
            return (
              <m.section variants={rise} aria-labelledby="sponsors-h">
                <h2 id="sponsors-h" className="mb-3 border-b border-[color-mix(in_srgb,currentColor_18%,transparent)] pb-2 text-[15.5px] font-semibold text-muted">Sponsored by</h2>
                <ul className="flex flex-wrap items-center gap-x-6 gap-y-4">
                  {chapter ? (
                    <li className="flex items-center gap-2.5">
                      {chapter.logo ? <img src={chapter.logo} alt="" className="size-10 shrink-0 rounded-full bg-cream object-contain" /> : <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-cream text-[14px] font-bold text-[#3D1D7D]">{chapter.name.slice(0, 1).toUpperCase()}</span>}
                      <span><b className="block text-[15px]">{chapter.name}</b><small className="block text-[12.5px] text-muted">Chapter organization</small></span>
                    </li>
                  ) : null}
                  {detail.sponsors.map((s) => {
                    const inner = <>{s.logo ? <img src={s.logo} alt="" className="h-10 w-auto max-w-[120px] object-contain" /> : null}<span><b className="block text-[15px]">{s.name}</b>{chapter ? <small className="block text-[12.5px] font-normal text-muted">Added for this event</small> : null}</span></>;
                    return <li key={s.id}>{s.website ? <a href={s.website} target="_blank" rel="noopener noreferrer nofollow" className="flex items-center gap-2.5 hover:underline">{inner}</a> : <span className="flex items-center gap-2.5">{inner}</span>}</li>;
                  })}
                </ul>
              </m.section>
            );
          })() : null}

          {phase === 'LIVE' || phase === 'AFTER' ? <MemoriesSection eventId={event.id} eventTitle={event.title} signedIn={Boolean(user)} /> : null}

          <m.section variants={rise} aria-labelledby="hosts-h">
            <h2 id="hosts-h" className="mb-3 border-b border-[color-mix(in_srgb,currentColor_18%,transparent)] pb-2 text-[15.5px] font-semibold text-muted">Hosted by</h2>
            <div className="flex flex-col gap-1">
              {[event.community, ...detail.coHosts].map((c) => (
                <a key={c.id} href={c.slug ? `/communities/${c.slug}` : undefined} className="group -mx-2 flex min-w-0 items-center gap-3 px-2 py-2 transition-colors hover:bg-mist sm:gap-4">
                  {c.logo ? <Image src={c.logo} alt="" width={64} height={64} className="size-12 shrink-0 rounded-full object-cover sm:size-16" /> : <span className="shrink-0"><Avatar name={c.name} size={48} /></span>}
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2"><b className="truncate text-[16px] sm:text-[16px]">{c.name}</b>{c.verified ? <span className="inline-flex items-center gap-1 rounded-none bg-tint px-2 py-0.5 text-[11.5px] font-semibold text-green-text"><BadgeCheck size={12} />Verified</span> : null}{c.id !== event.community.id ? <span className="rounded-none bg-mist px-2 py-0.5 text-[11.5px] font-semibold text-muted">Co-host</span> : null}</span>
                    {c.bio || c.school || c.category ? <span className="mt-1 line-clamp-2 block text-[14px] text-muted">{c.bio || [c.category, c.school].filter(Boolean).join(' · ')}</span> : <span className="mt-1 block text-[14px] text-muted">Student community hosting this event</span>}
                    {c.memberCount || c.eventCount ? <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] font-semibold">{c.eventCount ? <span>{c.eventCount} event{c.eventCount === 1 ? '' : 's'} hosted</span> : null}{c.memberCount ? <span>{c.memberCount} member{c.memberCount === 1 ? '' : 's'}</span> : null}</span> : null}
                  </span>
                  <span className="hidden shrink-0 items-center gap-1 text-[14px] font-semibold text-green-text sm:flex">View community<ArrowRight size={15} className="transition-transform group-hover:translate-x-1" /></span>
                </a>
              ))}
              {detail.organizer ? (
                <Link href={`/u/${detail.organizer.username}`} className="group -mx-2 flex items-center gap-4 px-2 py-2 hover:bg-mist">
                  <Avatar name={detail.organizer.name} src={detail.organizer.avatar} size={56} />
                  <span className="min-w-0 flex-1"><b className="block truncate text-[16px]">{detail.organizer.name}</b><small className="block truncate text-[14px] text-muted">@{detail.organizer.username}</small></span>
                  <span className="shrink-0 rounded-none bg-tint px-2.5 py-1 text-[12px] font-semibold whitespace-nowrap text-green-text">Lead organizer</span>
                </Link>
              ) : null}
              {detail.namedHosts.map((h) => {
                const inner = (
                  <>
                    <Avatar name={h.name} src={h.avatar || undefined} size={56} />
                    <span className="min-w-0 flex-1"><b className="block truncate text-[16px]">{h.name}</b>{h.username ? <small className="block truncate text-[14px] text-muted">@{h.username}</small> : null}</span>
                    <span className={`shrink-0 rounded-none px-2 py-0.5 text-[12px] font-semibold whitespace-nowrap ${h.role === 'CHIEF_HOST' ? 'bg-tint text-green-text' : 'bg-mist text-muted'}`}>{NAMED_HOST_LABEL[h.role]}</span>
                  </>
                );
                return h.username
                  ? <Link key={h.id} href={`/u/${h.username}`} className="group -mx-2 flex items-center gap-4 px-2 py-2 hover:bg-mist">{inner}</Link>
                  : <div key={h.id} className="-mx-2 flex items-center gap-4 px-2 py-2">{inner}</div>;
              })}
              {detail.personCoHosts.map((p) => (
                <Link key={p.id} href={`/u/${p.username}`} className="group -mx-2 flex items-center gap-4 px-2 py-2 hover:bg-mist">
                  <Avatar name={p.name} src={p.avatar} size={56} />
                  <span className="min-w-0 flex-1"><b className="block truncate text-[16px]">{p.name}</b><small className="block truncate text-[14px] text-muted">@{p.username}</small></span>
                  <span className="shrink-0 rounded-none bg-mist px-2 py-0.5 text-[12px] font-semibold whitespace-nowrap text-muted">Host</span>
                </Link>
              ))}
            </div>
            {!detail.canManage || contact ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {detail.viewerRegistration && ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE'].includes(detail.viewerRegistration.status)
                  ? <Btn kind="secondary" href={`/inbox?tab=groups&community=${event.community.id}&communitySlug=${event.community.slug}&event=${event.id}`}><MessageCircle size={16} />Event chat</Btn>
                  : null}
                {!detail.canManage ? <ContactButton communityId={event.community.id} communityName={event.community.name} eventId={event.id} eventTitle={event.title} /> : null}
                {contact?.email ? <a href={`mailto:${contact.email}`} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-line bg-surface px-4 text-[15px] font-semibold hover:bg-mist"><Mail size={16} />Email</a> : null}
                {contact?.phone ? <a href={`tel:${contact.phone}`} className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-line bg-surface px-4 text-[15px] font-semibold hover:bg-mist"><Phone size={16} />Call</a> : null}
              </div>
            ) : null}
          </m.section>

          {/* Kept hidden with community ratings until NEXT_PUBLIC_SHOW_COMMUNITY_RATINGS is 1; shows only once someone has rated. */}
          {SHOW_COMMUNITY_RATINGS && !event.external ? <EventReviewsSection eventId={event.id} /> : null}

          <span className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href={`/support?from=${encodeURIComponent(`/events/${event.slug}`)}`} className="inline-flex w-fit items-center gap-1.5 text-[14px] text-muted hover:text-ink"><LifeBuoy size={13} />Need help?</Link>
            <Link href={`/feedback?from=${encodeURIComponent(`/events/${event.slug}`)}`} className="inline-flex w-fit items-center gap-1.5 text-[14px] text-muted hover:text-ink"><Flag size={13} />Report event</Link>
          </span>
        </div>

        <aside className="hidden lg:block">
          <div className="flex flex-col gap-3">
            {viewerReady ? <RegisterCard detail={detail} viewer={user} onChange={merge} onRegistered={() => setMe(true)} /> : <div className="shimmer h-[230px]" />}
            {event.externalRegistration ? <p className="flex items-center gap-1.5 px-1 text-[14px] text-muted"><ExternalLink size={13} />People {past ? 'registered' : 'register'} on {event.externalRegistration.label}.</p> : null}
            <div className="mt-2 flex flex-col gap-4 border-t-2 border-line pt-5">{details}</div>
          </div>
        </aside>
      </div>

      {/* Phones: a bar that stays in reach, with the going count. Its button starts registering straight away
          (the same as the card's own Register), and only scrolls to the card when there's nothing to start. */}
      {viewerReady && !detail.canManage && !me && detail.viewerRegistration?.status !== 'REJECTED' && (phase === 'BEFORE' || phase === 'LIVE') && registrationOpen(event) ? (
        <div className={`glass sticky z-10 mt-6 flex items-center justify-between gap-3 rounded-2xl border-2 border-line p-2.5 pl-4 shadow-lift lg:hidden ${scroller ? 'bottom-3' : 'bottom-[calc(92px+env(safe-area-inset-bottom))]'}`}>
          {detail.viewerRegistration?.status === 'WAITLISTED' ? <span className="text-[15px] font-semibold">On the waitlist</span> : detail.viewerRegistration?.status === 'PENDING_APPROVAL' ? <span className="text-[15px] font-semibold">Awaiting approval</span> : ext ? <span className="min-w-0 truncate text-[15px] font-semibold">Registration on {ext}</span>
            : <span className="min-w-0 leading-tight"><b className="block text-[16px]">Registration open{event.capacity ? <span className="font-semibold text-muted"> · {Math.max(0, event.capacity - event.goingCount)} spots left</span> : event.goingCount ? <span className="font-semibold text-muted"> · {event.goingCount} going</span> : null}</b><span className="block truncate text-[14px] text-muted">{shortWhen(event)}</span></span>}
          <button type="button" onClick={startFromBar} className="h-11 shrink-0 rounded-xl bg-green px-5 text-[16px] font-semibold text-white">{detail.viewerRegistration?.status === 'WAITLISTED' ? 'Waitlist status' : detail.viewerRegistration?.status === 'PENDING_APPROVAL' ? 'Request status' : event.capacity > 0 && event.goingCount >= event.capacity ? event.waitlistEnabled && !event.external ? 'Join waitlist' : 'View status' : 'Register'}</button>
        </div>
      ) : null}
    </m.div>
    </>
  );
}

/**
 * The cover drifts down a little as you scroll past it. No zoom, so the photo is never cut off:
 * the layer is 18px taller than the box, and the photo sits whole inside it.
 * The box takes the flyer's own shape once it loads (from 2:1 wide to 4:5 tall), so square and tall flyers
 * show large; until then, and for generated covers, it is 16:9 on phones and 2:1 above.
 * Its own component, so the scroll tracker only starts once the cover is on the page.
 */
function ParallaxCover({ scroller, ratio, badge, muted, children }: { scroller?: React.RefObject<HTMLElement | null>; ratio?: number | null; badge?: React.ReactNode; muted?: boolean; children: React.ReactNode }) {
  const cover = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: cover, container: scroller, offset: ['start start', 'end start'] });
  const y = useTransform(scrollYProgress, [0, 1], [0, 18]);
  return (
    <div ref={cover} className={`relative overflow-hidden rounded-none shadow-lift ${ratio ? '' : 'aspect-[16/9] sm:aspect-[2/1]'}`} style={ratio ? { aspectRatio: Math.min(2, Math.max(0.8, ratio)) } : undefined}>
      {/* Past events: the cover is quieter, so it reads as a memory, not an invitation. */}
      <m.div style={{ y }} className={`absolute inset-x-0 -top-[18px] bottom-0 ${muted ? 'opacity-90 saturate-[.55]' : ''}`}>{children}</m.div>
      {badge}
    </div>
  );
}

function ViewSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1080px] px-4 pt-4 sm:px-6 lg:px-8" aria-busy="true" aria-label="Loading event">
      <div className="shimmer aspect-[16/9] rounded-none sm:aspect-[2.2/1]" />
      <div className="mt-6 space-y-4"><div className="shimmer h-5 w-48 rounded" /><div className="shimmer h-11 w-3/4 rounded-lg" /><div className="shimmer h-14 w-72 rounded-xl" /><div className="shimmer h-14 w-64 rounded-xl" /><div className="shimmer h-36 rounded-3xl" /></div>
    </div>
  );
}
