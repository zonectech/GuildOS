import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DesignSystem } from './system';

export const metadata: Metadata = { title: 'Design system' };

export default function DesignPage() {
  // The internal design-system reference is for development only; it must not be reachable in production.
  if (process.env.NODE_ENV === 'production') notFound();
  return <DesignSystem />;
}
