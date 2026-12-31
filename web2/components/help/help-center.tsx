'use client';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Search } from 'lucide-react';
import { api } from '@/lib/api/client';
import { useSession } from '@/lib/session';
import { safeNext } from '@/lib/next-path';
import { HELP, HELP_TOPICS, type HelpAnswer } from '@/lib/help';
import { Btn } from '@/components/ui/bits';

const field = 'w-full border-b-2 border-line bg-transparent px-0.5 py-2 text-[15px] outline-none focus:border-green-text';

/** The help center: search, topic chips and short answers, with "Still stuck?" beside them on computers and under them on phones. */
export function HelpCenter() {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('All');
  const params = useSearchParams();
  // Arriving from the floating Ask box: open the answer it pointed to.
  useEffect(() => {
    const key = params.get('open');
    if (!key) return;
    requestAnimationFrame(() => { const d = document.getElementById(`help-${key}`) as HTMLDetailsElement | null; if (d) { d.open = true; d.scrollIntoView({ block: 'center' }); } });
  }, [params]);
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return HELP.filter((g) => group === 'All' || g.title === group)
      .map((g) => ({ ...g, items: g.items.filter((i) => !needle || `${i.q} ${i.a}`.toLowerCase().includes(needle)) }))
      .filter((g) => g.items.length);
  }, [q, group]);
  return (
    <div className="mx-auto w-[min(calc(100%-32px),1100px)] pt-6 pb-16 lg:pt-10">
      <p className="eyebrow text-[var(--muted)]">Help</p>
      <h1 className="mt-2 font-display text-[28px] leading-tight font-extrabold tracking-[-.02em] lg:text-[38px]">How can we help?</h1>
      <p className="mt-1.5 text-[15px] text-muted">Short answers to what students and organizers ask most.</p>
      <AskKintriva onShow={(key) => { setQ(''); setGroup('All'); requestAnimationFrame(() => { const d = document.getElementById(`help-${key}`) as HTMLDetailsElement | null; if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }); }} />
      <label className="mt-5 flex items-center gap-2.5 border-b-2 border-[var(--muted)] px-0.5 py-2 focus-within:border-green-text">
        <Search size={18} className="shrink-0 text-muted" aria-hidden />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, e.g. certificate, pass, Luma" aria-label="Search help" className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted" />
      </label>
      <div className="no-bar mt-4 flex gap-2 overflow-x-auto pb-1">
        {['All', ...HELP.map((g) => g.title)].map((g) => (
          <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)}
            className={`shrink-0 px-3 py-1.5 text-[13.5px] font-semibold whitespace-nowrap ${group === g ? 'bg-green-text text-paper' : 'bg-mist text-muted hover:text-ink'}`}>{g}</button>
        ))}
      </div>
      <div className="mt-7 grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start lg:gap-14">
        <div className="flex flex-col gap-7">
          {groups.length ? groups.map((g) => (
            <section key={g.title} aria-label={g.title}>
              <h2 className="mb-1.5 text-[18px] font-extrabold">{g.title}</h2>
              <div className="border-t border-line">{g.items.map((i) => <Answer key={i.key} item={i} />)}</div>
            </section>
          )) : <p className="py-2 text-[15px] text-muted">No answers match that. Ask us with the Still stuck? form.</p>}
        </div>
        <Ask />
      </div>
    </div>
  );
}

