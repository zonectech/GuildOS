import { facilitatorUserIds,hasEventSpeakingCredit } from './event-facilitator.service';
import { ReputationActivityModel } from '../../models/reputation-activity.model';
import mongoose from 'mongoose';
import { EventSpeakerModel } from '../../models/event-speaker.model';
import { EventSponsorModel } from '../../models/event-sponsor.model';
import { EventVolunteerModel } from '../../models/event-volunteer.model';
import { EventModel } from '../../models/event.model';
import { authStore } from '../../store/auth-store';
import { awardReputation, speakerReputation } from '../reputation.service';
import { ensureNonEmpty, eventManagingCommunityIds, normalizeSpeakerDay, normalizeSectionKey } from './event-shared';
import { activeCommunityIds } from '../community-state-policy';
import { MembershipModel } from '../../models/membership.model';
import { createNotification } from '../notification.service';
import { categoryEmail, sendEmail } from '../../utils/email';
import { siteLink } from '../../utils/site-link';

/** Active members of the communities hosting this event: the only people who can work its door. */
async function hostMemberIds(event: { _id: unknown; communityId: unknown }) {
  const communityIds = await activeCommunityIds(await eventManagingCommunityIds(event));
  const rows = await MembershipModel.find({ communityId: { $in: communityIds }, status: 'ACTIVE' }).select('userId').lean();
  return [...new Set(rows.map((r: any) => String(r.userId)))];
}
import { requireEditableEvent } from './event-core.service';
import { dropTeamRegistration, ensureTeamRegistration, settleTeamAttendance, teamCheckIn, teamDayKey, teamDayToday, teamQualifies, undoTeamCheckIn } from './event-team-registration.service';
import { currentEventDay, eventTotalDays, isMultiDayEvent } from './event-shared';

/** Speaker links render as clickable hrefs on the public event page — http(s) only. */
function safeHttpUrl(value?: string): string {
  const v = value?.trim() ?? '';
  return /^https?:\/\//i.test(v) ? v : '';
}

export async function addEventSpeaker(
  eventId: string,
  actorId: string,
  input: { fullName?: string; title?: string; organization?: string; bio?: string; photo?: string; linkedinUrl?: string; userId?: string | null; speakerType?: string; day?: number | null; sectionKey?: string | null },
) {
  const event = await requireEditableEvent(eventId, actorId);
  ensureNonEmpty(input.fullName, 'Speaker name');

  let userId: string | null = null;
  if (input.userId) {
    const linked = await authStore.getPublicUserById(input.userId);
    if (!linked) throw new Error('Linked Kintriva user not found');
    userId = input.userId;
  }
  const speakerType = ['WORKSHOP', 'PANEL', 'GUEST', 'TRAINER'].includes(input.speakerType ?? '') ? input.speakerType : 'GUEST';

  return EventSpeakerModel.create({
    eventId,
    userId,
    speakerType,
    day: normalizeSpeakerDay(input.day),
    sectionKey: normalizeSectionKey(event, input.sectionKey),
    fullName: input.fullName!.trim(),
    title: input.title?.trim() ?? '',
    organization: input.organization?.trim() ?? '',
    bio: input.bio?.trim() ?? '',
    photo: input.photo?.trim() ?? '',
    linkedinUrl: safeHttpUrl(input.linkedinUrl),
  });
}

