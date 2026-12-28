'use client';
import { useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Share2 } from 'lucide-react';
import { ChatIcon } from '@/components/brand/chat-icon';
import type { Event } from '@/lib/api/types';
import { fmtWhen } from '@/lib/format';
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

/** A ready-to-send message: the title in bold, when and where, a line about it, then the link. */
function caption(e: Event | undefined, url: string) {
  if (!e) return url;
  // The organizer's own message when they've saved one, with the link added if it isn't already in it.
  const own = (e.shareCaption ?? '').trim();
  if (own) return own.includes(url) || own.includes(`/events/${e.slug}`) || own.includes(url.replace(/^https?:\/\/[^/]+/, '')) ? own : `${own}\n${url}`;
  const where = e.mode === 'VIRTUAL' ? 'Online' : e.venue;
  const about = (e.summary ?? '').replace(/\s+/g, ' ').trim();
  return [
    `*${e.title}*`,
    [fmtWhen(e.startDate, e.timezone), where].filter(Boolean).join(' · '),
    about ? (about.length > 160 ? `${about.slice(0, 157).trimEnd()}…` : about) : '',
    `${e.external ? 'Details and registration' : 'Register free on Kintriva'}: ${url}`,
  ].filter(Boolean).join('\n');
}

export function BackBar({ slug, event }: { slug: string; event?: Event }) {
  const router = useRouter();
  const toast = useToast();
  const origin = useOrigin();
  const back = () => {
    if (cameFromList() && window.history.length > 1) { returnToList(); router.back(); }
    else router.push('/events');
  };
  const share = async () => {
    const url = eventShareUrl(slug);
    const full = caption(event, url);
    // Pass the link as its own field so every target unfurls the preview card; drop it from the text so it isn't shown twice.
    const text = event ? full.replace(`: ${url}`, '').replace(`\n${url}`, '').replace(url, '').trimEnd() : '';
    try {
      if (navigator.share) await navigator.share(event ? { title: event.title, text, url } : { url });
      // No share sheet (desktop): copy the whole message, link included, ready to paste.
      else { await navigator.clipboard.writeText(event ? full : url); toast(event ? 'Message copied' : 'Link copied'); }
    } catch { /* dismissed */ }
  };
  return (
    <div className="light border-b-2 border-night bg-cream text-night"><div className="shell-w flex min-h-[52px] items-center justify-between gap-3">
      <button type="button" onClick={back} className="-ml-2 inline-flex h-10 items-center gap-1.5 px-2 font-mono text-[13.5px] font-semibold hover:underline hover:underline-offset-[6px]">
        <ArrowLeft size={16} />All events
      </button>
      <div className="flex gap-1">
        <a href={`https://wa.me/?text=${encodeURIComponent(caption(event, eventShareUrl(slug, origin)))}`} target="_blank" rel="noopener noreferrer" aria-label="Share on WhatsApp" className="grid size-10 place-items-center border-2 border-transparent hover:border-night"><ChatIcon platform="WHATSAPP" size={20} /></a>
        <button type="button" onClick={() => void share()} aria-label="Share" className="grid size-10 place-items-center border-2 border-transparent hover:border-night"><Share2 size={18} /></button>
      </div>
    </div></div>
  );
}
