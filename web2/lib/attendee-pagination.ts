export const ATTENDEES_PER_PAGE = 50;

/** Clamp the current page when filters or a refreshed attendee list reduce the results. */
export function attendeePage(total: number, requestedPage: number) {
  const count = Math.max(0, Math.floor(total));
  const last = Math.max(0, Math.ceil(count / ATTENDEES_PER_PAGE) - 1);
  const page = Math.min(Math.max(0, Math.floor(requestedPage)), last);
  const start = page * ATTENDEES_PER_PAGE;
  return { page, start, end: Math.min(start + ATTENDEES_PER_PAGE, count), hasPrevious: page > 0, hasNext: start + ATTENDEES_PER_PAGE < count };
}