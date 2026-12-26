import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { EventRegistrationModel } from '../../models/event-registration.model';
import { EventVolunteerModel } from '../../models/event-volunteer.model';
import { currentEventDay, dayKeyOf, isMultiDayEvent, recalcEventCounters, requiredAttendanceDays, scheduledDayEnd, type MultiDayEventLike } from './event-shared';

/**
 * The event team is registered for the event too: putting someone on the team gives them a place (and
 * a pass), without taking an attendee's seat, and "Mark here" is their check-in and check-out. Someone
 * who registered before joining the team keeps their own registration.
 */
type TeamEvent = { _id: unknown; communityId: unknown } & MultiDayEventLike;

/** The date key (YYYY-MM-DD, event time zone) of day n (1-based) of a multi-day event. */
export function teamDayKey(event: MultiDayEventLike, n: number) {
  const agenda = event.days?.[n - 1]?.date;
  if (agenda) return dayKeyOf(new Date(agenda), event.timezone);
  if (!event.startDate) return null;
  return dayKeyOf(new Date(new Date(event.startDate).getTime() + (n - 1) * 86_400_000), event.timezone);
}

/** Today's day on a multi-day event (its date key), or null when today isn't one of its days. */
export function teamDayToday(event: MultiDayEventLike, now = new Date()) {
  return currentEventDay(event, now) > 0 ? dayKeyOf(now, event.timezone) : null;
}

/**
 * Whether a team member has earned the team stamp and certificate: marked as here, and on a multi-day
 * event marked on as many days as attendees must come (the event's minimum, or every day).
 */
export function teamQualifies(event: MultiDayEventLike, row: { presentAt?: Date | null; presentDays?: string[] | null }) {
  if (!row.presentAt) return false;
  if (!isMultiDayEvent(event)) return true;
  return (row.presentDays?.length ?? 0) >= requiredAttendanceDays(event);
}

const ACTIVE = ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE'];

export async function ensureTeamRegistration(event: TeamEvent, userId: unknown) {
  const eventId = String(event._id);
  if (!mongoose.isValidObjectId(eventId)) return;
  const existing = await EventRegistrationModel.findOne({ eventId, userId });
  if (existing && ACTIVE.includes(existing.status)) return;
  if (existing) {
    // Waiting for a place or for approval, cancelled, or declined: being on the team settles it.
    if (['CANCELLED', 'REJECTED'].includes(existing.status)) existing.registrationType = 'TEAM';
    existing.status = 'CONFIRMED';
    existing.qrToken = existing.qrToken || randomUUID();
    existing.registeredAt = new Date();
    await existing.save();
  } else {
    await EventRegistrationModel.create({ eventId, communityId: event.communityId, userId, registrationType: 'TEAM', status: 'CONFIRMED', qrToken: randomUUID() })
      .catch((error: { code?: number }) => { if (error?.code !== 11000) throw error; });
  }
  await recalcEventCounters(eventId);
}

/** "Mark here" (or their first scan at the door): checks them in, unless they already scanned their own pass. */
export async function teamCheckIn(event: TeamEvent, userId: unknown, at = new Date(), dayKey?: string | null) {
  await ensureTeamRegistration(event, userId);
  await EventRegistrationModel.updateOne({ eventId: event._id, userId, status: 'CONFIRMED', checkInAt: null }, { $set: { status: 'CHECKED_IN', checkInAt: at } });
  if (!isMultiDayEvent(event)) return;
  // Multi-day: the mark is today's check-in, alongside any scan of their own pass on another day.
  // A day marked afterwards (they forgot on the day) is recorded on that day, at its scheduled end.
  const day = dayKey ?? dayKeyOf(at, event.timezone);
  const when = day === dayKeyOf(at, event.timezone) ? at : new Date(scheduledDayEnd(event, day) ?? at.getTime());
  await EventRegistrationModel.updateOne(
    { eventId: event._id, userId, 'attendanceDays.day': { $ne: day } },
    { $push: { attendanceDays: { day, checkInAt: when, checkOutAt: null, minutes: 0 } } },
  );
}

