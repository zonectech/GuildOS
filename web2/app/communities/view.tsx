'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import * as m from 'motion/react-m';
import { ArrowRight, PanelRightClose, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import type { Event } from '@/lib/api/types';
import { listCommunities, myMemberships, suggestedCommunities, type CommunityCard as Community } from '@/lib/api/communities';
import { listEvents } from '@/lib/api/events';
import { page, rise, spring } from '@/lib/motion';
import { useSession } from '@/lib/session';
import { CATEGORIES, catKey, CommunityCard, CommunityLogo, eventsByCommunity, Leaderboard, VerifiedTick } from '@/components/communities/bits';
import { Btn, Chip } from '@/components/ui/bits';
import { CheckGroup, CheckRow, RadioGroup } from '@/components/events/discover-bits';
import { Sheet, useIsDesktop } from '@/components/ui/sheet';
import { ErrorState } from '@/components/ui/error-state';
import { Crest } from '@/components/brand/crest';
import { PageHero, Rail } from '@/components/layout/page';

type Sort = 'active' | 'members' | 'new' | 'az';
const SORTS: [Sort, string][] = [['active', 'Most active'], ['members', 'Most members'], ['new', 'Newest'], ['az', 'A to Z']];
const MINE = '__mine__';

/** Communities: search, categories, your school, then your communities, suggestions, the leaderboard and everything. */
export function CommunitiesView() {
  const { user } = useSession();
  const [all, setAll] = useState<Community[] | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [mine, setMine] = useState<string[]>([]);
  const [suggested, setSuggested] = useState<(Community & { reason: string })[]>([]);
  const [q, setQ] = useState('');
  const [cats, setCats] = useState<string[]>([]);
  const [schoolPick, setSchoolPick] = useState('');
  const [sort, setSort] = useState<Sort>('active');
  const [withEvents, setWithEvents] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [panel, setPanel] = useState(true);
  const [sheet, setSheet] = useState(false);
  // Like Events: at 1440px and wider the filters sit on the right; narrower, they open as a drawer over the page.
  const wide = useIsDesktop('(min-width: 1440px)');
  const showPanel = wide && panel;
  const [error, setError] = useState<unknown>(null);

  // A failed load shows the error and Try again, never an empty directory with zero counts.
  const load = useCallback(() => { setError(null); listCommunities().then(setAll).catch(setError); listEvents().then(setEvents).catch(() => undefined); }, []);
  useEffect(load, [load]);
  useEffect(() => {
    if (!user) { setMine([]); setSuggested([]); return; }
    myMemberships(user.id).then((ms) => setMine(ms.map((x) => x.communityId))).catch(() => undefined);
    suggestedCommunities().then(setSuggested).catch(() => undefined);
  }, [user]);

  const { live, next, checkIns } = useMemo(() => eventsByCommunity(events), [events]);
  const list = useMemo(() => all ?? [], [all]);
  const norm = (s: string) => s.trim().toLowerCase().replace(/[,.]/g, '').replace(/\s+/g, ' ');
  const school = norm(user?.school ?? '');
  const schools = useMemo(() => [...new Map(list.filter((c) => c.school.trim()).map((c) => [norm(c.school), c.school.trim()])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [list]);
  const wantSchool = schoolPick === MINE ? school : schoolPick;
  const s = q.trim().toLowerCase();
  // Everything except the category chips, so each chip can show how many it would leave.
  const base = list.filter((c) => {
    if (wantSchool && norm(c.school) !== wantSchool) return false;
    if (withEvents && !next.get(c.id) && !live.has(c.id)) return false;
    if (verifiedOnly && !c.verified) return false;
    return !s || [c.name, c.summary, c.school, c.category].some((v) => v.toLowerCase().includes(s));
  });
  const catCount = (k: string) => base.filter((c) => catKey(c.category) === k).length;
  // Phones get chips for the categories that have the most communities.
  const quickCats = CATEGORIES.map((c) => ({ c, n: list.filter((x) => catKey(x.category) === c.toLowerCase()).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 4).map((x) => x.c);
  const score = (c: Community) => (live.has(c.id) ? 1e6 : 0) + (checkIns.get(c.id) ?? 0) * 1000 + (next.get(c.id) ? 500 : 0) + c.memberCount;
  const shown = base.filter((c) => !cats.length || cats.includes(catKey(c.category))).sort((a, b) =>
    sort === 'members' ? b.memberCount - a.memberCount : sort === 'new' ? b.createdAt.localeCompare(a.createdAt) : sort === 'az' ? a.name.localeCompare(b.name) : score(b) - score(a));
  const filtering = Boolean(s || cats.length || schoolPick || withEvents || verifiedOnly);
  const clear = () => { setQ(''); setCats([]); setSchoolPick(''); setWithEvents(false); setVerifiedOnly(false); };
  const select = 'h-10 border-2 border-line bg-surface pr-8 pl-3.5 text-[14px] font-semibold outline-none focus:border-green-text';
  const yours = list.filter((c) => mine.includes(c.id));
  const board = list.map((c) => ({ c, checkIns: checkIns.get(c.id) ?? 0 })).filter((r) => r.checkIns > 0).sort((a, b) => b.checkIns - a.checkIns).slice(0, 5);
  const filters = <div className="flex flex-col gap-4">
    <label className="flex flex-col gap-2"><span className="font-display text-[16px] font-semibold">School</span>
      <select aria-label="School" value={schoolPick} onChange={(e) => setSchoolPick(e.target.value)} className={`${select} w-full min-w-0 max-w-full`}>
        <option value="">All schools</option>{school ? <option value={MINE}>My school</option> : null}
        {schools.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
    </label>
    <CheckGroup title="Category" all="All categories" options={CATEGORIES.map((c) => ({ value: c.toLowerCase(), label: `${c}${all !== null ? ` (${catCount(c.toLowerCase())})` : ''}` }))} value={cats} onChange={setCats} />
    <fieldset className="flex flex-col gap-0.5 border-t border-line pt-4"><legend className="float-left mb-2 w-full font-display text-[16px] font-semibold">Community activity</legend>
      <CheckRow on={withEvents} onClick={() => setWithEvents((v) => !v)}>Has events coming up</CheckRow>
      <CheckRow on={verifiedOnly} onClick={() => setVerifiedOnly((v) => !v)}>Verified communities only</CheckRow>
    </fieldset>
    <RadioGroup title="Sort by" name="community-sort" options={SORTS.map(([value, label]) => ({ value, label }))} value={sort} onChange={(v) => setSort(v as Sort)} />
  </div>;

  return (
    <>
    <PageHero id="communities-h" eyebrow="Explore · Communities" title={<>The clubs behind <em>every event.</em></>} lead="Societies, departments and student groups. Join the ones you care about and their events come to you.">
      <div className="flex flex-col gap-3">
        <div className="flex w-full max-w-[640px] gap-3"><label className="flex h-14 w-full min-w-0 items-center gap-3 border-2 border-night bg-cream px-4 text-night shadow-[5px_5px_0_#190A38] focus-within:shadow-[5px_5px_0_var(--coral)]">
            <Search size={19} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clubs, schools, topics" aria-label="Search communities" className="h-full w-full bg-transparent text-[16px] outline-none placeholder:text-[#5B4F78]" />
          </label>
          <button type="button" onClick={() => (wide ? setPanel((v) => !v) : setSheet(true))} aria-expanded={wide ? showPanel : sheet} aria-controls="community-filter-panel" className="press relative hidden h-14 shrink-0 items-center gap-2 border-2 border-night bg-coral px-5 font-mono text-[14px] font-semibold text-night shadow-[5px_5px_0_var(--maroon)] hover:shadow-[3px_3px_0_var(--maroon)] lg:inline-flex">
            {showPanel ? <PanelRightClose size={17} /> : <SlidersHorizontal size={17} />}{showPanel ? 'Hide filters' : 'Filters'}
            {filtering && !showPanel ? <span className="absolute -top-1.5 -right-1.5 size-3.5 rounded-full border-2 border-night bg-red" aria-label="Filters on" /> : null}
          </button></div>
      <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 lg:hidden">
        <button type="button" onClick={() => setSheet(true)} aria-expanded={sheet} className="relative inline-flex h-9 shrink-0 items-center gap-2 border-2 border-night bg-coral px-3.5 font-mono text-[12.5px] font-semibold text-night"><SlidersHorizontal size={15} />Filters{filtering ? <span className="absolute -top-1.5 -right-1.5 size-3 rounded-full border-2 border-night bg-red" aria-label="Filters on" /> : null}</button>
        {school ? <Chip on={schoolPick === MINE} onClick={() => setSchoolPick((v) => v === MINE ? '' : MINE)}>My school</Chip> : null}
        <Chip on={withEvents} onClick={() => setWithEvents((v) => !v)}>Has events coming up</Chip>
        <Chip on={verifiedOnly} onClick={() => setVerifiedOnly((v) => !v)}>Verified</Chip>
        {quickCats.map((c) => <Chip key={c} on={cats.includes(c.toLowerCase())} onClick={() => setCats((cur) => cur.includes(c.toLowerCase()) ? cur.filter((x) => x !== c.toLowerCase()) : [...cur, c.toLowerCase()])}>{c}</Chip>)}
      </div>
      </div>
    </PageHero>
    <Rail group="explore" />
    <div className={`shell-w grid gap-8 pt-8 pb-16 lg:gap-10 lg:pt-10 ${showPanel ? 'grid-cols-[minmax(0,1fr)_300px]' : ''}`}>
      <div className="flex min-w-0 flex-col gap-8">
      {filtering ? <div className="flex flex-wrap items-center gap-2 text-[14px] text-muted"><span>{shown.length} matching communit{shown.length === 1 ? 'y' : 'ies'}</span><button type="button" onClick={clear} className="inline-flex items-center gap-1 font-semibold text-green-text hover:underline"><X size={14} />Clear filters</button></div> : null}

      {error && all === null ? <ErrorState error={error} onRetry={load} title="Communities didn’t load." /> : error ? <ErrorState compact error={error} onRetry={load} /> : null}

      {!filtering && yours.length ? (
        <section className="flex flex-col gap-3" aria-labelledby="yours-h">
          <h2 id="yours-h" className="text-[18px] font-extrabold">Your communities</h2>
          <div className="no-bar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
            {yours.map((c) => (
              <Link key={c.id} href={`/communities/${c.slug}`} className="flex w-[220px] shrink-0 items-center gap-3 rounded-2xl border-2 border-line bg-surface p-3 shadow-card hover:bg-mist">
                <CommunityLogo c={c} size={44} className="ring-2 ring-line" />
                <span className="min-w-0"><b className="flex items-center gap-1 text-[15px]"><span className="truncate">{c.name}</span>{c.verified ? <VerifiedTick size={14} /> : null}</b><small className="block truncate text-[12.5px] text-muted">{next.get(c.id) ? 'Event coming up' : `${c.memberCount} ${c.memberCount === 1 ? 'member' : 'members'}`}</small></span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {!filtering && (suggested.length || board.length) ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {suggested.length ? (
            <section className="flex flex-col gap-3 rounded-none border-2 border-line bg-surface p-5 shadow-card" aria-labelledby="sugg-h">
              <h2 id="sugg-h" className="flex items-center gap-2 text-[17px] font-extrabold"><Sparkles size={18} className="text-[var(--stamp-gold)]" />Suggested for you</h2>
              <div className="flex flex-col gap-1">
                {suggested.slice(0, 4).map((c) => (
                  <Link key={c.id} href={`/communities/${c.slug}`} className="flex items-center gap-3 rounded-2xl p-2 hover:bg-mist">
                    <CommunityLogo c={c} size={40} />
                    <span className="min-w-0 flex-1"><b className="block truncate text-[15px]">{c.name}</b><small className="block truncate text-[12.5px] text-muted">{c.reason || c.school}</small></span>
                    <ArrowRight size={16} className="shrink-0 text-muted" />
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
          {board.length ? (
            <section className="flex min-w-0 flex-col gap-3 rounded-none border-2 border-line bg-surface p-5 shadow-card" aria-labelledby="board-h">
              <h2 id="board-h" className="text-[17px] font-extrabold">Most active this month</h2>
              <Leaderboard rows={board} />
            </section>
          ) : null}
        </div>
      ) : null}

      <section className="flex flex-col gap-3" aria-labelledby="all-h">
        <h2 id="all-h" className="text-[18px] font-extrabold">{filtering ? `${shown.length} result${shown.length === 1 ? '' : 's'}` : 'All communities'}</h2>
        {all === null ? (error ? null :
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-4">{Array.from({ length: 6 }, (_, i) => <div key={i} className="shimmer h-[270px] rounded-none" />)}</div>
        ) : shown.length ? (
          <m.div variants={page} initial="hidden" animate="show" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-4">
            {shown.map((c) => <m.div key={c.id} variants={rise}><CommunityCard c={c} next={next.get(c.id)} live={live.has(c.id)} /></m.div>)}
          </m.div>
        ) : filtering ? <p className="py-12 text-center text-[16px] text-muted">No communities match. <button type="button" onClick={clear} className="font-semibold text-green-text hover:underline">Clear filters</button></p>
          : <p className="py-12 text-center text-[16px] text-muted">No communities yet. Be the first to bring your club to Kintriva.</p>}
      </section>

      <Link href="/communities/request" className="group flex flex-wrap items-center gap-5 rounded-none border-2 border-line bg-[linear-gradient(120deg,var(--tint),var(--surface))] p-6 shadow-card">
        <m.span whileHover={{ rotate: 0 }} initial={{ rotate: -10 }} transition={spring.soft}><Crest name="Your community" size={84} tilt={0} /></m.span>
        <span className="min-w-0 flex-1"><b className="block font-display text-[18px]">Run a student community?</b><span className="text-[16px] text-muted">Request to create one. A reviewer checks it once, then you run events and every attendee gets your crest on their stamp.</span></span>
        <span className="inline-flex items-center gap-1.5 font-semibold text-green-text">Request to create one<ArrowRight size={17} className="transition-transform group-hover:translate-x-1" /></span>
      </Link>
      </div>
      {showPanel ? <m.aside id="community-filter-panel" aria-label="Community filters" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={spring.soft}>
        <div className="sticky top-[calc(var(--nav-h)+24px)] flex flex-col gap-3"><div className="box p-5"><p className="eyebrow mb-4">Filter communities</p>{filters}</div>{filtering ? <button type="button" onClick={clear} className="self-start font-mono text-[13px] font-semibold underline underline-offset-4 hover:decoration-2">Clear all filters</button> : null}</div>
      </m.aside> : null}
      <Sheet open={sheet && !showPanel} onClose={() => setSheet(false)} title="Filters" width={380}>
        <div className="px-5 pb-4">{filters}</div>
        <div className="glass sticky bottom-0 flex gap-2 border-t-2 border-night px-5 py-3">{filtering ? <Btn kind="secondary" onClick={clear}>Clear</Btn> : null}<Btn wide onClick={() => setSheet(false)}>Show {shown.length} communit{shown.length === 1 ? 'y' : 'ies'}</Btn></div>
      </Sheet>
    </div>
    </>
  );
}
