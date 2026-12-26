import { beforeEach, describe, expect, it, vi } from 'vitest';

const EVENT = '6b2d89643e621eab2457dea0';
const USER = '6b2d89643e621eab2457dea1';
const OTHER = '6b2d89643e621eab2457dea2';
const MEM = '6b2d89643e621eab2457dea3';

const state = vi.hoisted(() => ({
  event: null as null | Record<string, unknown>,
  reg: null as null | Record<string, unknown>,
  host: false,
  count: 0,
  inserted: [] as unknown[],
  memory: null as null | Record<string, unknown>,
  notify: vi.fn(async () => undefined),
  coordinators: [] as Record<string, unknown>[],
  stillUsed: false,
  removed: [] as string[],
}));

vi.mock('../../models/event.model', () => ({
  EventModel: {
    findOne: vi.fn(() => ({ select: () => ({ lean: async () => state.event }) })),
    findById: vi.fn(() => ({ select: () => ({ lean: async () => ({ createdBy: USER, title: 'Night', slug: 'night' }) }) })),
  },
}));
vi.mock('../../models/event-registration.model', () => ({
  EventRegistrationModel: { findOne: vi.fn(() => ({ select: () => ({ lean: async () => state.reg }) })) },
}));
vi.mock('../../models/user.model', () => ({ UserModel: { find: vi.fn(() => ({ select: () => ({ lean: async () => [] }) })) } }));
vi.mock('../../models/event-memory.model', () => ({
  EventMemoryModel: {
    countDocuments: vi.fn(async () => state.count),
    insertMany: vi.fn(async (rows: unknown[]) => { state.inserted = rows; return rows; }),
    findById: vi.fn(async () => state.memory),
    find: vi.fn(() => ({ sort: () => ({ skip: () => ({ limit: () => ({ lean: async () => [] }) }) }) })),
    distinct: vi.fn(async () => []),
    exists: vi.fn(async () => state.stillUsed),
  },
}));
vi.mock('../../models/membership.model', () => ({ MembershipModel: { find: vi.fn(() => ({ select: () => ({ lean: async () => state.coordinators }) })) } }));
vi.mock('../community/community-shared', () => ({ hasCommunityPermission: (role: string) => ['OWNER', 'ADMIN', 'COORDINATOR'].includes(role) }));
vi.mock('../community-state-policy', () => ({ activeCommunityIds: vi.fn(async (ids: unknown[]) => ids) }));
vi.mock('../storage.service', () => ({ deleteUpload: vi.fn(async (ref: string) => { state.removed.push(ref); }) }));
vi.mock('../community-access-policy', () => ({ hasApprovedCommunityAccess: vi.fn(async () => true) }));
vi.mock('./event-shared', () => ({
  findEventMemberships: vi.fn(async () => (state.host ? [{ role: 'COORDINATOR' }] : [])),
  membershipWith: vi.fn((m: unknown[]) => (m.length ? m[0] : null)),
  eventManagingCommunityIds: vi.fn(async () => ['c']),
}));
vi.mock('../notification.service', () => ({ createNotification: state.notify }));

import { addEventMemories, albumWindow, deleteEventMemory, listEventMemories, registrationShowsAttendance, reportEventMemory } from './event-memory.service';

const day = 86_400_000;

