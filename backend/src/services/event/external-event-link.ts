import { resolve4 } from 'node:dns/promises';
import { request } from 'node:https';
import { isIP } from 'node:net';
import { putUpload } from '../storage.service';

export function publicEventUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || isIP(url.hostname) || url.hostname.includes(':') || !url.hostname.includes('.') || /\.(localhost|local|internal|test|invalid)$/i.test(url.hostname)) throw new Error('Use a public HTTPS event page');
  return url;
}
export function publicIpv4(ip: string) {
  const n = ip.split('.').map(Number);
  return isIP(ip) === 4 && !([0, 10, 127].includes(n[0]) || n[0] >= 224 || (n[0] === 100 && n[1] >= 64 && n[1] <= 127) || (n[0] === 169 && n[1] === 254) || (n[0] === 172 && n[1] >= 16 && n[1] <= 31) || (n[0] === 192 && (n[1] === 168 || n[1] === 0 || n[1] === 2)) || (n[0] === 198 && [18,19,51].includes(n[1])) || (n[0] === 203 && n[1] === 0 && n[2] === 113));
}
async function readPublicPage(value: string, redirects = 0): Promise<{ html: string; url: string }> {
  const url = publicEventUrl(value);
  const addresses = await resolve4(url.hostname);
  if (!addresses.length || addresses.some(a => !publicIpv4(a))) throw new Error('This address is not a public event page');
  // Pin DNS for the actual connection as well as validating every redirect.
  return new Promise((resolve, reject) => {
    const req = request(url, { method: 'GET', headers: { 'User-Agent': 'Kintriva-EventImport/1.0', Accept: 'text/html' }, lookup: (_host, options, cb) => { if (options.all) cb(null, [{ address: addresses[0], family: 4 }]); else cb(null, addresses[0], 4); } }, res => {
      if ([301,302,303,307,308].includes(res.statusCode || 0) && res.headers.location) {
        res.resume(); if (redirects >= 3) { reject(new Error('Too many redirects')); return; }
        readPublicPage(new URL(res.headers.location, url).href, redirects + 1).then(resolve, reject); return;
      }
      if (res.statusCode !== 200 || !/text\/html|application\/xhtml/i.test(res.headers['content-type'] || '')) { res.resume(); reject(new Error('This page cannot be imported. Enter event details manually.')); return; }
      let size = 0; const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => { size += chunk.length; if (size > 1024 * 1024) req.destroy(new Error('Event page is too large')); else chunks.push(chunk); });
      res.on('end', () => resolve({ html: Buffer.concat(chunks).toString('utf8'), url: url.href }));
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new Error('Event page took too long to respond')), 8000);
    req.on('close', () => clearTimeout(timer)); req.on('error', reject); req.end();
  });
}
const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
/** The first bytes of a real JPEG, PNG or WebP, so a file that only claims the type is refused. */
function looksLikeImage(mime: string, b: Buffer) {
  if (mime === 'image/jpeg') return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (mime === 'image/png') return b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP';
}
/** Download the event's flyer from a public HTTPS address: JPG, PNG or WEBP only, 5 MB at most. */
async function readPublicImage(value: string, redirects = 0): Promise<{ body: Buffer; type: string }> {
  const url = publicEventUrl(value);
  const addresses = await resolve4(url.hostname);
  if (!addresses.length || addresses.some(a => !publicIpv4(a))) throw new Error('Not a public image');
  return new Promise((resolve, reject) => {
    const req = request(url, { method: 'GET', headers: { 'User-Agent': 'Kintriva-EventImport/1.0', Accept: 'image/jpeg,image/png,image/webp' }, lookup: (_host, options, cb) => { if (options.all) cb(null, [{ address: addresses[0], family: 4 }]); else cb(null, addresses[0], 4); } }, res => {
      if ([301,302,303,307,308].includes(res.statusCode || 0) && res.headers.location) {
        res.resume(); if (redirects >= 3) { reject(new Error('Too many redirects')); return; }
        readPublicImage(new URL(res.headers.location, url).href, redirects + 1).then(resolve, reject); return;
      }
      const type = (res.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (res.statusCode !== 200 || !IMAGE_TYPES[type]) { res.resume(); reject(new Error('Not a JPG, PNG or WEBP image')); return; }
      let size = 0; const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => { size += chunk.length; if (size > 5 * 1024 * 1024) req.destroy(new Error('Image is too large')); else chunks.push(chunk); });
      res.on('end', () => { const body = Buffer.concat(chunks); if (looksLikeImage(type, body)) resolve({ body, type }); else reject(new Error('Not a valid image')); });
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new Error('Image took too long to download')), 10000);
    req.on('close', () => clearTimeout(timer)); req.on('error', reject); req.end();
  });
}
function clean(value: unknown, limit = 4000): string {
  if (typeof value !== 'string') return '';
  return value.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, limit);
}
export function extractEventPage(html: string, sourceUrl: string) {
  const events: Record<string, any>[] = [];
  function visit(value: any, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 15) return;
    if (Array.isArray(value)) { value.forEach(v => visit(v, depth + 1)); return; }
    const types = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
    if (types.some((t: unknown) => typeof t === 'string' && /(^|\/)Event$/.test(t))) events.push(value);
    if (value['@graph']) visit(value['@graph'], depth + 1);
    if (value.mainEntity) visit(value.mainEntity, depth + 1);
    if (value.itemListElement) visit(value.itemListElement, depth + 1);
    if (value.item) visit(value.item, depth + 1);
  }
  for (const match of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    try { visit(JSON.parse(match[1])); } catch { /* A malformed script doesn't invalidate the other metadata. */ }
  }
  if (events.length > 1) throw new Error('This page contains multiple events. Paste a link to one specific event.');
  const event = events[0];
  const meta = (property: string) => {
    for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
      const attrs = Object.fromEntries(Array.from(m[0].matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/g)).map(a => [a[1].toLowerCase(), a[3]]));
      if (attrs.property === property || attrs.name === property) return clean(attrs.content);
    }
    return '';
  };
  const title = clean(event?.name, 200) || meta('og:title') || clean(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1], 200);
  if (!title) throw new Error('No event details found. This page may require login; enter details manually.');
  const description = clean(event?.description) || meta('og:description') || meta('description');
  const date = (v: unknown) => {
    // Do not guess a timezone for a date or local wall-clock time.
    if (typeof v !== 'string' || !/T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(v) || Number.isNaN(Date.parse(v))) return null;
    return new Date(v).toISOString();
  };
  const pick = (v: any): string => typeof v === 'string' ? v : Array.isArray(v) ? pick(v[0]) : typeof v?.url === 'string' ? v.url : '';
  let imageUrl = '';
  try { const raw = (pick(event?.image) || meta('og:image') || meta('twitter:image')).replace(/&amp;/g, '&'); if (raw) imageUrl = publicEventUrl(new URL(raw, sourceUrl).href).href; } catch { /* No usable flyer address: the organizer can upload one. */ }
  const location = Array.isArray(event?.location) ? event.location[0] : event?.location;
  const online = location?.['@type'] === 'VirtualLocation' || /OnlineEventAttendanceMode/.test(event?.eventAttendanceMode || '');
  return {
    draft: { title, description, shortDescription: description.slice(0, 240), startDate: date(event?.startDate), endDate: date(event?.endDate), venue: online ? '' : clean(typeof location === 'string' ? location : location?.name, 200), mode: online ? 'VIRTUAL' as const : 'PHYSICAL' as const, partnerRegistrationUrl: publicEventUrl(sourceUrl).href, partnerRegistrationLabel: new URL(sourceUrl).hostname.replace(/^www\./, '').slice(0, 60) },
    imageUrl,
    warnings: [!event ? 'Only basic page information was found. Confirm that this is an event page.' : '', !date(event?.startDate) ? 'Set the event date, time and timezone manually.' : '', 'Registration deadlines, capacity, ticket prices and application approval are not imported. Set them from the official event page.', 'Review all imported details and confirm the registration link before saving.'].filter(Boolean),
  };
}
/** Follow at most one same-origin canonical page, e.g. a directory's event overlay. */
function canonicalEventPage(html: string, sourceUrl: string): string | null {
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = Object.fromEntries(Array.from(match[0].matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/g)).map(a => [a[1].toLowerCase(), a[3]]));
    if (attrs.rel?.toLowerCase() !== 'canonical' || !attrs.href) continue;
    try {
      const source = publicEventUrl(sourceUrl);
      const target = publicEventUrl(new URL(attrs.href.replace(/&amp;/g, '&'), source).href);
      if (target.origin === source.origin && target.pathname !== source.pathname && target.pathname !== '/') return target.href;
    } catch { /* Unsafe or malformed canonical metadata cannot redirect the importer. */ }
  }
  return null;
}
export async function importEventLink(value: string) {
  let page = await readPublicPage(value);
  const canonical = canonicalEventPage(page.html, page.url);
  if (canonical) page = await readPublicPage(canonical);
  const { imageUrl, ...result } = extractEventPage(page.html, page.url);
  if (canonical) result.warnings.unshift('Used the same-site canonical event page to read the event details.');
  // Bring the event's flyer as the cover, so the listing looks like the original.
  if (imageUrl) {
    try {
      const { body, type } = await readPublicImage(imageUrl);
      const key = `${Date.now()}-${Math.round(Math.random() * 1e9)}${IMAGE_TYPES[type]}`;
      await putUpload(key, body, type);
      (result.draft as Record<string, unknown>).bannerImage = `/uploads/${key}`;
    } catch {
      result.warnings.unshift("The event's flyer couldn't be brought over. Upload it yourself if you have it.");
    }
  }
  return result;
}
