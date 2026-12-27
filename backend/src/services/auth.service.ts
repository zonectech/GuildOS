import { randomUUID } from 'node:crypto';
import { siteLink } from '../utils/site-link';
import { authStore, toPublicUser } from '../store/auth-store';
import { config } from '../config';
import { sendEmail, passwordResetEmailTemplate, verificationEmailTemplate, welcomeEmailTemplate } from '../utils/email';
import type {
  LoginInput,
  ProfileSetupInput,
  RequestPasswordResetInput,
  ResetPasswordInput,
  SignupInput,
  UserRole,
  VerifyEmailInput,
} from '../types';
import { verifyPassword } from '../utils/password';
import { createToken } from '../utils/token';
import { RecruiterProfileModel } from '../models/recruiter-profile.model';
import { sanitizeSocialLinks } from '../utils/social-links';
import { recordLoginAudit } from './login-traffic.service';
import { isValidEmail } from '../utils/email-address';
import { tidyName, usernameBase } from '../utils/person-name';
import { UserModel } from '../models/user.model';

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function ensureEmail(email: unknown): asserts email is string {
  if (typeof email !== 'string' || !isValidEmail(email)) {
    throw new Error('Enter a full email address, like name@gmail.com');
  }
}

function ensurePassword(password: unknown): asserts password is string {
  if (typeof password !== 'string') {
    throw new Error('Password must be at least 8 characters');
  }

  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters');
  }

  if (!/[A-Z]/.test(password)) {
    throw new Error('Password must contain at least one uppercase letter');
  }

  if (!/[a-z]/.test(password)) {
    throw new Error('Password must contain at least one lowercase letter');
  }

  if (!/[0-9]/.test(password)) {
    throw new Error('Password must contain at least one number');
  }
}

