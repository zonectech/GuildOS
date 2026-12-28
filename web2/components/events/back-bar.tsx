'use client';
import { useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, MessageCircle, Share2 } from 'lucide-react';
import { cameFromList, returnToList } from '@/lib/back';
import { useToast } from '@/components/ui/toast';
import { eventShareUrl } from '@/lib/share-link';

/**
 * The event page's top row: a back arrow and Share.
 * Back steps back to the list you came from (same scroll position), or goes to Events from a shared link.
 */
/** The site's address. Empty on the server and during hydration (no window there), then the real origin. */
const noSubscribe = () => () => undefined;
const useOrigin = () => useSyncExternalStore(noSubscribe, () => window.location.origin, () => '');

export function BackBar({ slug }: { slug: string }) {
  const router = useRouter();
  const toast = useToast();
  const origin = useOrigin();
  const back = () => {
    if (cameFromList() && window.history.length > 1) { returnToList(); router.back(); }
    else router.push('/events');
  };
  const share = async () => {
    const url = eventShareUrl(slug);
    try { if (navigator.share) await navigator.share({ url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch { /* dismissed */ }
  };
  return (
    <div className="light border-b-2 border-night bg-cream text-night"><div className="shell-w flex min-h-[52px] items-center justify-between gap-3">
      <button type="button" onClick={back} className="-ml-2 inline-flex h-10 items-center gap-1.5 px-2 font-mono text-[13.5px] font-semibold hover:underline hover:underline-offset-[6px]">
        <ArrowLeft size={16} />All events
      </button>
      <div className="flex gap-1">
        <a href={`https://wa.me/?text=${encodeURIComponent(eventShareUrl(slug, origin))}`} target="_blank" rel="noopener noreferrer" aria-label="Share on WhatsApp" className="grid size-10 place-items-center border-2 border-transparent hover:border-night"><MessageCircle size={18} /></a>
        <button type="button" onClick={() => void share()} aria-label="Share" className="grid size-10 place-items-center border-2 border-transparent hover:border-night"><Share2 size={18} /></button>
      </div>
    </div></div>
  );
}
