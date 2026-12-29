// The link-preview picture (WhatsApp, X, LinkedIn, Telegram…) for events, communities, profiles and
// certificates. Server-only: used by the opengraph-image routes. 1200 × 630 in Kintriva's look: night
// background, a cream card with a hard lime shadow, square corners, Archivo + Inter.
//
// Speed and cost: the fonts and the mark are read from disk once per server. A community logo or
// profile photo is fetched with a short time limit; if it is slow, missing or not PNG/JPEG/WEBP, the card
// draws initials instead, so a preview never fails or waits on an upload.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import type { ReactNode } from 'react';
import { BRAND } from '@/lib/brand';
import { API_BASE_URL } from '@/lib/api/client';

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_TYPE = 'image/png';

export const C = { night: '#190A38', deep: '#3D1D7D', cream: '#F8F7F0', paper: '#F4F2EC', lime: '#CFE86A', gold: '#F5A060', muted: '#5B4F78', grey: '#8A8398', lavender: '#E9E4F2' };

const dir = join(process.cwd(), 'assets/og');
type Font = { name: string; data: Buffer; weight: 400 | 600 | 900; style: 'normal' };
let assets: Promise<{ fonts: Font[]; mark: string }> | null = null;
function loadAssets() {
  assets ??= Promise.all([
    readFile(join(dir, 'archivo-latin-900-normal.woff')),
    readFile(join(dir, 'inter-latin-400-normal.woff')),
    readFile(join(dir, 'inter-latin-600-normal.woff')),
    readFile(join(dir, 'mark.svg')),
  ]).then(([archivo, inter4, inter6, mark]) => ({
    fonts: [
      { name: 'Archivo', data: archivo, weight: 900, style: 'normal' },
      { name: 'Inter', data: inter4, weight: 400, style: 'normal' },
      { name: 'Inter', data: inter6, weight: 600, style: 'normal' },
    ] satisfies Font[],
    mark: `data:image/svg+xml;base64,${mark.toString('base64')}`,
  }));
  return assets;
}

/**
 * Only fetch from where uploads live: the API itself, object storage and Google sign-in photos (the
 * same hosts the image optimizer allows), so a stored link can't make our server fetch anything else.
 */
const HOSTS = ['*.r2.dev', 'lh3.googleusercontent.com', ...(process.env.NEXT_PUBLIC_IMAGE_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean)];
function allowedHost(url: string) {
  try {
    const u = new URL(url), api = new URL(API_BASE_URL);
    if (u.origin === api.origin) return true;
    if (u.protocol !== 'https:') return false;
    return HOSTS.some((h) => (h.startsWith('*.') ? u.hostname.endsWith(h.slice(1)) && u.hostname.split('.').length === h.split('.').length : u.hostname === h));
  } catch { return false; }
}

/**
 * An uploaded picture as a data URL, or '' when it is slow (over 2.5 s), too big, or not an image the
 * card can draw. WEBP (what many phones and sites save) is turned into PNG first, since the card
 * renderer only reads PNG and JPEG.
 */
export async function picture(url?: string): Promise<string> {
  if (!url || !allowedHost(url)) return '';
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim();
    if (!res.ok || !/^image\/(png|jpe?g|webp)$/.test(type)) return '';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 3_000_000) return '';
    if (type === 'image/webp') {
      const png = await toPng(buf);
      return png ? `data:image/png;base64,${png.toString('base64')}` : '';
    }
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch { return ''; }
}

/** WEBP → PNG, at most 1024px on the long side. Uses the image library Next ships with; '' if missing. */
async function toPng(buf: Buffer): Promise<Buffer | null> {
  try {
    const sharp = (await import('sharp')).default;
    return await sharp(buf, { limitInputPixels: 40_000_000 }).resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  } catch { return null; }
}

/** Cuts text to n characters at a word break, with an ellipsis. */
const cut = (s: string, n: number) => {
  if (s.length <= n) return s;
  const head = s.slice(0, n - 1), space = head.lastIndexOf(' ');
  return `${(space > n * 0.6 ? head.slice(0, space) : head).replace(/[\s,.;:–-]+$/, '')}…`;
};
export const initials = (name: string) => name.split(/\s+/).filter((w) => /^[A-Za-z0-9]/.test(w)).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || 'K';