describe('event album', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.event = { _id: EVENT, communityId: 'c', status: 'COMPLETED', cancellationReason: '', startDate: new Date(Date.now() - 2 * day), endDate: new Date(Date.now() - day) };
    state.reg = { checkInAt: new Date(), status: 'COMPLETED', attendanceDays: [] };
    state.host = false;
    state.count = 0;
    state.inserted = [];
    state.coordinators = [];
    state.stillUsed = false;
    state.removed = [];
  });

  it('counts a check-in on any day as being there', () => {
    expect(registrationShowsAttendance({ checkInAt: null, status: 'CONFIRMED', attendanceDays: [] })).toBe(false);
    expect(registrationShowsAttendance({ checkInAt: null, status: 'CONFIRMED', attendanceDays: [{}] })).toBe(true);
    expect(registrationShowsAttendance({ checkInAt: null, status: 'PARTIAL_ATTENDANCE' })).toBe(true);
    expect(registrationShowsAttendance(null)).toBe(false);
  });

  it('opens at the start of the event and closes 60 days after it ends', () => {
    expect(albumWindow({ _id: 1, communityId: 1, startDate: new Date(Date.now() + day) }).open).toBe(false);
    expect(albumWindow({ _id: 1, communityId: 1, startDate: new Date(Date.now() - 70 * day), endDate: new Date(Date.now() - 61 * day) }).open).toBe(false);
    expect(albumWindow({ _id: 1, communityId: 1, startDate: new Date(Date.now() - 3 * day), endDate: new Date(Date.now() - day) }).open).toBe(true);
    expect(albumWindow({ _id: 1, communityId: 1, startDate: new Date(Date.now() - day), cancellationReason: 'Rain' }).open).toBe(false);
  });

  it('lets someone who was there add photos, with their caption and choice of who sees them', async () => {
    const result = await addEventMemories(EVENT, USER, ['/uploads/a.jpg', '/uploads/b.jpg'], { caption: '  First   review ', audience: 'ATTENDEES' });
    expect(result).toEqual({ added: 2, remaining: 8 });
    expect(state.inserted).toEqual([
      expect.objectContaining({ image: '/uploads/a.jpg', caption: 'First review', audience: 'ATTENDEES', fromHost: false }),
      expect.objectContaining({ image: '/uploads/b.jpg' }),
    ]);
  });

  it("won't take photos from someone who wasn't checked in", async () => {
    state.reg = { checkInAt: null, status: 'CONFIRMED', attendanceDays: [] };
    await expect(addEventMemories(EVENT, USER, ['/uploads/a.jpg'], {})).rejects.toThrow(/checked in/);
  });

  it('marks an organizer\u2019s photos as from the host, even without a check-in', async () => {
    state.reg = null;
    state.host = true;
    await addEventMemories(EVENT, USER, ['/uploads/a.jpg'], {});
    expect(state.inserted[0]).toEqual(expect.objectContaining({ fromHost: true, audience: 'PUBLIC' }));
  });

  it('keeps each person to 10 photos per album', async () => {
    state.count = 9;
    await expect(addEventMemories(EVENT, USER, ['/uploads/a.jpg', '/uploads/b.jpg'], {})).rejects.toThrow(/1 more photo/);
  });

  it('hides a photo after three reports and tells the organizer', async () => {
    const save = vi.fn(async () => undefined);
    state.memory = { _id: MEM, eventId: EVENT, userId: OTHER, hidden: false, reportedBy: ['6b2d89643e621eab2457dea4', '6b2d89643e621eab2457dea5'], save };
    const result = await reportEventMemory(MEM, USER);
    expect(result).toEqual({ reported: true, hidden: true });
    expect(save).toHaveBeenCalled();
    expect(state.notify).toHaveBeenCalledWith(expect.objectContaining({ userId: USER, link: '/events/night#memories' }));
  });

  it('keeps an organizer photo up after three reports, and tells every organizer', async () => {
    const save = vi.fn(async () => undefined);
    state.coordinators = [{ userId: OTHER, role: 'ADMIN' }, { userId: '6b2d89643e621eab2457dea6', role: 'MEMBER' }];
    state.memory = { _id: MEM, eventId: EVENT, userId: OTHER, fromHost: true, hidden: false, reportedBy: ['6b2d89643e621eab2457dea4', '6b2d89643e621eab2457dea5'], save };
    const result = await reportEventMemory(MEM, USER);
    expect(result).toEqual({ reported: true, hidden: false });
    const told = state.notify.mock.calls.map((c) => (c as unknown as [{ userId: string; title: string }])[0]);
    expect(told.map((n) => n.userId).sort()).toEqual([OTHER, USER].sort());
    expect(told[0].title).toMatch(/host photo .* was reported/);
  });

  it('removes the stored file when a photo is deleted, so its link stops working', async () => {
    const deleteOne = vi.fn(async () => undefined);
    state.memory = { _id: MEM, eventId: EVENT, userId: USER, image: '/uploads/123-456.jpg', deleteOne };
    await deleteEventMemory(MEM, USER);
    expect(deleteOne).toHaveBeenCalled();
    expect(state.removed).toEqual(['/uploads/123-456.jpg']);
  });

  it("doesn't let people report their own photo", async () => {
    state.memory = { _id: MEM, eventId: EVENT, userId: USER, hidden: false, reportedBy: [], save: vi.fn() };
    await expect(reportEventMemory(MEM, USER)).rejects.toThrow(/delete your own/);
  });

  it('tells a visitor why they can\u2019t add photos', async () => {
    state.reg = null;
    const album = await listEventMemories(EVENT, USER);
    expect(album.viewer).toEqual(expect.objectContaining({ canAdd: false, closedReason: expect.stringMatching(/checked in/) }));
  });
});
