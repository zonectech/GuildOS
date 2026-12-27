/**
 * A tiny in-process TTL cache for hot, public, read-only lists (events and communities browse).
 *
 * On a single dyno this is the main defence against a burst of people opening the same page at
 * once: the underlying database query runs at most once per window, and everyone else in that
 * window is served the already-computed result. It is deliberately simple — one process, no
 * eviction beyond expiry — because these lists are small and few.
 *
 * It caches the in-flight promise, so even the very first wave of concurrent callers shares a
 * single query rather than each starting its own.
 */
type Entry<T> = { value: Promise<T>; expiresAt: number };

const store = new Map<string, Entry<unknown>>();

export async function cached<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key) as Entry<T> | undefined;
  if (hit && hit.expiresAt > now) {
    return hit.value;
  }

  const value = loader();
  store.set(key, { value, expiresAt: now + ttlMs });
  try {
    return await value;
  } catch (error) {
    // Don't cache a failure: drop it so the next caller retries instead of being served the error.
    if (store.get(key)?.value === value) {
      store.delete(key);
    }
    throw error;
  }
}

/** Clear the whole cache (used by tests). */
export function clearResponseCache() {
  store.clear();
}

/** How long a browser/CDN may reuse the response, and serve a stale copy while revalidating. */
export function shortPublicCacheHeader(ttlSeconds: number): string {
  return `public, max-age=${ttlSeconds}, stale-while-revalidate=${ttlSeconds * 2}`;
}
