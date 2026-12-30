import { Suspense } from 'react';
import type { Metadata } from 'next';
import { HelpCenter } from '@/components/help/help-center';

export const metadata: Metadata = { title: 'Help', description: 'Short answers about registering, passes, certificates, communities and running events on Kintriva.' };
export default function Page() { return <Suspense fallback={null}><HelpCenter /></Suspense>; }
