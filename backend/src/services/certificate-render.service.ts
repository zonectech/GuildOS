import { createCanvas, GlobalFonts, loadImage, type SKRSContext2D } from '@napi-rs/canvas';
import path from 'node:path';
import QRCode from 'qrcode';
import { resolveTemplateSource } from './ticket-image.service';
import { drawPixelMark } from '../utils/pixel-mark';

/**
 * Draws a certificate as a picture for the downloadable PDF.
 *
 * - CUSTOM (organizer-uploaded artwork): their image, the attendee's name where they placed it, and
 *   the check QR in their QR box. Falls back to the standard design if the artwork can't be read.
 * - STANDARD: the Kintriva certificate: cream paper on a purple frame, the host's logo and name,
 *   the name large, the event sentence, up to two signers, a seal and a QR that opens the check page.
 *
 * A certificate that is no longer valid carries a "NOT VALID" band, so a printed copy can't pass.
 */

export type CertificateRenderInput = {
  serial: string;
  status: string;
  attendeeName: string;
  eventTitle: string;
  communityName: string;
  university?: string;
  type?: string;
  sectionName?: string;
  eventDate?: Date | string | null;
  issuedAt?: Date | string | null;
  verificationUrl: string;
  /** GUILDOS: scanned at the door here. ORGANIZER_IMPORT: matched from an attendance list the organizer uploaded. */
  attendanceEvidence?: string;
  mode?: string;
  templateImage?: string;
  namePlacement?: { x: number; y: number; fontSize: number; color?: string; align?: 'left' | 'center' | 'right' } | null;
  qrBox?: { x: number; y: number; size: number } | null;
  /** Custom artwork only: centre x/y and width (percent) of the signer's signature picture. */
  signatureBox?: { x: number; y: number; size: number } | null;
  /** The host community's logo (an upload path or web address), shown top right on the Kintriva design. */
  communityLogo?: string;
  content?: { title?: string; presentation?: string; message?: string; signatories?: { name?: string; title?: string; image?: string }[] } | null;
  brandName: string;
};

const NIGHT = '#190A38';
const PURPLE = '#3D1D7D';
const CREAM = '#F8F7F0';
const LIME = '#CFE86A';
const CLAY = '#C4682C';
const MUTED = '#5A4A7A';
const GREEN = '#2E7D4F';
// The site's own fonts ship with the backend (assets/fonts), so the certificate looks the same on any server.
const FONT_DIR = path.join(__dirname, '../../assets/fonts');
let fontsReady = false;
export function registerFonts() {
  if (fontsReady) return;
  fontsReady = true;
  const files: [string, string][] = [
    ['archivo-latin-800-normal.woff2', 'KtvDisplay'], ['archivo-latin-900-normal.woff2', 'KtvDisplay'], ['archivo-latin-ext-900-normal.woff2', 'KtvDisplay'],
    ['inter-latin-400-normal.woff2', 'KtvSans'], ['inter-latin-600-normal.woff2', 'KtvSans'], ['inter-latin-700-normal.woff2', 'KtvSans'],
    ['inter-latin-ext-400-normal.woff2', 'KtvSans'], ['inter-latin-ext-600-normal.woff2', 'KtvSans'],
    ['martian-mono-latin.woff2', 'KtvMono'],
  ];
  for (const [file, family] of files) {
    try { GlobalFonts.registerFromPath(path.join(FONT_DIR, file), family); } catch { /* a missing file falls back to system fonts */ }
  }
}
const SANS = 'KtvSans, "Helvetica Neue", Arial, sans-serif';
const DISPLAY = 'KtvDisplay, "Helvetica Neue", Arial, sans-serif';
const MONO = 'KtvMono, "DejaVu Sans Mono", "Courier New", monospace';

const TYPE_LABEL: Record<string, string> = {
  COMPLETION: 'Certificate of completion',
  LEADERSHIP: 'Certificate of leadership',
  VOLUNTEER: 'Certificate of volunteering',
};

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function fmtDate(value?: Date | string | null) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
}

function wrap(ctx: SKRSContext2D, text: string, maxWidth: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** Splits a name into two lines of about the same width, at a space. */
export function splitName(ctx: SKRSContext2D, text: string): [string, string] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 2) return [text, ''];
  let best: [string, string] = [words[0], words.slice(1).join(' ')];
  let gap = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const d = Math.abs(ctx.measureText(a).width - ctx.measureText(b).width);
    if (d < gap) { gap = d; best = [a, b]; }
  }
  return best;
}

