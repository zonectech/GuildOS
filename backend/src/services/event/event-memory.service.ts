import mongoose from 'mongoose';
import { EventModel } from '../../models/event.model';
import { EventRegistrationModel } from '../../models/event-registration.model';
import { EventMemoryModel, type EventMemoryAudience } from '../../models/event-memory.model';
import { UserModel } from '../../models/user.model';
import { MembershipModel } from '../../models/membership.model';
import { hasApprovedCommunityAccess } from '../community-access-policy';
import { activeCommunityIds } from '../community-state-policy';
import { hasCommunityPermission } from '../community/community-shared';
import { createNotification } from '../notification.service';
import { deleteUpload } from '../storage.service';
import { eventManagingCommunityIds, findEventMemberships, membershipWith } from './event-shared';

/** Photos one person may add to one event's album. */
export const MEMORY_LIMIT_PER_PERSON = 10;
/** How long after an event ends people can still add photos. */
export const MEMORY_WINDOW_DAYS = 60;
/** Reports that hide a photo until an organizer looks at it. */
export const MEMORY_REPORTS_TO_HIDE = 3;

const DAY_MS = 24 * 60 * 60 * 1000;
const ATTENDED_STATUSES = ['CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE'];

type EventLike = { _id: unknown; communityId: unknown; startDate?: Date | null; endDate?: Date | null; status?: string; cancellationReason?: string; title?: string; slug?: string };

/** True when this registration shows the person was at the event (scanned in on at least one day). */
export function registrationShowsAttendance(reg: { checkInAt?: Date | null; status?: string; attendanceDays?: unknown[] } | null | undefined) {
  if (!reg) return false;
  return Boolean(reg.checkInAt) || ATTENDED_STATUSES.includes(String(reg.status)) || (Array.isArray(reg.attendanceDays) && reg.attendanceDays.length > 0);
}

async function isEventHost(event: EventLike, userId: string) {
  const memberships = await findEventMemberships(event, userId).catch(() => []);
  return Boolean(membershipWith(memberships, 'COORDINATOR')) && await hasApprovedCommunityAccess(userId);
}

async function viewerRelation(event: EventLike, viewerId: string | null) {
  if (!viewerId || !mongoose.Types.ObjectId.isValid(viewerId)) return { host: false, attended: false };
  const [host, reg] = await Promise.all([
    isEventHost(event, viewerId),
    EventRegistrationModel.findOne({ eventId: event._id, userId: viewerId }).select('checkInAt status attendanceDays').lean(),
  ]);
  return { host, attended: registrationShowsAttendance(reg) };
}

/** Where the album stands for adding photos: open from the start of the event until the window closes. */
export function albumWindow(event: EventLike, now = new Date()) {
  if (event.status === 'DRAFT' || event.cancellationReason) return { open: false, reason: 'This event has no album.' };
  const start = event.startDate ? new Date(event.startDate).getTime() : 0;
  if (start && now.getTime() < start) return { open: false, reason: 'You can add photos once the event starts.' };
  const end = event.endDate ? new Date(event.endDate).getTime() : start;
  if (end && now.getTime() > end + MEMORY_WINDOW_DAYS * DAY_MS) return { open: false, reason: `Photos could be added until ${MEMORY_WINDOW_DAYS} days after the event.` };
  return { open: true, reason: '' };
}

function cleanCaption(raw: unknown) {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
}

function cleanAudience(raw: unknown): EventMemoryAudience {
  return raw === 'ATTENDEES' ? 'ATTENDEES' : 'PUBLIC';
}

async function loadEvent(eventId: string) {
  if (!mongoose.Types.ObjectId.isValid(eventId)) throw new Error('Event not found');
  const event = await EventModel.findOne({ _id: eventId, deletedAt: null }).select('communityId startDate endDate status cancellationReason title slug').lean();
  if (!event) throw new Error('Event not found');
  return event;
}

/**
 * The album as this viewer may see it. Hidden photos show only to organizers (so they can bring
 * them back) and to the person who added them. Attendee-only photos show only to people who were
 * there and to organizers. A private profile shows as "An attendee".
 */
