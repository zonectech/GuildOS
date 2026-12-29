'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Event, Stamp } from '@/lib/api/types';
import type { CommunityCard } from '@/lib/api/communities';
import { myMemberships } from '@/lib/api/communities';
import { goingEvents } from '@/lib/api/events';
import { myStamps } from '@/lib/api/session';
import { phaseOf, placeLabel, shortWhen, sortEvents } from '@/lib/events';
import { fmtDate } from '@/lib/format';
import { useSession } from '@/lib/session';
import { recall } from '@/lib/remember';
import { Btn } from '@/components/ui/bits';
import { CategoryTiles, categoryCounts } from '@/components/events/browse-sections';
import { CommunityLogo } from '@/components/communities/bits';
import { Skyline, type Spot } from '@/components/home/skyline';
import { MySkyline, EMPTY_RECORD, type SkylineRecord } from '@/components/home/my-skyline';
import { PixelIcon } from '@/components/home/pixel-icon';
import { BUILDING_NAMES, BUILDINGS, iconFor, iconFromText } from '@/components/home/pixels';

const cleanTitle = (t: string) => t.replace(/^\[(DEMO|TEST)\]\s*/i, '');

/** A row button: the same pressed-in box as the rest of the site, sized for lists. */
const rowBtn = (tone: 'coral' | 'gold' | 'cream') => `press inline-flex h-11 min-w-[128px] items-center justify-center border-2 border-night px-4 font-mono text-[13.5px] font-semibold text-night shadow-[4px_4px_0_#190A38] hover:shadow-[2px_2px_0_#190A38] ${tone === 'coral' ? 'bg-coral' : tone === 'gold' ? 'bg-gold' : 'bg-cream'}`;

/**
 * The home page: a campus skyline you can play with, then upcoming events, communities, your stamp book
 * and your own skyline. Everything shown is real: the events and communities on the site, and your record.
 */
/** What a club leader gets, in their words: each line is something the site really does. */
const ORGANIZER_PERKS: [string, string][] = [
  ['An event page in minutes', 'Date, venue, directions and a WhatsApp share button, on one link.'],
  ['Registration with a cap', 'Students register in a tap and you see who is coming before the day.'],
  ['QR check-in at the door', 'Scan passes on your phone, even when the network is weak.'],
  ['Certificates and stamps', 'Finalize attendance and every attendee gets proof they were there.'],
];

/** For visitors: what it takes to earn a stamp. */
const STAMP_STEPS: [string, string][] = [
  ['Register', 'Pick an event and register in a tap. Your pass is on your phone.'],
  ['Get scanned in', 'Show your pass at the door. Some events scan you out at the end too.'],
  ['Collect the stamp', 'Once the organizer finalizes attendance, the stamp goes on your profile.'],
];

/** The site's areas, in the same order as the top bar; the footer lists them. */
const AREAS: { kicker: string; title: string; body: string; href: string; signedIn?: boolean; links: [string, string][] }[] = [
  { kicker: '01 · Explore', title: 'Explore', body: 'Every campus event and the communities behind them.', href: '/events', links: [['/events', 'Events'], ['/communities', 'Communities']] },
  { kicker: '02 · You', title: 'My events', body: 'What you’re going to, what you saved, your stamps and certificates.', href: '/events/going', signedIn: true, links: [['/events/going', 'Going'], ['/events/saved', 'Saved'], ['/me', 'Profile & stamps'], ['/me/certificates', 'Certificates']] },
  { kicker: '03 · Organize', title: 'Organize', body: 'Run events for your community and check people in at the door.', href: '/events/hosting', signedIn: true, links: [['/events/hosting', 'Your events'], ['/events/new', 'New event'], ['/communities/request', 'Start a community']] },
  { kicker: '04 · Inbox', title: 'Inbox', body: 'Chats with hosts, group rooms and alerts.', href: '/inbox', signedIn: true, links: [['/inbox', 'Messages'], ['/notifications', 'Alerts']] },
];

