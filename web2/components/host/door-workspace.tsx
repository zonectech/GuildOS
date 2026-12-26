'use client';
import { useCallback, useEffect, useState } from 'react';
import { PageHero } from '@/components/layout/page';
import { ArrowLeft, DoorOpen, ShieldCheck } from 'lucide-react';
import { readDoor, refreshRoster } from '@/lib/door';
import { fmtWhen } from '@/lib/format';
import { Scanner } from '@/components/host/scanner';
import { DeskGuestList, type DeskEntry } from '@/components/host/desk-guest-list';
import { Btn, Chip } from '@/components/ui/bits';

/** What the door needs about the event: from the event itself, or from the list saved on the device. */
export type DoorEvent = { id: string; slug: string; status: string; draft: { title: string; startDate: string | null; timezone: string } };

/**
 * What an Event Helper sees: the door and nothing else. Check people in and out (camera or typed
 * code), the count at the door, and the desk's guest list (names only, to tick or print). No editing,
 * no finalizing, no messages. The attendee list is saved on the device, so the door keeps working
 * if the connection drops.
 */
export function DoorWorkspace({ ev, offline = false }: { ev: DoorEvent; offline?: boolean }) {
  const [mode, setMode] = useState<'in' | 'out'>('in');
  const [counts, setCounts] = useState<{ total: number; inside: number; out: number; open: boolean; finalized: boolean } | null>(null);
  const [guests, setGuests] = useState<DeskEntry[]>([]);
  const [deskFirst, setDeskFirst] = useState(false);
  useEffect(() => { setDeskFirst(window.location.hash === '#guests'); }, []);
  const read = useCallback(() => {
    const r = readDoor(ev.id).roster;
    if (r) {
      setCounts({ total: r.entries.length, inside: r.entries.filter((e) => e.in).length, out: r.entries.filter((e) => e.out).length, open: r.event.doorsOpen, finalized: r.event.finalized });
      setGuests(r.entries.map((e) => ({ id: e.id, name: e.name, in: e.in, out: e.out })));
    }
  }, [ev.id]);
  useEffect(() => { read(); void refreshRoster(ev.id).then(read); }, [ev.id, read]);
  const open = counts ? counts.open : ['CHECK_IN', 'CHECK_OUT'].includes(ev.status);

  return (
    <>
    <PageHero compact width="narrow" id="door-h" eyebrow={<span className="flex flex-wrap items-center gap-3"><a href={`/events/${ev.slug}`} className="inline-flex items-center gap-1.5 hover:underline"><ArrowLeft size={15} />Event page</a><span className="inline-flex items-center gap-1.5 text-[#F5A060]"><ShieldCheck size={14} />Door team · scanning only</span></span>}
      title={ev.draft.title} lead={fmtWhen(ev.draft.startDate, ev.draft.timezone)} />
    <div className="mx-auto w-[min(calc(100%-30px),760px)] md:w-[min(calc(100%-40px),760px)] flex flex-col gap-5 pt-8 pb-20">
      {offline ? <p role="status" className="rounded-none bg-mist px-4 py-3 text-[14px]"><b>You&apos;re offline.</b> The door opened from the attendee list saved on this device. Scans are kept here and sent when you&apos;re back online.</p> : null}

      {counts ? (
        <div className="grid grid-cols-3 gap-2 text-center">
          {([['Registered', counts.total], ['Checked in', counts.inside], ['Checked out', counts.out]] as const).map(([k, v]) => (
            <div key={k} className="rounded-none bg-mist p-3"><b className="block font-display text-[24px] tabular-nums">{v}</b><small className="text-muted">{k}</small></div>
          ))}
        </div>
      ) : null}

      {counts && !counts.finalized ? <DeskGuestList key={deskFirst ? 'desk' : 'door'} title={ev.draft.title} startDate={ev.draft.startDate} timezone={ev.draft.timezone} entries={guests} startOpen={deskFirst} /> : null}

      {counts?.finalized ? (
        <p className="rounded-none bg-mist px-4 py-3 text-[14.5px]">Attendance for this event is finalized. The door is closed.</p>
      ) : !open ? (
        <div className="flex flex-col gap-3 rounded-none border-2 border-line p-4">
          <p className="flex items-start gap-2 text-[14.5px]"><DoorOpen size={18} className="mt-0.5 shrink-0 text-muted" />Check-in isn&apos;t open yet. It opens by itself 30 minutes before the start, or sooner if an organizer opens it.</p>
          <p className="text-[13.5px] text-muted">{counts ? `The attendee list is saved on this device (${counts.total} ${counts.total === 1 ? 'person' : 'people'}), so the door works even if the connection drops.` : 'Open this page once before the event while you have a connection, so the attendee list is saved on this device.'}</p>
          <Btn kind="secondary" className="self-start" onClick={() => void refreshRoster(ev.id).then(read)}>Check again</Btn>
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            <Chip on={mode === 'in'} onClick={() => setMode('in')}>Check in</Chip>
            <Chip on={mode === 'out'} onClick={() => setMode('out')}>Check out</Chip>
          </div>
          <Scanner eventId={ev.id} mode={mode} onScanned={read} />
        </>
      )}
    </div>
    </>
  );
}
