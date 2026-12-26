import mongoose from 'mongoose';
import { EventModel } from '../../models/event.model';
import { EventRegistrationModel } from '../../models/event-registration.model';
import { EventMemoryModel } from '../../models/event-memory.model';
import { CertificateModel } from '../../models/certificate.model';
import { CommunityModel } from '../../models/community.model';
import { UserModel } from '../../models/user.model';
import { createNotification } from '../notification.service';
import { registrationShowsAttendance } from './event-memory.service';

/** Kintriva's students are in Nigeria, so "today" and the morning send time follow Lagos. */
const ZONE = 'Africa/Lagos';
const ZONE_OFFSET_MS = 60 * 60 * 1000;
/** Alerts go out from this hour of the Lagos morning, never in the night. */
const SEND_FROM_HOUR = 8;

/** Today's month, day and year in Lagos. */
export function lagosToday(now = new Date()) {
  const local = new Date(now.getTime() + ZONE_OFFSET_MS);
  return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate(), hour: local.getUTCHours() };
}

/** Events that started on this calendar day (Lagos) in an earlier year. */
async function anniversaryEvents(now = new Date(), eventIds?: mongoose.Types.ObjectId[]) {
  const t = lagosToday(now);
  const match: Record<string, unknown> = {
    deletedAt: null,
    startDate: { $ne: null, $lt: new Date(Date.UTC(t.year, 0, 1) - ZONE_OFFSET_MS) },
    status: { $ne: 'DRAFT' },
    cancellationReason: { $in: ['', null] },
    $expr: {
      $and: [
        { $eq: [{ $month: { date: '$startDate', timezone: ZONE } }, t.month] },
        { $eq: [{ $dayOfMonth: { date: '$startDate', timezone: ZONE } }, t.day] },
      ],
    },
  };
  if (eventIds) match._id = { $in: eventIds };
  return EventModel.find(match).select('title slug startDate communityId bannerImage gallery').lean();
}

function yearsAgo(start: Date | null | undefined, now = new Date()) {
  if (!start) return 0;
  return Math.max(1, lagosToday(now).year - lagosToday(new Date(start)).year);
}

/**
 * The events this person was at on this day in earlier years, each with their own photos from its
 * album (or the event's own pictures when they added none) and their certificate, if any.
 * Nobody else's photos or names go on it, so the card is safe to share.
 */
export async function myOnThisDay(userId: string, now = new Date()) {
  if (!mongoose.Types.ObjectId.isValid(userId)) return { items: [], enabled: true };
  const user = await UserModel.findById(userId).select('onThisDayAlerts').lean();
  const regs = await EventRegistrationModel.find({ userId, registrationType: { $ne: 'TEAM' } })
    .select('eventId checkInAt status attendanceDays').lean();
  const attended = regs.filter((r) => registrationShowsAttendance(r)).map((r) => r.eventId as mongoose.Types.ObjectId);
  if (!attended.length) return { items: [], enabled: user?.onThisDayAlerts !== false };
  const events = await anniversaryEvents(now, attended);
  if (!events.length) return { items: [], enabled: user?.onThisDayAlerts !== false };

  const ids = events.map((e) => e._id);
  const [photos, certificates, communities] = await Promise.all([
    EventMemoryModel.find({ userId, eventId: { $in: ids } }).sort({ createdAt: 1 }).select('eventId image').lean(),
    CertificateModel.find({ userId, eventId: { $in: ids }, status: 'VERIFIED' }).select('eventId serial type').lean(),
    CommunityModel.find({ _id: { $in: events.map((e) => e.communityId) } }).select('name slug').lean(),
  ]);
  const communityById = new Map(communities.map((c) => [String(c._id), c]));

  const items = events
    .sort((a, b) => new Date(b.startDate as Date).getTime() - new Date(a.startDate as Date).getTime())
    .map((e) => {
      const mine = photos.filter((p) => String(p.eventId) === String(e._id)).map((p) => p.image);
      const own = [...(e.gallery ?? []), ...(e.bannerImage ? [e.bannerImage] : [])];
      const cert = certificates.find((c) => String(c.eventId) === String(e._id));
      const community = communityById.get(String(e.communityId));
      return {
        eventId: String(e._id),
        title: e.title,
        slug: e.slug,
        startDate: e.startDate,
        yearsAgo: yearsAgo(e.startDate, now),
        communityName: community?.name ?? '',
        communitySlug: community?.slug ?? '',
        photos: (mine.length ? mine : own).slice(0, 4),
        photosAreMine: mine.length > 0,
        myPhotoCount: mine.length,
        certificate: cert ? { serial: cert.serial, type: cert.type } : null,
      };
    });
  return { items, enabled: user?.onThisDayAlerts !== false };
}

