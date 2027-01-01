import nodemailer from 'nodemailer';
import { config } from '../config';

type EmailTemplate = {
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl?: string;
};

const transporter = config.smtpHost
  ? nodemailer.createTransport({
      host: config.smtpHost,
      connectionTimeout: 30_000, greetingTimeout: 30_000, socketTimeout: 60_000,
      port: config.smtpPort,
      secure: config.smtpPort === 465,
      auth: config.smtpUser && config.smtpPass ? { user: config.smtpUser, pass: config.smtpPass } : undefined,
    })
  : null;

// HTTPS email APIs: they work where outgoing mail ports are blocked.
const apiProvider: 'brevo' | 'resend' | null = config.brevoApiKey ? 'brevo' : config.resendApiKey ? 'resend' : null;

if (apiProvider) {
  console.log(`[Kintriva Email] Sending through the ${apiProvider === 'brevo' ? 'Brevo' : 'Resend'} API`);
} else if (transporter) {
  console.log(
    `[Kintriva Email] Nodemailer transport ready (${config.smtpHost}:${config.smtpPort}${config.smtpUser ? ', auth enabled' : ', no auth'})`,
  );
} else {
  console.warn('[Kintriva Email] SMTP not configured; email sending is disabled');
}

export type EmailCategory = 'INFO' | 'CONGRATS' | 'WARNING' | 'CONFIRMATION';

// The website's own look (web2/app/globals.css): ink #190A38, cream panels, deep purple, lime / orange /
// lavender accents, square corners and 2px ink outlines. Emails use the same so they read as Kintriva.
const BRAND = {
  name: config.brandName,
  tagline: 'Every event you attend counts.',
  ink: '#190A38',
  sub: '#5B4F78',
  muted: '#6E6489',
  pageBg: '#3D1D7D',
  bar: '#250F52',
  surface: '#F8F7F0',
  cream: '#F8F7F0',
  purple: '#3D1D7D',
  gold: '#F5A060',
  lime: '#CFE86A',
  lavender: '#D9CFF2',
  mist: '#E9E4F2',
  border: '#190A38',
  hairline: '#D9CFF2',
};

const FONT = {
  display: "'Archivo','Arial Black','Helvetica Neue',Helvetica,Arial,sans-serif",
  body: "'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif",
  mono: "'Martian Mono',Menlo,Consolas,'Courier New',monospace",
};

/** A small square label in mono capitals, like the site's eyebrows and badges. */
function label(text: string, bg: string, ink: string = BRAND.ink): string {
  return `<span style="display:inline-block;background:${bg};color:${ink};border:2px solid ${BRAND.border};font-family:${FONT.mono};font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;padding:5px 10px;">${esc(text)}</span>`;
}

const CATEGORY: Record<EmailCategory, { chip: string; chipBg: string }> = {
  INFO: { chip: `${config.brandName} update`, chipBg: BRAND.lavender },
  CONGRATS: { chip: 'Achievement unlocked', chipBg: BRAND.lime },
  WARNING: { chip: 'Action needed', chipBg: BRAND.gold },
  CONFIRMATION: { chip: 'Confirmation', chipBg: BRAND.lavender },
};

/** "Amaka Okonkwo" -> "Amaka": emails greet people the way a person would. */
function firstName(name?: string): string {
  return String(name ?? '').trim().split(/\s+/)[0] ?? '';
}

