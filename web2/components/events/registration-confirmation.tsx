'use client';
import { CalendarPlus } from 'lucide-react';
import { VenueMap } from '@/components/events/venue-map';
import type { Event } from '@/lib/api/types';
import { downloadEventCalendar } from '@/lib/event-calendar';
import { fmtDate, fmtTime, fmtWhen } from '@/lib/format';
import { Btn } from '@/components/ui/bits';
import { useToast } from '@/components/ui/toast';

export function RegistrationConfirmation({ event, online = false }: { event: Event; online?: boolean }) {
  const toast = useToast();
  return <div className="flex flex-col gap-3 rounded-2xl border-2 border-line bg-tint p-4 text-[15px]">
    <div><b className="text-[16px] text-green-text">Your place is confirmed</b><p className="mt-1 text-muted">{online ? 'You’ll join from this page: the button below opens 15 minutes before it starts.' : 'Your QR pass is below.'} Here’s what you need for the event.</p></div>
    <dl className="flex flex-col gap-3"><div><dt className="text-[12px] text-muted">When</dt><dd className="font-semibold">{event.startDate ? fmtWhen(event.startDate, event.timezone) : 'To be announced'}{event.endDate ? <> – {event.startDate && fmtDate(event.startDate, event.timezone) === fmtDate(event.endDate, event.timezone) ? fmtTime(event.endDate, event.timezone) : fmtWhen(event.endDate, event.timezone)}</> : null}</dd></div>
      <div><dt className="text-[12px] text-muted">Where</dt><dd className="break-words font-semibold">{online ? 'Online: join from this page' : event.venue || 'The organizer will share the venue'}{event.mode === 'HYBRID' && !online ? ' · in person' : ''}</dd></div>
      {event.whatToBring ? <div><dt className="text-[12px] text-muted">What to bring</dt><dd className="whitespace-pre-wrap break-words font-semibold">{event.whatToBring}</dd></div> : <p className="text-[12px] text-muted">Check the event description for any preparation instructions.</p>}
    </dl>
    <div className="flex flex-wrap gap-2"><Btn size="sm" kind="secondary" disabled={!event.startDate || !event.endDate} onClick={() => { try { downloadEventCalendar(event); } catch (e) { toast(e instanceof Error ? e.message : 'Unable to create calendar entry'); } }}><CalendarPlus size={15} />Add to calendar</Btn>
    </div>
    <VenueMap event={event} compact />
  </div>;
}
