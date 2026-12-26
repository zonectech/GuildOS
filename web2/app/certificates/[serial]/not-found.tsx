import type { Metadata } from 'next';
import { NotFoundPanel } from '@/components/ui/not-found-panel';

export const metadata: Metadata = { title: 'Certificate not found' };

/** A certificate ID Kintriva never issued: said plainly, so a fake or mistyped ID can't pass as real. */
export default function CertificateNotFound() {
  return (
    <NotFoundPanel
      title="No certificate has this ID"
      body="Kintriva didn’t issue a certificate with this ID. Check it for typing mistakes. IDs start with KTV- or GLD-, followed by the year."
      href="/certificates"
      label="Check another ID"
      secondary={{ href: '/events', label: 'Browse events' }}
    />
  );
}
