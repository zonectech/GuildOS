'use client';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { isNotFound } from '@/lib/api/client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { SHOW_COMMUNITY_RATINGS } from '@/lib/flags';
import { CommunityReviewsSection } from '@/components/communities/reviews';
import { usePathname } from 'next/navigation';
import * as m from 'motion/react-m';
import { AnimatePresence, useScroll, useTransform } from 'motion/react';
import { CalendarDays, Check, ChevronDown, Clock, ExternalLink, LogOut, MapPin, MessageCircle, Search, Settings2, Share2, Star, Tag, X } from 'lucide-react';
import type { Event, Stamp as StampT } from '@/lib/api/types';
import { ACCENTS, canManage, getCommunity, join, leave, memberPreview, people, ratings, ROLE_LABEL, type CommunityPage, type Person } from '@/lib/api/communities';
import { listEvents } from '@/lib/api/events';
import { myStamps } from '@/lib/api/session';
import { dateTile, isCommunityEventCounted, phaseOf } from '@/lib/events';
import { renderMarkdown } from '@/lib/markdown';
import { page, rise, spring } from '@/lib/motion';
import { useSession } from '@/lib/session';
import { recall } from '@/lib/remember';
import { CommunityLogo, VerifiedTick } from '@/components/communities/bits';
import { HideHostProvider, EventCompactCard, EventTicket } from '@/components/events/views';
import { Avatar } from '@/components/ui/avatar';
import { ContactButton } from '@/components/inbox/contact';
import { ChatIcon, chatLabel } from '@/components/brand/chat-icon';
import { AvatarStack } from '@/components/ui/avatar-stack';
import { Btn, CountUp, SkeletonCard } from '@/components/ui/bits';
import { ErrorState } from '@/components/ui/error-state';
import { NotFoundPanel } from '@/components/ui/not-found-panel';
import { Stamp } from '@/components/brand/stamp';
import { Crest } from '@/components/brand/crest';
import { useToast } from '@/components/ui/toast';
import { CoverArt } from '@/components/communities/cover-art';
import { SOCIAL_SITES, SocialIcon } from '@/components/brand/social-icon';
import { communityShareUrl } from '@/lib/share-link';

type Tab = 'upcoming' | 'past' | 'about' | 'members';
const TABS: { value: Tab; label: string }[] = [{ value: 'upcoming', label: 'Upcoming' }, { value: 'past', label: 'Past' }, { value: 'about', label: 'About' }, { value: 'members', label: 'Members' }];

/** What the server rendered the page with: the public view of the community, its events and faces. */
export type CommunityInitial = { ctx: CommunityPage; events: Event[] | null; faces: { id: string; name: string; avatar: string }[] };