/** The square block on the left of the card: a picture, or initials on a colour. */
export function Badge({ src, text, bg = C.deep, fg = C.cream, round = false, contain = false }: { src?: string; text?: string; bg?: string; fg?: string; round?: boolean; contain?: boolean }) {
  const radius = round ? 999 : 0;
  return (
    <div style={{ display: 'flex', width: 176, height: 176, flexShrink: 0, border: `5px solid ${C.night}`, borderRadius: radius, background: bg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {src
        ? <img src={src} width={contain ? 120 : 166} height={contain ? 97 : 166} style={{ objectFit: contain ? 'contain' : 'cover', borderRadius: radius }} />
        : <div style={{ display: 'flex', fontFamily: 'Archivo', fontWeight: 900, fontSize: (text ?? '').length > 2 ? 52 : 72, color: fg, letterSpacing: -2 }}>{text}</div>}
    </div>
  );
}

/** A calendar-page date block for events. */
export function DateBadge({ date, timezone, muted = false }: { date?: string; timezone?: string; muted?: boolean }) {
  if (!date) return <Badge text="EV" bg={C.lime} fg={C.night} />;
  const d = new Date(date), timeZone = timezone || 'Africa/Lagos';
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone, ...o }).format(d);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 176, height: 176, flexShrink: 0, border: `5px solid ${C.night}`, background: C.paper }}>
      <div style={{ display: 'flex', height: 50, background: C.night, color: muted ? C.grey : C.lime, alignItems: 'center', justifyContent: 'center', fontWeight: 600, fontSize: 26, letterSpacing: 4 }}>{part({ month: 'short' }).toUpperCase()}</div>
      <div style={{ display: 'flex', flex: 1, flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ display: 'flex', fontFamily: 'Archivo', fontWeight: 900, fontSize: 78, lineHeight: 1, color: muted ? C.grey : C.night }}>{part({ day: 'numeric' })}</div>
        <div style={{ display: 'flex', fontWeight: 600, fontSize: 22, color: C.muted, marginTop: 4 }}>{part({ weekday: 'long' })}</div>
      </div>
    </div>
  );
}

type Card = {
  /** Small label in the chip, top right ("Verified community"). */
  kicker: string;
  title: string;
  /** One or two lines under the title. */
  lines?: string[];
  /** Short facts shown as outlined tags ("7 members"); up to three. */
  tags?: string[];
  /** The block on the left of the card; the Kintriva mark when left out. */
  badge?: ReactNode;
  /** The round stamp on the card's corner ("JOIN"). */
  stamp?: string;
  /** Greys the accents, for a cancelled event or a revoked certificate. */
  muted?: boolean;
};

