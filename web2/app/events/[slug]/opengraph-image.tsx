import { getEvent } from '@/lib/api/events';
import { typeStyle } from '@/lib/events';
import { brandCard, DateBadge, flyerCard, OG_SIZE, OG_TYPE, picture, shareCard } from '@/lib/og';

export const alt = 'Event on Kintriva';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

/** An event's link preview: the date, what it is, where, and who hosts it (all public). */
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  try {
    const { event: e } = await getEvent(slug);
    const cancelled = e.status === 'ARCHIVED' && Boolean(e.cancellationReason);
    const tz = e.timezone || 'Africa/Lagos';
    const time = e.startDate ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(e.startDate)).toUpperCase() : '';
    const where = e.mode === 'VIRTUAL' ? 'Online' : e.venue;
    // With a flyer, show it, the way a shared event looks elsewhere. PNG and JPEG only; a WEBP flyer, or a
    // slow one, falls back to the card below.
    const flyer = await picture(e.cover);
    if (flyer) {
      const day = e.startDate ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(e.startDate)).toUpperCase() : '';
      return flyerCard({
        kicker: cancelled ? 'Cancelled' : typeStyle(e.type).label,
        title: e.title,
        flyer,
        when: [day, time].filter(Boolean).join(' · '),
        where,
        host: e.community.name,
        muted: cancelled,
      });
    }
    return shareCard({
      kicker: cancelled ? 'Cancelled' : typeStyle(e.type).label,
      title: e.title,
      lines: [[time, where].filter(Boolean).join(' · '), `Hosted by ${e.community.name}`],
      tags: cancelled ? [] : [e.goingCount > 0 ? `${e.goingCount} going` : '', e.certificate !== 'NONE' ? 'Certificate' : ''],
      badge: <DateBadge date={e.startDate ?? undefined} timezone={tz} muted={cancelled} />,
      stamp: cancelled ? 'CANCELLED' : 'ATTEND',
      muted: cancelled,
    });
  } catch { return brandCard(); }
}
