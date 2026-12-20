import type { Metadata } from 'next';
import { listEvents } from '@/lib/api/events';
import { listCommunities } from '@/lib/api/communities';
import { BRAND } from '@/lib/brand';
import { Home } from './home';

export const metadata: Metadata = { title: { absolute: `${BRAND}: collect a stamp from every campus event` } };
// Rebuilt at most every 30 seconds; events and communities are the same for everyone.
export const revalidate = 30;

export default async function HomePage() {
  // If the API can't be reached here, the page still renders, with a note where the lists would be.
  const [events, communities] = await Promise.all([listEvents().catch(() => null), listCommunities().catch(() => null)]);
  return <Home events={events} communities={communities} />;
}