function esc(value: string): string {
  return String(value ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
}

/** Turn plain multi-line text into safe HTML paragraphs (escaped, blank line = new paragraph). */
function paragraphs(text: string): string {
  const safe = esc(text).trim();
  if (!safe) return '';
  return safe
    .split(/\n{2,}/)
    .map((block) => `<p style="margin:0 0 14px;">${block.replace(/\n/g, '<br />')}</p>`)
    .join('');
}

function button(text: string, url: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0;"><tr><td style="background:${BRAND.gold};border:2px solid ${BRAND.border};box-shadow:4px 4px 0 ${BRAND.ink};">
    <a href="${esc(url)}" style="display:inline-block;color:${BRAND.ink};padding:13px 20px;text-decoration:none;font-family:${FONT.mono};font-weight:700;font-size:13px;line-height:18px;letter-spacing:.04em;text-transform:uppercase;">${esc(text)} &rarr;</a>
  </td></tr></table>`;
}

function noteBox(note?: string): string {
  if (!note) return '';
  return `<div style="margin:22px 0 0;padding:14px 16px;background:${BRAND.mist};border-left:4px solid ${BRAND.purple};">
    <p style="margin:0;font-size:13px;line-height:1.55;color:${BRAND.sub};">${esc(note)}</p>
  </div>`;
}

function textFooter(): string {
  return `--\n${BRAND.name}\n${BRAND.tagline}`;
}

type ShellOptions = {
  chip?: { label: string; bg: string };
  preheader?: string;
  heading: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  note?: string;
  unsubscribeUrl?: string;
};

/** The shared email shell, drawn like the website: a purple page, the dark top bar with the wordmark,
 *  a cream panel with a 2px ink outline. Tables and inline styles, so mail apps keep the layout. */
function shell(opts: ShellOptions): string {
  const preheader = opts.preheader
    ? `<span style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden;">${esc(opts.preheader)}</span>`
    : '';
  const chip = opts.chip ? label(opts.chip.label, opts.chip.bg) : '';
  const cta = opts.ctaLabel && opts.ctaUrl ? `<div style="margin:26px 0 6px;">${button(opts.ctaLabel, opts.ctaUrl)}</div>` : '';
  const note = noteBox(opts.note);
  const home = esc(config.frontendUrl);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <meta name="color-scheme" content="light only" />
    <meta name="supported-color-schemes" content="light" />
    <style>@media(max-width:480px){.email-pad{padding-left:20px!important;padding-right:20px!important}h1{font-size:28px!important}}a{overflow-wrap:anywhere}</style>
  </head>
  <body style="margin:0;padding:0;background:${BRAND.pageBg};">
    ${preheader}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.pageBg};padding:28px 12px;">
      <tr><td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;table-layout:fixed;background:${BRAND.surface};border:2px solid ${BRAND.border};box-shadow:7px 7px 0 ${BRAND.ink};font-family:${FONT.body};">
          <tr><td class="email-pad" style="background:${BRAND.bar};padding:20px 32px;border-bottom:2px solid ${BRAND.border};">
            <a href="${home}" style="color:${BRAND.cream};font-family:${FONT.display};font-size:26px;font-weight:800;letter-spacing:-.03em;text-decoration:none;white-space:nowrap;"><span style="display:inline-block;background:${BRAND.lime};color:${BRAND.ink};border:2px solid ${BRAND.border};font-family:${FONT.display};font-size:18px;font-weight:800;line-height:1;padding:5px 8px;vertical-align:middle;">K</span>&nbsp;<span style="vertical-align:middle;">${esc(BRAND.name)}</span></a>
            <p style="margin:4px 0 0;font-family:${FONT.mono};font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${BRAND.lavender};">Campus events &middot; Communities &middot; Your record</p>
          </td></tr>
          <tr><td class="email-pad" style="padding:32px 32px 12px;overflow-wrap:anywhere;">
            ${chip ? `<div style="margin:0 0 18px;">${chip}</div>` : ''}
            <h1 style="margin:0 0 18px;font-family:${FONT.display};font-size:32px;font-weight:800;line-height:1.05;letter-spacing:-.03em;color:${BRAND.ink};">${esc(opts.heading)}</h1>
            <div style="font-size:15px;line-height:1.7;color:${BRAND.ink};">${opts.bodyHtml}</div>
            ${cta}
            ${note}
          </td></tr>
          <tr><td class="email-pad" style="padding:22px 32px 28px;">
            <hr style="border:none;border-top:2px solid ${BRAND.hairline};margin:0 0 14px;" />
            <p style="margin:0;font-size:12px;line-height:1.55;color:${BRAND.sub};"><strong style="color:${BRAND.ink};">${esc(BRAND.name)}</strong> &middot; ${esc(BRAND.tagline)}</p>
            <p style="margin:7px 0 0;font-size:12px;line-height:1.55;color:${BRAND.muted};">${opts.unsubscribeUrl ? 'You asked for occasional event and community recommendations. At most one email every seven days, only when there is something relevant.' : `You’re getting this because you have a ${esc(BRAND.name)} account or joined a community or event on ${esc(BRAND.name)}.`}</p>
            ${opts.unsubscribeUrl ? `<p style="margin:12px 0 0;font-size:13px;line-height:1.7;"><a href="${esc(opts.unsubscribeUrl)}" style="color:${BRAND.purple};font-weight:600;">Unsubscribe from recommendations</a> &nbsp;&middot;&nbsp; <a href="${esc(config.frontendUrl.replace(/\/+$/, '') + '/notifications/settings')}" style="color:${BRAND.purple};font-weight:600;">Email preferences</a></p>` : ''}
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

/** Build a branded email for a given category with an optional call-to-action. */
export function categoryEmail(
  category: EmailCategory,
  input: { name?: string; subject: string; heading?: string; imageUrl?: string; message: string; ctaLabel?: string; ctaUrl?: string; note?: string },
): EmailTemplate {
  const meta = CATEGORY[category];
  const heading = input.heading ?? input.subject;
  const greeting = input.name ? `<p style="margin:0 0 14px;">Hi ${esc(firstName(input.name))},</p>` : '';
  const image = input.imageUrl && /^https?:\/\//i.test(input.imageUrl) ? `<img src="${esc(input.imageUrl)}" alt="Event image" style="display:block;width:100%;max-width:532px;height:auto;margin:16px 0;border:2px solid ${BRAND.border};" />` : '';
  const bodyHtml = `${greeting}${image}${paragraphs(input.message)}`;
  const textParts = [
    input.name ? `Hi ${firstName(input.name)},` : '',
    input.message,
    input.ctaLabel && input.ctaUrl ? `${input.ctaLabel}: ${input.ctaUrl}` : '',
    input.note ?? '',
    textFooter(),
  ].filter(Boolean);
  return {
    subject: input.subject,
    text: textParts.join('\n\n'),
    html: shell({
      chip: { label: meta.chip, bg: meta.chipBg },
      preheader: input.message.slice(0, 120),
      heading,
      bodyHtml,
      ctaLabel: input.ctaLabel,
      ctaUrl: input.ctaUrl,
      note: input.note,
    }),
  };
}

export const congratulationsEmail = (name: string, subject: string, message: string, ctaLabel?: string, ctaUrl?: string) =>
  categoryEmail('CONGRATS', { name, subject, message, ctaLabel, ctaUrl });
export const warningEmail = (name: string, subject: string, message: string, ctaLabel?: string, ctaUrl?: string) =>
  categoryEmail('WARNING', { name, subject, message, ctaLabel, ctaUrl });
export const confirmationEmail = (name: string, subject: string, message: string, ctaLabel?: string, ctaUrl?: string) =>
  categoryEmail('CONFIRMATION', { name, subject, message, ctaLabel, ctaUrl });

export type EmailRecommendation = {
  title: string; url: string; detail: string; reason: string;
  imageUrl?: string; logoUrl?: string; communityName?: string; verified?: boolean;
  dateLabel?: string; dateDay?: string; dateMonth?: string; location?: string;
  category?: string; description?: string; school?: string; memberCount?: number;
};

/** Mail clients need absolute HTTP(S) images; never put scripts or local paths in an email. */
function emailImageUrl(value?: string): string {
  try { const url = new URL(value ?? ''); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; } catch { return ''; }
}

function recommendationCard(item: EmailRecommendation, kind: 'event' | 'community'): string {
  const cover = emailImageUrl(item.imageUrl), logo = emailImageUrl(item.logoUrl);
  const initials = (kind === 'event' ? item.communityName ?? item.title : item.title).split(/\s+/).filter(Boolean).slice(0, 2).map(s=>s[0]).join('').toUpperCase();
  const avatar = logo
    ? `<img src="${esc(logo)}" alt="" width="${kind === 'community' ? 48 : 24}" height="${kind === 'community' ? 48 : 24}" style="display:block;border-radius:50%;object-fit:cover;border:0;" />`
    : `<span style="display:block;width:${kind === 'community' ? 48 : 24}px;height:${kind === 'community' ? 48 : 24}px;line-height:${kind === 'community' ? 48 : 24}px;border-radius:50%;text-align:center;background:${BRAND.lavender};color:${BRAND.ink};font-size:${kind === 'community' ? 17 : 10}px;font-weight:700;">${esc(initials)}</span>`;
  const verified = item.verified ? `<span style="color:${BRAND.purple};font-size:12px;font-weight:700;white-space:nowrap;">&#10003; Verified</span>` : '';
  const media = cover
    ? `<tr><td><a href="${esc(item.url)}"><img src="${esc(cover)}" alt="${esc(item.title)} ${kind === 'event' ? 'event cover' : 'community cover'}" width="534" style="display:block;width:100%;max-width:532px;height:auto;border:0;border-bottom:2px solid ${BRAND.border};" /></a></td></tr>`
    : `<tr><td style="padding:20px;background:${kind === 'event' ? BRAND.lime : BRAND.lavender};border-bottom:2px solid ${BRAND.border};"><span style="font-family:${FONT.mono};font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${BRAND.ink};">${esc(item.category || (kind === 'event' ? 'Discover an event' : 'Find your community'))}</span></td></tr>`;
  const host = kind === 'event' && item.communityName ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 12px;"><tr><td width="24" valign="middle">${avatar}</td><td style="padding-left:8px;font-size:13px;font-weight:700;color:${BRAND.sub};">${esc(item.communityName)} ${verified}</td></tr></table>` : '';
  const heading = `<h3 style="margin:0 0 8px;font-family:${FONT.display};font-size:22px;font-weight:800;line-height:1.1;letter-spacing:-.02em;color:${BRAND.ink};"><a href="${esc(item.url)}" style="color:${BRAND.ink};text-decoration:none;">${esc(item.title)}</a></h3>`;
  const title = kind === 'event' && item.dateDay && item.dateMonth
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;margin:0 0 12px;"><tr><td valign="top" width="54" style="padding-right:12px;"><table role="presentation" width="42" cellpadding="0" cellspacing="0" style="text-align:center;border:2px solid ${BRAND.border};background:${BRAND.cream};"><tr><td style="background:${BRAND.gold};border-bottom:2px solid ${BRAND.border};padding:3px 2px;font-family:${FONT.mono};font-size:10px;font-weight:700;color:${BRAND.ink};">${esc(item.dateMonth)}</td></tr><tr><td style="padding:3px 2px;font-family:${FONT.display};font-size:22px;font-weight:800;color:${BRAND.ink};">${esc(item.dateDay)}</td></tr></table></td><td valign="top">${heading}</td></tr></table>`
    : kind === 'community' ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;margin:0 0 12px;"><tr><td width="60" valign="top">${avatar}</td><td valign="middle">${heading}${verified}</td></tr></table>` : heading;
  const metadata = kind === 'event'
    ? [item.dateLabel, item.location].filter(Boolean)
    : [item.school, item.category, typeof item.memberCount === 'number' ? `${item.memberCount.toLocaleString('en-NG')} member${item.memberCount === 1 ? '' : 's'}` : ''].filter(Boolean);
  const details = metadata.length ? metadata.map(s=>`<p style="margin:0 0 5px;font-size:14px;line-height:1.55;color:${BRAND.sub};">${esc(s!)}</p>`).join('') : `<p style="margin:0;font-size:14px;line-height:1.55;color:${BRAND.sub};">${esc(item.detail)}</p>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;border:2px solid ${BRAND.border};table-layout:fixed;background:#ffffff;box-shadow:4px 4px 0 ${BRAND.ink};">
    ${media}<tr><td style="padding:20px;overflow-wrap:anywhere;">${host}${title}${details}
    ${item.description ? `<p style="margin:12px 0 0;font-size:14px;line-height:1.6;color:${BRAND.sub};">${esc(item.description.slice(0, 180))}</p>` : ''}
    <p style="margin:14px 0 16px;font-size:12px;font-weight:600;line-height:1.5;color:${BRAND.purple};">${esc(item.reason)}</p>
    ${button(kind === 'event' ? 'View event' : 'Explore community', item.url)}
    </td></tr></table>`;
}

/** Curated cards have a plain-text equivalent; no remote images are needed to read the email. */
export function recommendationEmail(input: { name: string; events: EmailRecommendation[]; communities: EmailRecommendation[]; unsubscribeUrl: string }): EmailTemplate {
  const section = (title: string, items: EmailRecommendation[], kind: 'event' | 'community') => items.length ? `<h2 style="margin:30px 0 14px;font-family:${FONT.display};font-size:21px;font-weight:800;letter-spacing:-.02em;color:${BRAND.ink};">${esc(title)}</h2>` + items.map(item => recommendationCard(item, kind)).join('') : '';
  const sections = section('Events worth a look', input.events.slice(0, 3), 'event') + section('Find your people', input.communities.slice(0, 2), 'community');
  const textSection = (title: string, items: EmailRecommendation[]) => items.length ? title + '\n' + items.map(i=>[i.title,i.communityName,i.verified?'Verified community':'',i.detail,i.description,i.reason,i.url].filter(Boolean).join('\n')).join('\n\n') : '';
  return {
    subject: `You might be interested · ${BRAND.name}`,
    unsubscribeUrl: input.unsubscribeUrl,
    text: [`Hi ${firstName(input.name)},`, 'A few new events and communities that fit your interests, skills or school.', textSection('Events worth a look', input.events.slice(0,3)), textSection('Find your people', input.communities.slice(0,2)), 'At most one recommendation email every seven days. Nothing relevant? We stay quiet.', `Unsubscribe: ${input.unsubscribeUrl}`, textFooter()].filter(Boolean).join('\n\n'),
    html: shell({ chip: {label:'Picked for you', bg:BRAND.lime}, preheader:'A few relevant events and communities. A little discovery, at your pace.', heading:'You might be interested', bodyHtml:`<p style="margin:0 0 14px;">Hi ${esc(firstName(input.name))},</p><p style="margin:0 0 14px;">Your next good connection could start here. These picks match your interests, skills or school.</p>${sections}`, unsubscribeUrl:input.unsubscribeUrl }),
  };
}

/** Congratulations email sent the moment a verified certificate is issued. */
export function certificateEarnedEmail(name: string, eventTitle: string, communityName: string, verifyUrl: string): EmailTemplate {
  return categoryEmail('CONGRATS', {
    name,
    subject: `You earned a certificate for ${eventTitle}`,
    heading: 'Your certificate is ready',
    message: `Congratulations! ${communityName} has issued you a verified certificate for "${eventTitle}".\n\nIt’s already on your ${config.brandName} profile. Anyone you share it with can check it’s genuine by scanning its QR code.`,
    ctaLabel: 'View and share your certificate',
    ctaUrl: verifyUrl,
  });
}

export function communityAccessCodeEmail(name: string, code: string): EmailTemplate {
  const subject = `Your ${config.brandName} school email code`;
  const text = `Hi ${firstName(name)},\n\nYour school email code is: ${code}\n\nEnter it on ${config.brandName} to confirm your school email for your request to start a community. It expires in 15 minutes. If you didn't ask for it, you can ignore this email.\n\n${textFooter()}`;
  const html = shell({
    chip: { label: 'Start a community', bg: CATEGORY.CONFIRMATION.chipBg },
    preheader: `Your code is ${code}`,
    heading: 'Confirm your school email',
    bodyHtml: `<p style="margin:0 0 14px;">Hi ${esc(firstName(name))},</p>
      <p style="margin:0 0 14px;">Enter this code on ${esc(BRAND.name)} to confirm your school email. It’s part of your request to start a community.</p>
      <div style="display:inline-block;margin:4px 0 2px;padding:16px 20px;background:${BRAND.lime};border:2px solid ${BRAND.border};box-shadow:4px 4px 0 ${BRAND.ink};">
        <p style="font-family:${FONT.mono};font-size:30px;line-height:1;font-weight:700;letter-spacing:8px;color:${BRAND.ink};margin:0;">${esc(code)}</p>
      </div>`,
    note: 'This code expires in 15 minutes. If you didn’t request it, you can ignore this email.',
  });
  return { subject, text, html };
}

export function chapterCodeEmail(name: string, code: string, organization: string): EmailTemplate {
  const subject = `Your ${config.brandName} chapter code`;
  const text = `Hi ${firstName(name)},\n\nYour code is: ${code}\n\nEnter it on ${config.brandName} to confirm this email for your ${organization} campus chapter. It expires in 15 minutes. If you didn't ask for it, you can ignore this email.`;
  const html = shell({
    chip: { label: 'Campus chapter', bg: CATEGORY.CONFIRMATION.chipBg },
    preheader: `Your code is ${code}`,
    heading: 'Confirm your program email',
    bodyHtml: `<p style="margin:0 0 14px;">Hi ${esc(firstName(name))},</p>
      <p style="margin:0 0 14px;">Enter this code on ${esc(BRAND.name)} to confirm this email for your ${esc(organization)} campus chapter.</p>
      <div style="display:inline-block;margin:4px 0 2px;padding:16px 20px;background:${BRAND.lime};border:2px solid ${BRAND.border};box-shadow:4px 4px 0 ${BRAND.ink};">
        <p style="font-family:${FONT.mono};font-size:30px;line-height:1;font-weight:700;letter-spacing:8px;color:${BRAND.ink};margin:0;">${esc(code)}</p>
      </div>`,
    note: 'This code expires in 15 minutes. If you didn’t request it, you can ignore this email.',
  });
  return { subject, text, html };
}

export function verificationEmailTemplate(name: string, verificationUrl: string): EmailTemplate {
  const subject = `Confirm your ${config.brandName} email`;
  const text = `Hi ${firstName(name)},\n\nConfirm your email to finish setting up your ${config.brandName} account. Visit:\n${verificationUrl}\n\nIf you did not create this account, you can ignore this email.\n\n${textFooter()}`;
  const html = shell({
    chip: { label: 'Account', bg: BRAND.lime },
    preheader: 'One tap to confirm it’s you',
    heading: 'Confirm your email',
    bodyHtml: `<p style="margin:0 0 14px;">Hi ${esc(firstName(name))},</p>
      <p style="margin:0 0 14px;">Tap the button to confirm this is your email. You need a confirmed email to get certificates and start a community.</p>`,
    ctaLabel: 'Confirm my email',
    ctaUrl: verificationUrl,
    note: 'Button not working? Copy this link into your browser: ' + verificationUrl + '. If you didn’t sign up, you can ignore this email.',
  });
  return { subject, text, html };
}

/**
 * Sent once the email is confirmed: straight after a Google sign-up (Google has confirmed it), or when
 * someone who signed up with a password taps the link in the confirm email. Says hello and where to start.
 */
export function welcomeEmailTemplate(name: string, opts: { viaGoogle?: boolean } = {}): EmailTemplate {
  const googleNote = opts.viaGoogle ? 'You signed up with Google. To also sign in with a password, set one in Settings.' : '';
  const site = config.frontendUrl.replace(/\/+$/, '');
  const subject = `Welcome to ${config.brandName}`;
  const text = `Hi ${firstName(name)},\n\nWelcome to ${config.brandName}. Find campus events, register in a tap, get scanned in at the door, and collect a stamp on your profile for every event you attend. When an organizer offers a certificate, it shows on your profile once it's issued.\n\nFind your first event: ${site}/events\nJoin your clubs: ${site}/communities\n\n${googleNote ? googleNote + '\n\n' : ''}${textFooter()}`;
  const html = shell({
    chip: { label: 'Welcome', bg: BRAND.lime },
    preheader: 'Here’s where to start',
    heading: `Welcome to ${BRAND.name}`,
    bodyHtml: `<p style="margin:0 0 14px;">Hi ${esc(firstName(name))},</p>
      <p style="margin:0 0 14px;">Find campus events, register in a tap, get scanned in at the door, and collect a stamp on your profile for every event you attend.</p>
      <p style="margin:0 0 14px;">When an organizer offers a certificate, it shows on your profile once it’s issued. Join your clubs to hear about their events first: <a href="${esc(site + '/communities')}" style="color:${BRAND.purple};font-weight:600;">browse communities</a>.</p>`,
    ctaLabel: 'Find your first event',
    ctaUrl: `${site}/events`,
    ...(googleNote ? { note: googleNote } : {}),
  });
  return { subject, text, html };
}

export function passwordResetEmailTemplate(name: string, resetUrl: string): EmailTemplate {
  const subject = `Reset your ${config.brandName} password`;
  const text = `Hi ${firstName(name)},\n\nReset your password using this link:\n${resetUrl}\n\nThe link expires in ${Math.round(config.resetTokenTtlMs / 60000)} minutes. If you didn't ask for this, ignore this email and your password stays the same.\n\n${textFooter()}`;
  const html = shell({
    chip: { label: 'Security', bg: BRAND.gold },
    preheader: `Reset your ${config.brandName} password`,
    heading: 'Reset your password',
    bodyHtml: `<p style="margin:0 0 14px;">Hi ${esc(firstName(name))},</p>
      <p style="margin:0 0 6px;">Someone asked to reset your ${esc(BRAND.name)} password. If it was you, tap below to choose a new one.</p>`,
    ctaLabel: 'Choose a new password',
    ctaUrl: resetUrl,
    note: `Didn’t ask for this? Ignore this email and your password stays the same. The link expires in ${Math.round(config.resetTokenTtlMs / 60000)} minutes.`,
  });
  return { subject, text, html };
}

export type EmailAttachment = { filename: string; content: Buffer; contentType?: string };

/** "Kintriva <hi@x.com>" or "hi@x.com" -> name and address. */
export function parseSender(from: string): { name?: string; email: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from);
  if (m) return { ...(m[1].trim() ? { name: m[1].trim() } : {}), email: m[2].trim() };
  return { email: from.trim() };
}