function Answer({ item }: { item: HelpAnswer }) {
  const [voted, setVoted] = useState<null | boolean>(null);
  function vote(helpful: boolean) {
    setVoted(helpful);
    void api('/api/feedback/help-vote', { method: 'POST', body: JSON.stringify({ key: item.key, helpful }) }).catch(() => undefined);
  }
  return (
    <details id={`help-${item.key}`} className="group border-b border-line">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-4 px-0.5 py-3.5 text-[15.5px] font-semibold [&::-webkit-details-marker]:hidden">
        {item.q}<span aria-hidden className="font-extrabold text-green-text group-open:hidden">+</span><span aria-hidden className="hidden font-extrabold text-green-text group-open:inline">–</span>
      </summary>
      <p className="px-0.5 pb-3.5 text-[15px] leading-relaxed text-muted">{item.a}{item.link ? <> <Link href={item.link.href} className="font-semibold whitespace-nowrap text-green-text underline underline-offset-[3px]">{item.link.label}</Link></> : null}</p>
      <p className="-mt-1 flex items-center gap-3 px-0.5 pb-3.5 text-[13px] text-muted">
        {voted === null ? <>Did this help?
          <button type="button" onClick={() => vote(true)} className="font-semibold text-green-text underline underline-offset-[3px]">Yes</button>
          <button type="button" onClick={() => vote(false)} className="font-semibold text-green-text underline underline-offset-[3px]">No</button></>
          : voted ? 'Thanks for telling us.' : 'Thanks. We’ll improve this answer.'}
      </p>
    </details>
  );
}

