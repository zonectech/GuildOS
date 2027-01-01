import { describe, expect, it, vi } from 'vitest';

vi.mock('../../models/user.model', () => ({
  UserModel: { find: () => ({ select: () => ({ lean: async () => [
    { profile: { username: 'ada', avatar: '/uploads/a.png', profileVisibility: 'PUBLIC' } },
    { profile: { username: 'shy', avatar: '/uploads/s.png', profileVisibility: 'PRIVATE' } },
  ] }) }) },
}));

import { publicNamedHosts } from './event-named-hosts-public';

describe('publicNamedHosts', () => {
  it('puts the chief host first and links only public profiles', async () => {
    const out = await publicNamedHosts({ namedHosts: [
      { _id: '1', role: 'CO_HOST', name: 'Bola', username: '' },
      { _id: '2', role: 'HOST', name: 'Shy One', username: 'shy' },
      { _id: '3', role: 'CHIEF_HOST', name: 'Ada', username: 'ada' },
    ] });
    expect(out.map((h) => h.role)).toEqual(['CHIEF_HOST', 'HOST', 'CO_HOST']);
    expect(out[0]).toMatchObject({ name: 'Ada', username: 'ada', avatar: '/uploads/a.png' });
    expect(out[1]).toMatchObject({ name: 'Shy One', username: '', avatar: '' });
  });
});
