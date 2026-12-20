import type { Metadata } from 'next';
import { Notice } from '@/components/layout/page';
import { Btn } from '@/components/ui/bits';

export const metadata: Metadata = { title: 'Offline' };

/** Shown, from the device, for a page that was never opened here while there was a connection. */
export default function OfflinePage() {
  return (
    <Notice eyebrow="Offline" title={<>You&apos;re <em>offline.</em></>}
      body="This page wasn’t saved on this device. Your passes and any door you opened before still work without a connection."
      actions={<><Btn href="/events/going">Your passes</Btn><Btn kind="secondary" href="/events">Events</Btn></>} />
  );
}