export async function listEventMemories(eventId: string, viewerId: string | null, opts: { offset?: number; limit?: number } = {}) {
  const event = await loadEvent(eventId);
  const rel = await viewerRelation(event, viewerId);
  const limit = Math.min(Math.max(Number(opts.limit) || 30, 1), 60);
  const offset = Math.max(Number(opts.offset) || 0, 0);

  const or: Record<string, unknown>[] = [{ hidden: false, audience: 'PUBLIC' }];
  if (rel.attended || rel.host) or.push({ hidden: false, audience: 'ATTENDEES' });
  if (rel.host) or.push({ hidden: true });
  if (viewerId && mongoose.Types.ObjectId.isValid(viewerId)) or.push({ userId: new mongoose.Types.ObjectId(viewerId) });
  const filter = { eventId: event._id, $or: or };

  const [rows, total, people, mine] = await Promise.all([
    EventMemoryModel.find(filter).sort({ fromHost: -1, createdAt: -1, _id: -1 }).skip(offset).limit(limit + 1).lean(),
    EventMemoryModel.countDocuments(filter),
    EventMemoryModel.distinct('userId', filter),
    viewerId && mongoose.Types.ObjectId.isValid(viewerId) ? EventMemoryModel.countDocuments({ eventId: event._id, userId: viewerId }) : Promise.resolve(0),
  ]);
  const page = rows.slice(0, limit);
  const users = await UserModel.find({ _id: { $in: page.map((r) => r.userId) } }).select('fullName profile.username profile.avatar profile.profileVisibility').lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  const window = albumWindow(event);
  const canAdd = window.open && (rel.attended || rel.host);

  return {
    total,
    people: people.length,
    memories: page.map((m) => {
      const u = byId.get(String(m.userId));
      const isMine = Boolean(viewerId && String(m.userId) === String(viewerId));
      const shown = isMine || rel.host || (u && u.profile?.profileVisibility !== 'PRIVATE');
      return {
        id: String(m._id),
        image: m.image,
        caption: m.caption,
        audience: m.audience,
        fromHost: m.fromHost,
        hidden: m.hidden,
        mine: isMine,
        createdAt: m.createdAt,
        by: shown && u ? { id: String(u._id), name: u.fullName, username: u.profile?.username ?? '', avatar: u.profile?.avatar ?? '' } : { id: '', name: 'An attendee', username: '', avatar: '' },
      };
    }),
    nextOffset: rows.length > limit ? offset + limit : null,
    viewer: {
      canAdd,
      isHost: rel.host,
      attended: rel.attended,
      added: mine,
      remaining: canAdd ? Math.max(0, MEMORY_LIMIT_PER_PERSON - mine) : 0,
      closedReason: window.open ? (rel.attended || rel.host ? '' : 'Only people who were checked in at this event can add photos.') : window.reason,
    },
  };
}

/** Adds the uploaded photos (already stored) to the album for someone who was there, or an organizer. */
export async function addEventMemories(eventId: string, userId: string, images: string[], input: { caption?: unknown; audience?: unknown }) {
  const event = await loadEvent(eventId);
  if (!images.length) throw new Error('Choose at least one photo');
  const window = albumWindow(event);
  if (!window.open) throw new Error(window.reason);
  const rel = await viewerRelation(event, userId);
  if (!rel.attended && !rel.host) throw new Error('Only people who were checked in at this event can add photos');
  const already = await EventMemoryModel.countDocuments({ eventId: event._id, userId });
  const room = MEMORY_LIMIT_PER_PERSON - already;
  if (room <= 0) throw new Error(`You've added the most photos allowed (${MEMORY_LIMIT_PER_PERSON}) to this album`);
  if (images.length > room) throw new Error(`You can add ${room} more photo${room === 1 ? '' : 's'} to this album`);
  const caption = cleanCaption(input.caption);
  const audience = cleanAudience(input.audience);
  const created = await EventMemoryModel.insertMany(images.map((image) => ({
    eventId: event._id, userId, image, caption, audience, fromHost: rel.host,
  })));
  return { added: created.length, remaining: Math.max(0, room - created.length) };
}

async function loadMemory(memoryId: string) {
  if (!mongoose.Types.ObjectId.isValid(memoryId)) throw new Error('Photo not found');
  const memory = await EventMemoryModel.findById(memoryId);
  if (!memory) throw new Error('Photo not found');
  return memory;
}

