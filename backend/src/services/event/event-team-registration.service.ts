import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { EventRegistrationModel } from '../../models/event-registration.model';
import { EventVolunteerModel } from '../../models/event-volunteer.model';
import { recalcEventCounters } from './event-shared';

/**
 * The event team is registered for the event too: putting someone on the team gives them a place (and
 * a pass), without taking an attendee's seat, and "Mark here" is their check-in and check-out. Someone
 * who registered before joining the team keeps their own registration.
 */
type TeamEvent = { _id: unknown; communityId: unknown; startDate?: Date | null; endDate?: Date | null };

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
export async function teamCheckIn(event: TeamEvent, userId: unknown, at = new Date()) {
  await ensureTeamRegistration(event, userId);
  await EventRegistrationModel.updateOne({ eventId: event._id, userId, status: 'CONFIRMED', checkInAt: null }, { $set: { status: 'CHECKED_IN', checkInAt: at } });
}

/** Taking "Here" off undoes only the check-in that the mark made, never a scan of their own pass. */
export async function undoTeamCheckIn(eventId: unknown, userId: unknown) {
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
    .select('userId presentAt').lean();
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
    registration.status = 'COMPLETED';
    registration.attendanceMinutes = Math.max(registration.attendanceMinutes ?? 0, minutes);
    registration.certificateEligible = true;
    await registration.save();
    settled++;
  }
  await recalcEventCounters(String(event._id));
  return settled;
}
