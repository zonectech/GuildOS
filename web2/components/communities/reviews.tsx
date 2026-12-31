'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Star } from 'lucide-react';
import { communityReviews, eventReviews, type CommunityReviews } from '@/lib/api/communities';
import { Avatar } from '@/components/ui/avatar';
import { fmtDate } from '@/lib/format';

/** Five small stars, filled to the rating. */
function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={size} className={n <= Math.round(value) ? 'fill-coral text-coral' : 'text-line'} />)}
    </span>
  );
}

/**
 * A community's rating, laid out like a marketplace review section: the average and count, how the
 * stars split (5 to 1), then the latest written reviews with the event each one is about.
 * Ratings come only from attendees who were checked in, so they're hard to fake.
 */
export function CommunityReviewsSection({ communityId, name }: { communityId: string; name: string }) {
  return <ReviewsSection id={communityId} load={communityReviews} from={`attendees of ${name}\u2019s events`} empty="No ratings yet. Attendees rate events after they end, and their stars show here." />;
}

/** The same section for one event's page, Fiverr-gig style. Shows nothing until someone has rated it. */
export function EventReviewsSection({ eventId }: { eventId: string }) {
  return <ReviewsSection id={eventId} load={eventReviews} from="attendees who checked in" hideEvent hideEmpty />;
}

function ReviewsSection({ id, load, from, empty, hideEvent, hideEmpty }: { id: string; load: (id: string) => Promise<CommunityReviews>; from: string; empty?: string; hideEvent?: boolean; hideEmpty?: boolean }) {
  const [data, setData] = useState<CommunityReviews | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { load(id).then(setData).catch(() => setFailed(true)); }, [id, load]);
  if (hideEmpty && data && !data.count) return null;
  if (failed) return null;
  if (!data) return <div className="shimmer h-40" aria-busy="true" aria-label="Loading reviews" />;
  const max = Math.max(1, ...Object.values(data.breakdown));
  return (
    <section aria-labelledby="reviews-h" className="flex flex-col gap-5">
      <h2 id="reviews-h" className="border-b border-[color-mix(in_srgb,currentColor_18%,transparent)] pb-2 text-[15.5px] font-semibold text-muted">Reviews</h2>
      {data.count ? (
        <>
          <div className="grid gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-2 font-display text-[2.4rem] leading-none font-extrabold"><Star size={28} className="fill-coral text-coral" />{data.average.toFixed(1)}</span>
              <span className="text-[14px] text-muted">{data.count} rating{data.count === 1 ? '' : 's'} from {from}</span>
            </div>
            <table className="w-full text-[14px]">
              <caption className="sr-only">How the ratings split</caption>
              <tbody>
                {(['5', '4', '3', '2', '1'] as const).map((k) => (
                  <tr key={k}>
                    <th scope="row" className="w-16 py-1 pr-3 text-left font-semibold whitespace-nowrap">{k} star{k === '1' ? '' : 's'}</th>
                    <td className="py-1"><span className="block h-2 bg-mist"><span className="block h-full bg-coral" style={{ width: `${(data.breakdown[k] / max) * 100}%` }} /></span></td>
                    <td className="w-10 py-1 pl-3 text-right text-muted tabular-nums">({data.breakdown[k]})</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.reviews.length ? (
            <ul className="flex flex-col divide-y divide-line border-y border-line">
              {data.reviews.map((r, i) => (
                <li key={i} className="flex flex-col gap-2 py-4">
                  <span className="flex items-center gap-2.5">
                    <Avatar name={r.author.name} src={r.author.avatar} size={32} />
                    <span className="min-w-0">
                      <b className="block text-[15px]">{r.author.name}</b>
                      <span className="flex items-center gap-2 text-[13px] text-muted"><Stars value={r.rating} /><span className="sr-only">{r.rating} out of 5</span>{fmtDate(r.createdAt)}</span>
                    </span>
                  </span>
                  <p className="text-[15px] whitespace-pre-wrap break-words">{r.comment}</p>
                  {r.event.slug && !hideEvent ? <Link href={`/events/${r.event.slug}`} className="w-fit font-mono text-[12.5px] font-semibold text-muted underline underline-offset-4">{r.event.title}</Link> : null}
                </li>
              ))}
            </ul>
          ) : <p className="text-[15px] text-muted">No written reviews yet.</p>}
        </>
      ) : <p className="text-[15px] text-muted">{empty}</p>}
    </section>
  );
}
