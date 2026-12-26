import { Suspense } from 'react';
import type { Metadata } from 'next';
import { OnThisDayView } from './view';

export const metadata: Metadata = { title: 'On this day', robots: { index: false } };

export default function OnThisDayPage() {
  return <Suspense fallback={<div className="mx-auto max-w-[720px] px-4 pt-10"><div className="shimmer h-[420px]" /></div>}><OnThisDayView /></Suspense>;
}
