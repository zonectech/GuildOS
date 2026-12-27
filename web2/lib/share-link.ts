/**
 * The link people share for an event: /e/<code>, using the 8-character tag every event address ends
 * with, so "/events/notion-new-year-event-lagos-7893d3c3" goes out as "/e/7893d3c3". That page only
 * redirects to the full address, which stays the event's real home. Events without a tag keep it.
 */
export function eventShortCode(slug: string): string {
  const m = /-([0-9a-f]{8})$/.exec(slug ?? '');
  return m ? m[1]! : '';
}

export function eventShareUrl(slug: string, origin = typeof window !== 'undefined' ? window.location.origin : ''): string {
  const code = eventShortCode(slug);
  return `${origin}${code ? `/e/${code}` : `/events/${encodeURIComponent(slug)}`}`;
}

/**
 * The link people share for a community: /c/<handle> when it has one, or /c/<code> for a community still
 * on a coded address ("kintriva-test-club-please-ignore-08c51b78" → "/c/08c51b78").
 */
export function communityShareUrl(slug: string, origin = typeof window !== 'undefined' ? window.location.origin : ''): string {
  return `${origin}/c/${encodeURIComponent(eventShortCode(slug) || slug)}`;
}
