'use client';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Printer, Search } from 'lucide-react';
import { publicTeamList, type TeamList } from '@/lib/api/host';
import { fmtTime, fmtWhen } from '@/lib/format';
import { Btn } from '@/components/ui/bits';
import { ErrorState } from '@/components/ui/error-state';

/** Who is doing what at the event: search your name, see your duty, or save the table as a PDF. */
export function TeamListView({ slug }: { slug: string }) {
  const key = useSearchParams().get('k') ?? '';
  const [data, setData] = useState<TeamList | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!key) { setError(new Error('This team link is missing its key. Ask the organizer for the full link.')); return; }
    publicTeamList(slug, key).then(setData).catch(setError);
  }, [slug, key]);

  const tz = data?.event.timezone ?? 'Africa/Lagos';
  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const rows = (data?.team ?? []).filter((r) => !term || r.name.toLowerCase().includes(term));
    const by = new Map<string, typeof rows>();
    for (const r of rows) { const d = r.duty || 'No duty yet'; by.set(d, [...(by.get(d) ?? []), r]); }
    return [...by.entries()].sort(([a], [b]) => (a === 'No duty yet' ? 1 : b === 'No duty yet' ? -1 : a.localeCompare(b)));
  }, [data, q]);

  if (error) return <div className="shell-w py-10"><ErrorState error={error} title="This team list didn't open." /></div>;
  if (!data) return <div className="shell-w flex flex-col gap-3 py-10">{[0, 1, 2].map((i) => <div key={i} className="shimmer h-14 rounded-none" />)}</div>;

  return (
    <div className="shell-w max-w-[860px] py-8">
      {/* Only the table prints: the site's bars and the search box stay off the PDF. */}
      <style>{'@media print { body * { visibility: hidden !important; } #team-print, #team-print * { visibility: visible !important; } #team-print { position: absolute; inset: 0 auto auto 0; width: 100%; padding: 24px; } .no-print { display: none !important; } }'}</style>
      <div id="team-print" className="flex flex-col gap-5">
        <header className="flex flex-col gap-1 border-b-2 border-night pb-4">
          <p className="font-mono text-[13px] font-semibold tracking-[.08em] text-muted uppercase">Event team{data.event.communityName ? ` · ${data.event.communityName}` : ''}</p>
          <h1 className="font-display text-[clamp(1.15rem,2.89vw,1.58rem)] leading-tight font-extrabold">{data.event.title}</h1>
          <p className="text-[16px] text-muted">{[fmtWhen(data.event.startDate, tz), data.event.venue].filter(Boolean).join(' · ')}</p>
        </header>

        <div className="no-print flex flex-wrap items-center gap-3">
          <label className="flex h-11 min-w-0 flex-1 items-center gap-2 border-2 border-line bg-surface px-3 focus-within:border-night">
            <Search size={17} className="text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find your name" aria-label="Find your name" className="min-w-0 flex-1 bg-transparent text-[16px] outline-none" />
          </label>
          <Btn kind="secondary" onClick={() => window.print()}><Printer size={16} />Save as PDF</Btn>
        </div>

        {groups.length ? groups.map(([duty, rows]) => (
          <section key={duty} className="break-inside-avoid">
            <h2 className="mb-2 flex items-baseline justify-between gap-3 text-[16px] font-extrabold">{duty}<span className="font-mono text-[13px] font-semibold text-muted">{rows.length}</span></h2>
            <table className="w-full border-2 border-night text-left text-[15px]">
              <thead className="bg-mist text-[12.5px] uppercase tracking-[.04em] text-muted">
                <tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Arrive by</th><th className="px-3 py-2">Note from the organizer</th></tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.name}-${i}`} className="border-t border-line align-top">
                    <td className="px-3 py-2 font-semibold">{r.name}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{r.reportAt ? fmtTime(r.reportAt, tz) : '—'}</td>
                    <td className="px-3 py-2 break-words text-muted">{r.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )) : <p className="text-[16px] text-muted">{q ? 'No one by that name on the team. Check the spelling, or ask the organizer.' : 'Nobody is on the team yet.'}</p>}

        <p className="text-[12.5px] text-muted">Names are shortened. Shared by the organizers on Kintriva.</p>
      </div>
    </div>
  );
}
