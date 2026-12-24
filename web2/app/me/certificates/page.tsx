import type { Metadata } from 'next';
import { CertificateGallery } from './view';

export const metadata: Metadata = { title: 'Your certificates' };

export default function CertificatesPage() {
  return <CertificateGallery />;
}
