'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, X } from 'lucide-react';
import { api } from '@/lib/api/client';
import type { AskResult } from '@/components/help/help-center';

type Turn = { q: string; res?: AskResult; error?: string; solved?: boolean };

/** Ready-made questions for the kind of page they're on, so they can tap instead of type. */
function suggestionsFor(path: string): string[] {
  if (/^\/events\/new$/.test(path) || /^\/events\/[^/]+\/edit$/.test(path)) return ['What do I fill in on this step?', 'On Kintriva or External link: which do I pick?', 'How do certificates work?'];
  if (/^\/events\/[^/]+\/manage$/.test(path)) return ['How do I add helpers for the door?', 'How do I finalize attendance?', 'How do I download the event report?'];
  if (/^\/(events\/(?!going|saved|hosting)[^/]+|e\/[^/]+)$/.test(path)) return ['Did my registration go through?', 'Where is my pass?', 'When does registration close?', 'Will I get a certificate?'];
  if (/^\/events\/going$/.test(path)) return ['Where is my pass?', 'How does check-in work?', 'Can I cancel my place?'];
  if (/^\/events\/hosting$/.test(path)) return ['How do I create an event?', 'How do I add helpers for the door?', 'How do I download the event report?'];
  if (/^\/communities\/request/.test(path)) return ['How do I start a community?', 'What counts as evidence?', 'What happens after I submit?'];
  if (/^\/communities\/[^/]+\/manage$/.test(path)) return ['How do I approve join requests?', 'How do I create an event?', 'How do I change our logo?'];
  if (/^\/communities\/[^/]+$/.test(path)) return ['Am I a member?', 'How do I join?', 'How do I leave a community?'];
  if (/^\/me(\/edit)?$/.test(path) || /^\/u\//.test(path)) return ['Who can see my profile?', 'How do I fix my name on certificates?', 'Can I add links to my profile?'];
  if (/^\/(me\/)?certificates/.test(path)) return ['When do I get my certificate?', 'How can someone check my certificate?', 'I attended but got no certificate'];
  if (/^\/(login|signup|forgot-password|reset-password|verify-email)$/.test(path)) return ['I can’t log in', 'I didn’t get the verification email', 'I signed up with Google. Can I use a password?'];
  return ['What is Kintriva?', 'How do I register for an event?', 'How do I start a community?'];
}

/** The page's own name, from the tab title, for the "On this page" line. */
function pageName(hint: string) {
  if (typeof document === 'undefined') return '';
  const title = document.title.replace(/^\(\d+\)\s*/, '').replace(/\s*·\s*Kintriva$/, '').trim();
  const step = hint.match(/^step (\d+)/)?.[1];
  return [title || 'Kintriva', step ? `step ${step}` : ''].filter(Boolean).join(' · ');
}

/**
 * Ask Kintriva as a short chat: it says which page it answers for, offers questions for that page,
 * and keeps the questions and answers on screen so a follow-up makes sense.
 */
export function AskChat({ path, hint, onShow, onTeam, onClose }: {
  path: string; hint: () => string; onShow: (key: string) => void; onTeam: (question: string) => void; onClose: () => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [where, setWhere] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setWhere(pageName(hint())); input.current?.focus(); }, [hint]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [turns, busy]);

  async function ask(text: string) {
    const question = text.trim(); if (question.length < 3 || busy) return;
    const last = [...turns].reverse().find((t) => t.res);
    setQ(''); setBusy(true);
    setTurns((t) => [...t, { q: question }]);
    try {
      const res = await api<AskResult>('/api/feedback/ask', { method: 'POST', body: JSON.stringify({
        question, page: { path, hint: hint() },
        ...(last?.res ? { previous: { q: last.q.slice(0, 400), a: last.res.answer.slice(0, 900) } } : {}),
      }) });
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, res } : x)));
    } catch (err) {
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: err instanceof Error ? err.message : 'Unable to answer right now' } : x)));
    } finally { setBusy(false); }
  }
  const solve = (i: number) => setTurns((t) => t.map((x, j) => (j === i ? { ...x, solved: true } : x)));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2.5 px-[18px] pt-3 pb-2.5">
        <h2 id="ask-chat-h" className="flex items-center gap-2 text-[17px] font-extrabold">Ask Kintriva <span className="bg-coral px-1.5 py-px font-mono text-[10.5px] font-extrabold tracking-[.06em] text-night">AI</span></h2>
        <button type="button" onClick={onClose} aria-label="Close" className="ml-auto grid size-[34px] place-items-center text-ink hover:bg-mist"><X size={19} /></button>
      </div>
      {where ? <p className="mx-[18px] flex items-center gap-1.5 text-[12.5px] text-muted"><span aria-hidden className="size-[7px] shrink-0 rounded-full bg-coral" /><span className="truncate">On this page: {where}</span></p> : null}

      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-[18px] pt-4 pb-2" aria-live="polite">
        {turns.length === 0 ? (
          <>
            <p className="text-[15px] leading-relaxed">Ask anything about this page or your account. I can see your own status here, like whether you’re registered.</p>
            <div className="flex flex-col gap-2">
              {suggestionsFor(path).map((s) => (
                <button key={s} type="button" onClick={() => void ask(s)} className="flex items-center justify-between gap-2.5 border-[1.5px] border-[var(--muted)] px-3 py-2.5 text-left text-[14.5px] hover:border-green-text">
                  {s}<span aria-hidden className="text-green-text">→</span>
                </button>
              ))}
            </div>
          </>
        ) : null}
        {turns.map((t, i) => {
          const lines = t.res?.answer.split('\n').filter(Boolean) ?? [];
          const steps = lines.length > 1 && lines.every((l) => /^\d+[.)]\s/.test(l)) ? lines.map((l) => l.replace(/^\d+[.)]\s*/, '')) : null;
          return (
            <div key={i} className="flex flex-col gap-3.5">
              <p className="max-w-[82%] self-end bg-coral px-3 py-2 text-[14.5px] font-semibold text-night">{t.q}</p>
              {t.res || t.error || (busy && i === turns.length - 1) ? (
                <div className="flex max-w-[92%] flex-col gap-2.5 self-start text-[15px] leading-relaxed">
                  <span className="flex items-center gap-1.5 font-mono text-[11px] tracking-[.07em] text-green-text uppercase"><span aria-hidden className="size-[7px] rounded-full bg-coral" />Kintriva</span>
                  {t.error ? <p role="alert" className="text-[14px] font-semibold text-[var(--danger)]">{t.error}</p>
                    : !t.res ? <p className="text-muted">Looking that up…</p>
                    : <>
                      {steps ? <ol className="ml-5 list-decimal space-y-1">{steps.map((st, k) => <li key={k}>{st}</li>)}</ol> : <p className="whitespace-pre-line">{t.res.answer}</p>}
                      {t.res.link ? <a href={t.res.link.href} className="w-fit border-b-2 border-green-text pb-px text-[14px] font-bold text-green-text">{t.res.link.label} →</a> : null}
                      {t.res.sources.length ? <p className="text-[12.5px] text-muted">From: {t.res.sources.map((s) => <button key={s.key} type="button" onClick={() => onShow(s.key)} className="mr-3 inline text-green-text underline underline-offset-[3px]">{s.q}</button>)}</p> : null}
                      <p className="flex flex-wrap items-center gap-3.5 text-[13px] text-muted">
                        {t.res.sure ? (t.solved ? 'Glad that helped.' : <>Did this solve it?
                          <button type="button" onClick={() => solve(i)} className="font-bold text-green-text underline underline-offset-[3px]">Yes</button>
                          <button type="button" onClick={() => onTeam(t.q)} className="font-bold text-green-text underline underline-offset-[3px]">No, ask the team</button></>)
                          : <button type="button" onClick={() => onTeam(t.q)} className="font-bold text-green-text underline underline-offset-[3px]">Ask the team</button>}
                      </p>
                    </>}
                </div>
              ) : null}
            </div>
          );
        })}
        <div ref={end} />
      </div>

      <div className="border-t border-[color-mix(in_srgb,var(--muted)_25%,transparent)] px-3.5 pt-2.5 pb-[calc(14px+env(safe-area-inset-bottom))]">
        <form onSubmit={(e) => { e.preventDefault(); void ask(q); }} className="flex items-center gap-2 border-2 border-night bg-surface py-1.5 pr-1.5 pl-3">
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} maxLength={400} placeholder={turns.length ? 'Ask a follow-up' : 'Ask in your own words'} aria-label="Ask Kintriva a question"
            className="min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 text-[16px] text-ink shadow-none outline-none ring-0 placeholder:text-muted focus:border-0 focus:shadow-none focus:ring-0" />
          <button type="submit" disabled={busy || q.trim().length < 3} aria-label="Send" className="grid size-[38px] shrink-0 place-items-center border-2 border-night bg-coral text-night disabled:opacity-50"><ArrowUp size={19} strokeWidth={2.6} /></button>
        </form>
        {turns.length === 0 ? <p className="mt-1.5 text-[11.5px] leading-snug text-muted">Answers use Kintriva’s help, this page and your own status. It never changes anything for you.</p> : null}
      </div>
    </div>
  );
}
