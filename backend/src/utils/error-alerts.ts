import * as Sentry from '@sentry/node';
import type { NextFunction, Request, Response } from 'express';

/**
 * Error alerts: when SENTRY_DSN is set, server errors are sent to Sentry, which emails the owner the
 * first time each one happens. Off (and free of cost) without the key. Nothing personal is sent: no
 * request bodies, cookies, headers, query strings or user details, only the error and the route.
 */
let enabled = false;

export function initErrorAlerts(dsn: string, environment: string) {
  if (!dsn || enabled) return;
  Sentry.init({
    dsn,
    environment,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request) {
        delete event.request.data;
        delete event.request.cookies;
        delete event.request.headers;
        delete event.request.query_string;
      }
      delete event.user;
      return event;
    },
  });
  enabled = true;
}

/** Route patterns with ids taken out, so the same error groups together and no id is sent. */
const routeOf = (req: Request) => `${req.baseUrl ?? ''}${req.route?.path ?? req.path}`.replace(/[0-9a-f]{24}/gi, ':id');

export function reportError(error: unknown, tags: Record<string, string> = {}) {
  if (!enabled) return;
  Sentry.withScope((scope) => {
    scope.setTags(tags);
    Sentry.captureException(error instanceof Error ? error : new Error(String(error)));
  });
}

/**
 * Most routes catch their own errors and answer 500 themselves, so the error never reaches Express's
 * error handler. This reports every 500 answer too, with the message the route gave.
 */
export function errorAlertMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!enabled) return next();
  const json = res.json.bind(res);
  res.json = (body?: unknown) => {
    if (res.statusCode >= 500) {
      const message = (body as { error?: unknown } | undefined)?.error;
      reportError(new Error(typeof message === 'string' && message ? message : `Server error ${res.statusCode}`), { method: req.method, route: routeOf(req) });
    }
    return json(body);
  };
  next();
}

/** Gives queued alerts a moment to go out before the process stops. */
export async function flushErrorAlerts() {
  if (enabled) await Sentry.flush(2000).catch(() => false);
}
