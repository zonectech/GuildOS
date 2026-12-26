// The backend's own address: used on the server, and for pictures and public links in the page.
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

/**
 * Where the browser sends API calls: this site's own address, which passes /api on to the backend
 * (see rewrites in next.config.ts). The sign-in cookies then belong to this site, so Safari and
 * private browsing, which block cookies for another address, keep people signed in.
 */
const BROWSER_API_BASE = '';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/** Shown when a request never reached the server (offline, server down). `status` is 0 for these. */
export const OFFLINE_MESSAGE = 'We couldn’t reach Kintriva. Check your connection and try again.';

/**
 * How long the server keeps a public answer. On the server, calls carry no login (the cookies belong
 * to the API's own address), so every answer is the public view and can be shared: the public pages
 * render with their data, and the browser then asks again only for what depends on who is signed in.
 */
const SERVER_REVALIDATE_S = 15;
const onServer = typeof window === 'undefined';

export function api<T>(path: string, init?: RequestInit): Promise<T> {
  // Browser GETs may contain viewer-specific data and authentication is carried by shared cookies.
  // Avoid sharing a response across a sign-in/account switch, even for a short deduplication window.
  return request<T>(path, init);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${onServer ? API_BASE_URL : BROWSER_API_BASE}${path}`, {
      ...init,
      ...(onServer ? { next: { revalidate: SERVER_REVALIDATE_S } } : { credentials: 'include' as const }),
      headers: { ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...(init?.headers ?? {}) },
    });
  } catch { throw new ApiError(OFFLINE_MESSAGE, 0); }
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new ApiError(payload.error || 'Something went wrong. Try again.', response.status);
  return payload;
}

export const enc = encodeURIComponent;

/** Backend upload paths become absolute URLs; full URLs pass through. */
export function mediaUrl(path?: string | null) {
  if (!path) return '';
  if (/^https?:\/\//.test(path)) return path;
  return path.startsWith('/') ? `${API_BASE_URL}${path}` : `${API_BASE_URL}/uploads/${path}`;
}

/**
 * The sentence to show when a request failed: a connection problem and a server problem each get a
 * plain explanation; anything else is the server's own message (they are written for people).
 */
export function friendlyError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 0) return OFFLINE_MESSAGE;
    if (e.status >= 500) return 'Something went wrong on our side. Try again in a moment.';
    return e.message;
  }
  return e instanceof Error && e.message ? e.message : 'Something went wrong. Try again.';
}
/** True when the server said the thing does not exist (a bad or old link). */
export const isNotFound = (e: unknown) => e instanceof ApiError && e.status === 404;
