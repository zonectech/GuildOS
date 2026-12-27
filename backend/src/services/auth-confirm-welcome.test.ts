import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ verified: false, send: vi.fn(), welcome: vi.fn(() => ({ subject: 'Welcome' })) }));
vi.mock('../store/auth-store', () => ({
  authStore: {
    consumeToken: vi.fn(async () => ({ userId: 'u1' })),
    getUserById: vi.fn(async () => ({ id: 'u1', emailVerified: state.verified })),
    verifyEmail: vi.fn(async () => ({ id: 'u1', email: 'a@example.com', fullName: 'Ada Obi', emailVerified: true })),
  },
  toPublicUser: vi.fn(() => ({ id: 'u1' })),
}));
vi.mock('../utils/email', () => ({ sendEmail: state.send, passwordResetEmailTemplate: vi.fn(), verificationEmailTemplate: vi.fn(), welcomeEmailTemplate: state.welcome }));
import { confirmEmailVerification } from './auth.service';

beforeEach(() => { vi.clearAllMocks(); state.send.mockResolvedValue(undefined); });

describe('confirming an email', () => {
  it('sends the welcome the first time the email is confirmed', async () => {
    state.verified = false;
    await confirmEmailVerification({ token: 't' });
    expect(state.welcome).toHaveBeenCalledWith('Ada Obi');
    expect(state.send).toHaveBeenCalledWith('a@example.com', { subject: 'Welcome' });
  });

  it('does not send it again if the email was already confirmed', async () => {
    state.verified = true;
    await confirmEmailVerification({ token: 't' });
    expect(state.send).not.toHaveBeenCalled();
  });
});
