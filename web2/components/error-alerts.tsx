'use client';
import { useEffect } from 'react';

/**
 * Error alerts for the website: when NEXT_PUBLIC_SENTRY_DSN is set, crashes in people's browsers are
 * sent to Sentry. The library (~110 KB) loads only then, and only once the browser is idle, so it never
 * competes with the page's own content and API calls on a slow connection. To keep full coverage, tiny
 * native listeners buffer any crash that happens before Sentry is ready and replay it once it loads.
 * Nothing personal is sent: no user details, page text, cookies or query strings.
 */
export function ErrorAlerts() {
  useEffect(() => {
    const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
    if (!dsn) return;

    // Catch early errors with near-zero bytes while the library is still loading.
    const early: unknown[] = [];
    const onError = (e: ErrorEvent) => early.push(e.error ?? e.message);
    const onRejection = (e: PromiseRejectionEvent) => early.push(e.reason);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);

    let cancelled = false;
    const start = () => {
      if (cancelled) return;
      void import('@sentry/browser')
        .then((Sentry) => {
          if (cancelled) return;
          Sentry.init({
            dsn,
            environment: process.env.NODE_ENV,
            sendDefaultPii: false,
            tracesSampleRate: 0,
            // Browser extensions and flaky networks make noise that isn't Kintriva's fault.
            ignoreErrors: ['ResizeObserver loop', 'Failed to fetch', 'NetworkError', 'Load failed', 'ChunkLoadError'],
            beforeSend(event) {
              delete event.user;
              if (event.request) { delete event.request.cookies; delete event.request.headers; delete event.request.query_string; if (event.request.url) event.request.url = event.request.url.split('?')[0]; }
              return event;
            },
          });
          // Hand over anything that crashed before the library was ready, then stop buffering.
          window.removeEventListener('error', onError);
          window.removeEventListener('unhandledrejection', onRejection);
          for (const err of early) Sentry.captureException(err);
          early.length = 0;
        })
        .catch(() => undefined);
    };

    // Wait for an idle moment so the 110 KB never competes with first paint or the first data load.
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    let idleId = 0;
    let timerId = 0;
    if (ric) {
      idleId = ric(start, { timeout: 5000 });
    } else {
      timerId = window.setTimeout(start, 3000);
    }

    return () => {
      cancelled = true;
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
      const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (idleId && cic) cic(idleId);
      if (timerId) window.clearTimeout(timerId);
    };
  }, []);
  return null;
}
