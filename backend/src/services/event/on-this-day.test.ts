import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  events: [] as Record<string, unknown>[],
  regs: [] as Record<string, unknown>[],
  optedOut: [] as Record<string, unknown>[],
  notify: vi.fn(async () => undefined),
  claimed: 1,
  added: [] as string[],
}));

vi.mock('../../models/event.model', () => ({ EventModel: {
  find: vi.fn(() => ({ select: () => ({ lean: async () => state.events, limit: () => ({ lean: async () => state.events }) }) })),
  updateOne: vi.fn(async () => ({ modifiedCount: state.claimed })),
} }));
vi.mock('../../models/event-registration.model', () => ({ EventRegistrationModel: { find: vi.fn(() => ({ select: () => ({ lean: async () => state.regs }) })) } }));
vi.mock('../../models/user.model', () => ({ UserModel: { find: vi.fn(() => ({ select: () => ({ lean: async () => state.optedOut }) })), findById: vi.fn() } }));
vi.mock('../../models/event-memory.model', () => ({ EventMemoryModel: { distinct: vi.fn(async () => state.added) } }));
vi.mock('../../models/certificate.model', () => ({ CertificateModel: {} }));
vi.mock('../../models/community.model', () => ({ CommunityModel: {} }));
vi.mock('../notification.service', () => ({ createNotification: state.notify }));
vi.mock('./event-memory.service', () => ({ registrationShowsAttendance: (r: { checkInAt?: unknown }) => Boolean(r.checkInAt) }));

import { lagosToday, sendAlbumNudges, sendOnThisDayAlerts } from './on-this-day.service';

describe('On this day alerts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.events = [{ _id: 'e1', title: 'Portfolio Review Night', startDate: new Date('2025-12-20T17:00:00Z') }];
    state.regs = [
      { _id: 'r1', userId: 'u1', checkInAt: new Date() },
      { _id: 'r2', userId: 'u2', checkInAt: null },
      { _id: 'r3', userId: 'u3', checkInAt: new Date() },
    ];
    state.optedOut = [{ _id: 'u3' }];
    state.claimed = 1;
    state.added = [];
  });

  it('reads the day in Lagos, an hour ahead of UTC', () => {
    expect(lagosToday(new Date('2026-12-19T23:30:00Z'))).toEqual({ year: 2026, month: 12, day: 20, hour: 0 });
  });

  it('sends nothing before 8 AM Lagos', async () => {
    expect(await sendOnThisDayAlerts(new Date('2026-12-20T05:00:00Z'))).toEqual({ sent: 0 });
    expect(state.notify).not.toHaveBeenCalled();
  });

  it('alerts each person who was there once a year, and no one who turned it off', async () => {
    const result = await sendOnThisDayAlerts(new Date('2026-12-20T09:00:00Z'));
    expect(result).toEqual({ sent: 1 });
    expect(state.notify).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'u1',
      title: 'A year ago today: Portfolio Review Night',
      link: '/memories/on-this-day?event=e1',
      deliveryKey: 'on-this-day:r1:2026',
    }));
  });

  describe('album open alert', () => {
    beforeEach(() => { state.events = [{ _id: 'e1', title: 'Robot Sumo', slug: 'robot-sumo' }]; });

    it('tells each person who was there and has no photos in yet', async () => {
      state.added = ['u3'];
      const result = await sendAlbumNudges(new Date('2026-12-20T12:00:00Z'));
      expect(result).toEqual({ events: 1, sent: 1 });
      expect(state.notify).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', link: '/events/robot-sumo#memories', deliveryKey: 'album-open:r1' }));
    });

    it('stays quiet at night in Lagos', async () => {
      expect(await sendAlbumNudges(new Date('2026-12-20T22:30:00Z'))).toEqual({ events: 0, sent: 0 });
      expect(state.notify).not.toHaveBeenCalled();
    });

    it('sends nothing for an event another run already claimed', async () => {
      state.claimed = 0;
      expect(await sendAlbumNudges(new Date('2026-12-20T12:00:00Z'))).toEqual({ events: 0, sent: 0 });
      expect(state.notify).not.toHaveBeenCalled();
    });
  });
});
