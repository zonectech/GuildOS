'use client';
import { useEffect } from 'react';

/**
 * Error alerts for the website: when NEXT_PUBLIC_SENTRY_DSN is set, crashes in people's browsers are
 * sent to Sentry. The library loads only then, so the site stays as light as before without the key.
 * Nothing personal is sent: no user details, page text, cookies or query strings.
 */
export function ErrorAlerts() {
  useEffect(() => {
    const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
    if (!dsn) return;
    void import('@sentry/browser').then((Sentry) => {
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
    }).catch(() => undefined);
  }, []);
  return null;
}
