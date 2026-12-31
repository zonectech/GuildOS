'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { Event } from '@/lib/api/types';
import type { CommunityCard as CommunityRow } from '@/lib/api/communities';
import { goingEvents } from '@/lib/api/events';
import { myStamps } from '@/lib/api/session';
import { phaseOf, shortWhen, sortEvents } from '@/lib/events';
import { useSession } from '@/lib/session';
import { recall } from '@/lib/remember';
import { Btn } from '@/components/ui/bits';
import { CommunityCard, CommunityLogo } from '@/components/communities/bits';
import { EventGigCard } from '@/components/events/views';
import { Skyline, type Spot } from '@/components/home/skyline';
import { categoryCounts, categoryIcon, categoryLabel } from '@/components/events/browse-sections';
import { AskFab } from '@/components/help/ask-fab';

const cleanTitle = (t: string) => t.replace(/^\[(DEMO|TEST)\]\s*/i, '');

/** The icon square on each category tile cycles through the brand colours. */
const TILE_COLOURS = ['bg-[#D6EC6E]', 'bg-coral', 'bg-cream', 'bg-sky', 'bg-gold'];

/** For visitors: what it takes to earn a stamp. */
const STAMP_STEPS: [string, string][] = [
  ['Register', 'on the event page.'],
  ['Get scanned', 'at the door with your pass.'],
  ['Keep the stamp', 'on your profile, with a certificate when offered.'],
];

/** Day tile: month over the date, in Lagos time like the rest of the site. */
function DayTile({ iso }: { iso: string }) {
  const d = new Date(iso);
  const month = d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'Africa/Lagos' }).toUpperCase();
  const day = d.toLocaleDateString('en-GB', { day: '2-digit', timeZone: 'Africa/Lagos' });
  return (
    <span className="flex w-[52px] shrink-0 flex-col items-center border-2 border-night bg-cream text-night">
      <span className="w-full bg-night text-center font-mono text-[10.5px] font-semibold tracking-[.08em] text-[#D6EC6E]">{month}</span>
      <span className="font-display text-[1.45rem] leading-[1.15] font-extrabold">{day}</span>
    </span>
  );
}

/**
 * The home page, laid out like the Discover first prototype: the hero, then categories, this week's
 * events, communities to join, how a stamp works and the club leader band. Everything shown is real.
 */
