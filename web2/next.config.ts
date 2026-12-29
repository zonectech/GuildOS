import type { NextConfig } from 'next';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

// web2 is its own app (Next 16, React 19), separate from the current site's packages.
const dev = process.env.NODE_ENV !== 'production';

// A production build with no API address would quietly call localhost from every visitor's browser.
if (!dev && !process.env.NEXT_PUBLIC_API_URL) {
  throw new Error('NEXT_PUBLIC_API_URL is not set. Set it to the backend address (see .env.example) before building web2.');
}
const api = new URL(process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001');
const apiHttp = api.origin;
const apiWs = apiHttp.replace(/^http/, 'ws');

/**
 * Hosts the image optimizer may fetch from: the backend (uploads), plus the object storage and
 * sign-in avatar hosts. Add more with NEXT_PUBLIC_IMAGE_HOSTS (comma-separated host names;
 * "*.example.com" matches one subdomain level). Anything else is refused, so the optimizer can't
 * be used to fetch arbitrary sites through our server.
 */
const imageHosts = ['*.r2.dev', 'lh3.googleusercontent.com', ...(process.env.NEXT_PUBLIC_IMAGE_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean)];

/**
 * What a page may load and where it may send data. Scripts and styles only from this site
 * (inline ones are allowed: Next's own bootstrapping and the no-flash theme script need them);
 * data only to this site and the API; no plugins; nobody may put the site in a frame.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:" + (api.protocol === 'http:' ? ` ${apiHttp}` : ''),
  "font-src 'self' data:",
  // Error alerts (Sentry) send reports only when NEXT_PUBLIC_SENTRY_DSN is set.
  `connect-src 'self' ${apiHttp} ${apiWs}${process.env.NEXT_PUBLIC_SENTRY_DSN ? ' https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io' : ''}`,
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "frame-src https://maps.google.com https://www.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  // A test copy on the live API (NEXT_PUBLIC_NOINDEX=1): no search engine may index anything, files included.
  ...(process.env.NEXT_PUBLIC_NOINDEX === '1' ? [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] : []),
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // The door scanner uses the camera; nothing uses the microphone or location.
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
  ...(dev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=15552000; includeSubDomains' }]),
];

/**
 * Every top-level page name (events, login, me…), read from the app folder at build time. The proxy uses
 * it so a short profile link like /ada_o can never shadow a real page. Route groups like (x) are opened.
 */
function topLevelRoutes(dir = join(process.cwd(), 'app')): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    if (!d.isDirectory() || d.name.startsWith('[') || d.name.startsWith('_')) return [];
    return d.name.startsWith('(') ? topLevelRoutes(join(dir, d.name)) : [d.name.toLowerCase()];
  });
}

// One ID per build: the service worker carries it, so open tabs learn when a new version is deployed.
const buildId = process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || new Date().toISOString();

const config: NextConfig = {
  env: { NEXT_PUBLIC_BUILD_ID: buildId, KINTRIVA_TOP_LEVEL_ROUTES: topLevelRoutes().join(',') },
  // The stylesheet comes inside the HTML (about 15 KB compressed), so the first paint doesn't wait for a
  // second request: on a slow phone connection that was about a second. Experimental in Next 16.
  experimental: { inlineCss: true },
  // Tests run their own dev server next to yours; a separate build folder keeps them apart.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // The dev-only Next.js badge sits bottom-right, not over the sidebar's account block.
  devIndicators: { position: 'bottom-right' },
  // web2 is its own project; do not let a workspace file further up decide the root.
  turbopack: { root: process.cwd() },
  // Event covers and avatars come from the backend (uploads) or object storage.
  // The share pictures (lib/og.tsx) read their fonts and logo from assets/og at request time.
  outputFileTracingIncludes: { '/**/opengraph-image*': ['./assets/og/**'] },
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      { protocol: api.protocol.replace(':', '') as 'http' | 'https', hostname: api.hostname, port: api.port },
      ...imageHosts.map((hostname) => ({ protocol: 'https' as const, hostname })),
    ],
    // A local backend lives on localhost: allowed while developing, and in a build whose API is itself
    // on this machine (a test build). A real deployment's API is never local, so this stays off there.
    dangerouslyAllowLocalIP: dev || ['localhost', '127.0.0.1'].includes(api.hostname),
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  // The browser calls the API at this site's own address and Vercel passes it on, so sign-in cookies
  // are this site's own (Safari blocks cookies from another address). Pictures still load directly.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiHttp}/api/:path*` }];
  },
};

export default config;
