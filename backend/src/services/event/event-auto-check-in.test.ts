import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ find: vi.fn(), update: vi.fn(), nudge: vi.fn() }));
vi.mock('../../models/event.model', async (original) => ({ ...await original<typeof import('../../models/event.model')>(), EventModel: { find: state.find, findOneAndUpdate: state.update } }));
vi.mock('../event-notification.service', async (original) => ({ ...await original<typeof import('../event-notification.service')>(), sendDoorsOpenNudges: state.nudge }));
import { AUTO_CHECK_IN_LEAD_MS, autoOpenCheckIn } from './event-core.service';

const now = new Date('2026-12-27T09:00:00+01:00');
const found = (ids: string[]) => ({ select: () => ({ lean: async () => ids.map((_id) => ({ _id })) }) });

beforeEach(() => { vi.clearAllMocks(); state.nudge.mockResolvedValue(0); });

describe('check-in opens by itself before the start', () => {
  it('looks only for published, Kintriva-checked, unfinished events starting within 30 minutes', async () => {
    state.find.mockReturnValue(found([]));
    expect(await autoOpenCheckIn(now)).toBe(0);
    const query = state.find.mock.calls[0][0];
    expect(query).toMatchObject({ deletedAt: null, status: 'PUBLISHED', qrEnabled: true, attendanceSource: { $ne: 'EXTERNAL' }, attendanceFinalizedAt: null, endDate: { $gt: now } });
    expect(query.startDate.$lte.getTime()).toBe(now.getTime() + AUTO_CHECK_IN_LEAD_MS);
    expect(AUTO_CHECK_IN_LEAD_MS).toBe(30 * 60_000);
    expect(state.nudge).not.toHaveBeenCalled();
  });

  it('opens each due event with a guarded update and counts only the ones it moved', async () => {
    state.find.mockReturnValue(found(['a', 'b']));
    state.update.mockResolvedValueOnce({ _id: 'a' }).mockResolvedValueOnce(null);
    expect(await autoOpenCheckIn(now)).toBe(1);
    expect(state.update).toHaveBeenCalledWith({ _id: 'a', status: 'PUBLISHED', attendanceFinalizedAt: null, deletedAt: null }, { $set: { status: 'CHECK_IN' } });
    expect(state.nudge).toHaveBeenCalledWith(now);
  });
});
