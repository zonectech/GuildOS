'use client';
import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { MessageCircleQuestion } from 'lucide-react';
import { getPageHint } from '@/lib/page-hint';
import { AskChat } from '@/components/help/ask-chat';
import { useHasBottomBar } from '@/lib/bottom-bar';

// Pages with their own help, their own bottom bar or a typing box at the bottom.
const HIDE = /^\/(support|admin|scan|c\/|inbox\/|review\/|offline|oauth|design)/;
// Phones only: the event page has its own register bar at the bottom.
const HIDE_PHONE = /^\/(events\/(?!new|going|saved|hosting)[^/]+|e\/[^/]+)$/;

/**
 * A floating Ask button on every page. Phones get a sheet from the bottom; computers get a panel in the
 * corner, so the page stays usable beside it.
 */
export function AskFab() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const path = usePathname();
  const hint = useCallback(() => getPageHint(), []);
  const pageBar = useHasBottomBar();
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open]);
  if (HIDE.test(path)) return null;
  // A page's own Save bar or Preview button comes first: Ask steps aside until it's gone.
  if (pageBar && !open) return null;
  const phoneHidden = HIDE_PHONE.test(path);
  const go = (href: string) => { setOpen(false); router.push(href); };
  return (
    <>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} aria-label="Ask Kintriva a question"
          className={`fixed right-4 bottom-[calc(96px+env(safe-area-inset-bottom))] z-30 ${phoneHidden ? 'hidden lg:inline-flex' : 'inline-flex'} items-center gap-2 border-2 border-night bg-coral px-4 py-3 font-mono text-[13.5px] font-bold text-night shadow-[4px_4px_0_var(--maroon)] transition-[transform,box-shadow] duration-100 active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0_var(--maroon)] lg:right-6 lg:bottom-6`}>
          <MessageCircleQuestion size={18} aria-hidden />Ask
        </button>
      ) : null}
      {open ? (
        <>
          {/* Phones: dim the page behind the sheet. Computers keep the page usable. */}
          <div aria-hidden onClick={() => setOpen(false)} className="fixed inset-0 z-[55] bg-night/55 lg:hidden" />
          <div role="dialog" aria-modal="false" aria-labelledby="ask-chat-h"
            className="fixed inset-x-0 bottom-0 z-[60] flex h-[82dvh] flex-col border-t-2 border-night bg-paper text-ink lg:inset-x-auto lg:right-6 lg:bottom-6 lg:h-[min(560px,calc(100dvh-120px))] lg:w-[390px] lg:border-2 lg:shadow-[6px_6px_0_var(--maroon)]">
            <span aria-hidden className="mx-auto mt-2 block h-1 w-11 shrink-0 bg-[var(--muted)] opacity-60 lg:hidden" />
            <AskChat path={path} hint={hint} onClose={() => setOpen(false)}
              onShow={(key) => go(`/support?open=${encodeURIComponent(key)}`)}
              onTeam={(q) => go(`/support?q=${encodeURIComponent(q)}&from=${encodeURIComponent(path)}#ask`)} />
          </div>
        </>
      ) : null}
    </>
  );
}
