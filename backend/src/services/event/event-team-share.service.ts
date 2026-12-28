import { randomBytes, timingSafeEqual } from 'node:crypto';
import { eventSharePath } from '../../utils/event-short-link';
import { EventModel } from '../../models/event.model';
import { EventVolunteerModel } from '../../models/event-volunteer.model';
import { CommunityModel } from '../../models/community.model';
import { requireEditableEvent } from './event-core.service';
import { aiChat, isAiConfigured, parseJsonLoose } from '../ai-provider';

/** "Amina Bello Yusuf" → "Amina B.": enough for helpers to find themselves, not a full name list. */
export function shortName(full: string) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Team member';
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

const sameToken = (a: string, b: string) => {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** The organizer's switch for the team link: read it, make one (or a new one), or switch it off. */
export async function manageTeamShareLink(eventId: string, actorId: string, action: unknown) {
  await requireEditableEvent(eventId, actorId);
  const event = await EventModel.findById(eventId).select('+teamShareToken slug');
  if (!event) throw new Error('Event not found');
  if (action === 'off') event.teamShareToken = '';
  else if (action === 'reset' || (action === 'create' && !event.teamShareToken)) event.teamShareToken = randomBytes(12).toString('base64url');
  if (event.isModified('teamShareToken')) await event.save();
  return { slug: event.slug, token: event.teamShareToken || null };
}

/** The team list behind the secret link: shortened names, duties, notes and arrival times. */
export async function publicTeamList(slug: string, token: unknown) {
  const key = typeof token === 'string' ? token.trim() : '';
  const event = await EventModel.findOne({ slug, deletedAt: null }).select('+teamShareToken title startDate endDate timezone venue mode communityId status').lean() as any;
  if (!event || !key || !event.teamShareToken || !sameToken(key, String(event.teamShareToken))) throw new Error('This team link is not valid. Ask the organizer for the current one.');
  const [rows, community] = await Promise.all([
    EventVolunteerModel.find({ eventId: event._id }).select('fullName duty dutyNote reportAt').sort({ duty: 1, fullName: 1 }).lean(),
    CommunityModel.findById(event.communityId).select('name').lean() as any,
  ]);
  return {
    event: {
      title: event.title, startDate: event.startDate ?? null, endDate: event.endDate ?? null, timezone: event.timezone || 'Africa/Lagos',
      venue: event.mode === 'VIRTUAL' ? 'Online' : (event.venue ?? ''), communityName: community?.name ?? '',
    },
    team: rows.map((r) => ({ name: shortName(r.fullName), duty: r.duty || '', note: r.dutyNote || '', reportAt: r.reportAt ?? null })),
  };
}

export type EventCaptions = { whatsapp: string; x: string; instagram: string; source: 'ai' | 'template' };

function when(d: Date | null | undefined, tz: string) {
  if (!d) return '';
  try { return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(d)); }
  catch { return new Date(d).toUTCString(); }
}

/** Three ready-to-post captions for an event, written from its own details (template if AI is off or fails). */
export async function eventCaptions(eventId: string, actorId: string, origin: string): Promise<EventCaptions> {
  const event = await requireEditableEvent(eventId, actorId) as any;
  const community = await CommunityModel.findById(event.communityId).select('name').lean() as any;
  const tz = event.timezone || 'Africa/Lagos';
  const link = `${origin.replace(/\/$/, '')}${eventSharePath(String(event.slug))}`;
  const where = event.mode === 'VIRTUAL' ? 'Online' : (event.venue || '');
  const date = when(event.startDate, tz);
  const host = community?.name ?? '';
  const about = String(event.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 600);
  const external = event.attendanceSource === 'EXTERNAL';
  const cert = Boolean(event.certificateEnabled) && !external;
  // Outside listings register on another site. Captions never promise free registration, since ticketing may come.
  const cta = external ? 'Details and registration' : 'Register on Kintriva';
  const igEnd = external ? 'Details and registration: link in bio.' : 'Register on Kintriva, link in bio.';
  const template: EventCaptions = {
    whatsapp: [`*${event.title}*`, [date, where].filter(Boolean).join(' · '), about ? about.slice(0, 180) : '', cert ? 'Certificate for attendees who check in and out.' : '', `${cta}: ${link}`].filter(Boolean).join('\n'),
    x: `${event.title}${date ? `, ${date}` : ''}${where ? ` at ${where}` : ''}. ${host ? `Hosted by ${host}. ` : ''}${cta}: ${link}`.slice(0, 280),
    instagram: [`${event.title}`, [date, where].filter(Boolean).join(' · '), about ? about.slice(0, 300) : '', host ? `Hosted by ${host}.` : '', igEnd].filter(Boolean).join('\n\n'),
    source: 'template',
  };
  if (!isAiConfigured()) return template;
  try {
    const content = await aiChat({
      temperature: 0.8,
      jsonMode: true,
      messages: [
        {
          role: 'system',
          content:
            'You write short, friendly posts that invite university students in Nigeria to a campus event. ' +
            'Respond ONLY with a JSON object: { "whatsapp": string, "x": string, "instagram": string }. ' +
            'Use only the facts given: never invent prizes, speakers, food, numbers, topics, activities or benefits that the About text does not state; if About is short, keep the post short. Plain English, warm, no hashtags spam (at most 2 on Instagram), at most 2 emoji per post. ' +
            '"whatsapp": 3 to 6 short lines, the title in *asterisks*, date and place on one line, end with the exact link. ' +
            '"x": one post under 260 characters including the exact link. ' +
            `"instagram": 2 short paragraphs and end with "${igEnd}" (no link).` +
            ' Never say the event or registration is free.' +
            (external ? ' Registration happens on another site, so never say registration is on Kintriva.' : ''),
        },
        {
          role: 'user',
          content: [`Title: ${event.title}`, `When: ${date || 'not set'}`, `Where: ${where || 'not set'}`, `Host: ${host || 'a student community'}`,
            `Certificate for attendees: ${cert ? 'yes' : 'no'}`, `Link: ${link}`, about ? `About: ${about}` : ''].filter(Boolean).join('\n'),
        },
      ],
    });
    const parsed = parseJsonLoose<{ whatsapp?: string; x?: string; instagram?: string }>(content);
    const clean = (v: unknown, max: number) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
    const out = { whatsapp: clean(parsed?.whatsapp, 900), x: clean(parsed?.x, 280), instagram: clean(parsed?.instagram, 1200) };
    // The registration link must survive the rewrite; without it the post is useless.
    if (!out.whatsapp.includes(link)) out.whatsapp = out.whatsapp ? `${out.whatsapp}\n${link}` : template.whatsapp;
    if (!out.x.includes(link)) out.x = template.x;
    return { whatsapp: out.whatsapp, x: out.x, instagram: out.instagram || template.instagram, source: 'ai' };
  } catch {
    return template;
  }
}

/**
 * The organizer's share message: what people send when they share the event from its page. Plain text,
 * up to 1,200 characters, with control characters removed; '' goes back to the default message.
 */
export async function setShareCaption(eventId: string, actorId: string, caption: unknown) {
  const event = await requireEditableEvent(eventId, actorId) as any;
  const text = String(caption ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim();
  if (text.length > 1200) throw new Error('Keep the share message under 1,200 characters.');
  event.shareCaption = text;
  await event.save();
  return { shareCaption: text };
}
