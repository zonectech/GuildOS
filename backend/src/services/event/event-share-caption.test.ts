import { beforeEach, describe, expect, it, vi } from 'vitest';

const event = { shareCaption: '', save: vi.fn(async () => undefined) };
vi.mock('./event-core.service', () => ({ requireEditableEvent: vi.fn(async () => event) }));
vi.mock('../ai-provider', () => ({ aiChat: vi.fn(), isAiConfigured: () => false, parseJsonLoose: vi.fn() }));
vi.mock('../../models/event.model', () => ({ EventModel: {} }));
vi.mock('../../models/event-volunteer.model', () => ({ EventVolunteerModel: {} }));
vi.mock('../../models/community.model', () => ({ CommunityModel: {} }));

const { setShareCaption } = await import('./event-team-share.service');

describe('organizer share message', () => {
  beforeEach(() => { event.shareCaption = ''; event.save.mockClear(); });
  it('saves the text, trimmed and without control characters', async () => {
    const r = await setShareCaption('e1', 'u1', '  *Come!*\r\nSat 9 Jan\u0007  ');
    expect(r.shareCaption).toBe('*Come!*\nSat 9 Jan');
    expect(event.shareCaption).toBe('*Come!*\nSat 9 Jan');
    expect(event.save).toHaveBeenCalled();
  });
  it('clears back to the default', async () => {
    event.shareCaption = 'old';
    expect((await setShareCaption('e1', 'u1', '')).shareCaption).toBe('');
  });
  it('refuses a message that is too long', async () => {
    await expect(setShareCaption('e1', 'u1', 'x'.repeat(1201))).rejects.toThrow(/1,200/);
  });
});
