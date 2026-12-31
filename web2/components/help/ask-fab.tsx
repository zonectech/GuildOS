'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MessageCircleQuestion } from 'lucide-react';
import { Sheet } from '@/components/ui/sheet';
import { AskKintriva } from '@/components/help/help-center';

/** A floating Ask button: opens Ask Kintriva in a sheet, sitting above the phone tab bar. */
export function AskFab() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Ask Kintriva a question"
        className="fixed right-4 bottom-[calc(96px+env(safe-area-inset-bottom))] z-30 inline-flex items-center gap-2 border-2 border-night bg-coral px-4 py-3 font-mono text-[13.5px] font-bold text-night shadow-[4px_4px_0_var(--maroon)] transition-[transform,box-shadow] duration-100 active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0_var(--maroon)] lg:right-6 lg:bottom-6">
        <MessageCircleQuestion size={18} aria-hidden />Ask
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Ask Kintriva" mobileMaxHeight={80}>
        <div className="flex flex-col gap-4">
          <AskKintriva bare autoFocus
            onShow={(key) => { setOpen(false); router.push(`/support?open=${encodeURIComponent(key)}`); }}
            onTeam={(q) => { setOpen(false); router.push(`/support?q=${encodeURIComponent(q)}#ask`); }} />
          <Link href="/support" onClick={() => setOpen(false)} className="w-fit text-[14px] font-semibold text-green-text underline underline-offset-4">Browse all help answers</Link>
        </div>
      </Sheet>
    </>
  );
}
