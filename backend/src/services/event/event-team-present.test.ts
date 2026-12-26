import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  event: { _id: '6b2d89643e621eab2457deb8', title: 'Test', communityId: '6b2d89643e621eab2457deb9', status: 'PUBLISHED', startDate: new Date(), attendanceFinalizedAt: null as Date | null },
  updateMany: vi.fn(async () => ({ modifiedCount: 1 })),
  updateOne: vi.fn(async () => ({ modifiedCount: 1 })),
  find: vi.fn(() => { const rows = [{ _id: 'v1', userId: 'u1', role: 'Event helper', presentAt: new Date() }]; return { lean: async () => rows, select: () => ({ lean: async () => rows }) }; }),
  checkIn: vi.fn(async () => undefined),
  undo: vi.fn(async () => undefined),
  settle: vi.fn(async () => 1),
  findEvent: vi.fn(() => ({ select: () => ({ lean: async () => ({ _id: 'e', communityId: 'c' }) }) })),
  award: vi.fn(async () => null),
  certs: vi.fn(async () => 1),
}));

vi.mock('./event-core.service', () => ({ requireEditableEvent: vi.fn(async () => state.event) }));
vi.mock('../../models/event-volunteer.model', () => ({ EventVolunteerModel: { updateMany: state.updateMany, updateOne: state.updateOne, find: state.find } }));
vi.mock('./event-team-registration.service', () => ({ teamCheckIn: state.checkIn, undoTeamCheckIn: state.undo, settleTeamAttendance: state.settle, ensureTeamRegistration: vi.fn(), dropTeamRegistration: vi.fn(), teamDayKey: vi.fn(() => null), teamDayToday: vi.fn(() => null), teamQualifies: vi.fn((_e: unknown, r: { presentAt?: unknown }) => Boolean(r.presentAt)) }));
vi.mock('../../models/event.model', async (orig) => ({ ...(await orig<typeof import('../../models/event.model')>()), EventModel: { findOne: state.findEvent } }));
vi.mock('./event-certificate.service', () => ({ issueTeamCertificates: state.certs }));
vi.mock('../reputation.service', () => ({ awardReputation: state.award, speakerReputation: vi.fn() }));

import { markEventTeamPresent, markScannerPresent } from './event-people.service';

const ID = '6b2d89643e621eab2457dea0';

describe('marking the event team as here', () => {
  beforeEach(() => { vi.clearAllMocks(); state.event.status = 'PUBLISHED'; state.event.attendanceFinalizedAt = null; state.event.startDate = new Date(); });

  it('marks only people not marked yet, and gives no credit before the event is finalized', async () => {
    await markEventTeamPresent('e', 'actor', { ids: [ID] });
    expect(state.updateMany).toHaveBeenCalledWith(expect.objectContaining({ presentAt: null }), expect.objectContaining({ $set: expect.objectContaining({ presentBy: 'actor' }) }));
    expect(state.award).not.toHaveBeenCalled();
    expect(state.certs).not.toHaveBeenCalled();
    expect(state.checkIn).toHaveBeenCalledWith(state.event, 'u1', expect.any(Date), null);
  });

  it('can take the mark off', async () => {
    await markEventTeamPresent('e', 'actor', { ids: [ID], present: false });
    expect(state.updateMany).toHaveBeenCalledWith(expect.not.objectContaining({ presentAt: null }), { $set: { presentAt: null, presentBy: null, presentDays: [] } });
    expect(state.undo).toHaveBeenCalledWith(state.event, 'u1', null);
  });

  it('gives the credit at once when the event is already finalized', async () => {
    state.event.attendanceFinalizedAt = new Date();
    await markEventTeamPresent('e', 'actor', { ids: [ID] });
    expect(state.award).toHaveBeenCalledWith(expect.objectContaining({ type: 'VOLUNTEER_CONTRIBUTION', referenceId: 'v1' }));
    expect(state.settle).toHaveBeenCalledWith(state.event, 'u1');
    expect(state.certs).toHaveBeenCalledWith(state.event._id, 'u1');
  });

  it("won't mark anyone days before the event", async () => {
    state.event.startDate = new Date(Date.now() + 3 * 86_400_000);
    await expect(markEventTeamPresent('e', 'actor', { ids: [ID] })).rejects.toThrow(/day of the event/);
  });

  it('needs at least one person', async () => {
    await expect(markEventTeamPresent('e', 'actor', { ids: [] })).rejects.toThrow(/Choose who came/);
  });

  it('a scan at the door marks the scanner as here', async () => {
    await markScannerPresent('e', 'u1');
    expect(state.updateOne).toHaveBeenCalledWith({ eventId: 'e', userId: 'u1', presentAt: null }, expect.anything());
    expect(state.checkIn).toHaveBeenCalledWith(expect.objectContaining({ _id: 'e' }), 'u1', expect.any(Date));
  });
});
