import type { Metadata } from 'next';
import { Suspense } from 'react';
import { TeamListView } from './view';

// A private list for the event team: never indexed, never previewed with names.
export const metadata: Metadata = { title: 'Event team', robots: { index: false, follow: false } };

export default async function TeamListPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <Suspense fallback={null}><TeamListView slug={slug} /></Suspense>;
}
