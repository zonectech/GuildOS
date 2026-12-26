import { describe, expect, it, vi, beforeEach } from 'vitest';

const user: any = { id: 'u1', fullName: 'A', profile: { username: 'old_name' }, usernameChangedAt: null, save: vi.fn() };

import { authStore } from './auth-store';

describe('changing a username', () => {
  beforeEach(() => {
    vi.spyOn(authStore, 'getUserById').mockResolvedValue(user);
    vi.spyOn(authStore, 'invalidatePublicUser').mockImplementation(() => undefined); user.profile = { username: 'old_name' }; user.usernameChangedAt = null; user.save.mockClear(); });

  it('allows a change and records when', async () => {
    await authStore.updateProfile('u1', { username: 'new_name' } as never);
    expect(user.profile.username).toBe('new_name');
    expect(user.usernameChangedAt).toBeInstanceOf(Date);
  });

  it('refuses a second change within 30 days', async () => {
    user.usernameChangedAt = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    await expect(authStore.updateProfile('u1', { username: 'third_name' } as never)).rejects.toThrow(/change your username again on/);
  });

  it('refuses reserved names', async () => {
    await expect(authStore.updateProfile('u1', { username: 'admin' } as never)).rejects.toThrow(/reserved/);
  });
});