export async function updateEventSpeaker(
  eventId: string,
  speakerId: string,
  actorId: string,
  input: { fullName?: string; title?: string; organization?: string; bio?: string; photo?: string; linkedinUrl?: string; userId?: string | null; speakerType?: string; day?: number | null; sectionKey?: string | null },
) {
  const event = await requireEditableEvent(eventId, actorId);
  const speaker = await EventSpeakerModel.findOne({ _id: speakerId, eventId });
  if (!speaker) {
    throw new Error('Speaker not found');
  }

  if (input.day !== undefined) speaker.day = normalizeSpeakerDay(input.day);
  if (input.sectionKey !== undefined) speaker.sectionKey = normalizeSectionKey(event, input.sectionKey);
  if (input.fullName !== undefined) {
    ensureNonEmpty(input.fullName, 'Speaker name');
    speaker.fullName = input.fullName.trim();
  }
  if (input.title !== undefined) speaker.title = input.title.trim();
  if (input.organization !== undefined) speaker.organization = input.organization.trim();
  if (input.bio !== undefined) speaker.bio = input.bio.trim();
  if (input.photo !== undefined) speaker.photo = input.photo.trim();
  if (input.linkedinUrl !== undefined) speaker.linkedinUrl = safeHttpUrl(input.linkedinUrl);
  if (input.speakerType !== undefined && ['WORKSHOP', 'PANEL', 'GUEST', 'TRAINER'].includes(input.speakerType)) {
    speaker.speakerType = input.speakerType as 'WORKSHOP' | 'PANEL' | 'GUEST' | 'TRAINER';
  }
  if (input.userId !== undefined) {
    if (input.userId === null || input.userId === '') {
      speaker.userId = null;
    } else {
      const linked = await authStore.getPublicUserById(input.userId);
      if (!linked) throw new Error('Linked Kintriva user not found');
      speaker.userId = new mongoose.Types.ObjectId(input.userId);
    }
  }

  await speaker.save();
  // Late tagging: if the event is already finalized, award the newly linked speaker now.
  if (speaker.userId && (event.status === 'COMPLETED' || event.attendanceFinalizedAt)) {
    await awardEventSpeaker(speaker, event);
  }
  return speaker;
}

export async function searchSpeakerUsers(eventId: string, actorId: string, query: string) {
  await requireEditableEvent(eventId, actorId);
  return authStore.searchUsersForOrganizer(query, 10);
}

export async function awardEventSpeaker(
  speaker: { _id: mongoose.Types.ObjectId; userId: mongoose.Types.ObjectId | null; speakerType: 'WORKSHOP' | 'PANEL' | 'GUEST' | 'TRAINER' },
  event: { _id: mongoose.Types.ObjectId; title: string; communityId: mongoose.Types.ObjectId; days?:Array<{cancelled?:boolean;facilitators?:Array<{userId?:unknown}>}> },
) {
  if (!speaker.userId) return;
  const facilitator=facilitatorUserIds(event.days).includes(String(speaker.userId));
  if(facilitator ? await hasEventSpeakingCredit(event._id,speaker.userId) : await ReputationActivityModel.exists({userId:speaker.userId,type:'SPEAKER_CONTRIBUTION',referenceId:event._id}))return;
  await awardReputation({
    userId: speaker.userId.toString(),
    category: 'SPEAKER',
    type: 'SPEAKER_CONTRIBUTION',
    referenceId: facilitator ? event._id.toString() : speaker._id.toString(),
    communityId: event.communityId.toString(),
    scoreAwarded: speakerReputation(facilitator?'TRAINER':speaker.speakerType),
    description: `Spoke at ${event.title}`,
  });
}

/* ── The event team: community Volunteers and event helpers, each with a duty ───────────────── */

/** Ready-made duties; organizers may type their own too. Door is the one that matters to the scanner. */
export const TEAM_DUTIES = ['Door', 'Registration desk', 'Ushering', 'Tech and sound', 'Photos', 'Logistics'] as const;
export const COMMUNITY_VOLUNTEER_ROLE = 'Community volunteer';
export const EVENT_HELPER_ROLE = 'Event Helper';

type TeamRow = { _id: mongoose.Types.ObjectId; eventId: mongoose.Types.ObjectId; userId: mongoose.Types.ObjectId; fullName: string; role: string; duty?: string; dutyNote?: string; reportAt?: Date | null; presentAt?: Date | null; presentDays?: string[]; createdAt: Date };
const teamRow = (v: TeamRow) => ({
  _id: v._id.toString(), eventId: v.eventId.toString(), userId: v.userId.toString(), fullName: v.fullName, role: v.role,
  duty: v.duty ?? '', dutyNote: v.dutyNote ?? '', reportAt: v.reportAt ?? null, presentAt: v.presentAt ?? null, presentDays: v.presentDays ?? [], createdAt: v.createdAt,
});

