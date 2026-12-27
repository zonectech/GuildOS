/**
 * Short event links: /e/<code>, where <code> is the 8-character tag every event's address ends with
 * ("notion-new-year-event-lagos-7893d3c3" → "/e/7893d3c3"). The full address stays the page's home;
 * the short one only redirects there, so nothing that links to an event breaks.
 */
export const SHORT_CODE = /^[0-9a-f]{8}$/;

/** The event's short-link code, or '' for an address without one (older or hand-made addresses). */
export function eventShortCode(slug: string): string {
  const code = String(slug ?? '').slice(-8);
  return String(slug ?? '').length > 9 && slug[slug.length - 9] === '-' && SHORT_CODE.test(code) ? code : '';
}

/** The shortest path to an event: /e/<code> when it has one, else /events/<slug>. */
export function eventSharePath(slug: string): string {
  const code = eventShortCode(slug);
  return code ? `/e/${code}` : `/events/${encodeURIComponent(slug)}`;
}
