import type { Metadata } from 'next';
import { CheckCertificate } from './check';

export const metadata: Metadata = {
  title: 'Check a certificate',
  description: 'Type a certificate ID to see who it was issued to, for which event, and whether it is still valid.',
};

export default function CheckCertificatePage() {
  return <CheckCertificate />;
}