/** Draws a share card. Any field may be empty; long text is cut to fit. */
export async function shareCard({ kicker, title, lines = [], tags = [], badge, stamp, muted = false }: Card) {
  const { fonts, mark } = await loadAssets();
  const t = cut(title, 72);
  // About 590px of text width: up to ~12 characters fit one row at 80px, ~15 at 64px, ~18 at 54px.
  const size = t.length > 24 ? 54 : t.length > 12 ? 64 : 80;
  const oneRow = t.length <= 15;
  const accent = muted ? C.grey : C.lime, ring = muted ? C.grey : C.gold;
  const shown = tags.filter(Boolean).slice(0, 3);
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: C.night, padding: '44px 56px 38px', fontFamily: 'Inter', position: 'relative' }}>
        <div style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, display: 'flex', backgroundImage: 'linear-gradient(rgba(248,247,240,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(248,247,240,0.05) 1px, transparent 1px)', backgroundSize: '40px 40px' }} />

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <img src={mark} width={56} height={51} />
            <div style={{ display: 'flex', fontFamily: 'Archivo', fontWeight: 900, fontSize: 38, color: C.cream, letterSpacing: -1 }}>{BRAND}</div>
          </div>
          <div style={{ display: 'flex', background: accent, color: C.night, fontWeight: 600, fontSize: 22, letterSpacing: 3, padding: '10px 18px' }}>{cut(kicker, 28).toUpperCase()}</div>
        </div>

        <div style={{ display: 'flex', flex: 1, marginTop: 30, marginRight: 16, marginBottom: 30, background: C.cream, border: `5px solid ${C.night}`, boxShadow: `16px 16px 0 ${accent}`, padding: '36px 44px', alignItems: 'center' }}>
          {badge ?? <Badge src={mark} bg={C.night} contain />}
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, marginLeft: 40, paddingRight: stamp ? 170 : 0 }}>
            <div style={{ display: 'flex', fontFamily: 'Archivo', fontWeight: 900, fontSize: size, lineHeight: 1.02, letterSpacing: -2, color: C.night }}>{t}</div>
            {lines.filter(Boolean).slice(0, 2).map((l, i) => (
              <div key={l} style={{ display: 'flex', fontSize: 27, color: C.muted, lineHeight: 1.3, marginTop: 10 }}>{cut(l, oneRow ? 80 : i === 0 ? 40 : 56)}</div>
            ))}
            {shown.length > 0 && (
              <div style={{ display: 'flex', marginTop: 20 }}>
                {shown.map((tag) => (
                  <div key={tag} style={{ display: 'flex', border: `3px solid ${C.night}`, padding: '6px 14px', marginRight: 12, fontWeight: 600, fontSize: 21, color: C.night, background: C.paper }}>{cut(tag, 26)}</div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', color: C.lavender, fontSize: 24 }}>
          <div style={{ display: 'flex', width: 12, height: 12, background: C.gold, marginRight: 12 }} />
          Every event you attend counts
        </div>

        {stamp && (
          <div style={{ position: 'absolute', right: 96, bottom: 104, width: 168, height: 168, borderRadius: 999, border: `6px solid ${ring}`, background: C.night, display: 'flex', alignItems: 'center', justifyContent: 'center', transform: 'rotate(-12deg)' }}>
            <div style={{ display: 'flex', width: 138, height: 138, borderRadius: 999, border: `2px dashed ${ring}`, alignItems: 'center', justifyContent: 'center' }}>
              <div style={{ display: 'flex', fontFamily: 'Archivo', fontWeight: 900, fontSize: stamp.length > 7 ? 19 : stamp.length > 5 ? 24 : 34, letterSpacing: 2, color: ring }}>{stamp}</div>
            </div>
          </div>
        )}
      </div>
    ),
    { ...OG_SIZE, fonts },
  );
}

/** The brand card, for the home page and when a page's data can't be loaded. */
export const brandCard = () => shareCard({
  kicker: 'Campus events',
  title: 'Find campus events. Collect a stamp for each one.',
  lines: ['Join clubs, get scanned in, earn certificates.'],
});

type FlyerCard = {
  kicker: string;
  title: string;
  /** The event's flyer as a data URL (from picture()). */
  flyer: string;
  /** "SAT 9 JAN · 9:00 AM": the date line, in lime. */
  when?: string;
  where?: string;
  host?: string;
  muted?: boolean;
};

/**
 * An event's link preview when it has a flyer: the details on the left and the flyer itself on the
 * right, shown whole whatever its shape, the way people expect a shared event to look.
 */
export async function flyerCard({ kicker, title, flyer, when = '', where = '', host = '', muted = false }: FlyerCard) {
  const { fonts, mark } = await loadAssets();
  const t = cut(title, 64);
  const size = t.length > 40 ? 46 : t.length > 22 ? 54 : 66;
  const accent = muted ? C.grey : C.lime;
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: C.night, padding: '44px 56px', fontFamily: 'Inter', position: 'relative' }}>
        <div style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, display: 'flex', backgroundImage: 'linear-gradient(rgba(248,247,240,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(248,247,240,0.05) 1px, transparent 1px)', backgroundSize: '48px 48px' }} />
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, paddingRight: 48 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <img src={mark} width={50} height={46} />
            <div style={{ display: 'flex', fontFamily: 'Archivo', fontWeight: 900, fontSize: 34, color: C.cream, letterSpacing: -1 }}>{BRAND}</div>
          </div>
          <div style={{ display: 'flex', marginTop: 40 }}>
            <div style={{ display: 'flex', background: accent, color: C.night, fontWeight: 600, fontSize: 21, letterSpacing: 3, padding: '8px 16px' }}>{cut(kicker, 28).toUpperCase()}</div>
          </div>
          <div style={{ display: 'flex', fontFamily: 'Archivo', fontWeight: 900, fontSize: size, lineHeight: 1.04, letterSpacing: -2, color: C.cream, marginTop: 22 }}>{t}</div>
          {when ? <div style={{ display: 'flex', fontWeight: 600, fontSize: 28, color: accent, marginTop: 22, letterSpacing: 1 }}>{cut(when, 40)}</div> : null}
          {where ? <div style={{ display: 'flex', fontSize: 27, color: C.lavender, marginTop: 8 }}>{cut(where, 42)}</div> : null}
          <div style={{ display: 'flex', flex: 1 }} />
          {host ? <div style={{ display: 'flex', fontSize: 24, color: C.lavender }}>{cut(`Hosted by ${host}`, 46)}</div> : null}
        </div>
        <div style={{ display: 'flex', width: 520, height: 520, flexShrink: 0, alignSelf: 'center', background: C.deep, border: `3px solid ${C.cream}`, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          <img src={flyer} width={514} height={514} style={{ objectFit: 'contain' }} />
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts },
  );
}