function ensureNonEmpty(value: unknown, label: string): asserts value is string {
  // The request body is untrusted: a non-string (e.g. a {"$ne":null} object) must be rejected
  // as plainly missing, not reach .trim() and leak an internal error to the caller.
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} is required`);
  }
}

function ensureFullName(fullName: string) {
  const value = fullName.trim();
  if (value.length < 2 || value.length > 100) {
    throw new Error('Full name must be between 2 and 100 characters');
  }
}

function ensureUsername(username: string) {
  const value = username.trim().toLowerCase();
  if (value.length < 3 || value.length > 30) {
    throw new Error('Username must be between 3 and 30 characters');
  }
  if (!/^[a-z0-9_]+$/.test(value)) {
    throw new Error('Username may only contain letters, numbers, and underscores');
  }
}

function ensureBio(bio: string) {
  if (bio.trim().length > 300) {
    throw new Error('Bio must be 300 characters or less');
  }
}

function ensureLocation(location: string) {
  if (location.trim().length > 120) {
    throw new Error('Location must be 120 characters or less');
  }
}

function ensurePhoneNumber(phoneNumber: string) {
  const value = phoneNumber.trim();
  if (value && !/^\+?[0-9 ()-]{7,20}$/.test(value)) {
    throw new Error('Phone number is invalid');
  }
}

function ensureGraduationYear(graduationYear: number | null | undefined) {
  if (graduationYear == null) return;
  const year = Number(graduationYear);
  const currentYear = new Date().getFullYear();
  if (!Number.isInteger(year) || year < 1900 || year > currentYear + 10) {
    throw new Error('Graduation year is invalid');
  }
}

function ensureAvatarFileName(avatar: string) {
  const value = avatar.trim();
  if (!value) return;
  if (!/\.(jpg|jpeg|png|webp)$/i.test(value)) {
    throw new Error('Avatar must be JPG, PNG, or WEBP');
  }
}

function ensureInterestLimits(interests: string[]) {
  if (interests.length < 1) {
    throw new Error('Select at least 1 interest');
  }

  if (interests.length > 10) {
    throw new Error('Select no more than 10 interests');
  }
}

async function buildSession(userId: string, role?: string) {
  const accessToken = createToken(
    { sub: userId, purpose: 'access', jti: randomUUID(), ...(role ? { role: role as UserRole } : {}) },
    config.accessTokenTtlMs,
  );
  const refreshToken = await authStore.issueRefreshToken(userId, config.refreshTokenTtlMs);

  return { accessToken, refreshToken };
}

/** A username nobody has yet, from the name, so Settings never starts with an empty required field. */
export async function freshUsername(fullName: string): Promise<string> {
  const base = usernameBase(fullName);
  if (!await authStore.getUserByUsername(base)) return base;
  for (let i = 0; i < 6; i += 1) {
    const candidate = `${base.slice(0, 24)}_${Math.floor(100 + Math.random() * 9900)}`;
    if (!await authStore.getUserByUsername(candidate)) return candidate;
  }
  return `${base.slice(0, 20)}_${randomUUID().slice(0, 6)}`;
}

/**
 * Give an older account a username the first time it is seen without one. Accounts made before
 * sign-up picked usernames have none, and pages that link by username (profile, stamps, guest
 * lists) would otherwise treat them as missing. Only fills an empty username; never changes one.
 */
export async function ensureAccountUsername(userId: string): Promise<boolean> {
  const user = await UserModel.findById(userId).select('fullName profile.username').lean();
  if (!user || (user.profile?.username ?? '').trim()) return false;
  const username = await freshUsername(user.fullName || 'student');
  const result = await UserModel.updateOne(
    { _id: userId, $or: [{ 'profile.username': '' }, { 'profile.username': { $exists: false } }, { 'profile.username': null }] },
    { $set: { 'profile.username': username } },
  );
  authStore.invalidatePublicUser(userId);
  return result.modifiedCount > 0;
}

export async function signup(input: SignupInput) {
  ensureFullName(input.fullName);
  input = { ...input, fullName: tidyName(input.fullName) };
  ensureNonEmpty(input.email, 'Email');
  ensureEmail(input.email);
  ensurePassword(input.password);

  const user = await authStore.createUser({
    fullName: input.fullName,
    email: normalizeEmail(input.email),
    password: input.password,
    profile: {
      university: input.university ?? '',
      faculty: input.faculty ?? '',
      department: input.department ?? '',
      level: input.level ?? '',
      interests: [],
      avatar: '',
      username: await freshUsername(input.fullName),
    },
  });

  const verificationToken = await authStore.issueOpaqueToken(user.id, 'email-verification', config.verificationTokenTtlMs);
  const session = await buildSession(user.id, user.role);
  const verificationUrl = siteLink(`/verify-email?token=${encodeURIComponent(verificationToken)}`);
  await sendEmail(user.email, verificationEmailTemplate(user.fullName, verificationUrl));

  return {
    user: toPublicUser(user),
    ...session,
    message: 'Account created. Please verify your email to finish onboarding.',
  };
}

export async function signupRecruiter(input: {
  fullName?: string;
  email?: string;
  password?: string;
  company?: string;
  position?: string;
  website?: string;
}) {
  ensureFullName(input.fullName ?? '');
  ensureNonEmpty(input.email ?? '', 'Email');
  ensureEmail(input.email ?? '');
  ensurePassword(input.password ?? '');
  if (!input.company?.trim()) {
    throw new Error('Company name is required');
  }

  const user = await authStore.createUser({
    fullName: tidyName(input.fullName as string),
    email: normalizeEmail(input.email as string),
    password: input.password as string,
    role: 'RECRUITER',
    profile: { username: await freshUsername(input.fullName as string) },
  });

  await RecruiterProfileModel.create({
    userId: user.id,
    company: input.company.trim(),
    position: input.position?.trim() ?? '',
    website: input.website?.trim() ?? '',
  });

  const verificationToken = await authStore.issueOpaqueToken(user.id, 'email-verification', config.verificationTokenTtlMs);
  const session = await buildSession(user.id, 'RECRUITER');
  const verificationUrl = siteLink(`/verify-email?token=${encodeURIComponent(verificationToken)}`);
  await sendEmail(user.email, verificationEmailTemplate(user.fullName, verificationUrl));

  return {
    user: toPublicUser(user),
    ...session,
    message: 'Recruiter account created. Please verify your email.',
  };
}

export async function login(input: LoginInput) {
  ensureNonEmpty(input.email, 'Email');
  ensureNonEmpty(input.password, 'Password');

  const user = await authStore.getUserByEmail(normalizeEmail(input.email));
  if (!user) {
    throw new Error('Invalid email or password');
  }

  const passwordMatches = verifyPassword(input.password, user.passwordSalt, user.passwordHash);
  if (!passwordMatches) {
    throw new Error('Invalid email or password');
  }

  if (user.deletedAt) {
    throw new Error('This account no longer exists');
  }

  if (user.status === 'BLOCKED') {
    throw new Error('Your account has been blocked. Contact support for help.');
  }

  const session = await buildSession(user.id, user.role);
  await recordLoginAudit({
    userId: user.id,
    email: user.email,
    role: user.role,
    sessionId: randomUUID(),
  });

  return {
    user: toPublicUser(user),
    ...session,
    needsVerification: !user.emailVerified,
    message: user.emailVerified ? 'Login successful' : 'Email verification still required',
  };
}

export async function refreshSession(refreshToken: string) {
  const consumed = await authStore.consumeRefreshToken(refreshToken);
  if (!consumed) {
    throw new Error('Invalid or expired refresh token');
  }

  const user = await authStore.getUserById(consumed.payload.sub);
  if (!user) {
    throw new Error('User not found');
  }

  if (user.deletedAt || user.status === 'BLOCKED') {
    await authStore.revokeTokensForUser(user.id, 'refresh');
    throw new Error('Your account is no longer active');
  }

  await authStore.revokeTokensForUser(user.id, 'refresh');
  const session = await buildSession(user.id, user.role);

  return {
    user: toPublicUser(user),
    ...session,
    message: 'Session refreshed',
  };
}

export async function logout(refreshToken?: string) {
  if (refreshToken) {
    const consumed = await authStore.consumeRefreshToken(refreshToken);
    if (consumed) {
      await authStore.revokeTokensForUser(consumed.payload.sub, 'refresh');
    }
  }

  return {
    message: 'Logged out successfully',
  };
}

/**
 * Fix a mistyped email before it is verified. Only while unverified (a verified address is how the
 * person is reached and recovered), and only with the password, so an open session alone can't move it.
 */
export async function changeUnverifiedEmail(userId: string, input: { email?: string; password?: string }) {
  ensureNonEmpty(input.email ?? '', 'Email');
  ensureEmail(input.email ?? '');
  ensureNonEmpty(input.password ?? '', 'Password');
  const user = await authStore.getUserById(userId);
  if (!user) throw new Error('Account not found');
  if (user.emailVerified) throw new Error('Your email is already verified, so it can’t be changed here');
  if (!verifyPassword(input.password as string, user.passwordSalt, user.passwordHash)) throw new Error('Password is incorrect');
  const email = normalizeEmail(input.email as string);
  if (email === user.email) throw new Error('That is already your email');
  if (await authStore.getUserByEmail(email)) throw new Error('Email is already registered');

  user.email = email;
  await user.save();
  await authStore.revokeTokensForUser(user.id, 'email-verification');
  const verificationToken = await authStore.issueOpaqueToken(user.id, 'email-verification', config.verificationTokenTtlMs);
  const verificationUrl = siteLink(`/verify-email?token=${encodeURIComponent(verificationToken)}`);
  await sendEmail(user.email, verificationEmailTemplate(user.fullName, verificationUrl));
  return { user: toPublicUser(user), message: 'Email changed. We sent a new verification link.' };
}

/** Whether the signed-in account has a password it can sign in with (Google sign-ups start without one). */
export async function passwordStatus(userId: string) {
  const user = await authStore.getUserById(userId);
  if (!user) throw new Error('Account not found');
  return { hasPassword: !user.passwordUnset };
}

/**
 * Set a first password (accounts made with Google), or change one. Changing needs the current password,
 * so an open session alone can't take the account over; setting the first one needs only the session,
 * since the account never had a password the person knew.
 */
export async function setOrChangePassword(userId: string, input: { currentPassword?: string; newPassword?: string }) {
  ensurePassword(input.newPassword ?? '');
  const user = await authStore.getUserById(userId);
  if (!user) throw new Error('Account not found');
  if (!user.passwordUnset) {
    ensureNonEmpty(input.currentPassword ?? '', 'Current password');
    if (!verifyPassword(input.currentPassword as string, user.passwordSalt, user.passwordHash)) throw new Error('Current password is incorrect');
  }
  const first = Boolean(user.passwordUnset);
  await authStore.setPassword(user.id, input.newPassword as string);
  return { hasPassword: true, message: first ? 'Password set. You can now sign in with your email and password too.' : 'Password changed' };
}

export async function resendVerification(email: string) {
  ensureNonEmpty(email, 'Email');

  const user = await authStore.getUserByEmail(normalizeEmail(email));
  // Same answer whether or not the email has an account, so the form cannot be used to find out who is signed up.
  if (!user) {
    return { message: 'Verification email queued' };
  }

  const verificationToken = await authStore.issueOpaqueToken(user.id, 'email-verification', config.verificationTokenTtlMs);
  const verificationUrl = siteLink(`/verify-email?token=${encodeURIComponent(verificationToken)}`);

  await sendEmail(user.email, verificationEmailTemplate(user.fullName, verificationUrl));

  return {
    message: 'Verification email queued',
  };
}

export async function requestPasswordReset(input: RequestPasswordResetInput) {
  ensureNonEmpty(input.email, 'Email');

  const user = await authStore.getUserByEmail(normalizeEmail(input.email));
  // Same answer whether or not the email has an account (see resendVerification).
  if (!user) {
    return { message: 'Password reset link queued' };
  }

  const resetToken = await authStore.issueOpaqueToken(user.id, 'password-reset', config.resetTokenTtlMs);
  const resetUrl = siteLink(`/reset-password?token=${encodeURIComponent(resetToken)}`);

  await sendEmail(user.email, passwordResetEmailTemplate(user.fullName, resetUrl));

  return {
    message: 'Password reset link queued',
  };
}

export async function confirmEmailVerification(input: VerifyEmailInput) {
  ensureNonEmpty(input.token, 'Verification token');

  const tokenRecord = await authStore.consumeToken(input.token, 'email-verification');
  if (!tokenRecord) {
    throw new Error('Invalid or expired verification token');
  }

  const before = await authStore.getUserById(tokenRecord.userId.toString());
  const wasVerified = Boolean(before?.emailVerified);
  const updatedUser = await authStore.verifyEmail(tokenRecord.userId.toString());
  if (!updatedUser) {
    throw new Error('User not found');
  }
  // The welcome comes after the confirm email, once, the first time the address is confirmed.
  // It never holds up the answer.
  if (!wasVerified) void sendEmail(updatedUser.email, welcomeEmailTemplate(updatedUser.fullName)).catch(() => undefined);

  return {
    user: toPublicUser(updatedUser),
    message: 'Email verified successfully',
  };
}

export async function resetPassword(input: ResetPasswordInput) {
  ensureNonEmpty(input.token, 'Reset token');
  ensurePassword(input.password);

  const tokenRecord = await authStore.consumeToken(input.token, 'password-reset');
  if (!tokenRecord) {
    throw new Error('Invalid or expired reset token');
  }

  const updatedUser = await authStore.setPassword(tokenRecord.userId.toString(), input.password);
  if (!updatedUser) {
    throw new Error('User not found');
  }

  await authStore.revokeTokensForUser(updatedUser.id.toString(), 'refresh');

  return {
    message: 'Password updated successfully',
  };
}

export async function saveProfile(userId: string, input: ProfileSetupInput) {
  ensureNonEmpty(input.university, 'University');
  ensureNonEmpty(input.level, 'Level');
  ensureUsername(input.username);
  ensureBio(input.bio ?? '');
  ensureLocation(input.location ?? '');
  const socialLinks = sanitizeSocialLinks(input.socialLinks ?? []);
  ensurePhoneNumber(input.phoneNumber ?? '');
  ensureGraduationYear(input.graduationYear ?? null);
  ensureInterestLimits(input.interests.filter(Boolean));
  ensureAvatarFileName(input.avatar ?? '');

  const existingForCover = await authStore.getUserById(userId);
  const updatedUser = await authStore.updateProfile(userId, {
    username: input.username.trim().toLowerCase(),
    phoneNumber: input.phoneNumber?.trim() ?? '',
    showPhoneNumber: input.showPhoneNumber ?? false,
    bio: input.bio?.trim() ?? '',
    location: input.location?.trim() ?? '',
    showLocation: input.showLocation ?? true,
    socialLinks,
    showSocialLinks: input.showSocialLinks ?? true,
    graduationYear: input.graduationYear ?? null,
    profileVisibility: input.profileVisibility ?? 'PUBLIC',
    showEmail: input.showEmail ?? false,
    showUniversity: input.showUniversity ?? true,
    showLeadership: input.showLeadership ?? true,
    showCertificates: input.showCertificates ?? true,
    showTimeline: input.showTimeline ?? false,
    availability: input.availability ?? 'CLOSED',
    jobSeeking: input.jobSeeking ?? false,
    internshipSeeking: input.internshipSeeking ?? false,
    openToRelocation: input.openToRelocation ?? false,
    allowRecruiterMessages: existingForCover?.profile.allowRecruiterMessages ?? true,
    messageDeleteScope: existingForCover?.profile.messageDeleteScope ?? 'EVERYONE',
    preferredIndustries: Array.isArray(input.preferredIndustries) ? input.preferredIndustries.filter(Boolean) : [],
    university: input.university.trim(),
    faculty: input.faculty?.trim() ?? '',
    department: input.department?.trim() ?? '',
    level: input.level.trim(),
    interests: input.interests.filter(Boolean),
    skills: Array.isArray(input.skills) ? input.skills.filter(Boolean) : (existingForCover?.profile.skills ?? []),
    avatar: input.avatar?.trim() ?? '',
    coverImage: existingForCover?.profile.coverImage ?? '',
  });

  if (updatedUser) {
    updatedUser.onboardingCompleted = true;
    await updatedUser.save();
  }

  if (!updatedUser) {
    throw new Error('User not found');
  }

  return {
    user: toPublicUser(updatedUser),
    message: 'Profile saved',
  };
}
