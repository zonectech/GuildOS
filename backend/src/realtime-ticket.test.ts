import { describe, expect, it } from 'vitest';
import { createRealtimeTicket } from './realtime';
import { verifyToken } from './utils/token';

describe('live connection ticket', () => {
  it('is signed for the live connection only, for one minute', () => {
    const payload = verifyToken(createRealtimeTicket('user-1'));
    expect(payload?.sub).toBe('user-1');
    expect(payload?.purpose).toBe('realtime');
    expect(payload!.exp * 1000 - Date.now()).toBeLessThanOrEqual(60_000);
    // Never an access token, so it can't stand in for a sign-in on API calls.
    expect(payload?.purpose).not.toBe('access');
  });
});