type CommunityCard = {
  kicker: string;
  name: string;
  /** Cover and logo as data URLs from picture(); either may be ''. */
  cover?: string;
  logo?: string;
  /** The line under the name: what the community is for. */
  summary?: string;
  school?: string;
  tags?: string[];
  /** A person's profile: a round photo, and their @handle under the name. */
  round?: boolean;
  handle?: string;
};

/**
 * A community's link preview, laid out like its page: the cover as a banner across the top, the logo
 * over its lower edge, then the name, purpose, school and counts.
 */
export async function communityCard({ kicker, name, cover = '', logo = '', summary = '', school = '', tags = [], round = false, handle = '' }: CommunityCard) {
  const { fonts, mark } = await loadAssets();
  const t = cut(name, 48);
  const size = t.length > 30 ? 46 : t.length > 18 ? 56 : 66;
  const shown = tags.filter(Boolean).slice(0, 3);
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: C.night, fontFamily: 'Inter', position: 'relative' }}>
        <div style={{ display: 'flex', width: 1200, height: 250, background: C.deep, overflow: 'hidden', position: 'relative' }}>
          {cover
            ? <img src={cover} width={1200} height={250} style={{ objectFit: 'cover' }} />
            : <div style={{ display: 'flex', width: '100%', height: '100%', backgroundImage: 'linear-gradient(rgba(248,247,240,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(248,247,240,0.08) 1px, transparent 1px)', backgroundSize: '40px 40px' }} />}
        </div>
        <div style={{ position: 'absolute', left: 56, top: 150, display: 'flex', width: 200, height: 200, background: round ? C.lime : C.cream, border: `6px solid ${C.night}`, borderRadius: round ? 100 : 0, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          {logo
            ? <img src={logo} width={round ? 188 : 176} height={round ? 188 : 176} style={{ objectFit: round ? 'cover' : 'contain', borderRadius: round ? 94 : 0 }} />
            : <div style={{ display: 'flex', fontFamily: 'Archivo', fontWeight: 900, fontSize: 72, color: C.night, letterSpacing: -2 }}>{initials(name)}</div>}
        </div>
        <div style={{ position: 'absolute', right: 56, top: 274, display: 'flex', background: C.lime, color: C.night, fontWeight: 600, fontSize: 21, letterSpacing: 3, padding: '8px 16px' }}>{cut(kicker, 26).toUpperCase()}</div>
        <div style={{ display: 'flex', flexDirection: 'column', padding: '120px 56px 0' }}>
          <div style={{ display: 'flex', fontFamily: 'Archivo', fontWeight: 900, fontSize: size, lineHeight: 1.04, letterSpacing: -2, color: C.cream }}>{t}</div>
          {handle ? <div style={{ display: 'flex', fontSize: 27, color: C.lavender, marginTop: 8 }}>{cut(handle, 40)}</div> : null}
          {summary ? <div style={{ display: 'flex', fontSize: 27, color: C.lavender, marginTop: 10 }}>{cut(summary, 70)}</div> : null}
          {school ? <div style={{ display: 'flex', fontSize: 24, color: C.lime, marginTop: 8, fontWeight: 600 }}>{cut(school, 70)}</div> : null}
        </div>
        <div style={{ display: 'flex', flex: 1 }} />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 56px 40px' }}>
          <div style={{ display: 'flex' }}>
            {shown.map((tag) => (
              <div key={tag} style={{ display: 'flex', border: `2px solid ${C.lavender}`, padding: '6px 14px', marginRight: 12, fontWeight: 600, fontSize: 21, color: C.cream }}>{cut(tag, 26)}</div>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <img src={mark} width={40} height={37} />
            <div style={{ display: 'flex', fontFamily: 'Archivo', fontWeight: 900, fontSize: 28, color: C.cream, letterSpacing: -1 }}>{BRAND}</div>
          </div>
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts },
  );
}
