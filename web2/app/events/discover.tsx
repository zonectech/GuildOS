'use client';
import { friendlyError } from '@/lib/api/client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as m from 'motion/react-m';
import { AnimatePresence } from 'motion/react';
import { FlaskConical, PanelRightClose, Search, SlidersHorizontal, X } from 'lucide-react';
import type { Event } from '@/lib/api/types';
import { COLLECTION_LABELS, discoveryCollections, type DiscoveryCollection } from '@/lib/discovery-collections';
import { listEvents, savedEvents, toggleSaved } from '@/lib/api/events';
import { myStamps } from '@/lib/api/session';
import { daysOf, phaseOf, sortEvents, typeStyle } from '@/lib/events';
import { spring } from '@/lib/motion';
import { useSession } from '@/lib/session';
import { recall } from '@/lib/remember';
import { EventAgendaRow, EventGigCard, EventTicket, ViewSkeleton, ViewSwitch, dayHeading, useEventView, type EventView } from '@/components/events/views';
import { LayoutGroup } from 'motion/react';
import { CheckGroup, CheckRow, HappeningNow, MiniCalendar, RadioGroup, Ticker } from '@/components/events/discover-bits';
import { Btn, Chip } from '@/components/ui/bits';
import { HeroStats, PageHero, Rail } from '@/components/layout/page';
import { Sheet, useIsDesktop } from '@/components/ui/sheet';
import { Stamp } from '@/components/brand/stamp';
import { jumpTo, takeRestore } from '@/lib/back';
import { fmtDate } from '@/lib/format';
import { CategoryTiles, PopularTags, categoryCounts, categoryLabel, categoryOf, tagCounts } from '@/components/events/browse-sections';

// Kept between visits, so coming back from an event shows the list at once, at the same spot.
let cached: Event[] | null = null;
// The filters too, so the list comes back exactly as it was left.
const kept = { collection: 'all' as DiscoveryCollection, search: '', day: '', when: 'NOW', place: '', schoolPick: '', types: [] as string[], certOnly: false, panel: true, category: '', tag: '', week: false, sortBy: 'soon' as 'soon' | 'going' };

/** Saved events and the heart on each card. */
const SaveCtx = createContext<{ saved: Set<string>; toggle: (e: Event) => void } | null>(null);
/** The School filter value for "the signed-in person's own school". */
const MY_SCHOOL = '__mine__';
const norm = (v?: string | null) => (v ?? '').trim().toLowerCase();

const WHEN = [{ value: 'NOW', label: 'Upcoming & live' }, { value: 'ENDED', label: 'Ended' }, { value: 'CANCELLED', label: 'Cancelled' }, { value: 'ALL', label: 'Any time' }];
const DEMO_OFF = 'otr-demo-banner-off';


/**
 * A section of events in the chosen view. Each event keeps one layoutId, so switching views moves it
 * smoothly to its new place and shape, 30ms after the one before it (instant with reduced motion).
 */
