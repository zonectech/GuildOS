import { describe, expect, it } from 'vitest';
import { eventTotalDays, isMultiDayEvent } from './event-shared';

describe('event day count', () => {
  const tz = 'Africa/Lagos';
  it('counts an evening event that runs past midnight as one day', () => {
    const e = { startDate: new Date('2026-12-25T22:45:00Z'), endDate: new Date('2026-12-26T00:30:00Z'), timezone: tz } as never;
    expect(eventTotalDays(e)).toBe(1);
    expect(isMultiDayEvent(e)).toBe(false);
  });
  it('still counts a two-day event as two days', () => {
    const e = { startDate: new Date('2026-12-25T08:00:00Z'), endDate: new Date('2026-12-26T16:00:00Z'), timezone: tz } as never;
    expect(eventTotalDays(e)).toBe(2);
  });
  it('uses the agenda when it lists more days', () => {
    const e = { startDate: new Date('2026-12-25T08:00:00Z'), endDate: new Date('2026-12-25T16:00:00Z'), timezone: tz, days: [{}, {}, {}] } as never;
    expect(eventTotalDays(e)).toBe(3);
  });
});
