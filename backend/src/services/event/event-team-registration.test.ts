import { beforeEach, describe, expect, it, vi } from 'vitest';

const s = vi.hoisted(() => ({
  existing: null as null | Record<string, any>,
  create: vi.fn(async (doc: any) => doc),
  updateOne: vi.fn(async () => ({ modifiedCount: 1 })),
  deleteOne: vi.fn(async () => ({ deletedCount: 1 })),
  recalc: vi.fn(async () => undefined),
  team: [] as any[],
}));

vi.mock('../../models/event-registration.model', () => ({ EventRegistrationModel: {
  findOne: vi.fn(async () => s.existing), create: s.create, updateOne: s.updateOne, deleteOne: s.deleteOne,
} }));
vi.mock('../../models/event-volunteer.model', () => ({ EventVolunteerModel: { find: vi.fn(() => ({ select: () => ({ lean: async () => s.team }) })) } }));
vi.mock('./event-shared', async (orig) => ({ ...(await orig<typeof import('./event-shared')>()), recalcEventCounters: s.recalc }));

import { dropTeamRegistration, ensureTeamRegistration, settleTeamAttendance, teamCheckIn, undoTeamCheckIn } from './event-team-registration.service';

const EVENT = { _id: '6b2d89643e621eab2457dea1', communityId: 'c1', startDate: new Date(Date.now() - 3 * 3_600_000), endDate: new Date(Date.now() - 3_600_000) };

describe('the event team is registered for the event', () => {
  beforeEach(() => { vi.clearAllMocks(); s.existing = null; s.team = []; });

  it('gives a helper with no registration a team place', async () => {
    await ensureTeamRegistration(EVENT, 'u1');
    expect(s.create).toHaveBeenCalledWith(expect.objectContaining({ registrationType: 'TEAM', status: 'CONFIRMED', userId: 'u1' }));
    expect(s.recalc).toHaveBeenCalled();
  });

  it('keeps a registration the helper already had', async () => {
    s.existing = { status: 'CONFIRMED', registrationType: 'OPEN' };
    await ensureTeamRegistration(EVENT, 'u1');
    expect(s.create).not.toHaveBeenCalled();
    expect(s.existing.registrationType).toBe('OPEN');
  });

  it('confirms a helper who was waiting for a place', async () => {
    const save = vi.fn(async () => undefined);
    s.existing = { status: 'WAITLISTED', registrationType: 'OPEN', qrToken: 'q', save };
    await ensureTeamRegistration(EVENT, 'u1');
    expect(s.existing).toMatchObject({ status: 'CONFIRMED', registrationType: 'OPEN' });
    expect(save).toHaveBeenCalled();
  });

  it('Mark here checks them in, but never over a scan of their own pass', async () => {
    s.existing = { status: 'CONFIRMED' };
    await teamCheckIn(EVENT, 'u1');
    expect(s.updateOne).toHaveBeenCalledWith(expect.objectContaining({ status: 'CONFIRMED', checkInAt: null }), { $set: expect.objectContaining({ status: 'CHECKED_IN' }) });
  });

  it('taking Here off undoes only a team check-in', async () => {
    await undoTeamCheckIn(EVENT._id, 'u1');
    expect(s.updateOne).toHaveBeenCalledWith(expect.objectContaining({ registrationType: 'TEAM', status: 'CHECKED_IN' }), { $set: { status: 'CONFIRMED', checkInAt: null } });
  });

  it('removing a helper drops only an unused team place', async () => {
    await dropTeamRegistration(EVENT._id, 'u1');
    expect(s.deleteOne).toHaveBeenCalledWith(expect.objectContaining({ registrationType: 'TEAM', status: 'CONFIRMED', checkInAt: null }));
  });

  it('at finalize, a helper marked here attended the whole event', async () => {
    const save = vi.fn(async () => undefined);
    s.team = [{ userId: 'u1', presentAt: new Date(Date.now() - 2.5 * 3_600_000) }];
    s.existing = { status: 'CHECKED_IN', checkInAt: s.team[0].presentAt, checkOutAt: null, attendanceMinutes: 0, save };
    expect(await settleTeamAttendance(EVENT)).toBe(1);
    expect(s.existing).toMatchObject({ status: 'COMPLETED', certificateEligible: true, checkOutAt: EVENT.endDate, attendanceMinutes: 120 });
  });
});
