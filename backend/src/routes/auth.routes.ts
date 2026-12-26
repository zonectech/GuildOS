import { Router, type Response } from 'express';
import { config } from '../config';
import {
  confirmEmailVerification,
  login,
  logout,
  refreshSession,
  requestPasswordReset,
  resetPassword,
  resendVerification,
  saveProfile,
  signup,
  signupRecruiter,
  changeUnverifiedEmail,
  passwordStatus,
  setOrChangePassword,
  ensureAccountUsername,
} from '../services/auth.service';
import { createRealtimeTicket } from '../realtime';
import { optionalAuth, requireAuth, requireDashboardAuth, type AuthenticatedRequest } from '../middleware/auth';
import { authStore } from '../store/auth-store';
import { issuePendingCertificates } from '../services/event/event-certificate.service';
import { AccountDeletionError, communitiesNeedingHandover, deleteOwnAccount } from '../services/account-deletion.service';
import { UserModel } from '../models/user.model';
import { authAttemptLimiter, emailSenderLimiter, loginLimiter } from '../middleware/rate-limit';

export const authRouter = Router();

const accessCookieOptions = {
  httpOnly: true,
  secure: config.isProduction || config.cookieSameSite === 'none',
  sameSite: config.cookieSameSite,
  path: '/',
  domain: config.cookieDomain,
};

const refreshCookieOptions = {
  httpOnly: true,
  secure: config.isProduction || config.cookieSameSite === 'none',
  sameSite: config.cookieSameSite,
  path: '/api/auth',
  domain: config.cookieDomain,
};

function setSessionCookies(res: Response, accessToken: string, refreshToken: string) {
  res.cookie('guildos_access_token', accessToken, {
    ...accessCookieOptions,
    maxAge: config.accessTokenTtlMs,
  });
  res.cookie('guildos_refresh_token', refreshToken, {
    ...refreshCookieOptions,
    maxAge: config.refreshTokenTtlMs,
  });
}

function clearSessionCookies(res: Response) {
  res.clearCookie('guildos_access_token', accessCookieOptions);
  res.clearCookie('guildos_refresh_token', refreshCookieOptions);
}

function handleError(res: Response, error: unknown, fallbackMessage: string, status = 400) {
  return res.status(status).json({ error: error instanceof Error ? error.message : fallbackMessage });
}

authRouter.post('/signup', authAttemptLimiter, async (req, res) => {
  try {
    const result = await signup(req.body);
    setSessionCookies(res, result.accessToken, result.refreshToken);
    return res.status(201).json({
      user: result.user,
      message: result.message,
    });
  } catch (error) {
    return handleError(res, error, 'Signup failed');
  }
});

authRouter.post('/recruiter-signup', authAttemptLimiter, async (req, res) => {
  try {
    const result = await signupRecruiter(req.body);
    setSessionCookies(res, result.accessToken, result.refreshToken);
    return res.status(201).json({
      user: result.user,
      message: result.message,
    });
  } catch (error) {
    return handleError(res, error, 'Recruiter signup failed');
  }
});

authRouter.post('/login', loginLimiter, async (req, res) => {
  try {
    const result = await login(req.body);
    setSessionCookies(res, result.accessToken, result.refreshToken);
    return res.json({
      user: result.user,
      needsVerification: result.needsVerification,
      message: result.message,
    });
  } catch (error) {
    return handleError(res, error, 'Login failed', 401);
  }
});

authRouter.post('/refresh', async (req, res) => {
  try {
    const refreshToken = req.cookies?.guildos_refresh_token as string | undefined;
    if (!refreshToken) {
      return res.status(401).json({ error: 'Missing refresh token' });
    }

    const result = await refreshSession(refreshToken);
    setSessionCookies(res, result.accessToken, result.refreshToken);
    return res.json({ user: result.user, message: result.message });
  } catch (error) {
    clearSessionCookies(res);
    return handleError(res, error, 'Unable to refresh session', 401);
  }
});

/**
 * Who is signed in, for a site checking on page load. "Nobody" is an answer, not an error: visitors
 * get 200 { user: null }, so the browser logs nothing. An expired access cookie is renewed here
 * from the refresh cookie, so the site needs one request instead of a 401 and a refresh.
 */
authRouter.get('/session', optionalAuth, async (req: AuthenticatedRequest, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.userId) {
      let user = await authStore.getPublicUserById(req.userId);
      // Older accounts get a username the first time they're seen, so nothing that links by it breaks.
      if (user && !user.profile?.username && await ensureAccountUsername(req.userId).catch(() => false)) user = await authStore.getPublicUserById(req.userId);
      if (user) return res.json({ user });
    }
    const refreshToken = req.cookies?.guildos_refresh_token as string | undefined;
    if (!refreshToken) return res.json({ user: null });
    try {
      const result = await refreshSession(refreshToken);
      setSessionCookies(res, result.accessToken, result.refreshToken);
      if (result.user && !result.user.profile?.username && await ensureAccountUsername(result.user.id).catch(() => false)) {
        return res.json({ user: (await authStore.getPublicUserById(result.user.id)) ?? result.user });
      }
      return res.json({ user: result.user });
    } catch {
      // An expired, revoked or reused refresh cookie: signed out.
      clearSessionCookies(res);
      return res.json({ user: null });
    }
  } catch (error) {
    return handleError(res, error, 'Unable to check your session', 500);
  }
});

authRouter.post('/logout', async (req, res) => {
  try {
    const refreshToken = req.cookies?.guildos_refresh_token as string | undefined;
    const result = await logout(refreshToken);
    clearSessionCookies(res);
    return res.json(result);
  } catch (error) {
    clearSessionCookies(res);
    return handleError(res, error, 'Unable to log out');
  }
});