function Ask() {
  const { user } = useSession();
  const sp = useSearchParams();
  const from = sp.get('from') ?? '';
  const [topic, setTopic] = useState<string>(HELP_TOPICS[0]);
  const [message, setMessage] = useState(() => (sp.get('q') ?? '').slice(0, 2000));
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  // "Send to the team" from Ask Kintriva fills the question in here.
  useEffect(() => {
    const take = (e: Event) => { const text = (e as CustomEvent<string>).detail; if (text) { setMessage(text); setSent(false); requestAnimationFrame(() => document.getElementById('ask-question')?.focus()); } };
    window.addEventListener('help:ask-team', take);
    return () => window.removeEventListener('help:ask-team', take);
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api('/api/feedback', { method: 'POST', body: JSON.stringify({ kind: 'QUESTION', topic, message: message.trim(), page: safeNext(from, ''), email: user ? undefined : email.trim() }) });
      setSent(true); setMessage('');
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to send'); }
    finally { setBusy(false); }
  }
  return (
    <aside id="ask" aria-labelledby="ask-h" className="lg:sticky lg:top-24 lg:border-l lg:border-line lg:pl-7">
      <h2 id="ask-h" className="text-[18px] font-extrabold">Still stuck?</h2>
      <p className="mt-1.5 mb-4 text-[14px] leading-relaxed text-muted">Ask us here. The team reads every message and replies by email.</p>
      {sent ? <p className="text-[14.5px] font-semibold text-green-text">{user || email ? `Sent. We’ll reply to ${user ? 'your account email' : email}.` : 'Sent. Thank you.'}</p> : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-[14px] font-semibold">What’s it about?
            <select value={topic} onChange={(e) => setTopic(e.target.value)} className={`${field} font-normal`}>{HELP_TOPICS.map((t) => <option key={t}>{t}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1 text-[14px] font-semibold">Your question
            <textarea id="ask-question" required value={message} maxLength={2000} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. I went to the Dev Club meetup but my stamp isn’t showing." className={`${field} min-h-[96px] font-normal`} />
          </label>
          {!user ? <label className="flex flex-col gap-1 text-[14px] font-semibold">Your email <span className="font-normal text-muted">(so we can reply)</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={`${field} font-normal`} />
          </label> : null}
          <small className="text-[12.5px] text-muted">We attach the page you came from, so we can see what you saw.</small>
          {error ? <p role="alert" className="text-[14px] font-semibold text-[var(--danger)]">{error}</p> : null}
          <Btn type="submit" disabled={busy || message.trim().length < 3} className="w-fit">{busy ? 'Sending…' : 'Send question'}</Btn>
        </form>
      )}
      <p className="mt-7 border-t border-line pt-4 text-[13.5px] leading-relaxed text-muted">Help is also in your <b className="text-ink">account menu</b>, and a <b className="text-ink">Need help?</b> link sits on event and certificate pages.</p>
    </aside>
  );
}

export type AskResult = { answer: string; sure: boolean; sources: { key: string; q: string }[]; link: { href: string; label: string } | null; ai: boolean };

/** Ask Kintriva: a short answer, or numbered steps, drawn from the help answers, with the page to go to. */
export function AskKintriva({ onShow, onTeam, autoFocus, bare, page }: { onShow: (key: string) => void; onTeam?: (question: string) => void; autoFocus?: boolean; bare?: boolean; page?: () => { path: string; hint: string } }) {
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<AskResult | null>(null);
  const [error, setError] = useState('');
  const [solved, setSolved] = useState(false);
  async function ask(e: React.FormEvent) {
    e.preventDefault();
    const text = q.trim(); if (text.length < 3) return;
    setBusy(true); setError(''); setRes(null); setSolved(false); setAsked(text);
    try { setRes(await api<AskResult>('/api/feedback/ask', { method: 'POST', body: JSON.stringify({ question: text, ...(page ? { page: page() } : {}) }) })); }
    catch (err) { setError(err instanceof Error ? err.message : 'Unable to answer right now'); }
    finally { setBusy(false); }
  }
  function toTeam() {
    if (onTeam) { onTeam(asked); return; }
    window.dispatchEvent(new CustomEvent('help:ask-team', { detail: asked }));
    document.getElementById('ask')?.scrollIntoView({ behavior: 'smooth' });
  }
  const lines = res?.answer.split('\n').filter(Boolean) ?? [];
  const steps = lines.length > 1 && lines.every((l) => /^\d+[.)]\s/.test(l)) ? lines.map((l) => l.replace(/^\d+[.)]\s*/, '')) : null;
  return (
    <section aria-labelledby="askk-h" className={bare ? '' : 'mt-5 border-t border-line pt-4'}>
      <h2 id="askk-h" className={`${bare ? 'sr-only' : 'flex'} items-center gap-2 text-[15px] font-extrabold`}>Ask Kintriva <span className="bg-green-text px-1.5 py-px font-mono text-[10.5px] font-bold tracking-[.06em] text-paper">AI</span></h2>
      <form onSubmit={ask} className={`${bare ? '' : 'mt-2.5'} flex items-end gap-3`}>
        <input autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} maxLength={400} placeholder="Ask in your own words" aria-label="Ask Kintriva a question"
          className="min-w-0 flex-1 border-b-2 border-[var(--muted)] bg-transparent px-0.5 py-2 text-[16px] outline-none placeholder:text-muted focus:border-green-text" />
        <Btn type="submit" size="sm" disabled={busy || q.trim().length < 3}>{busy ? 'Asking…' : 'Ask'}</Btn>
      </form>
      <div aria-live="polite">
        {busy ? <p className="mt-3.5 text-[14.5px] text-muted">Looking through the help answers…</p> : null}
        {error ? <p role="alert" className="mt-3.5 text-[14px] font-semibold text-[var(--danger)]">{error}</p> : null}
        {res ? (
          <div className="mt-3.5 flex flex-col gap-2.5">
            {steps ? <ol className="ml-5 list-decimal space-y-1 text-[15.5px] leading-relaxed">{steps.map((st, i) => <li key={i}>{st}</li>)}</ol>
              : <p className="text-[15.5px] leading-relaxed whitespace-pre-line">{res.answer}</p>}
            {res.link ? <Btn size="sm" kind="secondary" href={res.link.href} className="w-fit">{res.link.label}<ArrowRight size={15} /></Btn> : null}
            {res.sources.length ? <p className="text-[13px] text-muted">From: {res.sources.map((s) => <button key={s.key} type="button" onClick={() => onShow(s.key)} className="mr-3 inline font-semibold text-green-text underline underline-offset-[3px]">{s.q}</button>)}</p> : null}
            <p className="flex flex-wrap items-center gap-3.5 text-[14px]">
              {res.sure ? (solved ? 'Glad that helped.' : <>Did this solve it?
                <button type="button" onClick={() => setSolved(true)} className="font-semibold text-green-text underline underline-offset-4">Yes</button>
                <button type="button" onClick={toTeam} className="font-semibold text-green-text underline underline-offset-4">No, send to the team</button></>)
                : <button type="button" onClick={toTeam} className="font-semibold text-green-text underline underline-offset-4">Send to the team</button>}
            </p>
          </div>
        ) : null}
      </div>
      <p className="mt-2 text-[12.5px] text-muted">Answers use Kintriva’s help, the page you came from and your own status. If it isn’t sure, it says so.</p>
    </section>
  );
}
