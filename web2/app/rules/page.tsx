import type { Metadata } from 'next';
import { RULES, RULES_UPDATED } from '@/lib/legal';
import { LegalPage } from '@/components/legal/legal-page';

export const metadata: Metadata = { title: 'Community rules' };
export default function Page() { return <LegalPage current="rules" title="Community rules" updated={RULES_UPDATED} sections={RULES} />; }