/** Largest font size (down to min) at which text fits on one line. */
function fitSize(ctx: SKRSContext2D, text: string, font: (px: number) => string, start: number, min: number, maxWidth: number) {
  let px = start;
  while (px > min) { ctx.font = font(px); if (ctx.measureText(text).width <= maxWidth) break; px -= 2; }
  ctx.font = font(px);
  return px;
}

async function qr(url: string, margin: number) {
  return loadImage(await QRCode.toBuffer(url, { width: 600, margin, color: { dark: NIGHT, light: '#FFFFFF' } }));
}

function seal(ctx: SKRSContext2D, cx: number, cy: number, r: number, ring: string, around: string, center: string, sub: string) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.2);
  ctx.fillStyle = CREAM;
  ctx.strokeStyle = ring;
  ctx.lineWidth = r * 0.05;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.lineWidth = r * 0.025;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.66, 0, Math.PI * 2); ctx.stroke();
  // Text around the ring, one letter at a time.
  ctx.fillStyle = ring;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // The ring text fills the circle exactly once: repeated while short, smaller letters when long.
  const unit = `${around.toUpperCase().slice(0, 48)} · `;
  const text = unit.repeat(Math.max(1, Math.floor(46 / unit.length)));
  const step = (Math.PI * 2) / text.length;
  const letter = Math.min(r * 0.15, ((Math.PI * 2 * r * 0.83) / text.length) * 1.25);
  ctx.font = `700 ${Math.round(letter)}px ${MONO}`;
  for (let i = 0; i < text.length; i += 1) {
    ctx.save();
    ctx.rotate(i * step);
    ctx.translate(0, -r * 0.83);
    ctx.fillText(text[i], 0, 0);
    ctx.restore();
  }
  fitSize(ctx, center, (px) => `900 ${px}px ${DISPLAY}`, Math.round(r * 0.3), 10, r * 1.15);
  ctx.fillText(center, 0, sub ? -r * 0.06 : 0);
  if (sub) { ctx.font = `700 ${Math.round(r * 0.13)}px ${MONO}`; ctx.fillText(sub, 0, r * 0.2); }
  ctx.restore();
}

