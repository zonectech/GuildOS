// Remembered pages: the last copy of a list a page showed, kept in this browser so the page can
// show it straight away on the next visit while the fresh copy loads. Personal lists are keyed by
// account and wiped on log-out with the offline copies (lib/offline.ts). Nothing secret goes here:
// only what the page already showed you.
const PREFIX = 'otr-page:';
const MAX_CHARS = 150_000; // a big list isn't worth the space; it simply loads as before
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

type Entry<T> = { at: number; v: T };

export function remembered<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const e = JSON.parse(raw) as Entry<T>;
    if (!e || typeof e.at !== 'number' || Date.now() - e.at > MAX_AGE_MS) { localStorage.removeItem(PREFIX + key); return null; }
    return e.v ?? null;
  } catch { return null; }
}

export function remember<T>(key: string, v: T) {
  try {
    const raw = JSON.stringify({ at: Date.now(), v } satisfies Entry<T>);
    if (raw.length > MAX_CHARS) { localStorage.removeItem(PREFIX + key); return; }
    localStorage.setItem(PREFIX + key, raw);
  } catch { /* storage full or blocked: the page just loads as before */ }
}

/**
 * Show the remembered copy now (if any), then load the fresh one, show it and remember it.
 * If loading fails but a copy was shown, the copy stays and no error is raised.
 */
export function recall<T>(key: string, load: () => Promise<T>, show: (v: T) => void): Promise<T> {
  const saved = remembered<T>(key);
  if (saved !== null) show(saved);
  return load().then(
    (v) => { remember(key, v); show(v); return v; },
    (e) => { if (saved !== null) return saved; throw e; },
  );
}

/** Removes every remembered page (log-out, or the session ended). */
export function forgetPages() {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k); } catch { /* blocked */ }
}
