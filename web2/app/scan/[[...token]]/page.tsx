import type { Metadata } from 'next';
import { Notice } from '@/components/layout/page';
import { Btn } from '@/components/ui/bits';

export const metadata: Metadata = { title: 'Door scanner' };

/**
 * The previous site's door links (/scan/<token>) worked without an account. Door scanning now needs
 * one: organizers add the people working the door as Event Helpers, who then scan from the event's page.
 */
export default function OldScanLink() {
  return (
    <Notice eyebrow="Door scanner" title={<>Ask the organizer to add you as an <em>event helper.</em></>}
      body="Door links like this one no longer work. To scan passes at the door, sign in, then ask the event’s organizer to add you as an event helper in the event’s workspace. Community Volunteers can already scan every event their community hosts. You’ll find the scanner on the event’s page."
      actions={<><Btn href="/login?next=/events">Sign in</Btn><Btn kind="secondary" href="/events">Browse events</Btn></>} />
  );
}
