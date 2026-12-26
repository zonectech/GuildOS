import { describe, expect, it } from 'vitest';
import { shortName } from './event-team-share.service';

describe('team list names', () => {
  it('keeps the first name and the last initial', () => {
    expect(shortName('Amina Bello Yusuf')).toBe('Amina Y.');
    expect(shortName('tunde  okafor')).toBe('tunde O.');
  });
  it('handles one word or nothing', () => {
    expect(shortName('Chidi')).toBe('Chidi');
    expect(shortName('')).toBe('Team member');
  });
});
