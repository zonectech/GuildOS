'use client';
import { useId, useState } from 'react';
import { ChevronDown, MapPin, Navigation, Signpost } from 'lucide-react';
import type { Event } from '@/lib/api/types';

/**
 * The venue box: the organizer's written directions (for places a map can't find), then the map on demand.
 * The directions show without opening the map, since that is what people need when the map is wrong.
 */
export function VenueMap({ event, compact = false }: { event: Event; compact?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  if (event.mode === 'VIRTUAL' || !event.venue.trim()) return null;
  const venue = event.venue.trim();
  const directions = (event.directions ?? '').trim();
  const location = event.state.trim() && !venue.toLowerCase().includes(event.state.trim().toLowerCase()) ? `${venue}, ${event.state.trim()}` : venue;
  const query = encodeURIComponent(location);
  return <div className="overflow-hidden rounded-2xl border-2 border-line bg-surface">
    {directions ? <div className="flex gap-3 border-b border-line px-4 py-3">
      <Signpost size={17} className="mt-0.5 shrink-0 text-green-text" aria-hidden />
      <div className="min-w-0">
        <p className="text-[13px] font-bold">How to find it</p>
        <p className="mt-0.5 whitespace-pre-line break-words text-[14px] leading-relaxed text-muted">{directions}</p>
      </div>
    </div> : null}
    <button type="button" onClick={() => { setOpen((value) => !value); setLoaded(false); }} aria-expanded={open} aria-controls={id} className="flex w-full items-center gap-2 px-4 py-3 text-left text-[14px] font-semibold text-green-text hover:bg-mist">
      <MapPin size={17} /><span className="flex-1">{open ? 'Hide map' : 'View map'}</span><ChevronDown size={16} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
    {open ? <div id={id} className="border-t border-line">
      <div className={`relative bg-mist ${compact ? 'h-[230px]' : 'h-[280px] sm:h-[320px]'}`}>
        {!loaded ? <div role="status" className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-mist text-[13px] text-muted">Loading venue map…</div> : null}
        <iframe title={`Map of ${location}`} src={`https://maps.google.com/maps?q=${query}&output=embed`} className="h-full w-full border-0" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen onLoad={() => setLoaded(true)} />
      </div>
      <div className="flex flex-col gap-2 px-4 py-3">
        <p className="break-words text-[12px] text-muted">
          Map search for “{location}”.{directions ? ' If the pin looks wrong, follow the organizer’s directions above.' : ' Some campus spots aren’t on the map: ask the organizer if the pin looks wrong.'}
        </p>
        <a href={`https://www.google.com/maps/dir/?api=1&destination=${query}`} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-1.5 text-[13px] font-bold text-green-text hover:underline"><Navigation size={14} />Get directions</a>
      </div>
    </div> : null}
  </div>;
}