const cleanDuty = (duty: unknown) => String(duty ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
const cleanNote = (note: unknown) => String(note ?? '').trim().slice(0, 200);
function cleanReportAt(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw new Error('Choose a valid arrival time');
  return d;
}

const whenText = (d: Date | null | undefined, timezone?: string, withDay = true) => (d
  ? new Date(d).toLocaleString('en-NG', { ...(withDay ? { weekday: 'short', day: 'numeric', month: 'short' } : {}), hour: 'numeric', minute: '2-digit', timeZone: timezone || 'Africa/Lagos' })
  : '');

/** The alert (and email) a team member gets: their job, when, when to arrive, and the organizer's word. */
async function notifyDuty(
  row: { _id: unknown; userId: unknown; duty?: string; dutyNote?: string; reportAt?: Date | null },
  event: { title: string; slug: string; startDate?: Date | null; timezone?: string },
  actorId: string,
) {
  const duty = row.duty || 'the event team';
  const parts = [
    event.startDate ? whenText(event.startDate, event.timezone) : '',
    row.reportAt ? `Arrive by ${whenText(row.reportAt, event.timezone, false)}` : '',
  ].filter(Boolean).join(' · ');
  const door = row.duty === 'Door' ? 'The door scanner is on the event page.' : '';
  const title = row.duty ? `You're on ${duty} for ${event.title}` : `You're on the team for ${event.title}`;
  const body = [parts ? `${parts}.` : '', row.dutyNote ?? '', door].filter(Boolean).join(' ');
  void emailDuty(String(row.userId), title, [parts ? `${parts}.` : '', row.dutyNote ? `From the organizer: ${row.dutyNote}` : '', door].filter(Boolean), event.slug);
  await createNotification({
    userId: String(row.userId), type: 'SYSTEM', actorId,
    title,
    body,
    link: `/events/${event.slug}`,
    // A new duty (or a changed one) is a new alert; the same duty again is not.
    deliveryKey: `duty:${String(row._id)}:${row.duty ?? ''}:${row.reportAt ? new Date(row.reportAt).getTime() : ''}:${row.dutyNote ?? ''}`.slice(0, 200),
  });
}

/** The same message by email, so people who don't open the app still know their job. Never blocks. */
async function emailDuty(userId: string, subject: string, lines: string[], slug: string) {
  try {
    const user = await authStore.getPublicUserById(userId);
    if (!user?.email) return;
    await sendEmail(user.email, categoryEmail('INFO', {
      name: user.fullName, subject, heading: subject,
      message: lines.join('\n\n') || 'The organizer added you to the event team.',
      ctaLabel: 'Open the event', ctaUrl: siteLink(`/events/${encodeURIComponent(slug)}`),
    }));
  } catch (error) {
    console.warn('[Kintriva] duty email failed:', error instanceof Error ? error.message : error);
  }
}

const eventEnded = (event: { status?: string; attendanceFinalizedAt?: Date | null }) => event.status === 'COMPLETED' || Boolean(event.attendanceFinalizedAt);

/** For the Team tab of a multi-day event: each day's date key, and which day today is (0 = none). */
export function eventTeamDays(event: Parameters<typeof isMultiDayEvent>[0]) {
  if (!isMultiDayEvent(event)) return null;
  const total = eventTotalDays(event);
  return { total, today: currentEventDay(event), keys: Array.from({ length: total }, (_, i) => teamDayKey(event, i + 1) ?? '') };
}

export async function listEventVolunteers(eventId: string, actorId: string) {
  const event = await requireEditableEvent(eventId, actorId);
  const volunteers = await EventVolunteerModel.find({ eventId }).sort({ createdAt: 1 }).lean();
  // Multi-day: "here" means here today; daysHere counts the days they were marked.
  const today = isMultiDayEvent(event) ? teamDayToday(event) : null;
  return volunteers.map((v) => ({
    ...teamRow(v as TeamRow),
    presentToday: isMultiDayEvent(event) ? Boolean(today && (v.presentDays ?? []).includes(today)) : Boolean(v.presentAt),
    daysHere: isMultiDayEvent(event) ? (v.presentDays ?? []).length : (v.presentAt ? 1 : 0),
  }));
}

export async function addEventVolunteer(
  eventId: string,
  actorId: string,
  input: { userId?: string; role?: string; duty?: string; dutyNote?: string; reportAt?: string | null },
) {
  const event = await requireEditableEvent(eventId, actorId);
  if (!input.userId) {
    throw new Error('Choose a Kintriva member to add as an event helper');
  }
  const user = await authStore.getPublicUserById(input.userId);
  if (!user) {
    throw new Error('Volunteer user not found');
  }

  // Helpers scan only while they are active members of a hosting community (requireEventScanner),
  // so adding anyone else would look done and then fail at the door.
  if (!(await hostMemberIds(event)).includes(String(input.userId))) {
    throw new Error(`${user.fullName || 'This person'} isn't a member of your community yet. Ask them to join it first`);
  }
  const existing = await EventVolunteerModel.findOne({ eventId, userId: input.userId });
  if (existing) {
    throw new Error(`${user.fullName || 'This person'} is already on the team for this event`);
  }

  const volunteer = await EventVolunteerModel.create({
    eventId,
    userId: input.userId,
    fullName: user.fullName,
    role: input.role?.trim() || EVENT_HELPER_ROLE,
    // Helpers have always been door people, so that is the default job.
    duty: input.duty === undefined ? 'Door' : cleanDuty(input.duty),
    dutyNote: cleanNote(input.dutyNote),
    reportAt: cleanReportAt(input.reportAt),
    addedBy: actorId,
  });

  // Added after the event: no alert. They get credit once an organizer marks them as having come.
  if (!eventEnded(event)) {
    await ensureTeamRegistration(event, input.userId);
    await notifyDuty(volunteer, event, actorId);
  }
  return teamRow(volunteer.toObject() as TeamRow);
}

/**
 * Gives one duty (with an optional note and arrival time) to several team members at once. Each one
 * whose job changed gets an alert saying what it is.
 */
export async function assignEventDuty(
  eventId: string,
  actorId: string,
  input: { ids?: unknown; duty?: unknown; dutyNote?: unknown; reportAt?: unknown },
) {
  const event = await requireEditableEvent(eventId, actorId);
  const ids = Array.isArray(input.ids) ? input.ids.map(String).filter((id) => mongoose.isValidObjectId(id)) : [];
  if (!ids.length) throw new Error('Choose who gets this duty');
  if (ids.length > 200) throw new Error('Choose at most 200 people at a time');
  const duty = cleanDuty(input.duty);
  const dutyNote = cleanNote(input.dutyNote);
  const reportAt = cleanReportAt(input.reportAt);
  const rows = await EventVolunteerModel.find({ eventId, _id: { $in: ids } });
  let changed = 0;
  for (const row of rows) {
    const same = row.duty === duty && row.dutyNote === dutyNote && String(row.reportAt ?? '') === String(reportAt ?? '');
    if (same) continue;
    row.duty = duty; row.dutyNote = dutyNote; row.reportAt = reportAt;
    await row.save();
    changed++;
    if (!eventEnded(event) && duty) await notifyDuty(row, event, actorId);
  }
  return { updated: changed };
}

/**
 * Marks team members as having come for their duty (or takes the mark off). Organizers do this when
 * they hand out tags; a helper's first scan at the door marks them too. Only marked people get the
 * helper credit, so the record shows who really helped. Marked after the event is finalized, the
 * credit is given at once; it is never taken back once given.
 */
export async function markEventTeamPresent(eventId: string, actorId: string, input: { ids?: unknown; present?: unknown; day?: unknown }) {
  const event = await requireEditableEvent(eventId, actorId);
  const ids = Array.isArray(input.ids) ? input.ids.map(String).filter((id) => mongoose.isValidObjectId(id)) : [];
  if (!ids.length) throw new Error('Choose who came');
  if (ids.length > 200) throw new Error('Choose at most 200 people at a time');
  const present = input.present !== false;
  if (present && event.startDate && Date.now() < new Date(event.startDate).getTime() - 6 * 60 * 60_000) {
    throw new Error('You can mark people as here on the day of the event');
  }
  const filter = { eventId, _id: { $in: ids } };
  const now = new Date();
  const multiDay = isMultiDayEvent(event);
  // Multi-day events get one mark per day: today's, or (once a day has passed) the day the organizer picks.
  let dayNumber = 0;
  let day: string | null = null;
  if (multiDay) {
    const today = currentEventDay(event, now);
    const ended = Boolean(event.endDate && now.getTime() > new Date(event.endDate).getTime()) || eventEnded(event);
    const latest = ended ? eventTotalDays(event) : today;
    dayNumber = input.day === undefined || input.day === null ? (today || latest) : Math.round(Number(input.day));
    if (!dayNumber || dayNumber < 1 || dayNumber > latest) throw new Error(latest ? `Choose a day from 1 to ${latest}` : 'You can mark people as here on the days of the event');
    day = teamDayKey(event, dayNumber);
    if (!day) throw new Error('This event has no dates to mark against');
  }
  let result: { modifiedCount: number };
  if (multiDay && day) {
    if (present) {
      await EventVolunteerModel.updateMany({ ...filter, presentAt: null }, { $set: { presentAt: now, presentBy: actorId } });
      result = await EventVolunteerModel.updateMany({ ...filter, presentDays: { $ne: day } }, { $addToSet: { presentDays: day } });
    } else {
      result = await EventVolunteerModel.updateMany(filter, { $pull: { presentDays: day } });
      await EventVolunteerModel.updateMany({ ...filter, presentDays: { $size: 0 } }, { $set: { presentAt: null, presentBy: null } });
    }
  } else {
    result = present
      ? await EventVolunteerModel.updateMany({ ...filter, presentAt: null }, { $set: { presentAt: now, presentBy: actorId } })
      : await EventVolunteerModel.updateMany(filter, { $set: { presentAt: null, presentBy: null, presentDays: [] } });
  }
  // "Here" is their check-in (and, at finalize, their check-out); taking it off undoes that check-in.
  const rows = await EventVolunteerModel.find(filter).select('userId presentAt').lean();
  for (const row of rows) {
    if (!present) await undoTeamCheckIn(event, row.userId, day);
    else if (!event.attendanceFinalizedAt) await teamCheckIn(event, row.userId, multiDay ? now : (row.presentAt ?? now), day);
  }
  if (present && eventEnded(event)) {
    const marked = (await EventVolunteerModel.find({ ...filter, presentAt: { $ne: null } }).lean()).filter((row) => teamQualifies(event, row));
    // Loaded here, not at the top, because the certificate service already depends on this one.
    const { issueTeamCertificates } = await import('./event-certificate.service.js');
    for (const row of marked) {
      await awardEventVolunteer(row as any, event as any);
      if (event.attendanceFinalizedAt) {
        await settleTeamAttendance(event, row.userId);
        await issueTeamCertificates(String(event._id), String(row.userId));
      }
    }
  }
  return { updated: result.modifiedCount, day: dayNumber };
}

/** A team member who scans at the door has plainly come. Hosts who aren't on the team are skipped. */
export async function markScannerPresent(eventId: unknown, userId: string) {
  const event = await EventModel.findOne({ _id: eventId }).select('_id communityId startDate endDate timezone days minimumAttendanceDays').lean();
  if (!event) return;
  const now = new Date();
  const first = await EventVolunteerModel.updateOne({ eventId, userId, presentAt: null }, { $set: { presentAt: now, presentBy: userId } });
  const day = isMultiDayEvent(event) ? teamDayToday(event, now) : null;
  const daily = day ? await EventVolunteerModel.updateOne({ eventId, userId, presentDays: { $ne: day } }, { $addToSet: { presentDays: day } }) : null;
  if (first.modifiedCount || daily?.modifiedCount) await teamCheckIn(event, userId, now);
}

/** Puts every Volunteer of the hosting communities on this event's team, ready to be given duties. */
export async function addCommunityVolunteers(eventId: string, actorId: string) {
  const event = await requireEditableEvent(eventId, actorId);
  const communityIds = await activeCommunityIds(await eventManagingCommunityIds(event));
  const members = await MembershipModel.find({ communityId: { $in: communityIds }, status: 'ACTIVE', role: 'VOLUNTEER' }).select('userId').lean();
  const userIds = [...new Set(members.map((m: any) => String(m.userId)))];
  const already = new Set((await EventVolunteerModel.find({ eventId, userId: { $in: userIds } }).select('userId').lean()).map((v) => String(v.userId)));
  const fresh = userIds.filter((id) => !already.has(id));
  const users = await authStore.getPublicUsersByIds(fresh);
  const nameOf = (id: string) => users.get(id)?.fullName ?? '';
  for (const userId of fresh) {
    await EventVolunteerModel.create({ eventId, userId, fullName: nameOf(userId), role: COMMUNITY_VOLUNTEER_ROLE, duty: '', addedBy: actorId })
      .catch(() => undefined);
    if (!eventEnded(event)) await ensureTeamRegistration(event, userId);
  }
  return { added: fresh.length, volunteers: userIds.length };
}

/** Other events of this community that had a team, newest first: where "Copy team" can copy from. */
export async function eventTeamSources(eventId: string, actorId: string) {
  const event = await requireEditableEvent(eventId, actorId);
  const others = await EventModel.find({ communityId: event.communityId, _id: { $ne: event._id }, deletedAt: null })
    .sort({ startDate: -1 }).limit(40).select('_id title startDate').lean();
  const counts = await EventVolunteerModel.aggregate([{ $match: { eventId: { $in: others.map((e) => e._id) } } }, { $group: { _id: '$eventId', n: { $sum: 1 } } }]);
  const countOf = new Map(counts.map((c: any) => [String(c._id), c.n as number]));
  return others.filter((e) => countOf.get(String(e._id))).slice(0, 12)
    .map((e) => ({ id: String(e._id), title: e.title, startDate: e.startDate ?? null, count: countOf.get(String(e._id)) ?? 0 }));
}

/**
 * Copies the people and their duties from a past event of the same community. People who have since
 * left the community are skipped (they could not scan); arrival times are not copied (new day).
 * Everyone copied gets an alert with their duty.
 */
export async function copyEventTeam(eventId: string, actorId: string, input: { fromEventId?: unknown }) {
  const event = await requireEditableEvent(eventId, actorId);
  const fromId = String(input.fromEventId ?? '');
  if (!mongoose.isValidObjectId(fromId)) throw new Error('Choose an event to copy from');
  const from = await EventModel.findOne({ _id: fromId, communityId: event.communityId, deletedAt: null }).select('_id').lean();
  if (!from) throw new Error('Choose one of your community\'s events to copy from');
  const members = new Set(await hostMemberIds(event));
  const source = await EventVolunteerModel.find({ eventId: fromId }).lean();
  const already = new Set((await EventVolunteerModel.find({ eventId }).select('userId').lean()).map((v) => String(v.userId)));
  let copied = 0; let skipped = 0;
  for (const v of source) {
    const userId = String(v.userId);
    if (already.has(userId)) continue;
    if (!members.has(userId)) { skipped++; continue; }
    const row = await EventVolunteerModel.create({ eventId, userId, fullName: v.fullName, role: v.role || EVENT_HELPER_ROLE, duty: v.duty ?? '', dutyNote: v.dutyNote ?? '', reportAt: null, addedBy: actorId })
      .catch(() => null);
    if (!row) continue;
    copied++;
    if (!eventEnded(event)) await ensureTeamRegistration(event, userId);
    if (!eventEnded(event) && row.duty) await notifyDuty(row, event, actorId);
  }
  return { copied, skipped };
}

/** The viewer's upcoming duties, for My events. */
export async function myEventDuties(userId: string) {
  const rows = await EventVolunteerModel.find({ userId }).sort({ createdAt: -1 }).limit(100).lean();
  if (!rows.length) return [];
  const events = await EventModel.find({ _id: { $in: rows.map((r) => r.eventId) }, deletedAt: null, status: { $nin: ['DRAFT', 'ARCHIVED'] }, endDate: { $gte: new Date(Date.now() - 12 * 3600_000) } })
    .select('_id slug title startDate endDate venue mode timezone bannerImage type').lean();
  const byId = new Map(events.map((e) => [String(e._id), e]));
  return rows.filter((r) => byId.has(String(r.eventId)))
    .map((r) => {
      const e = byId.get(String(r.eventId))!;
      return {
        event: { id: String(e._id), slug: e.slug, title: e.title, startDate: e.startDate ?? null, endDate: e.endDate ?? null, venue: e.venue ?? '', mode: e.mode, timezone: e.timezone ?? 'Africa/Lagos', bannerImage: e.bannerImage ?? '', type: e.type },
        duty: r.duty ?? '', dutyNote: r.dutyNote ?? '', reportAt: r.reportAt ?? null,
        volunteer: (r.role ?? '').toLowerCase() === COMMUNITY_VOLUNTEER_ROLE.toLowerCase(),
      };
    })
    .sort((a, b) => new Date(a.event.startDate ?? 0).getTime() - new Date(b.event.startDate ?? 0).getTime());
}

/**
 * A community Volunteer who scans someone at an event joins that event's door team, so the organizer
 * sees who worked the door and the Volunteer is credited when attendance is finalized. Only scans
 * count: opening the scanner alone doesn't.
 */
export async function noteDoorVolunteer(eventId: unknown, userId: string) {
  const row = await EventVolunteerModel.findOne({ eventId, userId }).select('_id duty').lean();
  if (row) {
    // Put on the team without a job, they have plainly taken the door.
    if (!row.duty) await EventVolunteerModel.updateOne({ _id: row._id }, { $set: { duty: 'Door' } });
    return;
  }
  const user = await authStore.getUserById(userId).catch(() => null);
  await EventVolunteerModel.create({ eventId, userId, fullName: user?.fullName ?? '', role: COMMUNITY_VOLUNTEER_ROLE, duty: 'Door', addedBy: null })
    .catch(() => undefined); // a scan on another device may have added them a moment ago
}

export async function removeEventVolunteer(eventId: string, volunteerId: string, actorId: string) {
  await requireEditableEvent(eventId, actorId);
  const volunteer = await EventVolunteerModel.findOne({ _id: volunteerId, eventId });
  if (!volunteer) {
    throw new Error('Volunteer not found');
  }
  await volunteer.deleteOne();
  await dropTeamRegistration(eventId, volunteer.userId);
  return { message: 'Volunteer removed' };
}

export async function searchVolunteerUsers(eventId: string, actorId: string, query: string) {
  const event = await requireEditableEvent(eventId, actorId);
  return authStore.searchUsersForOrganizer(query, 10, { userIds: await hostMemberIds(event) });
}

/** The default role names (old and new) say nothing beyond "volunteer", so they are not repeated. */
const customRole = (role?: string) => Boolean(role && !['volunteer', 'community volunteer', 'event helper', 'event volunteer'].includes(role.trim().toLowerCase()));

export async function awardEventVolunteer(
  volunteer: { _id: mongoose.Types.ObjectId; userId: mongoose.Types.ObjectId; role: string },
  event: { _id: mongoose.Types.ObjectId; title: string; communityId: mongoose.Types.ObjectId },
) {
  await awardReputation({
    userId: volunteer.userId.toString(),
    category: 'VOLUNTEER',
    type: 'VOLUNTEER_CONTRIBUTION',
    referenceId: volunteer._id.toString(),
    communityId: event.communityId.toString(),
    scoreAwarded: 20,
    description: customRole(volunteer.role) ? `Volunteered (${volunteer.role}) at ${event.title}` : `Volunteered at ${event.title}`,
  });
}

export async function addEventSponsor(
  eventId: string,
  actorId: string,
  input: { name?: string; logo?: string; website?: string; showOnCertificate?: boolean },
) {
  await requireEditableEvent(eventId, actorId);
  ensureNonEmpty(input.name, 'Sponsor name');
  const website = input.website?.trim() ?? '';
  if (website && !/^https:\/\/[^\s]+$/i.test(website)) throw new Error('Sponsor website must start with https://');
  const logo = input.logo?.trim() ?? '';
  if (logo && !logo.startsWith('/uploads/') && !logo.startsWith('https://')) throw new Error('Upload the sponsor logo here');

  return EventSponsorModel.create({
    eventId,
    name: input.name!.trim().slice(0, 80),
    logo,
    website,
    showOnCertificate: Boolean(input.showOnCertificate),
  });
}

export async function removeEventSpeaker(eventId: string, speakerId: string, actorId: string) {
  await requireEditableEvent(eventId, actorId);
  const speaker = await EventSpeakerModel.findOne({ _id: speakerId, eventId });
  if (!speaker) {
    throw new Error('Speaker not found');
  }
  await speaker.deleteOne();
  return { message: 'Speaker removed' };
}

export async function removeEventSponsor(eventId: string, sponsorId: string, actorId: string) {
  await requireEditableEvent(eventId, actorId);
  const sponsor = await EventSponsorModel.findOne({ _id: sponsorId, eventId });
  if (!sponsor) {
    throw new Error('Sponsor not found');
  }
  await sponsor.deleteOne();
  return { message: 'Sponsor removed' };
}
