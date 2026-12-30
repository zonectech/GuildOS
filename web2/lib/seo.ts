import type { Event } from '@/lib/api/types';
import { BRAND } from '@/lib/brand';

/** Structured data for Google: events can show their date and place in search and in Google's event listings. */
export const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://kintriva.vercel.app';
const abs = (path: string) => { try { return new URL(path, SITE).href; } catch { return ''; } };

/** A JSON-LD script body that can't break out of its <script> tag. */
export const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c');

export function eventJsonLd(e: Event) {
  if (!e.startDate || e.status === 'DRAFT') return null;
  const url = abs(`/events/${encodeURIComponent(e.slug)}`);
  const place = e.venue ? { '@type': 'Place', name: e.venue, address: [e.venue, e.state].filter(Boolean).join(', ') } : null;
  const online = { '@type': 'VirtualLocation', url };
  const location = e.mode === 'VIRTUAL' ? online : e.mode === 'HYBRID' ? [place, online].filter(Boolean) : place;
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: e.title,
    description: (e.summary || e.description || '').slice(0, 300) || undefined,
    startDate: e.startDate,
    endDate: e.endDate || undefined,
    eventStatus: `https://schema.org/${e.cancellationReason ? 'EventCancelled' : e.status === 'POSTPONED' ? 'EventPostponed' : 'EventScheduled'}`,
    eventAttendanceMode: `https://schema.org/${e.mode === 'VIRTUAL' ? 'OnlineEventAttendanceMode' : e.mode === 'HYBRID' ? 'MixedEventAttendanceMode' : 'OfflineEventAttendanceMode'}`,
    ...(location ? { location } : {}),
    image: [e.cover ? abs(e.cover) : abs(`/events/${encodeURIComponent(e.slug)}/opengraph-image`)].filter(Boolean),
    organizer: { '@type': 'Organization', name: e.community.name, url: abs(`/communities/${encodeURIComponent(e.community.slug)}`) },
    url,
  };
}

export function communityJsonLd(c: { name: string; slug: string; summary?: string; logo?: string }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: c.name,
    url: abs(`/communities/${encodeURIComponent(c.slug)}`),
    ...(c.logo ? { logo: abs(c.logo) } : {}),
    ...(c.summary ? { description: c.summary.slice(0, 300) } : {}),
  };
}

export const siteJsonLd = () => [
  { '@context': 'https://schema.org', '@type': 'WebSite', name: BRAND, url: SITE },
  { '@context': 'https://schema.org', '@type': 'Organization', name: BRAND, url: SITE, logo: abs('/icon.svg') },
];