export function Home({ events, communities }: { events: Event[] | null; communities: CommunityCard[] | null }) {
  const { user, loading } = useSession();
  const router = useRouter();
  const [going, setGoing] = useState<Set<string>>(new Set());
  const [joined, setJoined] = useState<Set<string>>(new Set());
  const [stamps, setStamps] = useState<Stamp[] | null>(null);

  useEffect(() => {
    if (!user) return;
    recall(`going:${user.id}`, () => goingEvents().then((rows) => rows.map((r) => r.event.id)), (ids) => setGoing(new Set(ids))).catch(() => undefined);
    recall(`joined:${user.id}`, () => myMemberships(user.id).then((ms) => ms.map((m) => m.communityId)), (ids) => setJoined(new Set(ids))).catch(() => undefined);
    recall(`stamps:${user.id}`, () => myStamps(user.username), setStamps).catch(() => setStamps([]));
  }, [user]);

  const school = user?.school ?? '';
  const all = useMemo(() => events ?? [], [events]);
  const upcoming = useMemo(() => sortEvents(all.filter((e) => { const p = phaseOf(e); return p === 'LIVE' || p === 'BEFORE'; }), school), [all, school]);
  const recent = useMemo(() => sortEvents(all.filter((e) => phaseOf(e) === 'AFTER'), school), [all, school]);
  const list = (upcoming.length ? upcoming : recent).slice(0, 5);

  // Each building stands for one of the next events; it lights up when you're going or it's live.
  const spots: Spot[] = useMemo(() => upcoming.slice(0, 5).map((e) => ({ title: cleanTitle(e.title), when: shortWhen(e), lit: going.has(e.id) || phaseOf(e) === 'LIVE', slug: e.slug })), [upcoming, going]);

  const attended = useMemo(() => (stamps ?? []).filter((s) => s.role === 'ATTENDED'), [stamps]);
  const record: SkylineRecord = useMemo(() => {
    if (!user) return EMPTY_RECORD;
    const floors = { ...EMPTY_RECORD.floors };
    // Each event attended raises the building its title belongs to by one floor.
    attended.forEach((s) => { floors[iconFromText(s.eventTitle)] += 1; });
    return { floors, communities: joined.size, certificates: attended.filter((s) => s.certificateSerial).length };
  }, [user, attended, joined]);

  const clubs = useMemo(() => [...(communities ?? [])].sort((a, b) => b.memberCount - a.memberCount).slice(0, 4), [communities]);
  const book = attended.slice(0, 6);

  return (
    <>
      {/* Hero: the skyline on deep green. */}
      <section aria-label="Kintriva" className="on-dark border-b-2 border-night bg-deep">
        <Skyline spots={spots}
          title={<>Collect a stamp from <em className="not-italic">every campus event.</em></>}
          lead="Find campus events and register in a tap. Get scanned in at the door, and the event's stamp goes on your profile for good."
          actions={<Link href="/events" className="press inline-flex h-12 items-center border-2 border-night bg-gold px-5 font-mono text-[14px] font-semibold text-night shadow-[5px_5px_0_#190A38] hover:shadow-[3px_3px_0_#190A38]">See events</Link>} />
      </section>

      {/* The rail. */}
      <div className="border-b-2 border-night bg-cream text-night">
        <div className="shell-w flex flex-col items-center gap-3 py-4 text-center lg:flex-row lg:justify-center lg:gap-7">
          <p className="font-display text-[clamp(0.94rem,1.73vw,1.17rem)] leading-[1.05] font-extrabold tracking-[-.02em]">Every event you attend, <em className="whitespace-nowrap not-italic">stamped on your profile.</em></p>
          <span aria-hidden="true" className="hidden h-7 w-[2px] bg-sand lg:block" />
          <p className="font-mono text-[12px] font-semibold tracking-[.08em] text-[#5B4F78] uppercase">Register in a tap · Certificates when organizers offer them</p>
        </div>
      </div>


      {/* Browse by category: each tile opens the events page filtered to it. */}
      {upcoming.length ? (
        <section className="border-b-2 border-night bg-paper pt-[clamp(40px,5vw,64px)]">
          <div className="shell-w"><CategoryTiles counts={categoryCounts(upcoming)} onPick={(k) => router.push(`/events?category=${encodeURIComponent(k)}`)} /></div>
        </section>
      ) : null}

      {/* Upcoming events. */}
      <section id="events" className={`border-b-2 border-night bg-paper ${upcoming.length ? 'pt-[clamp(40px,5vw,64px)]' : 'pt-[clamp(56px,7vw,96px)]'} pb-[clamp(56px,7vw,96px)]`}>
        <div className="shell-w">
          <div className="mb-10 flex flex-col items-start gap-6 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="eyebrow text-red dark:text-gold">{upcoming.length ? 'Explore events' : list.length ? 'Recently' : 'Events'}</p>
              <h2 className="band-heading mt-3">{upcoming.length ? <>Coming up <em>next.</em></> : list.length ? <>What just <em>happened.</em></> : <>First events, <em>coming soon.</em></>}</h2>
            </div>
            <p className="max-w-[48ch] text-[1rem] leading-[1.55] text-muted">Register in a tap. Get scanned in at the door, and once the organizer finalizes attendance the stamp is yours.</p>
          </div>
          {list.length ? (
            <ul className="border-b-2 border-night">
              {list.map((e) => {
                const isGoing = going.has(e.id), live = phaseOf(e) === 'LIVE', over = phaseOf(e) === 'AFTER';
                return (
                  <li key={e.id} className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-x-[22px] gap-y-2 border-t-2 border-night py-5 pr-1 sm:grid-cols-[64px_minmax(0,1fr)_auto]">
                    {/* A cream tile, so the icon reads on paper and on the dark theme alike. */}
                    <span className="block border-2 border-night bg-cream p-1.5 shadow-[3px_3px_0_#190A38]"><PixelIcon name={iconFor(e.type)} /></span>
                    <div className="min-w-0">
                      <h3 className="font-display text-[clamp(1.01rem,1.58vw,1.26rem)] leading-[1.05] font-extrabold tracking-[-.02em]">
                        <Link href={`/events/${e.slug}`} className="underline-offset-4 hover:underline">{cleanTitle(e.title)}</Link>
                        {live ? <span className="ml-2 inline-flex translate-y-[-3px] items-center gap-1.5 border-2 border-night bg-night px-1.5 py-0.5 align-middle font-mono text-[10px] font-semibold tracking-[.08em] text-cream uppercase"><span className="size-1.5 rounded-full bg-red" />Live</span> : null}
                      </h3>
                      <p className="mt-1 truncate font-mono text-[13px] text-muted">{shortWhen(e)} · {placeLabel(e)} · {e.community.name}</p>
                    </div>
                    <Link href={`/events/${e.slug}`} className={`col-start-2 justify-self-start sm:col-start-auto sm:justify-self-end ${rowBtn(isGoing ? 'gold' : over ? 'cream' : 'coral')}`}>
                      {isGoing ? 'Going ✓' : over ? 'See event' : e.external ? 'Details' : 'Register'}
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : <p className="border-2 border-dashed border-night px-5 py-6 text-muted">{events ? <>No events yet. Run a club? <Link href="/communities/request" className="font-semibold text-green-text hover:underline">Post the first one</Link>.</> : 'We couldn’t load events just now.'}</p>}
          <div className="mt-9"><Btn href="/events">All events →</Btn></div>
        </div>
      </section>

      {/* Communities. */}
      <section className="border-b-2 border-night bg-mist py-[clamp(56px,7vw,96px)]">
        <div className="shell-w grid gap-x-16 gap-y-10 min-[900px]:grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)]">
          <div>
            <p className="eyebrow text-red dark:text-gold">Communities</p>
            <h2 className="band-heading mt-3">Find your <em>people.</em></h2>
            <p className="mt-5 max-w-[46ch] text-[1.08rem] leading-[1.6] text-muted">Clubs and communities run the events. Join one and its next events come to you, along with its announcements and chat.</p>
            <div className="mt-8"><Btn kind="secondary" href="/communities">All communities →</Btn></div>
          </div>
          {clubs.length ? (
            <ul className="self-start border-b-2 border-night">
              {clubs.map((c) => {
                const isIn = joined.has(c.id);
                return (
                  <li key={c.id} className="grid grid-cols-[48px_minmax(0,1fr)] items-center gap-x-4 gap-y-2 border-t-2 border-night py-[18px] pr-1 sm:grid-cols-[48px_minmax(0,1fr)_auto]">
                    <CommunityLogo c={c} size={48} />
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-[1.45rem] leading-[1.05] font-extrabold tracking-[-.02em]"><Link href={`/communities/${c.slug}`} className="underline-offset-4 hover:underline">{c.name}</Link></h3>
                      <p className="truncate text-[15px] text-muted">{c.summary || c.school || 'Community'}</p>
                      <p className="font-mono text-[12px] text-muted">{c.memberCount.toLocaleString()} member{c.memberCount === 1 ? '' : 's'} · {c.eventCount} event{c.eventCount === 1 ? '' : 's'}</p>
                    </div>
                    <Link href={`/communities/${c.slug}`} className={`col-start-2 justify-self-start sm:col-start-auto sm:justify-self-end ${rowBtn(isIn ? 'gold' : 'coral')}`}>{isIn ? 'Joined ✓' : 'Join'}</Link>
                  </li>
                );
              })}
            </ul>
          ) : <p className="self-center border-2 border-dashed border-night px-5 py-6 text-muted">{communities ? <>No clubs here yet. <Link href="/communities/request" className="font-semibold text-green-text hover:underline">Bring yours to Kintriva</Link>.</> : 'We couldn’t load communities just now.'}</p>}
        </div>
      </section>

      {/* Stamp book. */}
      <section id="stamps" className="light border-b-2 border-night bg-gold py-[clamp(56px,7vw,96px)] text-night">
        <div className="shell-w">
          <p className="eyebrow">{user ? 'Stamp book' : 'Stamps'}</p>
          <h2 className="band-heading mt-3">{user ? <>Your stamp <em className="underline decoration-[6px] underline-offset-[10px]">book.</em></> : <>How a stamp <em className="underline decoration-[6px] underline-offset-[10px]">works.</em></>}</h2>
          <p className="mt-4 mb-9 max-w-[56ch] text-[1.08rem] leading-[1.6]">
            {user ? (stamps === null ? 'Opening your stamp book…' : attended.length ? `${attended.length} collected so far. Each one is an event you were scanned in and out of.` : 'Empty for now. Attend your first event and its stamp lands here.') : 'Three steps, and the event is on your profile for good: proof you were there, that anyone can check.'}
          </p>
          {!user ? (
            <ol className="grid gap-4 sm:grid-cols-3 sm:gap-5">
              {STAMP_STEPS.map(([title, body], n) => (
                <li key={title} className="flex flex-col gap-2 border-2 border-night bg-cream p-5 shadow-[5px_5px_0_#190A38]">
                  <span className="font-mono text-[12px] font-semibold tracking-[.08em] text-[#5B4F78] uppercase">Step {n + 1}</span>
                  <h3 className="font-display text-[1.2rem] leading-[1.1] font-extrabold">{title}</h3>
                  <p className="text-[15px] leading-[1.5]">{body}</p>
                </li>
              ))}
            </ol>
          ) : (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 lg:grid-cols-6">
            {Array.from({ length: 6 }, (_, n) => {
              const s = book[n];
              return (
                <li key={s?.eventId ?? `slot-${n}`} className={`flex flex-col items-center border-2 border-night px-3 pt-5 pb-4 text-center transition-[background-color,box-shadow] duration-500 ${s ? 'bg-cream shadow-[5px_5px_0_#190A38]' : 'bg-transparent'}`}>
                  <span className="mb-3.5 block w-[min(100%,96px)]"><PixelIcon name={s ? iconFromText(s.eventTitle) : n === 5 ? 'crown' : BUILDINGS[n]} locked={!s} /></span>
                  {s ? (
                    <>
                      <h3 className="line-clamp-2 font-display text-[1.15rem] leading-[1.05] font-extrabold"><Link href={`/events/${s.eventSlug}`} className="hover:underline">{cleanTitle(s.eventTitle)}</Link></h3>
                      <span className="mt-1.5 font-mono text-[11.5px] text-[#5B4F78]">{s.date ? fmtDate(s.date) : 'Collected'}</span>
                    </>
                  ) : (
                    <>
                      <h3 className="font-display text-[1.15rem] leading-[1.05] font-extrabold">{n === 5 ? 'Your next one' : BUILDING_NAMES[BUILDINGS[n]]}</h3>
                      <span className="mt-1.5 font-mono text-[11.5px]">Locked</span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          )}
          {user && attended.length > 6 ? <Link href="/me" className="mt-7 inline-block font-mono text-[14px] font-semibold underline underline-offset-4 hover:decoration-2">See all {attended.length} on your profile →</Link> : null}
        </div>
      </section>

      {/* For club leaders: what running events on Kintriva gives them. */}
      <section aria-labelledby="organizers-h" className="border-b-2 border-night bg-paper py-[clamp(56px,7vw,96px)]">
        <div className="shell-w grid gap-x-16 gap-y-10 min-[900px]:grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)]">
          <div>
            <p className="eyebrow text-red dark:text-gold">For club leaders</p>
            <h2 id="organizers-h" className="band-heading mt-3">Run your events <em>here.</em></h2>
            <p className="mt-5 max-w-[46ch] text-[1.08rem] leading-[1.6] text-muted">Stop chasing names on paper lists and WhatsApp polls. Post the event once and Kintriva handles the rest.</p>
            <div className="mt-8 flex flex-wrap gap-4">
              <Btn kind="gold" href="/communities/request">Start a community</Btn>
              {user ? <Btn kind="secondary" href="/events/new">New event</Btn> : null}
            </div>
          </div>
          <ul className="self-start border-b-2 border-night">
            {ORGANIZER_PERKS.map(([title, body]) => (
              <li key={title} className="border-t-2 border-night py-[18px]">
                <h3 className="font-display text-[1.3rem] leading-[1.1] font-extrabold tracking-[-.02em]">{title}</h3>
                <p className="mt-1 text-[16px] text-muted">{body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Your skyline. */}
      <section className="light border-b-2 border-night bg-sky py-[clamp(28px,3.5vw,48px)] text-night">
        <div className="shell-w">{loading ? <div className="aspect-[2/1]" /> : <MySkyline key={user?.id ?? 'guest'} record={record} name={user?.fullName ?? ''} signedIn={Boolean(user)} />}</div>
      </section>

      {/* Closing call to action. */}
      <section className="light border-b-2 border-night bg-coral py-[clamp(56px,7vw,96px)] text-night">
        <div className="shell-w flex flex-wrap items-center justify-between gap-7">
          <div>
            <h2 className="band-heading">{user ? <>Find your <em className="underline decoration-[6px] underline-offset-[10px]">next stamp.</em></> : <>Your stamp book <em className="underline decoration-[6px] underline-offset-[10px]">is waiting.</em></>}</h2>
            <p className="mt-4 max-w-[52ch] text-[1.08rem] leading-[1.6]">{user ? 'There is always something on. Pick an event, register, and show up.' : 'Sign up, register for an event, and get scanned in at the door. That is all it takes.'}</p>
          </div>
          <div className="flex flex-wrap gap-4">
            {user ? <Btn kind="secondary" size="lg" href="/events">Browse events</Btn> : <><Btn kind="secondary" size="lg" href="/signup">Sign up</Btn><Btn kind="gold" size="lg" href="/events">See events</Btn></>}
          </div>
        </div>
      </section>

      <footer className="on-dark -mb-[calc(96px+env(safe-area-inset-bottom))] bg-bar pb-[calc(96px+env(safe-area-inset-bottom))] text-[16px] text-[#D9CFF2] lg:mb-0 lg:pb-0">
        <div className="shell-w grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
          <div>
            <p className="font-display text-[1.75rem] leading-none font-extrabold tracking-[-.03em] text-cream">Kintriva<span className="text-coral">.</span></p>
            <p className="mt-3 max-w-[32ch]">Campus events, communities and a record of what you attended.</p>
          </div>
          {[...AREAS.slice(0, 3).map((a) => [a.title, a.links] as const), ['Help', [['/support', 'Support'], ['/feedback', 'Send feedback'], ['/privacy', 'Privacy'], ['/terms', 'Terms'], ['/rules', 'Community rules']]] as const].map(([t, links]) => (
            <nav key={t} aria-label={t}>
              <p className="font-mono text-[12px] font-semibold tracking-[.08em] text-cream uppercase">{t}</p>
              <ul className="mt-3 flex flex-col gap-2.5 text-[15px]">{links.map(([href, label]) => <li key={href}><Link href={href} className="hover:text-cream hover:underline">{label}</Link></li>)}</ul>
            </nav>
          ))}
        </div>
      </footer>
    </>
  );
}