export function CommunityView({ slug, initial = null }: { slug: string; initial?: CommunityInitial | null }) {
  const { user, loading } = useSession();
  const toast = useToast();
  const [ctx, setCtx] = useState<CommunityPage | null>(initial?.ctx ?? null);
  // Only animates in when it had to be loaded here; a server-rendered page shows at once.
  const [arrived] = useState(() => !initial);
  // The community whose events and faces came with the page (not fetched again).
  const seeded = useRef(initial?.events ? initial.ctx.community.id : '');
  const [error, setError] = useState<unknown>(null);
  const [eventsError, setEventsError] = useState<unknown>(null);
  const [askLeave, setAskLeave] = useState(false);
  const [events, setEvents] = useState<Event[] | null>(initial?.events ?? null);
  const [faces, setFaces] = useState<{ id: string; name: string; avatar: string }[]>(initial?.faces ?? []);
  const [stamps, setStamps] = useState<StampT[]>([]);
  const [rating, setRating] = useState<{ averageRating: number; totalRatings: number } | null>(null);
  const [tab, setTab] = useState<Tab>('upcoming');
  const [busy, setBusy] = useState(false);
  const [dropped, setDropped] = useState(0);

  // Signed in, the server's copy can't say whether you're a member, so the Join button waits for your own copy.
  const [viewerKnown, setViewerKnown] = useState(!initial);
  // Tap the logo or cover to see it full-size.
  const [preview, setPreview] = useState<null | 'logo' | 'cover'>(null);
  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPreview(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [preview]);
  const load = useCallback(() => { setError(null); return getCommunity(slug).then((x) => { setCtx(x); setViewerKnown(true); }).catch(setError); }, [slug]);
  // Wait for the session, then load once. A visitor already has the server's copy; signed-in people
  // need theirs (their role, a pending request).
  // Someone signed in on this device is known before the server confirms it, so their copy starts loading at once.
  const fetched = useRef<string | null>(null);
  useEffect(() => {
    if (loading && !user) return;
    if (!user && initial) return;
    if (fetched.current === (user?.id ?? '')) return;
    fetched.current = user?.id ?? '';
    void load();
  }, [load, user?.id, loading]); // eslint-disable-line react-hooks/exhaustive-deps -- `initial` only matters on the first load
  const cid = ctx?.community.id;
  // A failed events load says so (with Try again); it never shows as "no events yet".
  const loadEvents = useCallback(() => { if (!cid) return; setEventsError(null); listEvents(cid).then(setEvents).catch(setEventsError); }, [cid]);
  useEffect(() => {
    if (!cid) return;
    // Events and faces are the same for everyone: those that came with the page are not fetched again.
    if (seeded.current === cid) { seeded.current = ''; return; }
    loadEvents();
    memberPreview(cid).then(setFaces).catch(() => undefined);
  }, [cid, loadEvents]);
  useEffect(() => { if (user) recall(`stamps:${user.id}`, () => myStamps(user.username), setStamps).catch(() => undefined); }, [user]);
  useEffect(() => { if (cid && canManage(ctx?.viewerRole)) ratings(cid).then(setRating); }, [cid, ctx?.viewerRole]);
  // Tapped Join while signed out: after signing in you come back here with ?join=1, and the join finishes itself.
  const autoJoined = useRef(false);
  useEffect(() => {
    if (autoJoined.current || !user || !ctx || !cid) return;
    if (new URLSearchParams(window.location.search).get('join') !== '1') return;
    autoJoined.current = true;
    window.history.replaceState(null, '', `/communities/${slug}`);
    if (ctx.viewerRole || ctx.viewerRequest === 'PENDING') return;
    const approval = ctx.community.visibility === 'PRIVATE' || !ctx.community.autoApprove;
    setBusy(true);
    join(cid)
      .then(() => load())
      .then(() => { if (!approval) { setDropped((d) => d + 1); if (navigator.vibrate) navigator.vibrate(14); } toast(approval ? 'Request sent. A leader will review it.' : `You joined ${ctx.community.name}`); })
      .catch((e: Error) => toast(e.message))
      .finally(() => setBusy(false));
  }, [user, ctx, cid, slug, load, toast]);

  const all = useMemo(() => events ?? [], [events]);
  const upcoming = useMemo(() => all.filter((e) => ['BEFORE', 'LIVE'].includes(phaseOf(e))).sort((a, b) => (a.startDate ?? '').localeCompare(b.startDate ?? '')), [all]);
  const past = useMemo(() => all.filter((e) => phaseOf(e) === 'AFTER').sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? '')), [all]);
  const checkIns = all.reduce((s, e) => s + Math.max(e.attendedCount, e.checkedInCount), 0);
  const eventCount = events === null ? (ctx?.community.eventCount ?? 0) : all.filter(isCommunityEventCounted).length;
  const attendedIds = new Set(stamps.filter((s) => s.role === 'ATTENDED').map((s) => s.eventId));
  const mine = stamps.filter((s) => s.role === 'ATTENDED' && s.communitySlug === slug);

  if (error) return isNotFound(error)
    ? <NotFoundPanel title="No community at this address" body="It may have been renamed or closed, or the link is mistyped." href="/communities" label="Browse communities" />
    : <ErrorState error={error} onRetry={() => void load()} />;
  if (!ctx) return <div className="mx-auto max-w-[1100px] px-4 pt-6 sm:px-6 lg:px-8"><div className="shimmer h-56 rounded-none" /><div className="mt-6"><SkeletonCard /></div></div>;
  const c = ctx.community;
  const member = Boolean(ctx.viewerRole);
  const approval = c.visibility === 'PRIVATE' || !c.autoApprove;

  async function onJoin() {
    if (!cid) return;
    setBusy(true);
    try {
      await join(cid);
      await load();
      if (!approval) { setDropped((d) => d + 1); if (navigator.vibrate) navigator.vibrate(14); }
      toast(approval ? 'Request sent. A leader will review it.' : `You joined ${c.name}`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to join'); }
    finally { setBusy(false); }
  }
  const onLeave = () => { if (cid) setAskLeave(true); };
  async function doLeave() {
    setAskLeave(false);
    if (!cid) return;
    setBusy(true);
    try { await leave(cid); await load(); toast('You left the community'); } catch (e) { toast(e instanceof Error ? e.message : 'Unable to leave'); } finally { setBusy(false); }
  }
  const share = async () => { const url = communityShareUrl(c.slug); try { if (navigator.share) await navigator.share({ url, title: c.name }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch { /* dismissed */ } };
  const stack = member && user ? [{ id: 'me', name: user.fullName, avatar: user.avatar }, ...faces.filter((f) => f.id !== user.id)] : faces;

  return (
    <>
    {/* The community's header, laid out like a social profile: the cover as a full-width banner,
        the round logo over its bottom-left edge with Join and Share on the right, then the name,
        what it's for, where it is and its counts. */}
    <section aria-labelledby="community-h" className="on-dark border-b-2 border-night bg-deep text-cream">
      <div className="shell-w pt-5 md:pt-7">
        {c.cover
          ? <button type="button" onClick={() => setPreview('cover')} aria-label={`View ${c.name} cover`} className="block w-full cursor-zoom-in border-2 border-night"><Cover c={c} /></button>
          : <div className="border-2 border-night"><Cover c={c} /></div>}
      </div>
      <div className="shell-w pb-[clamp(24px,3.4vw,40px)]">
        <div className="flex items-start justify-between gap-3">
          {c.logo ? (
            <button type="button" onClick={() => setPreview('logo')} aria-label={`View ${c.name} logo`} className="relative z-10 ml-2 -mt-8 shrink-0 cursor-zoom-in rounded-full border-2 border-night bg-paper p-1 shadow-[4px_4px_0_#190A38] transition-transform hover:scale-[1.03] sm:ml-4 sm:-mt-14">
              <span className="block sm:hidden"><CommunityLogo c={c} size={80} /></span>
              <span className="hidden sm:block"><CommunityLogo c={c} size={120} /></span>
            </button>
          ) : (
            <span className="relative z-10 ml-2 -mt-8 shrink-0 rounded-full border-2 border-night bg-paper p-1 shadow-[4px_4px_0_#190A38] sm:ml-4 sm:-mt-14">
              <span className="block sm:hidden"><CommunityLogo c={c} size={80} /></span>
              <span className="hidden sm:block"><CommunityLogo c={c} size={120} /></span>
            </span>
          )}
          <div className="relative flex flex-wrap justify-end gap-2 pt-3 pr-1.5 pb-1.5">
            <AnimatePresence>{dropped ? <m.span key={dropped} className="pointer-events-none absolute -top-16 left-2 z-20" initial={{ y: -60, scale: 1.8, rotate: -30, opacity: 0 }} animate={{ y: 0, scale: [1.8, 0.9, 1], rotate: -10, opacity: [0, 1, 1, 0] }} transition={{ duration: 1.4, times: [0, 0.35, 0.5, 1] }}><Crest name={c.name} logo={c.logo} size={64} tilt={0} /></m.span> : null}</AnimatePresence>
            <Btn kind="secondary" onClick={() => void share()} aria-label="Share"><Share2 size={17} /></Btn>
            {!user ? <Btn href={`/login?next=${encodeURIComponent(`/communities/${slug}?join=1`)}`}>Join</Btn>
              : !viewerKnown ? (
                // While we check whether you've joined: a quiet outline the size of the button, not a blank block.
                <span role="status" aria-label="Checking your membership" className="inline-flex h-[50px] w-[120px] items-center justify-center gap-1.5 border-2 border-dashed border-[color-mix(in_srgb,currentColor_35%,transparent)]">
                  {[0, 1, 2].map((i) => <span key={i} className="size-1.5 animate-pulse rounded-full bg-current opacity-60" style={{ animationDelay: `${i * 150}ms` }} />)}
                </span>
              )
              : member ? (
                <>
                  {/* For members the club's own chat is the main next step; leaving moves into the Joined menu. */}
                  {c.chatLinks[0] ? (
                    <Btn href={c.chatLinks[0].url}>
                      <ChatIcon platform={c.chatLinks[0].platform} url={c.chatLinks[0].url} size={18} />
                      <span className="sm:hidden">{chatLabel(c.chatLinks[0].platform, c.chatLinks[0].url).replace(/ (group|server)$/, '')}</span>
                      <span className="hidden sm:inline">{chatLabel(c.chatLinks[0].platform, c.chatLinks[0].url)}</span>
                    </Btn>
                  ) : null}
                  <JoinedButton onLeave={onLeave} busy={busy} owner={ctx.viewerRole === 'FOUNDER'} compact={Boolean(c.chatLinks[0])} chatHref={`/inbox?tab=groups&community=${c.id}&communitySlug=${slug}`} />
                </>
              )
              : ctx.viewerRequest === 'PENDING' ? <Btn kind="secondary" disabled><Clock size={17} />Requested</Btn>
              : <Btn onClick={() => void onJoin()} disabled={busy}>{busy ? 'Joining…' : approval ? 'Request to join' : 'Join'}</Btn>}
          </div>
        </div>
        <h1 id="community-h" className="mt-4 break-words [overflow-wrap:anywhere] text-[clamp(1.26rem,2.6vw,2.02rem)] leading-[1.05] font-extrabold tracking-[-.02em]">
          {c.name}{c.verified ? <span className="ml-2 inline-block align-middle"><VerifiedTick size={22} /></span> : null}
        </h1>
        {/* Older communities still have a random code in their address; they show no handle until a leader picks one. */}
        {/^.+-[0-9a-f]{8}$/.test(c.slug) ? null : <p className="mt-1 text-[15px] text-[#D9CFF2]">@{c.slug}</p>}
        {c.summary ? <p className="mt-3 max-w-[62ch] text-[1rem] leading-[1.55]">{c.summary}</p> : null}
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[15px] text-[#D9CFF2]">
          {c.school ? <li className="inline-flex items-center gap-1.5"><MapPin size={16} aria-hidden="true" />{c.school}</li> : null}
          {c.category ? <li className="inline-flex items-center gap-1.5"><Tag size={16} aria-hidden="true" />{c.category}</li> : null}
          {c.createdAt ? <li className="inline-flex items-center gap-1.5"><CalendarDays size={16} aria-hidden="true" />On Kintriva since {new Date(c.createdAt).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</li> : null}
        </ul>
        {c.chapterStatus === 'VERIFIED' && c.parentOrganization ? (
          <p className="mt-3 inline-flex items-center gap-2 text-[15px] text-cream"><OrgLogo src={c.parentOrganizationLogo} name={c.parentOrganization} />Campus chapter of <b>{c.parentOrganization}</b></p>
        ) : ctx.viewerRole === 'FOUNDER' && c.parentOrganization && (c.chapterStatus === 'PENDING' || c.chapterStatus === 'MORE_INFO') ? (
          <p className="mt-3 max-w-[62ch] text-[14px] text-[#D9CFF2]"><span className="font-mono text-[12px] font-semibold text-[var(--orange,#F5A060)]">Only you see this:</span> your chapter check is with a reviewer. The organization’s name and logo show here once it’s verified.</p>
        ) : null}
        <p className="mt-3 flex flex-wrap gap-x-5 text-[15px] text-[#D9CFF2]">
          <button type="button" onClick={() => { setTab('members'); requestAnimationFrame(() => document.getElementById('community-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); }} className="hover:underline"><b className="text-cream">{c.memberCount.toLocaleString()}</b> {c.memberCount === 1 ? 'Member' : 'Members'}</button>
          <span><b className="text-cream">{eventCount.toLocaleString()}</b> {eventCount === 1 ? 'Event' : 'Events'}</span>
        </p>
        {canManage(ctx.viewerRole) || (user && member) ? (
          <div className="mt-4 flex flex-wrap gap-2.5">
            {canManage(ctx.viewerRole) ? <Btn kind="secondary" href={`/communities/${slug}/manage`}><Settings2 size={17} />Manage</Btn> : null}
          </div>
        ) : null}
      </div>
    </section>
    <m.div variants={page} initial={arrived ? 'hidden' : false} animate="show" className="shell-w grid items-start gap-x-10 gap-y-6 pt-8 pb-16 lg:grid-cols-[minmax(0,1fr)_340px]">

      {/* Wide screens: the facts sit in a sticky column on the right; phones get them first. */}
      {(() => {
        const isNew = events !== null && c.memberCount < 10 && eventCount < 3 && !member && !canManage(ctx.viewerRole);
        const showRating = Boolean(rating?.totalRatings) || canManage(ctx.viewerRole);
        const links = [
          // The chat group sits at the top for members and in About, so this list holds the social pages only.
          ...SOCIAL_SITES.flatMap(({ site, label }) => c.socials[site] ? [{ key: site, href: socialUrl(site, c.socials[site]), icon: <SocialIcon site={site} size={18} />, label }] : []),
        ];
        return (
          <m.aside variants={rise} className="order-2 flex min-w-0 flex-col gap-4 lg:sticky lg:top-[calc(var(--nav-h)+24px)]">
            {isNew ? (
              <div className="hidden flex-col gap-1.5 lg:flex">
                <span className="w-fit bg-green px-2.5 py-0.5 text-[12px] font-semibold text-white">New community</span>
                <b className="text-[16px]">Be one of the first members</b>
                <span className="text-[15px] text-muted">Join now and you&apos;ll hear about its first events before anyone else.</span>
              </div>
            ) : null}
            {/* Phones skip the new-community note and member count: the Members tab has them. */}
            <dl className={`${isNew ? 'hidden lg:flex' : 'flex'} flex-col gap-4 border-t-2 border-line pt-5`}>
              <div className="hidden flex-col gap-2.5 lg:flex">
                <div className="flex items-start justify-between gap-2"><span><dd className="font-display text-[22px] leading-none font-extrabold"><CountUp to={c.memberCount} /></dd><dt className="mt-1 text-[14px] text-muted">{c.memberCount === 1 ? 'Member' : 'Members'}</dt></span>
                  <button type="button" onClick={() => { setTab('members'); requestAnimationFrame(() => document.getElementById('community-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); }} className="text-[14px] font-semibold text-green-text hover:underline">See all</button></div>
                {stack.length ? <AvatarStack people={stack} total={c.memberCount} max={6} size={30} label={`${c.memberCount} ${c.memberCount === 1 ? 'member' : 'members'}`} blurred={!user} /> : null}
              </div>
              {!isNew ? (
                <div className="grid grid-cols-2 gap-3 border-line lg:border-t lg:pt-4">
                  {([['Events hosted', eventCount], ['Total check-ins', checkIns]] as const).filter(([, v]) => v > 0).map(([k, v]) => (
                    <div key={k as string}><dd className="font-display text-[20px] leading-none font-extrabold"><CountUp to={v as number} /></dd><dt className="mt-1 text-[14px] text-muted">{k}</dt></div>
                  ))}
                </div>
              ) : null}
              {!isNew && showRating ? (
                <div className="border-t border-line pt-4">
                  {rating?.totalRatings ? <><dd className="flex items-center gap-1.5 font-display text-[20px] leading-none font-extrabold"><Star size={20} className="fill-gold text-gold" />{rating.averageRating.toFixed(1)}</dd><dt className="mt-1 text-[14px] text-muted">Average rating · {rating.totalRatings}</dt></>
                    : <><dd className="text-[16px] font-semibold">No ratings yet</dd><dt className="text-[14px] text-muted">Attendees rate events after they end</dt></>}
                </div>
              ) : null}
            </dl>
            {links.length ? (
              <div className="box flex flex-col p-2">
                <p className="px-3 pt-2 pb-1 text-[13px] font-semibold text-muted">Find them on</p>
                {links.map((l) => (
                  <a key={l.key} href={l.href} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 px-3 py-2.5 text-[15px] font-semibold hover:bg-mist">
                    {l.icon}<span className="min-w-0 flex-1 truncate">{l.label}</span><ExternalLink size={14} className="text-muted" />
                  </a>
                ))}
              </div>
            ) : null}
          </m.aside>
        );
      })()}

      <div className="order-1 flex min-w-0 flex-col gap-6">
      {user && mine.length ? <StampsRow stamps={mine} name={c.name} /> : null}

      <nav id="community-tabs" aria-label="Community" className="no-bar flex scroll-mt-24 gap-7 overflow-x-auto border-b border-line">
        {TABS.map((t) => (
          <button key={t.value} type="button" onClick={() => setTab(t.value)} aria-pressed={tab === t.value} className={`relative whitespace-nowrap pb-3 text-[16px] font-semibold ${tab === t.value ? 'text-ink' : 'text-muted hover:text-ink'}`}>
            {t.label}{t.value === 'upcoming' && upcoming.length ? <span className="ml-1 text-muted tabular-nums">{upcoming.length}</span> : null}
            {tab === t.value ? <m.span layoutId="community-tab" className="absolute inset-x-0 -bottom-px h-[2.5px] rounded-full bg-ink" transition={spring.snap} /> : null}
          </button>
        ))}
      </nav>

      <AnimatePresence mode="wait" initial={false}>
        <m.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={spring.soft}>
          <HideHostProvider>
          {eventsError ? <ErrorState compact error={eventsError} onRetry={loadEvents} title="Events didn’t load." />
            : tab === 'upcoming' ? (events === null ? <SkeletonCard /> : upcoming.length ? <Timeline events={upcoming} attended={attendedIds} /> : <Empty member={member} manager={canManage(ctx.viewerRole)} slug={slug} onJoin={user && !member ? () => void onJoin() : undefined} />)
            : tab === 'past' ? (past.length ? <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-4">{past.map((e) => <EventCompactCard key={e.id} event={e} attended={attendedIds.has(e.id)} />)}</div> : <p className="py-10 text-center text-muted">No past events yet.{canManage(ctx.viewerRole) ? ' Events shared only by link stay off this page.' : ''}</p>)
            : tab === 'about' ? <About ctx={ctx} />
            : <Members id={c.id} signedIn={Boolean(user)} canSee={c.visibility === 'PUBLIC' || member} />}
          </HideHostProvider>
        </m.div>
      </AnimatePresence>
      </div>
      <ConfirmSheet open={askLeave} onClose={() => setAskLeave(false)} title={`Leave ${c.name}?`}
        body="You'll stop getting its announcements and updates. Your stamps and certificates from its events stay on your profile."
        confirmLabel="Leave community" cancelLabel="Stay" onConfirm={doLeave} />
    </m.div>
    {preview ? (
      <div role="dialog" aria-modal="true" aria-label={preview === 'logo' ? `${c.name} logo` : `${c.name} cover`} onClick={() => setPreview(null)}
        className="fixed inset-0 z-[90] flex items-center justify-center bg-night/95 p-6">
        <button type="button" onClick={() => setPreview(null)} aria-label="Close preview" className="absolute top-3 right-3 grid size-11 place-items-center border-2 border-cream/40 text-cream hover:bg-cream/10"><X size={20} /></button>
        {/* Plain img: these URLs may not be in the image optimizer's allowed sizes at full resolution. */}
        {/* Show the whole uploaded image — square for the logo, so nothing is cut at the corners the
            way the round frame on the page crops it. */}
        <img src={preview === 'logo' ? c.logo : c.cover} alt={preview === 'logo' ? `${c.name} logo` : `${c.name} cover`} onClick={(e) => e.stopPropagation()}
          className={preview === 'logo' ? 'max-h-[80vh] max-w-[80vw] border-2 border-cream/30 bg-paper object-contain' : 'max-h-[85vh] max-w-[92vw] border-2 border-cream/30 object-contain'} />
      </div>
    ) : null}
    </>
  );
}

/**
 * The cover box takes the picture's own shape (kept between 2:1 and 4:1), so a normal banner such as
 * 1600 × 600 shows whole, edge to edge, with nothing blurred beside it. Wide screens stop growing at
 * 220px tall, trimming a little from the top and bottom there, so the banner stays short beside the content.
 */
function Cover({ c }: { c: CommunityPage['community'] }) {
  const [ratio, setRatio] = useState(8 / 3);
  const shape = c.cover ? Math.min(4, Math.max(2, ratio)) : 3;
  return (
    <div className="relative max-h-[220px] w-full overflow-hidden rounded-none" style={{ aspectRatio: shape, background: `linear-gradient(135deg, color-mix(in srgb, ${ACCENTS[c.accent]} 30%, var(--surface)), var(--mist))` }}>
      {c.cover ? <CoverArt src={c.cover} sizes="(min-width: 1100px) 1060px, 100vw" priority onRatio={setRatio} /> : (
        <>
          <span className="absolute -right-5 -bottom-7 opacity-25 sm:hidden"><Crest name={c.name} size={120} tilt={-12} /></span>
          <span className="absolute -right-6 -bottom-10 hidden opacity-40 sm:block"><Crest name={c.name} size={220} tilt={-12} /></span>
        </>
      )}
    </div>
  );
}

/** Joined, morphing in from the Join button; tap it for a small menu with Leave community. */
function JoinedButton({ onLeave, busy, owner, compact, chatHref }: { onLeave: () => void; busy: boolean; owner: boolean; compact: boolean; chatHref: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <span ref={box} className="relative">
      <m.button type="button" layout initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring.bouncy}
        onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}
        aria-label={owner ? 'Joined, you lead this community. Open options' : 'Joined. Open options'}
        className={`inline-flex h-11 items-center gap-1.5 rounded-2xl bg-tint font-semibold text-green-text ${compact ? 'px-3.5 text-[15px]' : 'px-5 text-[16px]'}`}>
        Joined
        <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </m.button>
      {open ? (
        <span role="menu" className="absolute top-[calc(100%+6px)] right-0 z-30 flex min-w-[190px] flex-col border-2 border-night bg-surface p-1 text-ink shadow-[5px_5px_0_#190A38]">
          <span className="px-3 pt-1.5 pb-1 text-[13px] text-muted">{owner ? 'You lead this community' : 'You\u2019re a member'}</span>
          <Link href={chatHref} role="menuitem" onClick={() => setOpen(false)} className="flex items-center gap-2 px-3 py-2.5 text-[15px] font-semibold hover:bg-mist">
            <MessageCircle size={16} aria-hidden="true" />Members&apos; chat on Kintriva
          </Link>
          {owner ? null : (
            <button type="button" role="menuitem" disabled={busy} onClick={() => { setOpen(false); onLeave(); }}
              className="flex items-center gap-2 px-3 py-2.5 text-left text-[15px] font-semibold text-[var(--danger)] hover:bg-mist">
              <LogOut size={16} aria-hidden="true" />Leave community
            </button>
          )}
        </span>
      ) : null}
    </span>
  );
}

/** "You have 4 stamps from AI Society" with the stamps; five unlocks the Regular badge. */
function StampsRow({ stamps, name }: { stamps: StampT[]; name: string }) {
  const n = stamps.length;
  const regular = n >= 5;
  return (
    <m.section variants={rise} className="flex flex-col gap-3 border-y-2 border-line py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="text-[16px]">You have {n} stamp{n === 1 ? '' : 's'} from {name}</b>
        {regular ? (
          <m.span initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={spring.bouncy} className="inline-flex items-center gap-1.5 rounded-none bg-gold px-3 py-1 text-[14px] font-extrabold text-[#190A38]">★ Regular</m.span>
        ) : <span className="text-[14px] text-muted">{5 - n} more to become a Regular</span>}
      </div>
      {!regular ? <div className="h-2 overflow-hidden rounded-full bg-mist"><m.div className="h-full origin-left rounded-full bg-gold" initial={{ scaleX: 0 }} animate={{ scaleX: n / 5 }} transition={spring.soft} /></div> : null}
      <div className="no-bar flex gap-3 overflow-x-auto pb-1">
        {stamps.slice(0, 12).map((s, i) => (
          <Link key={s.eventId} href={`/events/${s.eventSlug}`} className="shrink-0" title={s.eventTitle}>
            <m.span className="block" initial={{ scale: 1.5, opacity: 0, rotate: -20 }} animate={{ scale: 1, opacity: 1, rotate: [-14, -6, 10, -10, 4][i % 5] }} transition={{ ...spring.bouncy, delay: i * 0.06 }}>
              <Stamp label={s.eventTitle} date={dateTile(s.date)} size={74} tilt={0} />
            </m.span>
          </Link>
        ))}
      </div>
    </m.section>
  );
}

/** Upcoming events grouped by date on a timeline whose line draws itself as you scroll. */
function Timeline({ events, attended }: { events: Event[]; attended: Set<string> }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.8', 'end 0.6'] });
  return (
    <div ref={ref} className="relative pl-7">
      <span aria-hidden="true" className="absolute top-2 bottom-2 left-[9px] w-0.5 rounded-full bg-line" />
      <m.span aria-hidden="true" style={{ scaleY: scrollYProgress }} className="absolute top-2 bottom-2 left-[9px] w-0.5 origin-top rounded-full bg-green-text" />
      <div className="flex flex-col gap-4">
        {events.map((e) => (
          <div key={e.id} className="relative">
            <m.span aria-hidden="true" initial={{ scale: 0 }} whileInView={{ scale: 1 }} viewport={{ once: true }} transition={spring.bouncy}
              className={`absolute top-1/2 -left-[25px] size-3.5 -translate-y-1/2 rounded-full border-2 border-paper ${phaseOf(e) === 'LIVE' ? 'live-ring bg-coral' : 'bg-green-text'}`} />
            <EventTicket event={e} attended={attended.has(e.id)} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Empty({ member, manager, slug, onJoin }: { member: boolean; manager: boolean; slug: string; onJoin?: () => void }) {
  if (manager) return (
    <div className="flex flex-col items-center gap-4 py-12 text-center">
      <Stamp state="empty" size={110} tilt={0} />
      <p className="max-w-sm text-[16px] text-muted">No listed events yet. Events set to &ldquo;Only with the link&rdquo; and drafts stay off this page, so only people with the link see them.</p>
      <Btn kind="secondary" href={`/communities/${slug}/manage?tab=events`}>See all your events</Btn>
    </div>
  );
  return (
    <div className="flex flex-col items-center gap-4 py-12 text-center">
      <m.span animate={{ rotate: [-10, -4, -10], y: [0, -4, 0] }} transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}><Stamp state="empty" size={110} tilt={0} /></m.span>
      <p className="max-w-xs text-[16px] text-muted">No events yet. Check back soon!</p>
      {member ? <span className="inline-flex items-center gap-1.5 rounded-none bg-tint px-3 py-1.5 text-[14px] font-semibold text-green-text"><Check size={15} />You&apos;ll be notified when they post one</span>
        : onJoin ? <Btn kind="secondary" onClick={onJoin}>Notify me (join)</Btn> : null}
    </div>
  );
}

function About({ ctx }: { ctx: CommunityPage }) {
  const c = ctx.community;
  const [leaders, setLeaders] = useState<Person[]>([]);
  useEffect(() => { people(c.id).then((r) => setLeaders(r.people.filter((p) => p.role === 'OWNER' || p.role === 'ADMIN').slice(0, 8))).catch(() => undefined); }, [c.id]);
  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_300px]">
      <div className="flex min-w-0 flex-col gap-8">
        <div className="prose-ev">{c.description ? renderMarkdown(c.description) : <p>{c.summary}</p>}</div>
        {/* Built and ready, kept hidden until NEXT_PUBLIC_SHOW_COMMUNITY_RATINGS is set to 1. */}
        {SHOW_COMMUNITY_RATINGS ? <CommunityReviewsSection communityId={c.id} name={c.name} /> : null}
      </div>
      <aside className="flex flex-col gap-4">
        <dl className="grid grid-cols-[90px_1fr] gap-y-2 border-t-2 border-line pt-4 text-[15px]">
          <dt className="text-muted">School</dt><dd>{c.school || '—'}</dd>
          <dt className="text-muted">Category</dt><dd>{c.category || '—'}</dd>
          {c.chapterStatus === 'VERIFIED' && c.parentOrganization ? <><dt className="text-muted">Chapter of</dt><dd className="inline-flex items-center gap-2"><OrgLogo src={c.parentOrganizationLogo} name={c.parentOrganization} />{c.parentOrganization}</dd></> : null}
          {c.createdAt ? <><dt className="text-muted">Since</dt><dd>{new Date(c.createdAt).getFullYear()}</dd></> : null}
          <dt className="text-muted">Joining</dt><dd>{c.visibility === 'PRIVATE' || !c.autoApprove ? 'By approval' : 'Open to everyone'}</dd>
        </dl>
        {leaders.length ? (
          <div className="flex flex-col gap-2 border-t-2 border-line pt-4">
            <b className="text-[15.5px] font-semibold text-muted">Leaders</b>
            {leaders.map((p) => <span key={p.id} className="flex items-center gap-2.5"><Avatar name={p.name} src={p.avatar} size={34} /><span className="min-w-0"><b className="block truncate text-[15px]">{p.name}</b><small className="text-[12px] text-muted">{c.parentOrganization && c.chapterStatus !== 'VERIFIED' ? ROLE_LABEL[p.role] : p.title || ROLE_LABEL[p.role]}</small></span></span>)}
          </div>
        ) : null}
        {!canManage(ctx.viewerRole) ? <ContactButton communityId={c.id} communityName={c.name} label="Message the community" /> : <Btn kind="secondary" href={`/inbox/team/${c.slug}`}><MessageCircle size={17} />Community inbox</Btn>}
        {c.chatLinks[0] ? <Btn kind="secondary" href={c.chatLinks[0].url}><ChatIcon platform={c.chatLinks[0].platform} url={c.chatLinks[0].url} size={18} />Join the {chatLabel(c.chatLinks[0].platform, c.chatLinks[0].url)}</Btn> : null}
      </aside>
    </div>
  );
}

/** The public member list: search, 30 at a time, role labels. Signed out: the count only. */
function Members({ id, signedIn, canSee }: { id: string; signedIn: boolean; canSee: boolean }) {
  // The same on the server and in the browser, so the sign-in link never differs between them.
  const path = usePathname();
  const [q, setQ] = useState('');
  const [list, setList] = useState<Person[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  useEffect(() => {
    if (!signedIn || !canSee) return;
    const t = setTimeout(() => people(id, { q }).then((r) => { setList(r.people); setCursor(r.nextCursor); setTotal(r.total); }).catch(() => setList([])), 250);
    return () => clearTimeout(t);
  }, [id, q, signedIn, canSee]);
  if (!signedIn) return <p className="rounded-2xl bg-mist px-4 py-6 text-center text-[16px]">Sign in to see who&apos;s a member. <Link href={`/login?next=${encodeURIComponent(path || '/communities')}`} className="font-semibold text-green-text hover:underline">Sign in</Link></p>;
  if (!canSee) return <p className="rounded-2xl bg-mist px-4 py-6 text-center text-[16px]">Only members can see who&apos;s in this community.</p>;
  return (
    <div className="flex flex-col gap-3">
      <label className="flex h-11 items-center gap-2 rounded-2xl border-2 border-line bg-surface px-3.5 focus-within:border-green-text sm:max-w-sm">
        <Search size={17} className="text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search members" aria-label="Search members" className="w-full bg-transparent text-[16px] outline-none placeholder:text-muted" />
      </label>
      {list === null ? <SkeletonCard /> : (
        <>
          <ul className="grid gap-1 sm:grid-cols-2">
            {list.map((p, i) => (
              <m.li key={p.membershipId} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.soft, delay: Math.min(i, 10) * 0.03 }}
                className="flex items-center gap-3 rounded-2xl px-2 py-2 hover:bg-mist">
                <Avatar name={p.name} src={p.avatar} size={42} />
                <span className="min-w-0 flex-1"><b className="block truncate text-[16px]">{p.name}</b><small className="block truncate text-[12.5px] text-muted">{p.school || (p.username ? `@${p.username}` : '')}</small></span>
                {p.role !== 'MEMBER' ? <span className="rounded-none bg-tint px-2 py-0.5 text-[11.5px] font-semibold text-green-text">{ROLE_LABEL[p.role]}</span> : null}
              </m.li>
            ))}
          </ul>
          {!list.length ? <p className="py-6 text-center text-muted">Nobody matches.</p> : null}
          {cursor ? <Btn kind="secondary" className="self-center" onClick={() => people(id, { q, cursor }).then((r) => { setList((x) => [...(x ?? []), ...r.people]); setCursor(r.nextCursor); })}>Load more ({total - list.length} more)</Btn> : null}
        </>
      )}
    </div>
  );
}

/** A saved handle ("@club", "club") or a full link, as a link that opens the right site. */
function socialUrl(site: string, value: string) {
  const v = value.trim();
  if (/^https?:\/\//i.test(v)) return v;
  if (site === 'website' || v.includes('/')) return `https://${v}`;
  const handle = v.replace(/^@/, '');
  return site === 'instagram' ? `https://instagram.com/${handle}` : `https://x.com/${handle}`;
}

/** The chapter organization's logo: a small round mark beside its name, with no box around it. */
function OrgLogo({ src, name }: { src: string; name: string }) {
  return src
    ? <img src={src} alt="" className="size-[22px] shrink-0 rounded-full bg-cream object-contain" />
    : <span aria-hidden="true" className="grid size-[22px] shrink-0 place-items-center rounded-full bg-cream text-[10px] font-bold text-[#3D1D7D]">{name.slice(0, 1).toUpperCase()}</span>;
}
