'use client';
import { CloudOff, RefreshCw } from 'lucide-react';
import { PageHero } from '@/components/layout/page';
import { ApiError, friendlyError } from '@/lib/api/client';
import { Btn } from '@/components/ui/bits';

/**
 * The one way a page says "that didn't load": a plain sentence and Try again. Used wherever data
 * loads, instead of an empty list (which would wrongly say there is nothing) or the raw error text.
 * `compact` is for a section inside a page (a tab, a list); the default fills the page.
 */
export function ErrorState({ error, onRetry, title, compact }: { error: unknown; onRetry?: () => void; title?: string; compact?: boolean }) {
  const offline = error instanceof ApiError && error.status === 0;
  const message = friendlyError(error);
  if (compact) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[color-mix(in_srgb,var(--coral)_14%,transparent)] px-4 py-3 text-[14px] font-semibold text-coral-text">
        <span>{title ? `${title} ` : ''}{message}</span>
        {onRetry ? <Btn size="sm" kind="secondary" onClick={onRetry}>Try again</Btn> : null}
      </div>
    );
  }
  return (
    <div role="alert">
      <PageHero compact id="error-h" eyebrow={<span className="inline-flex items-center gap-2">{offline ? <CloudOff size={15} /> : <RefreshCw size={14} />}{offline ? 'Offline' : 'Didn’t load'}</span>}
        title={title ?? (offline ? 'You seem to be offline.' : 'This didn’t load.')} lead={message}
        actions={onRetry ? <Btn onClick={onRetry}>Try again</Btn> : null} />
    </div>
  );
}