export function Home({ events, communities }: { events: Event[] | null; communities: CommunityRow[] | null }) {
  const { user } = useSession();
  const [going, setGoing] = useState<Set<string>>(new Set());
  const [stampCount, setStampCount] = useState<number | null>(null);

  useEffect(() => {
    if (!user) return;
    recall(`going:${user.id}`, () => goingEvents().then((rows) => rows.map((r) => r.event.id)), (ids) => setGoing(new Set(ids))).catch(() => undefined);
    recall(`stamps:${user.id}`, () => myStamps(user.username), (s) => setStampCount(s.filter((x) => x.role === 'ATTENDED').length)).catch(() => setStampCount(0));
  }, [user]);

  const school = user?.school ?? '';
  const all = useMemo(() => events ?? [], [events]);
  const upcoming = useMemo(() => sortEvents(all.filter((e) => { const p = phaseOf(e); return p === 'LIVE' || p === 'BEFORE'; }), school), [all, school]);
  // This week first; when the week is quiet, the next few events whenever they are.
  const [week, weekIsWeek] = useMemo(() => {
    const soon = Date.now() + 7 * 864e5;
    const inWeek = upcoming.filter((e) => e.startDate && new Date(e.startDate).getTime() <= soon);
    return inWeek.length ? [inWeek.slice(0, 3), true] as const : [upcoming.slice(0, 3), false] as const;
  }, [upcoming]);
  const cats = useMemo(() => categoryCounts(upcoming), [upcoming]);
  const clubs = useMemo(() => [...(communities ?? [])].sort((a, b) => b.memberCount - a.memberCount).slice(0, 3), [communities]);

  // Each building stands for one of the next events; it lights up when you're going or it's live.
  const spots: Spot[] = useMemo(() => upcoming.slice(0, 5).map((e) => ({ title: cleanTitle(e.title), when: shortWhen(e), lit: going.has(e.id) || phaseOf(e) === 'LIVE', slug: e.slug })), [upcoming, going]);

  const h2 = 'font-display text-[clamp(1.35rem,2.4vw,1.75rem)] leading-[1.1] font-extrabold tracking-[-.02em]';

  return (
    <>
      {/* Hero: the skyline. */}
      <section aria-label="Kintriva" className="on-dark border-b-2 border-night bg-deep">
        <Skyline spots={spots}
          title={<>Collect a stamp from <em className="not-italic">every campus event.</em></>}
          lead="Find campus events and register in a tap. Get scanned in at the door, and the event's stamp goes on your profile for good."
          actions={<Link href="/events" className="press inline-flex h-12 items-center border-2 border-night bg-gold px-5 font-mono text-[14px] font-semibold text-night shadow-[5px_5px_0_#190A38] hover:shadow-[3px_3px_0_#190A38]">See events</Link>} />
      </section>

      <div className="on-dark bg-deep text-cream">
        {/* Browse by category. */}
        {cats.length ? (
          <section aria-labelledby="cats-h" className="shell-w pt-[clamp(32px,5vw,56px)]">
            <h2 id="cats-h" className={h2}>Browse by category</h2>
            <ul className="mt-4 flex snap-x gap-2.5 overflow-x-auto pr-1 pb-2 [scrollbar-width:none] lg:grid lg:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] lg:gap-4 lg:overflow-visible lg:pb-0">
              {cats.map(([key, n], i) => {
                const Icon = categoryIcon(key);
                return (
                <li key={key} className="snap-start">
                  <Link href={`/events?category=${encodeURIComponent(key)}`} className="flex items-center gap-2.5 border-2 border-night bg-white/[.07] py-2 pr-4 pl-2 whitespace-nowrap hover:bg-white/[.13] lg:flex-col lg:items-start lg:gap-4 lg:p-4 lg:shadow-[5px_5px_0_#190A38] lg:hover:shadow-[3px_3px_0_#190A38]">
                    <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center border-2 border-night text-night lg:size-11 ${TILE_COLOURS[i % TILE_COLOURS.length]}`}><Icon size={16} strokeWidth={2.25} className="lg:size-5" /></span>
                    <span className="leading-tight">
                      <b className="block text-[15px] font-semibold lg:text-[17px]">{categoryLabel(key)}</b>
                      <small className="text-[12.5px] text-[#D9CFF2]">{n} event{n === 1 ? '' : 's'}</small>
                    </span>
                  </Link>
                </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {/* This week on campus. */}
        <section id="events" aria-labelledby="week-h" className="shell-w pt-[clamp(28px,4vw,44px)] pb-[clamp(36px,5vw,60px)]">
          <h2 id="week-h" className={h2}>{weekIsWeek ? 'This week on campus' : week.length ? 'Coming up on campus' : 'Events'}</h2>
          {week.length ? (
            <>
            <ul className="mt-4 flex max-w-[720px] flex-col gap-3 lg:hidden">
              {week.map((e) => (
                <li key={e.id}>
                  <Link href={`/events/${e.slug}`} className="flex items-center gap-4 border-2 border-night bg-white/[.07] p-3 pr-4 shadow-[5px_5px_0_#190A38] hover:shadow-[3px_3px_0_#190A38]">
                    {e.startDate ? <DayTile iso={e.startDate} /> : null}
                    <span className="min-w-0">
                      <b className="block truncate text-[16.5px] font-semibold">{cleanTitle(e.title)}</b>
                      <small className="block truncate text-[14px] text-[#D9CFF2]">
                        {e.community.name}{e.goingCount ? ` · ${e.goingCount} going` : ''}{going.has(e.id) ? ' · You’re going' : ''}{phaseOf(e) === 'LIVE' ? ' · Live now' : ''}
                      </small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {/* Computers: the same events as cards with their flyers. */}
            <ul className="mt-5 hidden gap-6 lg:grid lg:grid-cols-3">
              {week.map((e) => <li key={e.id}><EventGigCard event={e} /></li>)}
            </ul>
            </>
          ) : <p className="mt-4 max-w-[560px] border-2 border-dashed border-[#D9CFF2] px-5 py-5 text-[#D9CFF2]">{events ? <>No events coming up yet. Run a club? <Link href="/communities/request" className="font-semibold text-[#D6EC6E] underline">Post the first one</Link>.</> : 'We couldn’t load events just now.'}</p>}
          <Link href="/events" className="mt-5 inline-block font-mono text-[14px] font-semibold text-[#D6EC6E] underline underline-offset-4">See all events →</Link>
        </section>

        {/* Communities to join. */}
        <section aria-labelledby="clubs-h" className="border-t-2 border-night">
          <div className="shell-w py-[clamp(32px,5vw,56px)]">
            <h2 id="clubs-h" className={h2}>Communities to join</h2>
            {clubs.length ? (
              <>
              <ul className="mt-4 flex max-w-[720px] flex-col gap-4 lg:hidden">
                {clubs.map((c) => (
                  <li key={c.id}>
                    <Link href={`/communities/${c.slug}`} className="group flex items-center gap-4">
                      <CommunityLogo c={c} size={48} className="border-2 border-night" />
                      <span className="min-w-0">
                        <b className="block text-[16.5px] font-semibold group-hover:underline">{c.name}</b>
                        <small className="line-clamp-2 text-[14px] text-[#D9CFF2]">{c.summary || c.school || `${c.memberCount} members`}</small>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {/* Computers: cards with cover, logo, school and size. */}
              <ul className="mt-5 hidden gap-6 lg:grid lg:grid-cols-3">
                {clubs.map((c) => <li key={c.id} className="text-ink"><CommunityCard c={c} next={upcoming.find((e) => e.community.slug === c.slug) ?? null} /></li>)}
              </ul>
              </>
            ) : <p className="mt-4 text-[#D9CFF2]">{communities ? <>No clubs here yet. <Link href="/communities/request" className="font-semibold text-[#D6EC6E] underline">Bring yours to Kintriva</Link>.</> : 'We couldn’t load communities just now.'}</p>}
            <Link href="/communities" className="mt-5 inline-block font-mono text-[14px] font-semibold text-[#D6EC6E] underline underline-offset-4">All communities →</Link>
          </div>
        </section>
      </div>

      {/* How a stamp works, or where your stamp book stands. */}
      <section aria-labelledby="stamp-h" className="light border-y-2 border-night bg-cream text-night">
        <div className="shell-w py-[clamp(32px,5vw,56px)]">
          {user ? (
            <>
              <h2 id="stamp-h" className={h2}>Your stamp book</h2>
              <p className="mt-3 text-[16px]">{stampCount === null ? 'Opening your stamp book…' : stampCount ? `${stampCount} stamp${stampCount === 1 ? '' : 's'} collected so far.` : 'Empty for now. Attend your first event and its stamp lands here.'}</p>
              <Link href="/me" className="mt-4 inline-block font-mono text-[14px] font-semibold underline underline-offset-4">Open your profile →</Link>
            </>
          ) : (
            <>
              <h2 id="stamp-h" className={h2}>How a stamp works</h2>
              <ol className="mt-4 flex max-w-[640px] flex-col gap-2.5 text-[16px] lg:mt-6 lg:grid lg:max-w-none lg:grid-cols-3 lg:gap-6">
                {STAMP_STEPS.map(([lead, rest], n) => <li key={lead} className="lg:border-2 lg:border-night lg:bg-surface lg:p-5 lg:shadow-[5px_5px_0_#190A38]"><span aria-hidden="true" className="hidden font-display text-[2.5rem] leading-none font-extrabold lg:block">{n + 1}</span><b className="lg:mt-3 lg:block lg:text-[17px]"><span className="lg:hidden">{n + 1}. </span>{lead}</b> {rest}</li>)}
              </ol>
            </>
          )}
        </div>
      </section>

      {/* For club leaders. */}
      <section aria-labelledby="organizers-h" className="light border-b-2 border-night bg-gold text-night">
        <div className="shell-w py-[clamp(32px,5vw,56px)] lg:flex lg:items-center lg:justify-between lg:gap-10">
          <div>
            <h2 id="organizers-h" className={h2}>Run your club&apos;s events here.</h2>
            <p className="mt-3 max-w-[52ch] text-[16px]">Event page, registration, QR check-in and certificates in one place.</p>
          </div>
          <div className="mt-5 flex shrink-0 flex-wrap gap-3 lg:mt-0">
            <Btn kind="secondary" href="/communities/request">Start a community</Btn>
            {user ? <Btn kind="secondary" href="/events/new">New event</Btn> : null}
          </div>
        </div>
      </section>

      <footer className="on-dark -mb-[calc(96px+env(safe-area-inset-bottom))] bg-bar pb-[calc(96px+env(safe-area-inset-bottom))] text-[#D9CFF2] lg:mb-0 lg:pb-0">
        <div className="shell-w py-10 lg:flex lg:items-end lg:justify-between lg:gap-10">
          <div>
          <p className="font-display text-[1.5rem] leading-none font-extrabold tracking-[-.03em] text-cream">Kintriva</p>
          <p className="mt-2 max-w-[44ch] text-[15px]">Campus events, communities and a record of what you attended.</p>
          </div>
          <nav aria-label="Help and policies" className="mt-4 lg:mt-0">
            <ul className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[13.5px] font-semibold text-cream">
              {[['/terms', 'Terms'], ['/privacy', 'Privacy'], ['/rules', 'Community rules'], ['/support', 'Help'], ['/feedback', 'Feedback']].map(([href, label], i) => (
                <li key={href} className="flex items-center gap-2">{i ? <span aria-hidden="true">·</span> : null}<Link href={href} className="hover:underline">{label}</Link></li>
              ))}
            </ul>
          </nav>
        </div>
      </footer>
      <AskFab />
    </>
  );
}
