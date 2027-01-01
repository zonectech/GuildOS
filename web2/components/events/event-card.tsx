'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import * as m from 'motion/react-m';
import { Award, MapPin } from 'lucide-react';
import type { Event, EventPhase } from '@/lib/api/types';
import { emptyGuestList, fetchGuestList, type LoadedGuestList } from '@/lib/api/guests';

import { dateTile, phaseOf, placeLabel, shortWhen, typeStyle } from '@/lib/events';
import { countWord } from '@/lib/attendance';
import { rise, spring } from '@/lib/motion';
import { useSession } from '@/lib/session';
import { rememberList } from '@/lib/back';
import { AvatarStack } from '@/components/ui/avatar-stack';
import { DateTile } from '@/components/ui/bits';
import { Stamp } from '@/components/brand/stamp';
import { EventCover } from './cover';

/** The LIVE tag, the same on every card and page: ink, with a pulsing red dot. */
export function LiveBadge({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 border-2 border-night bg-night px-2 py-[3px] font-mono text-[10.5px] font-semibold tracking-[.08em] text-cream uppercase ${className}`}>
      <span className="live-ring size-2 rounded-full bg-red shadow-[0_0_0_3px_rgb(229_57_39/.3)]" />Live
    </span>
  );
}

/**
 * Who is going, worded the same on every card: up to four faces (initials from names), then "+N going"
 * only for people not pictured. Nobody yet: "Be the first to go". Signed out: the count, no faces.
 */
export function GoingLine({ event, phase }: { event: Event; phase: EventPhase }) {
  const { user } = useSession();
  const cacheKey = user ? `${event.id}:${user.id}` : '';
  const ref = useRef<HTMLSpanElement>(null);
  const [loaded, setLoaded] = useState<{ key: string; faces: LoadedGuestList } | null>(null);
  const faces = loaded?.key === cacheKey ? loaded.faces : null;
  // Faces load only once the card is on screen (and only for signed-in students); counts are always real.
  useEffect(() => {
    const el = ref.current;
    if (!el || !user || faces || event.id === 'preview' || phase === 'CANCELLED' || event.external) return;
    let active = true;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      fetchGuestList(event, user).then((l) => { if (active) setLoaded({ key: cacheKey, faces: l }); }).catch(() => undefined);
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => { active = false; io.disconnect(); };
  }, [user, cacheKey, faces, event, phase]);
  if (phase === 'CANCELLED') return <span className="text-[14px] font-semibold text-muted">Called off</span>;
  // External listings: no head count from us, just where registration happens.
  if (event.external) return <span className="truncate text-[14px] font-semibold text-muted">{event.externalRegistration ? `Registration on ${event.externalRegistration.label}` : 'Registration on another site'}</span>;
  const guests = faces ?? emptyGuestList(event);
  const verb = countWord(event);
  // Nobody yet on an upcoming event: say nothing rather than filler.
  if (!guests.count) return verb === 'attended' || verb === 'registered' ? <span ref={ref} className="text-[14px] font-semibold text-muted">{verb === 'attended' ? 'No attendance recorded' : 'Attendance not final yet'}</span> : null;
  const pictured = user ? guests.entries.slice(0, Math.min(4, guests.count)).map((g) => ({ id: g.id, name: g.name, avatar: g.avatar })) : [];
  const others = guests.count - pictured.length;
  const names = pictured.slice(0, 2).map((p) => p.name);
  const label = `${guests.count} ${verb}${names.length ? `, including ${names.join(' and ')}` : ''}`;
  return (
    <span ref={ref} className="flex min-w-0 items-center gap-2 text-[14px] font-semibold text-muted" aria-label={label}>
      {pictured.length ? <AvatarStack people={pictured} total={0} max={4} size={26} cascade={false} label={label} /> : null}
      <span className="truncate tabular-nums">{others > 0 && pictured.length ? `+${others} ${verb}` : `${guests.count} ${verb}`}</span>
    </span>
  );
}

/** The seal, only on events the signed-in student attended (attendance finalized). */
export function AttendedSeal({ event, size = 64 }: { event: Event; size?: number }) {
  return (
    <m.span initial={{ scale: 1.6, rotate: -30, opacity: 0 }} animate={{ scale: 1, rotate: -12, opacity: 1 }} transition={spring.bouncy}
      className="absolute right-3 bottom-3 rounded-full bg-paper/85 p-0.5 shadow-card backdrop-blur" title="You attended">
      <Stamp label={event.title.replace(/^\[(DEMO|TEST)\]\s*/i, '')} date={dateTile(event.startDate, event.timezone)} size={size} tilt={0} title={`You attended ${event.title}`} />
    </m.span>
  );
}

/** The event card: a paper box ruled in ink, with the reference's hard maroon shadow. */
export function EventCard({ event, priority, attended }: { event: Event; priority?: boolean; attended?: boolean }) {
  const phase = phaseOf(event);
  const live = phase === 'LIVE';
  const st = typeStyle(event.type);
  const past = phase === 'AFTER' || phase === 'CANCELLED';

  return (
    <m.article variants={rise} className={`relative ${live ? 'live-card' : ''}`}>
      <div className="group relative flex h-full flex-col overflow-hidden border-2 border-night bg-surface shadow-lift transition-[transform,box-shadow] duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[9px_9px_0_var(--maroon)] dark:hover:shadow-[9px_9px_0_#190A38] motion-reduce:transition-none">
        <Link href={`/events/${event.slug}`} onClick={rememberList} className="absolute inset-0 z-10" aria-label={`${event.title}, ${shortWhen(event)}`} />
        <div className="relative aspect-[16/10] overflow-hidden border-b-2 border-night bg-tint">
          <div className="absolute inset-0 transition-transform duration-700 ease-out-soft group-hover:scale-[1.04]">
            <EventCover src={event.cover} title={event.title} type={event.type} sizes="(min-width: 1280px) 30vw, (min-width: 768px) 45vw, 92vw" priority={priority} className={past ? 'opacity-90 saturate-[.55]' : ''} />
          </div>
          <div className="absolute inset-x-0 top-0 flex items-start justify-between p-3">
            <DateTile value={event.startDate} tz={event.timezone} size="sm" />
            {live ? <LiveBadge />
              : phase === 'CANCELLED' ? <span className="border-2 border-night bg-night px-2 py-[3px] font-mono text-[11.5px] font-semibold tracking-[.08em] text-cream uppercase">Cancelled</span>
              : phase === 'AFTER' ? <span className="border-2 border-night bg-cream px-2 py-[3px] font-mono text-[11.5px] font-semibold tracking-[.08em] text-night uppercase">Past event</span> : null}
          </div>
          {attended ? <AttendedSeal event={event} /> : null}
        </div>
        <div className="flex flex-1 flex-col gap-2.5 p-5">
          <span className="font-mono text-[12px] font-semibold tracking-[.08em] text-red uppercase dark:text-gold">{st.label}</span>
          <h3 className="line-clamp-2 text-[20px] leading-[1.02] font-extrabold tracking-[-.02em]">{event.title}</h3>
          <p className="font-mono text-[13px] font-semibold text-ink">{shortWhen(event)}</p>
          <p className="flex items-center gap-1.5 truncate text-[15px] text-muted"><MapPin size={14} className="shrink-0" />{placeLabel(event)}</p>
          <div className="mt-auto flex items-center justify-between gap-2 border-t-2 border-dashed border-[color-mix(in_srgb,var(--ink)_22%,transparent)] pt-3">
            <GoingLine event={event} phase={phase} />
            {event.certificate !== 'NONE' && phase !== 'CANCELLED' ? <span title="Certificate for attendees, issued after the organizer finalizes attendance" className="inline-flex shrink-0 items-center gap-1 border-2 border-night bg-gold px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-night uppercase"><Award size={12} />Cert</span> : null}
          </div>
          <span className="truncate text-[14px] text-muted">by <b className="font-semibold text-ink">{event.community.name}</b></span>
        </div>
      </div>
    </m.article>
  );
}
