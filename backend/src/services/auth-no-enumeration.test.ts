import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ user: null as any, send: vi.fn(), issue: vi.fn() }));
vi.mock('../store/auth-store', () => ({ authStore: { getUserByEmail: vi.fn(async () => state.user), issueOpaqueToken: state.issue }, toPublicUser: vi.fn() }));
vi.mock('../utils/email', () => ({ sendEmail: state.send, passwordResetEmailTemplate: vi.fn(() => ({})), verificationEmailTemplate: vi.fn(() => ({})) }));
import { requestPasswordReset, resendVerification } from './auth.service';

beforeEach(() => { vi.clearAllMocks(); state.issue.mockResolvedValue('token'); state.send.mockResolvedValue(undefined); });

describe('email forms do not reveal who has an account', () => {
  it('gives the same reset answer for unknown and known emails, and only mails the real one', async () => {
    state.user = null;
    const unknown = await requestPasswordReset({ email: 'nobody@example.com' });
    expect(state.send).not.toHaveBeenCalled();
    state.user = { id: 'u1', email: 'real@example.com', fullName: 'Real' };
    const known = await requestPasswordReset({ email: 'real@example.com' });
    expect(unknown).toEqual(known);
    expect(state.send).toHaveBeenCalledTimes(1);
  });

  it('gives the same resend-verification answer for unknown and known emails', async () => {
    state.user = null;
    const unknown = await resendVerification('nobody@example.com');
    state.user = { id: 'u1', email: 'real@example.com', fullName: 'Real' };
    const known = await resendVerification('real@example.com');
    expect(unknown).toEqual(known);
    expect(state.send).toHaveBeenCalledTimes(1);
  });
});
