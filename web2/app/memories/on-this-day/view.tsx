'use client';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Award, Camera, Share2 } from 'lucide-react';
import { onThisDay, setOnThisDayAlerts, type OnThisDayItem } from '@/lib/api/memories';
import { mediaUrl } from '@/lib/api/client';
import { Band, PageHero } from '@/components/layout/page';
import { Stamp } from '@/components/brand/stamp';
import { Btn } from '@/components/ui/bits';
import { ErrorState } from '@/components/ui/error-state';
import { useToast } from '@/components/ui/toast';
import { useLoginGate, useSession } from '@/lib/session';
import { dateTile } from '@/lib/events';
import { fmtDate } from '@/lib/format';
import { BRAND } from '@/lib/brand';

const agoLabel = (n: number) => (n === 1 ? '1 year ago today' : `${n} years ago today`);

/** The yearly memory card: events you were at on this day, with your own photos and stamp. */
export function OnThisDayView() {
  const { user } = useSession();
  const gate = useLoginGate('/memories/on-this-day');
  const toast = useToast();
  const focus = useSearchParams().get('event');
  const [items, setItems] = useState<OnThisDayItem[] | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [failed, setFailed] = useState<unknown>(null);

  const load = useCallback(() => {
    setFailed(null);
    onThisDay().then((r) => { setItems(r.items); setEnabled(r.enabled); }).catch(setFailed);
  }, []);
  useEffect(() => { if (user) load(); }, [user, load]);

  const ordered = (items ?? []).slice().sort((a, b) => (a.eventId === focus ? -1 : b.eventId === focus ? 1 : 0));

  const share = async (it: OnThisDayItem) => {
    const url = `${window.location.origin}/events/${it.slug}`;
    const text = `${agoLabel(it.yearsAgo)}, I was at ${it.title}${it.communityName ? ` with ${it.communityName}` : ''}.`;
    try {
      if (navigator.share) await navigator.share({ title: it.title, text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); toast('Copied, ready to paste'); }
    } catch { /* dismissed */ }
  };

  const stop = async () => {
    try { await setOnThisDayAlerts(false); setEnabled(false); toast('You won’t get On this day alerts. Turn them back on in Alert settings.'); }
    catch { toast('Unable to save'); }
  };

  return (
    <>
      <PageHero compact width="medium" id="otd-h" eyebrow="You · Memories" title={<>On this <em>day.</em></>}
        lead="Events you were at on this date in earlier years." />
      <Band width="medium" tight inner="flex flex-col gap-8 pb-16">
        {!user ? gate : failed && items === null ? <ErrorState compact error={failed} onRetry={load} /> : items === null ? (
          <div className="shimmer h-[420px]" />
        ) : !ordered.length ? (
          <div className="flex flex-col items-start gap-3 border-2 border-line bg-surface p-5">
            <b className="text-[17px]">Nothing from this date yet.</b>
            <p className="text-[14.5px] text-muted">When an event you attended has its anniversary, it shows here, with your photos and stamp.</p>
            <Btn kind="secondary" href="/me">See your passport</Btn>
          </div>
        ) : ordered.map((it) => (
          <article key={it.eventId} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="self-start border-2 border-line bg-gold px-2 py-1 font-mono text-[11px] font-bold uppercase tracking-[.06em] text-night">{agoLabel(it.yearsAgo)}</span>
              <h2 className="text-[28px] font-extrabold leading-none sm:text-[34px]">You were at {it.title}</h2>
              <p className="text-[14.5px] text-muted">{[it.communityName, fmtDate(it.startDate, null, { year: true })].filter(Boolean).join(' · ')}</p>
            </div>

            <div className="border-2 border-line bg-deep text-cream shadow-[6px_6px_0_#190A38]">
              {it.photos.length ? (
                <div className={`grid gap-0.5 border-b-2 border-line bg-night ${it.photos.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {it.photos.slice(0, it.photos.length === 3 ? 2 : 4).map((src) => (
                    <img key={src} src={mediaUrl(src)} alt="" loading="lazy" className="aspect-[16/10] w-full object-cover" />
                  ))}
                </div>
              ) : null}
              <div className="flex items-center gap-3 p-4">
                <Stamp label={it.communityName || it.title} date={dateTile(it.startDate)} ink="gold" size={64} tilt={-8} />
                <span className="min-w-0">
                  <b className="block text-[17px] leading-tight">On your passport</b>
                  <span className="block text-[13.5px] text-sand">
                    {[it.certificate ? 'Certificate earned' : '', it.myPhotoCount ? `${it.myPhotoCount} photo${it.myPhotoCount === 1 ? '' : 's'} by you` : ''].filter(Boolean).join(' · ') || 'You were there'}
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between border-t-2 border-line bg-night px-4 py-2">
                <span className="text-[15px] font-extrabold tracking-tight text-coral">{BRAND.toLowerCase()}</span>
                <span className="text-[11.5px] text-sand">My campus year, one stamp at a time</span>
              </div>
            </div>

            <p className="text-[13.5px] text-muted">
              {it.photosAreMine ? 'This card shows your photos and stamp. Nobody else’s photos or names are on it.' : 'You added no photos to this event, so the card shows the event’s own picture.'}
            </p>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
              <Btn size="lg" onClick={() => void share(it)}><Share2 size={17} />Share this memory</Btn>
              <Btn kind="secondary" size="lg" href={`/events/${it.slug}#memories`}><Camera size={17} />Open the album</Btn>
              {it.certificate ? <Btn kind="secondary" size="lg" href={`/certificates/${it.certificate.serial}`}><Award size={17} />Certificate</Btn> : null}
            </div>
          </article>
        ))}
        {user && items !== null ? (
          <div className="flex flex-wrap items-center gap-3 border-t-2 border-line pt-4">
            <Btn kind="secondary" href="/events">What’s on this week</Btn>
            {enabled ? <button type="button" onClick={() => void stop()} className="h-11 px-2 text-[13.5px] font-semibold text-muted underline underline-offset-4 hover:text-ink">Stop these reminders</button>
              : <span className="text-[13.5px] text-muted">On this day alerts are off. You can turn them on in Alert settings.</span>}
          </div>
        ) : null}
      </Band>
    </>
  );
}