async function sendViaApi(provider: 'brevo' | 'resend', to: string, template: EmailTemplate, attachments: EmailAttachment[] | undefined, messageId: string | undefined) {
  const headers: Record<string, string> = {};
  if (template.unsubscribeUrl) { headers['List-Unsubscribe'] = `<${template.unsubscribeUrl}>`; headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click'; }
  if (messageId) headers['Message-ID'] = messageId;
  const files = (attachments ?? []).map((a) => ({ name: a.filename, content: a.content.toString('base64') }));
  const sender = parseSender(config.emailFrom);
  const request = provider === 'brevo'
    ? { url: 'https://api.brevo.com/v3/smtp/email', auth: { 'api-key': String(config.brevoApiKey) } as Record<string, string>, body: {
        sender, to: [{ email: to }], subject: template.subject, htmlContent: template.html, textContent: template.text,
        ...(Object.keys(headers).length ? { headers } : {}), ...(files.length ? { attachment: files } : {}) } }
    : { url: 'https://api.resend.com/emails', auth: { Authorization: `Bearer ${config.resendApiKey}` } as Record<string, string>, body: {
        from: config.emailFrom, to: [to], subject: template.subject, html: template.html, text: template.text,
        ...(Object.keys(headers).length ? { headers } : {}), ...(files.length ? { attachments: files.map((f) => ({ filename: f.name, content: f.content })) } : {}) } };
  const res = await fetch(request.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...request.auth },
    body: JSON.stringify(request.body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300);
    throw new Error(`Email provider refused the message (${res.status})${detail ? `: ${detail}` : ''}`);
  }
}

export async function sendEmail(to: string, template: EmailTemplate, attachments?: EmailAttachment[], delivery?: { messageId?: string; requireConfigured?: boolean }) {
  if (apiProvider) { await sendViaApi(apiProvider, to, template, attachments, delivery?.messageId); return; }
  if (!transporter) {
    if (delivery?.requireConfigured) throw new Error('Email delivery is not configured');
    console.warn(`Email disabled: missing SMTP host. Skipping send to ${to}.`);
    return;
  }

  const result = await transporter.sendMail({
    from: config.emailFrom,
    to,
    subject: template.subject,
    ...(delivery?.messageId ? { messageId: delivery.messageId } : {}),
    text: template.text,
    html: template.html,
    ...(template.unsubscribeUrl ? { headers: { 'List-Unsubscribe': `<${template.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}),
    ...(attachments?.length ? { attachments } : {}),
  });
  if (delivery?.requireConfigured && (!result.accepted?.length || result.rejected?.length)) throw new Error('Email was not accepted by the provider');
}

/** Verify the SMTP connection/credentials without sending an email. */
export async function verifyEmailTransport(): Promise<boolean> {
  if (apiProvider) return true;
  if (!transporter) return false;
  await transporter.verify();
  return true;
}