function notValidBand(ctx: SKRSContext2D, W: number, H: number, status: string) {
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-0.32);
  const h = H * 0.11;
  ctx.fillStyle = 'rgba(138, 59, 43, 0.88)';
  ctx.fillRect(-W, -h / 2, W * 2, h);
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(h * 0.5)}px ${DISPLAY}`;
  ctx.fillText(`NOT VALID · ${status}`, 0, 0);
  ctx.restore();
}

async function renderStandard(input: CertificateRenderInput) {
  registerFonts();
  // A4 landscape at about 200 dpi.
  const W = 2339;
  const H = 1654;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const valid = input.status === 'VERIFIED';

  ctx.fillStyle = PURPLE;
  ctx.fillRect(0, 0, W, H);
  const m = 58;
  ctx.fillStyle = NIGHT;
  ctx.fillRect(m + 22, m + 22, W - m * 2, H - m * 2);
  ctx.fillStyle = CREAM;
  ctx.fillRect(m, m, W - m * 2, H - m * 2);
  ctx.strokeStyle = NIGHT;
  ctx.lineWidth = 6;
  ctx.strokeRect(m, m, W - m * 2, H - m * 2);
  // Lime strip down the left edge.
  ctx.fillStyle = LIME;
  ctx.fillRect(m + 3, m + 3, 54, H - m * 2 - 6);
  ctx.fillStyle = NIGHT;
  ctx.fillRect(m + 57, m + 3, 6, H - m * 2 - 6);

  const left = m + 63 + 120;
  const right = W - m - 120;
  let y = m + 160;

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = NIGHT;
  ctx.font = `900 64px ${DISPLAY}`;
  // The pixel mark (64 px tile, 4 px per pixel) sits before the name, its base on the text baseline.
  drawPixelMark(ctx, left, y - 56, 4);
  ctx.fillStyle = NIGHT;
  ctx.fillText(input.brandName.toLowerCase(), left + 84, y);
  // Top right: the host community, with its logo where it has one. The ID moves to the check corner.
  let hostRight = right;
  const logo = await loadLogo(input.communityLogo);
  if (logo) {
    const side = 96;
    const lx = right - side;
    const ly = y - 70;
    ctx.save();
    ctx.beginPath();
    ctx.rect(lx, ly, side, side);
    ctx.clip();
    const scale = Math.max(side / logo.width, side / logo.height);
    const dw = logo.width * scale;
    const dh = logo.height * scale;
    ctx.drawImage(logo, lx + (side - dw) / 2, ly + (side - dh) / 2, dw, dh);
    ctx.restore();
    ctx.strokeStyle = NIGHT;
    ctx.lineWidth = 5;
    ctx.strokeRect(lx, ly, side, side);
    hostRight = lx - 28;
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = MUTED;
  ctx.font = `400 26px ${SANS}`;
  ctx.fillText('Hosted by', hostRight, y - 34);
  ctx.fillStyle = NIGHT;
  ctx.font = `700 32px ${SANS}`;
  const hostWidth = Math.min(760, hostRight - left - 420);
  let host = input.communityName;
  while (host.length > 4 && ctx.measureText(host).width > hostWidth) host = `${host.slice(0, -2).trimEnd()}…`;
  ctx.fillText(host, hostRight, y + 8);

  y += 230;
  ctx.textAlign = 'left';
  ctx.fillStyle = CLAY;
  ctx.font = `700 34px ${MONO}`;
  ctx.fillText(input.content?.title?.trim() || TYPE_LABEL[input.type ?? ''] || 'Certificate of participation', left, y);

  y += 74;
  ctx.fillStyle = '#4A3D66';
  ctx.font = `400 38px ${SANS}`;
  ctx.fillText(input.content?.presentation?.trim() || 'This certifies that', left, y);

  // The name: as large as fits beside the seal.
  const nameWidth = right - left - 420;
  y += 150;
  ctx.fillStyle = NIGHT;
  // A long name first gets smaller, then goes onto two lines, and only as a last resort is shortened.
  const nameFont = (px: number) => `900 ${px}px ${DISPLAY}`;
  let namePx = fitSize(ctx, input.attendeeName, nameFont, 150, 70, nameWidth);
  let nameWrapped = false;
  if (ctx.measureText(input.attendeeName).width > nameWidth) {
    ctx.font = nameFont(110);
    const [a, b] = splitName(ctx, input.attendeeName);
    const longer = ctx.measureText(a).width >= ctx.measureText(b).width ? a : b;
    namePx = fitSize(ctx, longer, nameFont, 110, 56, nameWidth);
    ctx.fillText(clip(ctx, a, nameWidth), left, y);
    if (b) { y += Math.round(namePx * 1.08); ctx.fillText(clip(ctx, b, nameWidth), left, y); nameWrapped = true; y += Math.round(namePx * 0.08); }
  } else {
    ctx.fillText(input.attendeeName, left, y);
  }
  y += Math.round(namePx * 0.3);
  ctx.fillRect(left, y, Math.min(760, nameWidth), 9);

  const when = fmtDate(input.eventDate);
  const where = input.university ? ` at ${input.university}` : '';
  const section = input.sectionName ? ` (${input.sectionName})` : '';
  const sentence = input.content?.message?.trim()
    || (input.type === 'VOLUNTEER'
      ? `served on the event team${input.sectionName ? ` (${input.sectionName})` : ''} for ${input.eventTitle}, hosted by ${input.communityName}${where}${when ? `, on ${when}` : ''}, as confirmed by the organizers.`
      : null)
    || `attended ${input.eventTitle}${section}, hosted by ${input.communityName}${where}${when ? `, on ${when}` : ''}, ${input.attendanceEvidence === 'ORGANIZER_IMPORT' ? 'as confirmed by the organizers’ attendance list' : 'and was checked in and out on Kintriva'}.`;
  y += 100;
  ctx.fillStyle = '#2A1A4F';
  ctx.font = `400 46px ${SANS}`;
  const sentenceLines = wrap(ctx, sentence, right - left - 460);
  const keep = nameWrapped ? 3 : 4;
  sentenceLines.slice(0, keep).forEach((line, i) => {
    ctx.fillText(i === keep - 1 && sentenceLines.length > keep ? clip(ctx, `${line} ${sentenceLines.slice(keep).join(' ')}`, right - left - 460) : line, left, y);
    y += 68;
  });

  seal(ctx, right - 200, m + 560, 200, valid ? GREEN : MUTED, input.communityName, valid ? (input.type === 'VOLUNTEER' ? 'HELPED' : 'ATTENDED') : input.status, valid ? String(new Date(input.eventDate ?? input.issuedAt ?? Date.now()).getFullYear()) : '');

  // Bottom row: up to two signers side by side, the issue date, then the QR.
  const baseY = H - m - 120;
  const filled = (input.content?.signatories ?? []).filter((s) => s?.name || s?.title || s?.image).slice(0, 2);
  const signers = filled.length ? filled : [{ name: '', title: 'Lead organizer', image: '' }];
  const lineW = signers.length > 1 ? 380 : 440;
  let x = left;
  for (const signer of signers) {
    if (signer.image) {
      try {
        const sig = await loadImage(resolveTemplateSource(signer.image));
        const h = 120;
        const w = Math.min(lineW, (sig.width / sig.height) * h);
        ctx.drawImage(sig, x, baseY - 76 - h, w, h);
      } catch { /* unreadable signature: the line stays blank */ }
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = NIGHT;
    ctx.fillRect(x, baseY - 70, lineW, 5);
    ctx.font = `600 30px ${SANS}`;
    ctx.fillText(clip(ctx, signer.name || signer.title || 'Lead organizer', lineW), x, baseY - 20);
    if (signer.name && signer.title) {
      ctx.fillStyle = MUTED;
      ctx.font = `400 26px ${SANS}`;
      wrap(ctx, signer.title, lineW).slice(0, 2).forEach((line, i, all) => {
        ctx.fillText(i === 1 && all.length === 2 ? clip(ctx, line, lineW) : line, x, baseY + 18 + i * 32);
      });
    }
    x += lineW + 70;
  }
  ctx.fillStyle = NIGHT;
  ctx.font = `500 28px ${MONO}`;
  const issued = fmtDate(input.issuedAt);
  const issuedW = Math.max(signers.length > 1 ? 280 : 340, ctx.measureText(issued).width + 20);
  ctx.fillText(issued, x, baseY - 84);
  ctx.fillRect(x, baseY - 70, issuedW, 5);
  ctx.font = `600 30px ${SANS}`;
  ctx.fillText('Issued', x, baseY - 20);

  const qrSide = 220;
  const qrX = right - qrSide;
  const qrY = baseY - qrSide + 20;
  ctx.drawImage(await qr(input.verificationUrl, 1), qrX, qrY, qrSide, qrSide);
  ctx.strokeStyle = NIGHT;
  ctx.lineWidth = 5;
  ctx.strokeRect(qrX - 6, qrY - 6, qrSide + 12, qrSide + 12);
  ctx.textAlign = 'right';
  ctx.fillStyle = NIGHT;
  ctx.font = `700 28px ${SANS}`;
  ctx.fillText('Check it online', qrX - 34, baseY - 40);
  ctx.fillStyle = MUTED;
  ctx.font = `700 24px ${MONO}`;
  ctx.fillText(input.serial, qrX - 34, baseY - 2);
  ctx.font = `400 22px ${SANS}`;
  ctx.fillText(input.verificationUrl.replace(/^https?:\/\//, '').replace(/\/certificates\/.*$/, '/certificates'), qrX - 34, baseY + 32);

  if (!valid) notValidBand(ctx, W, H, input.status);
  return { jpeg: canvas.toBuffer('image/jpeg', 92), width: W, height: H };
}

/** Shortens text with an ellipsis so it fits in maxWidth at the current font. */
function clip(ctx: SKRSContext2D, text: string, maxWidth: number) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 2 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** The community's logo, or null when it has none or it can't be read (the name alone still shows). */
async function loadLogo(logo?: string) {
  const value = (logo ?? '').trim();
  if (!value) return null;
  const source = /^https:\/\//i.test(value) ? value : value.startsWith('/uploads/') ? resolveTemplateSource(value) : '';
  if (!source) return null;
  try {
    return await Promise.race([
      loadImage(source),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
  } catch {
    return null;
  }
}

async function renderCustom(input: CertificateRenderInput) {
  const art = await loadImage(resolveTemplateSource(input.templateImage ?? ''));
  const MAX = 2600;
  const scale = Math.min(1, MAX / Math.max(art.width, art.height));
  const W = Math.round(art.width * scale);
  const H = Math.round(art.height * scale);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(art, 0, 0, W, H);

  const p = input.namePlacement ?? { x: 50, y: 55, fontSize: 6, color: '#111111', align: 'center' as const };
  const align = p.align ?? 'center';
  const px = Math.round((clamp(p.fontSize || 6, 1, 30) / 100) * H);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = p.color || '#111111';
  const nx = (clamp(p.x, 0, 100) / 100) * W;
  const room = align === 'center' ? Math.min(nx, W - nx) * 2 : align === 'left' ? W - nx : nx;
  const serif = (s: number) => `600 ${s}px Georgia, "Times New Roman", serif`;
  const ny = (clamp(p.y, 0, 100) / 100) * H;
  fitSize(ctx, input.attendeeName, serif, px, Math.max(10, Math.round(px * 0.6)), room * 0.96);
  if (ctx.measureText(input.attendeeName).width > room * 0.96) {
    // Too long for one line on their artwork: two lines centred on their spot, then shortened if still too long.
    const [a, b] = splitName(ctx, input.attendeeName);
    const longer = ctx.measureText(a).width >= ctx.measureText(b).width ? a : b;
    const s = fitSize(ctx, longer, serif, Math.round(px * 0.8), Math.max(10, Math.round(px * 0.4)), room * 0.96);
    if (b) {
      ctx.fillText(clip(ctx, a, room * 0.96), nx, ny - s * 0.55);
      ctx.fillText(clip(ctx, b, room * 0.96), nx, ny + s * 0.55);
    } else ctx.fillText(clip(ctx, a, room * 0.96), nx, ny);
  } else {
    ctx.fillText(input.attendeeName, nx, ny);
  }

  if (input.qrBox && [input.qrBox.x, input.qrBox.y, input.qrBox.size].every(Number.isFinite)) {
    const box = { x: clamp(input.qrBox.x, 0, 100), y: clamp(input.qrBox.y, 0, 100), size: clamp(input.qrBox.size, 5, 70) };
    const modules = (box.size / 100) * Math.min(W, H);
    const count = QRCode.create(input.verificationUrl).modules.size;
    const side = (modules * (count + 8)) / count;
    const quiet = (side - modules) / 2;
    const left = clamp((box.x / 100) * W - quiet, 0, Math.max(0, W - side));
    const top = clamp((box.y / 100) * H - quiet, 0, Math.max(0, H - side));
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(left, top, side, side);
    ctx.drawImage(await qr(input.verificationUrl, 4), left, top, side, side);
  }

  const sigImage = (input.content?.signatories ?? []).find((s) => s?.image)?.image;
  if (sigImage && input.signatureBox && [input.signatureBox.x, input.signatureBox.y, input.signatureBox.size].every(Number.isFinite)) {
    try {
      const sig = await loadImage(resolveTemplateSource(sigImage));
      const w = (clamp(input.signatureBox.size, 5, 70) / 100) * W;
      const h = w * (sig.height / sig.width);
      ctx.drawImage(sig, (clamp(input.signatureBox.x, 0, 100) / 100) * W - w / 2, (clamp(input.signatureBox.y, 0, 100) / 100) * H - h / 2, w, h);
    } catch { /* unreadable signature: leave the artwork as it is */ }
  }

  if (input.status !== 'VERIFIED') notValidBand(ctx, W, H, input.status);
  return { jpeg: canvas.toBuffer('image/jpeg', 92), width: W, height: H };
}

/** A lighter copy for showing on a web page: about 1400 pixels wide. */
export async function renderCertificatePreviewJpeg(input: CertificateRenderInput, width = 1400) {
  const full = await renderCertificateJpeg(input);
  if (full.width <= width) return full;
  const img = await loadImage(full.jpeg);
  const h = Math.round((full.height * width) / full.width);
  const canvas = createCanvas(width, h);
  canvas.getContext('2d').drawImage(img, 0, 0, width, h);
  return { jpeg: canvas.toBuffer('image/jpeg', 82), width, height: h };
}

export async function renderCertificateJpeg(input: CertificateRenderInput) {
  if (input.mode === 'CUSTOM' && input.templateImage) {
    try { return await renderCustom(input); } catch { /* artwork unreadable: use the standard design */ }
  }
  return renderStandard(input);
}
