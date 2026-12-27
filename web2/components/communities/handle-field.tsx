'use client';
import { useEffect, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { checkHandle } from '@/lib/api/communities';

/** Turns typed text into handle form, the same way the server does. */
export function toHandle(raw: string) {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').replace(/-{2,}/g, '-').slice(0, 30);
}

export type HandleState = 'checking' | 'ok' | 'bad';

/**
 * The community's handle: its address on Kintriva, shown as @handle. Checks as you type whether
 * it's free, and offers a free one when it isn't.
 */
export function HandleField({ value, onChange, exceptId, onState, className = '' }: {
  value: string; onChange: (v: string) => void; exceptId?: string; onState?: (s: HandleState) => void; className?: string;
}) {
  const [state, setState] = useState<HandleState>('checking');
  const [reason, setReason] = useState('');
  const [suggestion, setSuggestion] = useState('');
  const handle = value.replace(/-+$/, '');

  useEffect(() => {
    setState('checking'); onState?.('checking'); setReason(''); setSuggestion('');
    if (handle.length < 3) { setState('bad'); onState?.('bad'); setReason('Use at least 3 letters or numbers'); return; }
    let live = true;
    const t = setTimeout(() => {
      checkHandle(handle, exceptId)
        .then((r) => { if (!live) return; setState(r.ok ? 'ok' : 'bad'); onState?.(r.ok ? 'ok' : 'bad'); setReason(r.reason ?? ''); setSuggestion(r.suggestion ?? ''); })
        // Can't reach the check: let them go on; the server checks again when they save.
        .catch(() => { if (live) { setState('ok'); onState?.('ok'); } });
    }, 350);
    return () => { live = false; clearTimeout(t); };
    // onState is a setter from the parent; leaving it out keeps the check from rerunning on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, exceptId]);

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <div className="flex h-12 w-full items-center rounded-2xl border-2 border-line bg-surface pl-4 transition-colors focus-within:border-green-text">
        <span aria-hidden className="text-[16px] text-muted">@</span>
        <input aria-label="Handle" className="h-full min-w-0 flex-1 bg-transparent pr-2 pl-0.5 text-[16px] outline-none" value={value} maxLength={30}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => onChange(toHandle(e.target.value))} placeholder="design-circle-futminna" />
        <span className="pr-4" aria-hidden>{state === 'checking' ? <Loader2 size={17} className="animate-spin text-muted" /> : state === 'ok' ? <Check size={18} className="text-green-text" /> : null}</span>
      </div>
      <p className="text-[14px] text-muted" aria-live="polite">
        {state === 'bad' && reason ? <span className="text-coral-text">{reason}. </span> : null}
        {state === 'bad' && suggestion ? <button type="button" className="font-semibold text-green-text underline underline-offset-2" onClick={() => onChange(suggestion)}>Use @{suggestion}</button> : null}
        {state !== 'bad' ? <>Your page: kintriva.vercel.app/communities/<b className="text-ink">{handle || '…'}</b></> : null}
      </p>
    </div>
  );
}
