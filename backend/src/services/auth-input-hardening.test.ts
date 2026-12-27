import { describe, expect, it, vi } from 'vitest';
vi.mock('../store/auth-store', () => ({ authStore: { getUserByEmail: vi.fn(async () => null) }, toPublicUser: vi.fn() }));
import { login } from './auth.service';

describe('auth input validation rejects non-string bodies cleanly', () => {
  it('treats an operator-object email as a missing field, not an internal crash', async () => {
    await expect(login({ email: { $ne: null }, password: { $ne: null } } as any)).rejects.toThrow('Email is required');
  });

  it('treats an array body as a missing field', async () => {
    await expect(login([] as any)).rejects.toThrow(/required/);
  });

  it('does not leak a .trim internal error', async () => {
    await expect(login({ email: 123, password: 'x' } as any)).rejects.not.toThrow(/trim/);
  });
});