authRouter.post('/resend-verification', emailSenderLimiter, async (req, res) => {
  try {
    const { email } = req.body as { email?: string };
    if (!email) {
      return res.status(400).json({ error: 'Email is required' });
    }

    const result = await resendVerification(email);
    return res.json(result);
  } catch (error) {
    return handleError(res, error, 'Unable to resend verification');
  }
});

authRouter.post('/change-email', requireAuth, emailSenderLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const { email, password } = req.body as { email?: string; password?: string };
    return res.json(await changeUnverifiedEmail(req.userId as string, { email, password }));
  } catch (error) {
    return handleError(res, error, 'Unable to change email');
  }
});

authRouter.get('/realtime-ticket', requireAuth, (req: AuthenticatedRequest, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ ticket: createRealtimeTicket(req.userId as string) });
});

authRouter.get('/password', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    return res.json(await passwordStatus(req.userId as string));
  } catch (error) {
    return handleError(res, error, 'Unable to read password status');
  }
});

authRouter.post('/password', requireAuth, authAttemptLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const { currentPassword, newPassword } = req.body as { currentPassword?: string; newPassword?: string };
    return res.json(await setOrChangePassword(req.userId as string, { currentPassword, newPassword }));
  } catch (error) {
    return handleError(res, error, 'Unable to update password');
  }
});

authRouter.post('/verify-email', async (req, res) => {
  try {
    const { token, verificationToken } = req.body as { token?: string; verificationToken?: string };
    const payloadToken = token ?? verificationToken;
    if (!payloadToken) {
      return res.status(400).json({ error: 'Verification token is required' });
    }

    const result = await confirmEmailVerification({ token: payloadToken });
    // Certificates earned before verifying are issued now (in the background; the answer does not wait).
    if (result?.user?.id) void issuePendingCertificates(result.user.id).catch(() => undefined);
    return res.json(result);
  } catch (error) {
    return handleError(res, error, 'Unable to verify email');
  }
});

authRouter.post('/forgot-password', emailSenderLimiter, async (req, res) => {
  try {
    const { email } = req.body as { email?: string };
    if (!email) {
      return res.status(400).json({ error: 'Email is required' });
    }

    const result = await requestPasswordReset({ email });
    return res.json(result);
  } catch (error) {
    return handleError(res, error, 'Unable to request reset link');
  }
});

authRouter.post('/reset-password', authAttemptLimiter, async (req, res) => {
  try {
    const { token, resetToken, password } = req.body as { token?: string; resetToken?: string; password?: string };
    const payloadToken = token ?? resetToken;
    if (!payloadToken || !password) {
      return res.status(400).json({ error: 'Reset token and password are required' });
    }

    const result = await resetPassword({ token: payloadToken, password });
    return res.json(result);
  } catch (error) {
    return handleError(res, error, 'Unable to reset password');
  }
});

/** What "Delete my account" needs to know first: whether a password is asked, and communities to hand over. */
authRouter.get('/delete-account', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = await UserModel.findById(req.userId).select('passwordHash passwordUnset').lean();
    const handover = await communitiesNeedingHandover(req.userId!);
    return res.json({ needsPassword: Boolean(user?.passwordHash) && !user?.passwordUnset, handover });
  } catch (error) {
    return handleError(res, error, 'Unable to check your account');
  }
});

/** Deletes the signed-in account for good, then signs it out everywhere. */
authRouter.post('/delete-account', requireAuth, authAttemptLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const body = (req.body ?? {}) as { confirm?: unknown; password?: unknown };
    await deleteOwnAccount(req.userId!, {
      confirm: typeof body.confirm === 'string' ? body.confirm : '',
      password: typeof body.password === 'string' ? body.password : '',
    });
    clearSessionCookies(res);
    return res.json({ ok: true });
  } catch (error) {
    if (error instanceof AccountDeletionError) return res.status(error.code === 'LEADER' ? 409 : 400).json({ error: error.message, code: error.code });
    return handleError(res, error, 'Unable to delete your account');
  }
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  return res.json({ user: req.user });
});

authRouter.post('/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const {
      username,
      university,
      faculty,
      department,
      level,
      interests = [],
      avatar = '',
      phoneNumber,
      bio,
      location,
      socialLinks,
      graduationYear,
      profileVisibility,
      showUniversity,
      showLeadership,
      showCertificates,
    } = req.body as {
      username?: string;
      university?: string;
      faculty?: string;
      department?: string;
      level?: string;
      interests?: string[];
      avatar?: string;
      phoneNumber?: string;
      bio?: string;
      location?: string;
      socialLinks?: string[];
      graduationYear?: number | null;
      profileVisibility?: 'PUBLIC' | 'PRIVATE' | 'UNLISTED';
      showUniversity?: boolean;
      showLeadership?: boolean;
      showCertificates?: boolean;
    };

    if (!req.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const result = await saveProfile(req.userId, {
      username: username ?? '',
      university: university ?? '',
      faculty: faculty ?? '',
      department: department ?? '',
      level: level ?? '',
      interests,
      avatar,
      phoneNumber,
      bio,
      location,
      socialLinks,
      graduationYear,
      profileVisibility,
      showUniversity,
      showLeadership,
      showCertificates,
    });

    return res.json(result);
  } catch (error) {
    return handleError(res, error, 'Unable to save profile');
  }
});

authRouter.get('/dashboard', requireDashboardAuth, (req: AuthenticatedRequest, res) => {
  return res.json({
    user: req.user,
    message: 'Dashboard access granted',
  });
});