/**
 * Once a day, from 8 AM Lagos: one alert per person per event anniversary. The delivery key makes a
 * repeat run (or a second server) send nothing twice. People who turned these off get none.
 */
export async function sendOnThisDayAlerts(now = new Date()) {
  const t = lagosToday(now);
  if (t.hour < SEND_FROM_HOUR) return { sent: 0 };
  const events = await anniversaryEvents(now);
  let sent = 0;
  for (const event of events) {
    const regs = await EventRegistrationModel.find({ eventId: event._id, registrationType: { $ne: 'TEAM' } })
      .select('_id userId checkInAt status attendanceDays').lean();
    const there = regs.filter((r) => registrationShowsAttendance(r));
    if (!there.length) continue;
    const optedOut = new Set((await UserModel.find({ _id: { $in: there.map((r) => r.userId) }, onThisDayAlerts: false }).select('_id').lean()).map((u) => String(u._id)));
    const years = yearsAgo(event.startDate, now);
    for (const reg of there) {
      if (optedOut.has(String(reg.userId))) continue;
      await createNotification({
        userId: String(reg.userId),
        type: 'SYSTEM',
        title: `${years === 1 ? 'A year' : `${years} years`} ago today: ${event.title}`,
        body: 'See your photos and stamp from that day.',
        link: `/memories/on-this-day?event=${String(event._id)}`,
        deliveryKey: `on-this-day:${String(reg._id)}:${t.year}`,
      }).catch(() => undefined);
      sent += 1;
    }
  }
  return { sent };
}

/** The album alert goes out once the event has been over this long… */
const ALBUM_NUDGE_AFTER_MS = 2 * 60 * 60 * 1000;
/** …and not for events that ended longer ago than this (no surprise alerts for old events). */
const ALBUM_NUDGE_UNTIL_MS = 3 * 24 * 60 * 60 * 1000;
/** Lagos hours the album alert may go out in (8 AM to 9 PM). */
const ALBUM_NUDGE_HOURS = { from: 8, until: 21 };

/**
 * A few hours after an event ends, everyone who was there (and hasn't added photos yet) is told the
 * album is open. Each event is claimed once, so a second server or a repeat run sends nothing twice.
 */
export async function sendAlbumNudges(now = new Date()) {
  const t = lagosToday(now);
  if (t.hour < ALBUM_NUDGE_HOURS.from || t.hour >= ALBUM_NUDGE_HOURS.until) return { events: 0, sent: 0 };
  const latest = new Date(now.getTime() - ALBUM_NUDGE_AFTER_MS);
  const earliest = new Date(now.getTime() - ALBUM_NUDGE_UNTIL_MS);
  const events = await EventModel.find({
    deletedAt: null,
    albumNudgeSentAt: null,
    status: { $nin: ['DRAFT', 'CANCELLED'] },
    cancellationReason: { $in: ['', null] },
    $or: [
      { endDate: { $gte: earliest, $lte: latest } },
      { endDate: null, startDate: { $gte: earliest, $lte: latest } },
    ],
  }).select('_id title slug').limit(50).lean();
  let sent = 0;
  let claimed = 0;
  for (const event of events) {
    const claim = await EventModel.updateOne({ _id: event._id, albumNudgeSentAt: null }, { $set: { albumNudgeSentAt: now } });
    if (!claim.modifiedCount) continue;
    claimed += 1;
    const regs = await EventRegistrationModel.find({ eventId: event._id }).select('_id userId checkInAt status attendanceDays').lean();
    const there = regs.filter((r) => registrationShowsAttendance(r));
    if (!there.length) continue;
    const already = new Set((await EventMemoryModel.distinct('userId', { eventId: event._id })).map(String));
    for (const reg of there) {
      if (already.has(String(reg.userId))) continue;
      await createNotification({
        userId: String(reg.userId),
        type: 'SYSTEM',
        title: `The ${event.title} album is open`,
        body: 'You were there. Add your photos so everyone can see the day (up to 10).',
        link: `/events/${event.slug}#memories`,
        deliveryKey: `album-open:${String(reg._id)}`,
      }).catch(() => undefined);
      sent += 1;
    }
  }
  return { events: claimed, sent };
}

export function startOnThisDayScheduler(intervalMs = 60 * 60 * 1000) {
  const tick = () => {
    void sendOnThisDayAlerts().catch((error) => console.warn('[Kintriva] on-this-day alerts failed', error instanceof Error ? error.message : error));
    void sendAlbumNudges().catch((error) => console.warn('[Kintriva] album alerts failed', error instanceof Error ? error.message : error));
  };
  setTimeout(tick, 2 * 60 * 1000);
  return setInterval(tick, intervalMs);
}