/** Taking "Here" off undoes only the check-in that the mark made, never a scan of their own pass. */
export async function undoTeamCheckIn(event: TeamEvent, userId: unknown, day?: string | null) {
  const eventId = event._id;
  if (isMultiDayEvent(event) && day) {
    await EventRegistrationModel.updateOne({ eventId, userId, registrationType: 'TEAM' }, { $pull: { attendanceDays: { day, checkOutAt: null } } });
    const left = await EventRegistrationModel.findOne({ eventId, userId, registrationType: 'TEAM' }).select('attendanceDays').lean();
    if (left && (left.attendanceDays ?? []).length) return;
  }
  await EventRegistrationModel.updateOne({ eventId, userId, registrationType: 'TEAM', status: 'CHECKED_IN', checkOutAt: null }, { $set: { status: 'CONFIRMED', checkInAt: null } });
}

/** Taken off the team before coming: the place the team gave them goes too. Their own registration stays. */
export async function dropTeamRegistration(eventId: unknown, userId: unknown) {
  const r = await EventRegistrationModel.deleteOne({ eventId, userId, registrationType: 'TEAM', status: 'CONFIRMED', checkInAt: null });
  if (r.deletedCount) await recalcEventCounters(String(eventId));
}

/**
 * At finalize (or when marked after it): everyone on the team marked as here counts as having attended
 * the whole event, checked out at the end. Returns how many records were settled.
 */
export async function settleTeamAttendance(event: TeamEvent, onlyUserId?: unknown) {
  const team = await EventVolunteerModel.find({ eventId: event._id, presentAt: { $ne: null }, ...(onlyUserId ? { userId: onlyUserId } : {}) })
    .select('userId presentAt presentDays').lean();
  const multiDay = isMultiDayEvent(event);
  if (!team.length) return 0;
  const now = Date.now();
  const end = new Date(Math.min(event.endDate ? new Date(event.endDate).getTime() : now, now));
  const start = event.startDate ? new Date(event.startDate).getTime() : null;
  const minutes = start !== null ? Math.max(0, Math.round((end.getTime() - start) / 60_000)) : 0;
  let settled = 0;
  for (const t of team) {
    await ensureTeamRegistration(event, t.userId);
    const registration = await EventRegistrationModel.findOne({ eventId: event._id, userId: t.userId });
    if (!registration) continue;
    registration.checkInAt = registration.checkInAt ?? t.presentAt ?? end;
    registration.checkOutAt = registration.checkOutAt ?? end;
    if (multiDay) {
      // Each day they were marked counts as a day attended, checked out at that day's scheduled end.
      const entries = [...(registration.attendanceDays ?? [])];
      for (const day of t.presentDays ?? []) {
        let entry = entries.find((d) => d.day === day);
        if (!entry) { entry = { day, checkInAt: t.presentAt ?? end, checkOutAt: null, minutes: 0 } as typeof entries[number]; entries.push(entry); }
        if (!entry.checkOutAt) {
          const close = scheduledDayEnd(event, day);
          entry.checkOutAt = new Date(Math.max(close ?? end.getTime(), entry.checkInAt ? new Date(entry.checkInAt).getTime() : 0));
          entry.minutes = entry.checkInAt ? Math.max(0, Math.round((entry.checkOutAt.getTime() - new Date(entry.checkInAt).getTime()) / 60_000)) : 0;
        }
      }
      registration.attendanceDays = entries as typeof registration.attendanceDays;
      registration.markModified('attendanceDays');
      const qualifies = teamQualifies(event, t);
      registration.status = qualifies ? 'COMPLETED' : 'PARTIAL_ATTENDANCE';
      registration.attendanceMinutes = entries.reduce((sum, d) => sum + (d.minutes ?? 0), 0);
      registration.certificateEligible = qualifies;
      await registration.save();
      settled++;
      continue;
    }
    registration.status = 'COMPLETED';
    registration.attendanceMinutes = Math.max(registration.attendanceMinutes ?? 0, minutes);
    registration.certificateEligible = true;
    await registration.save();
    settled++;
  }
  await recalcEventCounters(String(event._id));
  return settled;
}
