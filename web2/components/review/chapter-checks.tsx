'use client';
import { useCallback, useEffect, useState } from 'react';
import { decideChapter, pendingChapters, type PendingChapter } from '@/lib/api/chapter';
import { Crest } from '@/components/brand/crest';
import { Btn } from '@/components/ui/bits';
import { useToast } from '@/components/ui/toast';

/** Admin only: chapters waiting for a check, one card each, as in the approved prototype. */
export function ChapterChecks() {
  const toast = useToast();
  const [list, setList] = useState<PendingChapter[] | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => pendingChapters().then(setList).catch(() => setList([])), []);
  useEffect(() => { void load(); }, [load]);
  if (!list?.length) return null;

  async function decide(id: string, decision: 'VERIFY' | 'MORE' | 'DECLINE', text = '') {
    setBusy(id + decision);
    try {
      await decideChapter(id, decision, text);
      toast(decision === 'VERIFY' ? 'Chapter verified' : decision === 'MORE' ? 'Question sent' : 'Declined');
      setAsking(null); setNote(''); await load();
    } catch (e) { toast(e instanceof Error ? e.message : 'Unable to save the decision'); }
    finally { setBusy(''); }
  }

  return (
    <section aria-labelledby="chapters-h" className="flex flex-col gap-4">
      <div><h2 id="chapters-h" className="text-[18px] font-extrabold">Chapter checks</h2><p className="mt-1 text-[14px] text-muted">Admin only. One card per chapter waiting.</p></div>
      <details className="rounded-2xl border-2 border-line bg-mist px-4 py-3 text-[14px]">
        <summary className="cursor-pointer font-semibold text-ink">Before you verify a chapter</summary>
        <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-muted">
          <li>The lead’s <b className="text-ink">school email must be from the chapter’s school</b>. Where the school’s email domain isn’t known yet, check the address yourself.</li>
          <li>Both emails are required: the <b className="text-ink">school email</b> shows they study at this school, and the <b className="text-ink">confirmed program email</b> shows the organization made them a lead. Verify stays off until both are done.</li>
          <li>Check the program email’s <b className="text-ink">domain belongs to the organization</b>, not a free mailbox that anyone could make.</li>
          <li>If they added an acceptance email, it should name <b className="text-ink">this community and this lead</b>, not just the organization.</li>
          <li>Check the <b className="text-ink">logo is the real organization’s</b>, not a look-alike — it shows as a sponsor on their events once verified.</li>
          <li>When anything is unclear, <b className="text-ink">Ask for more</b> rather than verify. Declining keeps the community running as a club.</li>
        </ul>
      </details>
      {list.map((c) => (
        <article key={c.id} className="flex flex-col gap-3 border-t-2 border-line pt-4">
          <div className="flex items-center gap-3">
            <Crest name={c.name} logo={c.logo} size={44} tilt={0} />
            <span className="min-w-0"><b className="block truncate text-[16px]">{c.name}</b><small className="block text-[13px] text-muted">Lead: {c.lead || 'Unknown'} · asks to show as a campus chapter of {c.organization}</small></span>
          </div>
          {c.schoolEmailOk && c.proof.emailVerified ? <p className="text-[14px] font-semibold text-green-text">School email and program email both verified ✓</p> : null}
          <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-2 border-t border-line pt-3 text-[15px]">
            <dt className="text-muted">School email</dt><dd>{c.schoolEmail ? (c.schoolEmailOk ? `${c.schoolEmail} ✓` : `${c.schoolEmail} · not from ${c.school}`) : 'Not verified'}</dd>
            <dt className="text-muted">Program email</dt><dd>{c.proof.programEmail ? `${c.proof.programEmail}${c.proof.emailVerified ? ' · code confirmed ✓' : ' · code not confirmed'}` : '—'}</dd>
            <dt className="text-muted">Acceptance email</dt><dd>{c.proof.file ? <a href={c.proof.file} target="_blank" rel="noopener noreferrer" className="font-semibold text-green-text hover:underline">Open the file</a> : '—'}</dd>
            <dt className="text-muted">Profile link</dt><dd className="truncate">{c.proof.profileUrl ? <a href={c.proof.profileUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-green-text hover:underline">{c.proof.profileUrl.replace(/^https:\/\//, '')}</a> : '—'}</dd>
          </dl>
          {asking === c.id ? (
            <div className="flex flex-col gap-2">
              <textarea className="min-h-[80px] w-full rounded-2xl border-2 border-line bg-surface px-4 py-3 text-[15px] outline-none focus:border-green-text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What do you need from the lead?" aria-label="What you need from the lead" />
              <span className="flex gap-2"><Btn size="sm" disabled={note.trim().length < 5 || busy === c.id + 'MORE'} onClick={() => void decide(c.id, 'MORE', note)}>Send question</Btn><Btn size="sm" kind="secondary" onClick={() => { setAsking(null); setNote(''); }}>Cancel</Btn></span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              {c.twin ? <p className="w-full text-[14px] font-semibold text-coral-text">{c.twin} is already the verified {c.organization} chapter at {c.school}. Only one per school can be verified.</p> : null}
              <Btn size="sm" disabled={busy === c.id + 'VERIFY' || Boolean(c.twin) || !c.schoolEmailOk || !c.proof.emailVerified} onClick={() => void decide(c.id, 'VERIFY')}>Verify chapter</Btn>
              {!c.twin && (!c.schoolEmailOk || !c.proof.emailVerified) ? <span className="text-[13px] text-muted">Verify opens once both emails are done.</span> : null}
              <Btn size="sm" kind="secondary" onClick={() => setAsking(c.id)}>Ask for more</Btn>
              <button type="button" disabled={busy === c.id + 'DECLINE'} onClick={() => void decide(c.id, 'DECLINE')} className="px-1 text-[14px] font-bold text-muted hover:text-ink">Decline</button>
            </div>
          )}
          <p className="text-[13px] text-muted">Declining keeps the community running as a club of its own. The lead gets a notification either way.</p>
        </article>
      ))}
    </section>
  );
}
