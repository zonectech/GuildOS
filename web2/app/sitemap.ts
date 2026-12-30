import type { MetadataRoute } from 'next';
import { NOINDEX } from '@/lib/brand';
import { listEvents } from '@/lib/api/events';
import { listCommunities } from '@/lib/api/communities';

/** Rebuilt at most once an hour, so new events and communities reach search engines without a deploy. */
export const revalidate = 3600;

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://kintriva.vercel.app';

/** The public pages worth crawling: the main lists, every public event and every community. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (NOINDEX) return [];
  const fixed: MetadataRoute.Sitemap = [
    { url: SITE, changeFrequency: 'daily', priority: 1 },
    { url: `${SITE}/events`, changeFrequency: 'hourly', priority: 0.9 },
    { url: `${SITE}/communities`, changeFrequency: 'daily', priority: 0.8 },
    { url: `${SITE}/support`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${SITE}/certificates`, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${SITE}/rules`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${SITE}/terms`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${SITE}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
  ];
  // If the API can't be reached, the fixed pages still go out; the next rebuild fills in the rest.
  const [events, communities] = await Promise.all([listEvents().catch(() => []), listCommunities().catch(() => [])]);
  return [
    ...fixed,
    ...events.filter((e) => e.slug).map((e) => ({ url: `${SITE}/events/${encodeURIComponent(e.slug)}`, changeFrequency: 'daily' as const, priority: 0.7 })),
    ...communities.filter((c) => c.slug).map((c) => ({ url: `${SITE}/communities/${encodeURIComponent(c.slug)}`, changeFrequency: 'weekly' as const, priority: 0.6 })),
  ];
}
