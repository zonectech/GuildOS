import { NextResponse, type NextRequest } from 'next/server';

/**
 * Short profile links: kintriva.app/ada_o and kintriva.app/@ada_o open /u/ada_o.
 *
 * This runs before the page is built, so the answer is a real redirect. Done inside the catch-all page
 * instead, the redirect came after the page had started streaming, and link previews (WhatsApp, Telegram,
 * X) saw a "Page not found" page in place of the profile.
 */
// Real pages always win: the build lists every top-level page name (see next.config.ts), and old
// addresses that the catch-all page maps elsewhere are left to it.
const RESERVED = new Set([
  ...(process.env.KINTRIVA_TOP_LEVEL_ROUTES ?? '').split(',').filter(Boolean),
  'api', '_next', 'home', 'profile', 'dashboard', 'static', 'public', 'assets', 'uploads',
]);

export function proxy(req: NextRequest) {
  // Without the build's page list, leave every address alone (the catch-all page still redirects).
  if (!process.env.KINTRIVA_TOP_LEVEL_ROUTES) return NextResponse.next();
  let raw = req.nextUrl.pathname.slice(1);
  try { raw = decodeURIComponent(raw); } catch { return NextResponse.next(); }
  const handle = raw.replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,30}$/.test(handle) || RESERVED.has(handle)) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = `/u/${handle}`;
  // Temporary, because a username can change hands.
  return NextResponse.redirect(url, 307);
}

// Only one-part addresses with no file extension, like /ada_o; everything else never reaches the proxy.
export const config = { matcher: '/:handle([^/.]+)' };
