'use client';
import { useMemo, useState } from 'react';
import { ClipboardList, Printer, Search } from 'lucide-react';
import { Btn } from '@/components/ui/bits';
import { fmtWhen } from '@/lib/format';

export type DeskEntry = { id: string; name: string; in: boolean; out: boolean };

/**
 * The registration desk's list: everyone registered, A to Z, with where they stand at the door.
 * It uses the attendee list already saved on the device for the scanner, so it works offline,
 * and it shows names only: no pass codes, emails or phone numbers.
 */
export function DeskGuestList({ title, startDate, timezone, entries, startOpen = false }: { title: string; startDate: string | null; timezone: string; entries: DeskEntry[]; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [q, setQ] = useState('');
  const sorted = useMemo(() => [...entries].sort((a, b) => a.name.localeCompare(b.name)), [entries]);
  const shown = q.trim() ? sorted.filter((e) => e.name.toLowerCase().includes(q.trim().toLowerCase())) : sorted;
  const status = (e: DeskEntry) => (e.out ? 'Checked out' : e.in ? 'Checked in' : '');

  if (!open) return (
    <Btn kind="secondary" className="self-start" onClick={() => setOpen(true)}><ClipboardList size={17} />Guest list ({entries.length})</Btn>
  );
  return (
    <section id="guests" aria-labelledby="desk-guests-h" className="flex flex-col gap-3 border-2 border-night bg-surface p-4">
      {/* Only the list prints: the site's bars, the scanner and the search box stay off the paper. */}
      <style>{'@media print { body * { visibility: hidden !important; } #desk-print, #desk-print * { visibility: visible !important; } #desk-print { position: absolute; inset: 0 auto auto 0; width: 100%; padding: 24px; } .no-print { display: none !important; } }'}</style>
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <h2 id="desk-guests-h" className="font-display text-[20px]">Guest list</h2>
        <div className="flex gap-2">
          <Btn kind="secondary" onClick={() => window.print()}><Printer size={16} />Print or save as PDF</Btn>
          <Btn kind="ghost" onClick={() => setOpen(false)}>Hide</Btn>
        </div>
      </div>
      <label className="no-print flex items-center gap-2 border-2 border-line bg-paper px-3 py-2">
        <Search size={16} className="text-muted" aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a guest" aria-label="Find a guest" className="w-full bg-transparent text-[15px] outline-none" />
      </label>
      <div id="desk-print" className="flex flex-col gap-3">
        <div className="hidden print:block">
          <p className="text-[13px]">Guest list · {entries.length} registered</p>
          <h1 className="text-[22px] font-bold">{title}</h1>
          <p className="text-[13px]">{fmtWhen(startDate, timezone)}</p>
        </div>
        {shown.length ? (
          <table className="w-full border-collapse text-left text-[14.5px]">
            <thead><tr className="border-b-2 border-night"><th className="w-10 py-2 pr-2">#</th><th className="py-2 pr-2">Name</th><th className="py-2 pr-2">At the door</th><th className="w-14 py-2 text-center">Tick</th></tr></thead>
            <tbody>
              {shown.map((e, i) => (
                <tr key={e.id} className="border-b border-line">
                  <td className="py-2 pr-2 tabular-nums text-muted">{i + 1}</td>
                  <td className="py-2 pr-2 font-semibold">{e.name}</td>
                  <td className="py-2 pr-2 text-[13.5px] text-muted">{status(e)}</td>
                  <td className="py-2 text-center"><span aria-hidden="true" className="inline-block size-4 border-2 border-night" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="py-4 text-center text-muted">{entries.length ? 'No guest by that name. Check the spelling, or ask them to show their pass.' : 'No one has registered yet.'}</p>}
        <p className="text-[12.5px] text-muted">Keep this list at the desk, and throw printed copies away after the event.</p>
      </div>
    </section>
  );
}