function Grid({ list, label, attended, view, action, appear, moving }: { list: Event[]; label?: string; attended: Set<string>; view: EventView; action?: React.ReactNode; appear: boolean; moving: boolean }) {
  const save = useContext(SaveCtx);
  // Cards that arrived with the page are shown as they are; only cards loaded later fade in.
  const item = (e: Event, i: number, child: React.ReactNode) => (
    // Layout animation (cards gliding to their new place) only once the view or filters change: on the
    // first load nothing moves, and measuring every card would only slow the page down.
    <m.div key={e.id} layout={moving} layoutId={moving ? `ev-${e.id}` : undefined} initial={appear ? { opacity: 0, y: 8 } : false} animate={{ opacity: 1, y: 0 }}
      transition={{ ...spring.soft, delay: Math.min(i, 12) * 0.03 }}>{child}</m.div>
  );
  let body: React.ReactNode;
  if (view === 'tickets') {
    body = <div className="flex flex-col gap-3">{list.map((e, i) => item(e, i, <EventTicket event={e} attended={attended.has(e.id)} />))}</div>;
  } else if (view === 'cards') {
    body = <div className="grid grid-cols-1 gap-x-5 gap-y-9 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{list.map((e, i) => item(e, i, <EventGigCard event={e} attended={attended.has(e.id)} saved={save?.saved.has(e.id)} onSave={save?.toggle} />))}</div>;
  } else {
    // List: grouped by day under sticky headers, on a thin timeline.
    const days: { day: string; events: Event[] }[] = [];
    for (const e of list) { const d = dayHeading(e); const last = days[days.length - 1]; if (last && last.day === d) last.events.push(e); else days.push({ day: d, events: [e] }); }
    let n = 0;
    body = (
      <div className="flex flex-col">
        {days.map(({ day, events }) => (
          <div key={day} className="flex flex-col">
            <h3 className="sticky top-[var(--nav-h)] z-10 -mx-1 border-b-2 border-night bg-paper px-1 py-2.5 text-[15.5px] font-semibold text-ink">{day}</h3>
            <div className="relative flex flex-col">
              <span aria-hidden="true" className="absolute top-0 bottom-0 left-[10px] w-[2px] bg-night" />
              {events.map((e) => item(e, n++, <EventAgendaRow event={e} attended={attended.has(e.id)} />))}
            </div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <section className="flex flex-col gap-5">
      {label || action ? <div className="flex flex-wrap items-center justify-between gap-3">{label ? <h2 className="text-[clamp(1.44rem,2.46vw,1.98rem)] leading-[1] font-extrabold tracking-[-.03em]">{label}</h2> : <span />}{action}</div> : null}
      {body}
    </section>
  );
}

/** "Demo data": shown while sample events are on the site, until dismissed. */
function DemoBanner({ show }: { show: boolean }) {
  // Shown from the first paint (so it doesn't push the page down later); hidden once we know it was dismissed.
  const [off, setOff] = useState(false);
  useEffect(() => { try { setOff(Boolean(localStorage.getItem(DEMO_OFF))); } catch { setOff(false); } }, []);
  const dismiss = () => { setOff(true); try { localStorage.setItem(DEMO_OFF, '1'); } catch { /* storage blocked */ } };
  return (
    <AnimatePresence initial={false}>
      {show && !off ? (
        <m.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} role="status"
          className="border-b-2 border-[#2D1566] bg-night text-cream">
          <div className="shell-w flex min-h-[44px] items-center gap-3 text-[15px]">
          <FlaskConical size={16} className="shrink-0 text-gold" />
          <span className="flex-1"><b className="mr-2 font-mono text-[12px] tracking-[.06em] text-gold uppercase">Demo data</b>Some events here are samples for testing (the AI Builders Club ones).</span>
          <button type="button" onClick={dismiss} aria-label="Dismiss" className="grid size-9 shrink-0 place-items-center hover:bg-[rgb(247_247_242/.14)]"><X size={16} /></button>
          </div>
        </m.div>
      ) : null}
    </AnimatePresence>
  );
}

export function Discover({ initial = null }: { initial?: Event[] | null }) {
  const { user } = useSession();
  const [events, setEvents] = useState<Event[] | null>(initial ?? cached);
  // Whether the cards have to arrive (fade in) or came with the page.
  const [appear] = useState(() => !(initial ?? cached));
  const [error, setError] = useState<unknown>(null);
  // Only "for beginners" is still a pick (in the filters); school and online have their own filters.
  const [collection, setCollection] = useState<DiscoveryCollection>(kept.collection === 'beginners' ? 'beginners' : 'all');
  const [search, setSearch] = useState(kept.search);
  const [day, setDay] = useState(kept.day);
  const [when, setWhen] = useState(kept.when);
  const [place, setPlace] = useState(kept.place);
  const [schoolPick, setSchoolPick] = useState(kept.schoolPick);
  const [types, setTypes] = useState<string[]>(kept.types);
  const [certOnly, setCertOnly] = useState(kept.certOnly);
  const [category, setCategory] = useState(kept.category);
  const [tag, setTag] = useState(kept.tag);
  const [week, setWeek] = useState(kept.week);
  const [sortBy, setSortBy] = useState(kept.sortBy);
  // Hearts on the cards: the events you saved, kept in step with the server.
  const [saved, setSaved] = useState<Set<string>>(new Set());
  useEffect(() => { if (!user) { setSaved(new Set()); return; } savedEvents().then((l) => setSaved(new Set(l.map((e) => e.id)))).catch(() => undefined); }, [user]);
  const toggleSave = useCallback((e: Event) => {
    if (!user) { window.location.href = `/login?next=${encodeURIComponent('/events')}`; return; }
    const was = saved.has(e.id);
    setSaved((cur) => { const n = new Set(cur); if (was) n.delete(e.id); else n.add(e.id); return n; });
    toggleSaved(e.id).then((r) => setSaved((cur) => { const n = new Set(cur); if (r.bookmarked) n.add(e.id); else n.delete(e.id); return n; }))
      .catch(() => setSaved((cur) => { const n = new Set(cur); if (was) n.add(e.id); else n.delete(e.id); return n; }));
  }, [user, saved]);
  // A link like /events?category=tech (from the home page tiles) opens the list already filtered.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const c = (q.get('category') ?? '').trim().toLowerCase(), t = (q.get('tag') ?? '').trim();
    if (c) setCategory(c);
    if (t) setTag(t);
  }, []);
  const [panel, setPanel] = useState(kept.panel);
  const [sheet, setSheet] = useState(false);
  const [view, setView] = useEventView();
  const [attended, setAttended] = useState<Set<string>>(new Set());
  // Turns on the cards' layout animation the first time the view or a filter changes.
  const [moving, setMoving] = useState(false);
  const firstFilters = useRef(true);
  useEffect(() => { if (firstFilters.current) { firstFilters.current = false; return; } setMoving(true); }, [view, search, day, when, place, schoolPick, types, certOnly, collection, category, tag, week, sortBy]);
  // At 1440px and wider the filters can sit on the right; narrower, they open as a drawer.
  const wide = useIsDesktop('(min-width: 1440px)');
  useEffect(() => { Object.assign(kept, { search, day, when, place, schoolPick, types, certOnly, panel, collection, category, tag, week, sortBy }); }, [search, day, when, place, schoolPick, types, certOnly, panel, collection, category, tag, week, sortBy]);

  const load = useCallback(() => { setError(null); listEvents().then((list) => { cached = list; setEvents(list); }).catch(setError); }, []);
  // The list came with the page: nothing to fetch. Otherwise load it (and refresh a list kept from before).
  useEffect(() => { if (initial) { cached = initial; return; } load(); }, [initial, load]);
  // The seal goes only on events this student attended (from their stamps).
  useEffect(() => {
    if (!user) { setAttended(new Set()); return; }
    recall(`stamps:${user.id}`, () => myStamps(user.username), (s) => setAttended(new Set(s.filter((x) => x.role === 'ATTENDED').map((x) => x.eventId)))).catch(() => undefined);
  }, [user]);
  // Back from an event: return to where the list was.
  const hasEvents = events !== null;
  useEffect(() => {
    if (!hasEvents) return;
    const y = takeRestore(window.location.pathname + window.location.search);
    if (y === null) return;
    requestAnimationFrame(() => jumpTo(y));
    const t = setTimeout(() => jumpTo(y), 350);
    return () => clearTimeout(t);
  }, [hasEvents]);

  const all = useMemo(() => events ?? [], [events]);
  const school = user?.school ?? '';
  const collections = discoveryCollections(all, school);
  const activeCollection = collection === 'school' && !school ? 'all' : collection;
  const collectionIds = new Set(collections[activeCollection].map((e) => e.id));
  const states = useMemo(() => [...new Set(all.filter((e) => e.mode !== 'VIRTUAL' && e.state).map((e) => e.state.trim()))].sort(), [all]);
  const typeList = useMemo(() => [...new Set(all.map((e) => e.type).filter(Boolean))].sort(), [all]);
  // Every school that has events, once each (spellings that differ only in case or spaces count as one).
  const schools = useMemo(() => { const m = new Map<string, string>(); for (const e of all) { const v = (e.community.school ?? '').trim(); if (v && !m.has(norm(v))) m.set(norm(v), v); } return [...m.values()].sort((a, b) => a.localeCompare(b)); }, [all]);
  const pickedSchool = schoolPick === MY_SCHOOL ? school : schoolPick;
  const placeOptions = [{ value: '', label: 'All locations' }, ...(all.some((e) => e.mode !== 'PHYSICAL') ? [{ value: 'ONLINE', label: 'Online' }] : []), ...states.map((s) => ({ value: s, label: s }))];

  const matches = (e: Event, withWhen: boolean) => {
    const ph = phaseOf(e);
    if (withWhen && when !== 'ALL' && !(when === 'NOW' ? ph === 'LIVE' || ph === 'BEFORE' : when === 'ENDED' ? ph === 'AFTER' : ph === 'CANCELLED')) return false;
    if (types.length && !types.includes(e.type)) return false;
    if (certOnly && e.certificate === 'NONE') return false;
    if (week) { const t = e.startDate ? new Date(e.startDate).getTime() - Date.now() : Infinity; if (!(ph === 'LIVE' || (t >= 0 && t <= 7 * 864e5))) return false; }
    if (category && categoryOf(e) !== category) return false;
    if (tag && !(e.tags ?? []).some((t) => t.trim().toLowerCase() === tag.toLowerCase())) return false;
    if (pickedSchool && norm(e.community.school) !== norm(pickedSchool)) return false;
    if (place && !(place === 'ONLINE' ? e.mode !== 'PHYSICAL' : e.state.trim() === place)) return false;
    const q = search.trim().toLowerCase();
    return !q || [e.title, e.summary, e.venue, e.type, e.community.name, e.community.school, e.state].some((v) => (v ?? '').toLowerCase().includes(q));
  };
  const marked = useMemo(() => new Set(all.filter((e) => matches(e, false)).flatMap(daysOf)), [all, types, certOnly, place, pickedSchool, search, category, tag]); // eslint-disable-line react-hooks/exhaustive-deps
  const sorted = sortEvents(all, school);
  const shownAllRaw = sorted.filter((e) => (activeCollection === 'all' || collectionIds.has(e.id)) && (day ? matches(e, false) && daysOf(e).includes(day) : matches(e, true)));
  const shownAll = sortBy === 'going' ? [...shownAllRaw].sort((a, b) => b.goingCount - a.goingCount) : shownAllRaw;
  const filtering = Boolean(search.trim() || day || types.length || place || pickedSchool || certOnly || category || tag || week) || when !== 'NOW' || activeCollection !== 'all';

  // Only events that are live right now; with none live, the next 3 coming up.
  const liveNow = sortEvents(all.filter((e) => phaseOf(e) === 'LIVE'), school).slice(0, 8);
  const now = liveNow.length ? liveNow : sortEvents(all.filter((e) => phaseOf(e) === 'BEFORE'), school).slice(0, 3);
  // Only spotlight the top few when there are more events to list below; otherwise it would just
  // repeat the whole list. When shown, drop those from the list so no event appears twice.
  const spotlightShown = !filtering && now.length > 0 && shownAll.length > now.length;
  const spotlighted = spotlightShown ? new Set(now.map((e) => e.id)) : new Set<string>();
  // The most-registered upcoming events, when people have started registering.
  const popular = !filtering ? sortEvents(shownAll.filter((e) => !spotlighted.has(e.id) && e.goingCount > 0), school).sort((a, b) => b.goingCount - a.goingCount).slice(0, 3) : [];
  const popularShown = popular.length > 0 && shownAll.length - spotlighted.size > popular.length;
  const popularIds = new Set(popularShown ? popular.map((e) => e.id) : []);
  const shown = shownAll.filter((e) => !spotlighted.has(e.id) && !popularIds.has(e.id));
  const atSchool = !filtering && school ? shown.filter((e) => (e.community.school ?? '').trim().toLowerCase() === school.trim().toLowerCase()) : [];
  const rest = shown.filter((e) => !atSchool.includes(e));
  // When nothing is coming up, show what just happened instead of an empty page.
  const recent = !filtering && !shown.length ? sortEvents(all.filter((e) => phaseOf(e) === 'AFTER'), school).slice(0, 6) : [];
  const reset = () => { setCollection('all'); setSearch(''); setDay(''); setWhen('NOW'); setPlace(''); setSchoolPick(''); setTypes([]); setCertOnly(false); setCategory(''); setTag(''); setWeek(false); };
  const pickedDay = day ? fmtDate(`${day}T12:00:00`) : '';
  const showPanel = wide && panel;
  const demo = all.some((e) => e.slug.startsWith('demo-'));
  const upcomingAll = all.filter((e) => { const ph = phaseOf(e); return ph === 'LIVE' || ph === 'BEFORE'; });
  const categories = categoryCounts(upcomingAll);
  const tagList = tagCounts(upcomingAll);
  const pick = (setter: (v: string) => void, v: string) => { setter(v); setWhen('NOW'); setDay(''); setCollection('all'); };

  const filters = (
    <div className="flex flex-col gap-4">
      <MiniCalendar value={day} onChange={(value) => { setCollection('all'); setDay(value); }} marked={marked} />
      {!day ? <RadioGroup title="When" name="when" options={WHEN} value={when} onChange={(value) => { setWhen(value); if (value !== 'NOW') setCollection('all'); }} /> : null}
      <label className="flex flex-col gap-2"><span className="font-display text-[16px] font-semibold">School</span>
        <select aria-label="School" value={schoolPick} onChange={(e) => setSchoolPick(e.target.value)} className="h-10 w-full min-w-0 border-2 border-line bg-surface pr-8 pl-3.5 text-[14px] font-semibold text-ink outline-none focus:border-green-text">
          <option value="">All schools</option>{school ? <option value={MY_SCHOOL}>My school ({school})</option> : null}
          {schools.filter((v) => norm(v) !== norm(school)).map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      </label>
      <RadioGroup title="Location" name="place" options={placeOptions} value={place} onChange={setPlace} />
      {categories.length > 1 || category ? <RadioGroup title="Category" name="category" options={[{ value: '', label: 'All categories' }, ...categories.map(([k]) => ({ value: k, label: categoryLabel(k) }))]} value={category} onChange={setCategory} /> : null}
      <CheckGroup title="Type" all="All types" options={typeList.map((t) => ({ value: t, label: typeStyle(t).label }))} value={types} onChange={setTypes} />
      <fieldset className="flex flex-col gap-0.5 border-t border-line pt-4"><legend className="float-left mb-2 w-full font-display text-[16px] font-semibold">Certificate</legend>
        <CheckRow on={certOnly} onClick={() => setCertOnly(!certOnly)}>Only events with a certificate</CheckRow>
      </fieldset>
      {collections.beginners.length || collection === 'beginners' ? (
        <fieldset className="flex flex-col gap-0.5 border-t border-line pt-4"><legend className="float-left mb-2 w-full font-display text-[16px] font-semibold">Level</legend>
          <CheckRow on={collection === 'beginners'} onClick={() => { setCollection(collection === 'beginners' ? 'all' : 'beginners'); setWhen('NOW'); setDay(''); }}>Good for beginners</CheckRow>
        </fieldset>
      ) : null}
    </div>
  );
  const filterButton = (
    <button type="button" onClick={() => (wide ? setPanel(!panel) : setSheet(true))} aria-expanded={wide ? panel : sheet}
      className="press relative hidden h-14 shrink-0 items-center gap-2 border-2 border-night bg-coral px-5 font-mono text-[14px] font-semibold text-night shadow-[5px_5px_0_var(--maroon)] hover:shadow-[3px_3px_0_var(--maroon)] lg:inline-flex">
      {showPanel ? <PanelRightClose size={17} /> : <SlidersHorizontal size={17} />}{showPanel ? 'Hide filters' : 'Filters'}
      {filtering && !showPanel ? <span className="absolute -top-1.5 -right-1.5 size-3.5 rounded-full border-2 border-night bg-red" aria-label="Filters on" /> : null}
    </button>
  );

  // The hero's numbers, as on the reference: one big ochre figure, then the rest.
  const upcoming = all.filter((e) => { const ph = phaseOf(e); return ph === 'LIVE' || ph === 'BEFORE'; });
  // Only figures above zero: a quiet week shows what has happened, never a row of zeros.
  const stats = [
    upcoming.length ? { value: upcoming.length, label: upcoming.length === 1 ? 'Upcoming event' : 'Upcoming events' } : { value: all.length, label: all.length === 1 ? 'Event so far' : 'Events so far' },
    { value: liveNow.length, label: 'Live right now' },
    (() => { const n = new Set(all.map((e) => e.community.id)).size; return { value: n, label: n === 1 ? 'Community' : 'Communities' }; })(),
    (() => { const n = new Set(all.map((e) => (e.community.school ?? '').trim()).filter(Boolean)).size; return { value: n, label: n === 1 ? 'Campus' : 'Campuses' }; })(),
    { value: upcoming.filter((e) => e.certificate !== 'NONE' && !e.external).length, label: 'With certificates' },
  ].filter((s) => s.value > 0);

  // On wider screens the view switch sits in the rail; on phones, above the list.
  const phoneSwitch = <span className="sm:hidden"><ViewSwitch value={view} onChange={setView} /></span>;

  return (
    <>
      <DemoBanner show={demo} />
      {events && !filtering ? <Ticker events={all} /> : null}

      <PageHero center eyebrow={<><span className="block md:inline">{school.trim() || 'All campuses'}</span><span className="block md:inline md:before:content-['_·_']">In person and online</span></>}
        title={<>Find your people. <em className="block sm:inline">Every event counts.</em></>} id="discover-h">
        <div className="flex flex-col items-center gap-6 sm:gap-9">
          {/* The counts only show once they're worth reading (ten or more events coming up), and never on
              phones, where they pushed the first event below the screen. */}
          {stats.length && upcoming.length >= 10 ? <div className="hidden w-full justify-center sm:flex"><HeroStats items={stats.map((s) => ({ value: s.value.toLocaleString(), label: s.label }))} /></div> : null}
          <div className="flex w-full max-w-[640px] gap-3">
            <label className="flex h-14 w-full items-center gap-3 border-2 border-night bg-cream px-4 text-night shadow-[5px_5px_0_#190A38] focus-within:shadow-[5px_5px_0_var(--coral)]">
              <Search size={19} />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search events, clubs, schools" aria-label="Search events" className="h-full w-full bg-transparent text-[16px] outline-none placeholder:text-[#5B4F78]" />
            </label>
            {filterButton}
          </div>
        </div>
      </PageHero>
      <Rail group="explore" aside={events ? <ViewSwitch value={view} onChange={setView} /> : null} />

      {events && !filtering && categories.length ? (
        <section className="border-b-2 border-night py-[clamp(24px,3.5vw,44px)]">
          <div className="shell-w"><CategoryTiles counts={categories} onPick={(k) => pick(setCategory, k)} /></div>
        </section>
      ) : null}

      {events && spotlightShown ? (
        <section className="border-b-2 border-night bg-mist py-[clamp(28px,4vw,56px)]">
          <div className="shell-w"><HappeningNow events={now} attended={attended} live={liveNow.length > 0} /></div>
        </section>
      ) : null}

      <div className={`shell-w grid gap-8 pt-[clamp(28px,3.5vw,48px)] pb-16 lg:gap-10 ${showPanel ? 'grid-cols-[minmax(0,1fr)_300px]' : ''}`}>
        <div className="mesh flex min-w-0 flex-col gap-9">
          {/* Quick chips (one tap each), the Filters button on phones, then the count and the sort. */}
          <div className="flex flex-col gap-3">
          <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:px-0">
            <button type="button" onClick={() => setSheet(true)} className="relative inline-flex h-9 shrink-0 items-center gap-2 border-2 border-night bg-coral px-3.5 font-mono text-[12.5px] font-semibold text-night lg:hidden">
              <SlidersHorizontal size={15} />Filters{filtering ? <span className="absolute -top-1.5 -right-1.5 size-3 rounded-full border-2 border-night bg-red" aria-label="Filters on" /> : null}
            </button>
            <Chip on={week} onClick={() => { setWeek(!week); setWhen('NOW'); setDay(''); }}>This week</Chip>
            <Chip on={certOnly} onClick={() => setCertOnly(!certOnly)}>Has certificate</Chip>
            {placeOptions.some((p) => p.value === 'ONLINE') ? <Chip on={place === 'ONLINE'} onClick={() => setPlace(place === 'ONLINE' ? '' : 'ONLINE')}>Online</Chip> : null}
            {school ? <Chip on={schoolPick === MY_SCHOOL} onClick={() => setSchoolPick(schoolPick === MY_SCHOOL ? '' : MY_SCHOOL)}>My school</Chip> : null}
            {collections.beginners.length ? <Chip on={collection === 'beginners'} onClick={() => { setCollection(collection === 'beginners' ? 'all' : 'beginners'); setWhen('NOW'); setDay(''); }}>For beginners</Chip> : null}
            {typeList.slice(0, 4).map((t) => <Chip key={t} on={types.includes(t)} onClick={() => setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t])}>{typeStyle(t).label}</Chip>)}
          </div>
          {events ? (
            <div className="flex items-center justify-between gap-3 border-b-2 border-[color-mix(in_srgb,currentColor_18%,transparent)] pb-3 text-[14px] text-muted">
              <span aria-live="polite"><b className="text-ink">{shownAll.length}</b> event{shownAll.length === 1 ? '' : 's'}</span>
              <label className="flex items-center gap-1.5">Sort
                <select value={sortBy} onChange={(e) => setSortBy(e.target.value as 'soon' | 'going')} aria-label="Sort events" className="border-2 border-line bg-surface px-2 py-1 font-semibold text-ink">
                  <option value="soon">Soonest</option><option value="going">Most going</option>
                </select>
              </label>
            </div>
          ) : null}
          </div>

          {error ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-2 border-night bg-coral px-4 py-3 text-[15px] font-semibold text-night">
              <span>{events ? 'We couldn’t refresh the list. You’re seeing the last one we loaded.' : friendlyError(error)}</span>
              <Btn size="sm" kind="secondary" onClick={load}>Try again</Btn>
            </div>
          ) : null}

          {events === null ? (
            // Placeholders the size of what replaces them, so nothing jumps.
            error ? null : <div aria-busy="true" aria-label="Loading events" className="flex flex-col gap-7"><ViewSkeleton view={view} /></div>
          ) : (
            <>
              <SaveCtx.Provider value={{ saved, toggle: toggleSave }}>
              <LayoutGroup>
              {day ? <h2 className="band-heading">On <em>{pickedDay}</em></h2> : null}
              {category || tag ? (
                <div className="flex flex-wrap items-center gap-2">
                  {category ? <button type="button" onClick={() => setCategory('')} className="inline-flex items-center gap-1.5 border-2 border-night bg-gold px-3 py-1.5 text-[14px] font-semibold">{categoryLabel(category)}<X size={14} aria-label="Remove category" /></button> : null}
                  {tag ? <button type="button" onClick={() => setTag('')} className="inline-flex items-center gap-1.5 border-2 border-night bg-gold px-3 py-1.5 text-[14px] font-semibold">#{tag}<X size={14} aria-label="Remove tag" /></button> : null}
                </div>
              ) : null}
              {popularShown ? <Grid list={popular} label="Popular" attended={attended} view={view} appear={appear} moving={moving} action={phoneSwitch} /> : null}
              {!filtering && tagList.length ? <PopularTags tags={tagList} onPick={(t) => pick(setTag, t)} /> : null}
              {atSchool.length ? <Grid list={atSchool} label="At your school" attended={attended} view={view} appear={appear} moving={moving} action={popularShown ? undefined : phoneSwitch} /> : null}
              {rest.length ? <Grid list={rest} label={activeCollection !== 'all' ? COLLECTION_LABELS[activeCollection] : atSchool.length ? 'Everywhere else' : filtering ? 'Results' : spotlightShown ? 'More events' : 'Coming up'} attended={attended} view={view} appear={appear} moving={moving} action={atSchool.length || popularShown ? undefined : phoneSwitch} /> : null}
              {recent.length ? (
                <>
                  <p className="border-2 border-dashed border-night px-4 py-3 text-[16px] text-muted">Nothing is coming up right now. Here&apos;s what happened recently.</p>
                  <Grid list={recent} label="Recently ended" attended={attended} view={view} appear={appear} moving={moving} action={atSchool.length || rest.length ? undefined : phoneSwitch} />
                </>
              ) : null}
              </LayoutGroup>
              </SaveCtx.Provider>
              {!shown.length && !recent.length ? (
                <m.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center gap-4 border-2 border-night bg-surface px-6 py-16 text-center shadow-lift">
                  <m.span animate={{ rotate: [-10, -4, -10], y: [0, -4, 0] }} transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}><Stamp state="empty" size={110} tilt={0} /></m.span>
                  <p className="max-w-xs text-[16px] text-muted">{day ? `Nothing on ${pickedDay}.` : activeCollection !== 'all' ? 'No beginner events match your filters right now.' : filtering ? 'No events match those filters.' : 'No events yet. Check back soon.'}</p>
                  {filtering ? <Btn kind="secondary" size="sm" onClick={reset}>Clear filters</Btn> : !events.length ? <Btn kind="secondary" size="sm" href="/communities/request">Run a club? Post the first event</Btn> : null}
                </m.div>
              ) : null}
            </>
          )}
        </div>

        {/* 1440px and wider: the filter panel on the right, which can be folded away. */}
        {showPanel ? (
          <m.aside initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={spring.soft}>
            <div className="sticky top-[calc(var(--nav-h)+24px)] flex flex-col gap-3">
              <div className="box p-5"><p className="eyebrow mb-4">Filter events</p>{filters}</div>
              {filtering ? <button type="button" onClick={reset} className="self-start font-mono text-[13px] font-semibold underline underline-offset-4 hover:decoration-2">Clear all filters</button> : null}
            </div>
          </m.aside>
        ) : null}

        {/* Narrower screens: the filters open as a drawer (bottom sheet on phones). */}
        <Sheet open={sheet && !showPanel} onClose={() => setSheet(false)} title="Filters" width={380}>
          <div className="px-5 pb-4">{filters}</div>
          <div className="glass sticky bottom-0 flex gap-2 border-t-2 border-night px-5 py-3">
            {filtering ? <Btn kind="secondary" onClick={reset}>Clear</Btn> : null}
            <Btn wide onClick={() => setSheet(false)}>Show {shown.length} event{shown.length === 1 ? '' : 's'}</Btn>
          </div>
        </Sheet>
      </div>
    </>
  );
}