/** The person who added a photo can take it down; so can an organizer of the event. */
export async function deleteEventMemory(memoryId: string, actorId: string) {
  const memory = await loadMemory(memoryId);
  if (String(memory.userId) !== String(actorId)) {
    const event = await loadEvent(String(memory.eventId));
    if (!(await isEventHost(event, actorId))) throw new Error('Insufficient permissions');
  }
  const image = String(memory.image ?? '');
  await memory.deleteOne();
  // Take the file itself down too, so the photo's link stops working (unless another row still uses it).
  if (image && !(await EventMemoryModel.exists({ image }))) {
    await deleteUpload(image).catch((error) => console.warn('[Kintriva] album photo file not removed', error instanceof Error ? error.message : error));
  }
  return { deleted: true };
}

/** Everyone who organizes this event: Coordinators and above of the hosting communities, plus its creator. */
async function organizerIds(event: { _id: unknown; communityId: unknown; createdBy?: unknown }) {
  const ids = new Set<string>(event.createdBy ? [String(event.createdBy)] : []);
  try {
    const communityIds = await activeCommunityIds(await eventManagingCommunityIds(event));
    const rows = await MembershipModel.find({ communityId: { $in: communityIds }, status: 'ACTIVE' }).select('userId role').lean();
    for (const r of rows) if (hasCommunityPermission(r.role, 'COORDINATOR')) ids.add(String(r.userId));
  } catch { /* the creator still hears about it */ }
  return [...ids];
}

/** Organizers hide a photo from the album, or bring it back (which also clears its reports). */
export async function setEventMemoryHidden(memoryId: string, actorId: string, hidden: boolean) {
  const memory = await loadMemory(memoryId);
  const event = await loadEvent(String(memory.eventId));
  if (!(await isEventHost(event, actorId))) throw new Error('Insufficient permissions');
  memory.hidden = hidden;
  memory.hiddenBy = hidden ? new mongoose.Types.ObjectId(actorId) : null;
  if (!hidden) memory.reportedBy = [];
  await memory.save();
  return { hidden: memory.hidden };
}

/** Anyone signed in who can see a photo can report it once. Enough reports hide it and tell the organizers. */
export async function reportEventMemory(memoryId: string, reporterId: string) {
  const memory = await loadMemory(memoryId);
  if (String(memory.userId) === String(reporterId)) throw new Error('You can delete your own photo instead');
  if (memory.reportedBy.some((id) => String(id) === String(reporterId))) return { reported: true, hidden: memory.hidden };
  memory.reportedBy.push(new mongoose.Types.ObjectId(reporterId));
  // Enough reports hide an attendee's photo at once. An organizer's own photo stays up (a few accounts
  // shouldn't be able to take the host's photos down); the organizers are told either way.
  const reachedLimit = !memory.hidden && memory.reportedBy.length >= MEMORY_REPORTS_TO_HIDE;
  const justHidden = reachedLimit && !memory.fromHost;
  if (justHidden) memory.hidden = true;
  await memory.save();
  if (reachedLimit && memory.reportedBy.length === MEMORY_REPORTS_TO_HIDE) {
    const event = await EventModel.findById(memory.eventId).select('communityId createdBy title slug').lean() as { _id: unknown; communityId: unknown; createdBy?: unknown; title?: string; slug?: string } | null;
    if (event) {
      const name = event.title ?? 'event';
      for (const userId of await organizerIds({ ...event, _id: event._id ?? memory.eventId })) {
        await createNotification({
          userId,
          type: 'SYSTEM',
          title: justHidden ? `A photo in the ${name} album was hidden after reports` : `A host photo in the ${name} album was reported`,
          body: justHidden ? 'Look at it in the album and bring it back if it is fine.' : 'It is still showing. Look at it in the album and hide it if people are right.',
          link: `/events/${event.slug ?? ''}#memories`,
        }).catch(() => undefined);
      }
    }
  }
  return { reported: true, hidden: memory.hidden };
}

/** How many photos this person added to each of these events (for passport stamps). */
export async function myMemoryCounts(userId: string, eventIds: string[]) {
  const ids = eventIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));
  if (!ids.length || !mongoose.Types.ObjectId.isValid(userId)) return new Map<string, number>();
  const rows = await EventMemoryModel.aggregate<{ _id: mongoose.Types.ObjectId; n: number }>([
    { $match: { userId: new mongoose.Types.ObjectId(userId), eventId: { $in: ids } } },
    { $group: { _id: '$eventId', n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}
