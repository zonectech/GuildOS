import { Router } from 'express';
import { requireAuth, optionalAuth, type AuthenticatedRequest } from '../middleware/auth';
import { UserModel } from '../models/user.model';
import { upload, persistUploads } from '../middleware/upload';
import { uploadLimiter, dataExportLimiter } from '../middleware/rate-limit';
import { authStore } from '../store/auth-store';
import { verifyPassword } from '../utils/password';
import { listUserCertificates } from '../services/event.service';
import { listAttendanceStamps } from '../services/event/attendance-stamps.service';
import { recordProfileView } from '../services/profile-view.service';
import { cleanCertificateName } from '../utils/certificate-name';
import { myOnThisDay } from '../services/event/on-this-day.service';
import { exportUserData } from '../services/data-export.service';
import { sanitizeSocialLinks, SocialLinksValidationError } from '../utils/social-links';

export const profileRouter = Router();

profileRouter.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const user = await authStore.getPublicUserById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.json({ user });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to load profile',
    });
  }
});

profileRouter.patch('/', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const { fullName, username, phoneNumber, showPhoneNumber, bio, tagline, location, showLocation, socialLinks, showSocialLinks, graduationYear, profileVisibility, showEmail, showUniversity, showLeadership, showCertificates, showTimeline, allowRecruiterMessages, messageDeleteScope, university, faculty, department, level, interests, skills, avatar, coverImage } = req.body as {
      fullName?: string;
      username?: string;
      phoneNumber?: string;
      showPhoneNumber?: boolean;
      bio?: string;
      tagline?: string;
      location?: string;
      showLocation?: boolean;
      socialLinks?: string[];
      showSocialLinks?: boolean;
      graduationYear?: number | null;
      profileVisibility?: 'PUBLIC' | 'PRIVATE' | 'UNLISTED';
      showEmail?: boolean;
      showUniversity?: boolean;
      showLeadership?: boolean;
      showCertificates?: boolean;
      showTimeline?: boolean;
      allowRecruiterMessages?: boolean;
      messageDeleteScope?: 'EVERYONE' | 'ME';
      university?: string;
      faculty?: string;
      department?: string;
      level?: string;
      interests?: string[];
      skills?: string[];
      avatar?: string;
      coverImage?: string;
    };

    const existingUser = await authStore.getUserById(req.userId);
    if (!existingUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    const normalizedUsername = username === undefined
      ? existingUser.profile.username
      : username.trim().toLowerCase();
    if (normalizedUsername) {
      const duplicateUser = await authStore.getUserByUsername(normalizedUsername);
      if (duplicateUser && duplicateUser.id !== req.userId) {
        return res.status(409).json({ error: 'Username is already taken' });
      }
    }

    const normalizedSocialLinks = socialLinks === undefined
      ? existingUser.profile.socialLinks
      : sanitizeSocialLinks(socialLinks);
    const updatedUser = await authStore.updateProfile(req.userId, {
      fullName: fullName?.trim() || existingUser.fullName,
      username: normalizedUsername,
      phoneNumber: phoneNumber ?? existingUser.profile.phoneNumber,
      showPhoneNumber: showPhoneNumber ?? existingUser.profile.showPhoneNumber,
      bio: bio ?? existingUser.profile.bio,
      ...(typeof tagline === 'string' ? { tagline } : {}),
      location: location ?? existingUser.profile.location,
      showLocation: showLocation ?? existingUser.profile.showLocation,
      socialLinks: normalizedSocialLinks,
      showSocialLinks: showSocialLinks ?? existingUser.profile.showSocialLinks,
      graduationYear: graduationYear ?? existingUser.profile.graduationYear,
      profileVisibility: profileVisibility ?? existingUser.profile.profileVisibility,
      showEmail: showEmail ?? existingUser.profile.showEmail,
      showUniversity: showUniversity ?? existingUser.profile.showUniversity,
      showLeadership: showLeadership ?? existingUser.profile.showLeadership,
      showCertificates: showCertificates ?? existingUser.profile.showCertificates,
      showTimeline: showTimeline ?? existingUser.profile.showTimeline,
      availability: existingUser.profile.availability,
      jobSeeking: existingUser.profile.jobSeeking,
      internshipSeeking: existingUser.profile.internshipSeeking,
      openToRelocation: existingUser.profile.openToRelocation,
      allowRecruiterMessages: allowRecruiterMessages ?? existingUser.profile.allowRecruiterMessages,
      messageDeleteScope: messageDeleteScope ?? existingUser.profile.messageDeleteScope,
      preferredIndustries: existingUser.profile.preferredIndustries,
      university: university ?? existingUser.profile.university,
      faculty: faculty ?? existingUser.profile.faculty,
      department: department ?? existingUser.profile.department,
      level: level ?? existingUser.profile.level,
      interests: Array.isArray(interests) ? interests.filter(Boolean) : existingUser.profile.interests,
      skills: Array.isArray(skills) ? skills.filter(Boolean) : existingUser.profile.skills,
      avatar: avatar ?? existingUser.profile.avatar,
      coverImage: coverImage ?? existingUser.profile.coverImage,
    });

    if (!updatedUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.json({
      user: authStore.toPublicUser(updatedUser),
      message: 'Profile updated',
    });
  } catch (error) {
    if (error instanceof SocialLinksValidationError) {
      return res.status(400).json({ error: error.message });
    }
    if (error instanceof Error && /username/i.test(error.message)) {
      return res.status(400).json({ error: error.message });
    }
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to update profile',
    });
  }
});

profileRouter.patch('/avatar', requireAuth, uploadLimiter, upload.single('avatar'), persistUploads, async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const fileAvatar = req.file ? `/uploads/${req.file.filename}` : undefined;
    const { avatar: bodyAvatar } = req.body as { avatar?: string };
    const avatar = fileAvatar ?? bodyAvatar;
    if (!avatar) {
      return res.status(400).json({ error: 'Avatar is required' });
    }

    const existingUser = await authStore.getUserById(req.userId);
    const updatedUser = await authStore.updateProfile(req.userId, {
      username: existingUser?.profile.username ?? '',
      phoneNumber: existingUser?.profile.phoneNumber ?? '',
      showPhoneNumber: existingUser?.profile.showPhoneNumber ?? false,
      bio: existingUser?.profile.bio ?? '',
      location: existingUser?.profile.location ?? '',
      showLocation: existingUser?.profile.showLocation ?? true,
      socialLinks: existingUser?.profile.socialLinks ?? [],
      showSocialLinks: existingUser?.profile.showSocialLinks ?? true,
      graduationYear: existingUser?.profile.graduationYear ?? null,
      profileVisibility: existingUser?.profile.profileVisibility ?? 'PUBLIC',
      showEmail: existingUser?.profile.showEmail ?? false,
      showUniversity: existingUser?.profile.showUniversity ?? true,
      showLeadership: existingUser?.profile.showLeadership ?? true,
      showCertificates: existingUser?.profile.showCertificates ?? true,
      showTimeline: existingUser?.profile.showTimeline ?? true,
      availability: existingUser?.profile.availability ?? 'CLOSED',
      jobSeeking: existingUser?.profile.jobSeeking ?? false,
      internshipSeeking: existingUser?.profile.internshipSeeking ?? false,
      openToRelocation: existingUser?.profile.openToRelocation ?? false,
      allowRecruiterMessages: existingUser?.profile.allowRecruiterMessages ?? true,
      messageDeleteScope: existingUser?.profile.messageDeleteScope ?? 'EVERYONE',
      preferredIndustries: existingUser?.profile.preferredIndustries ?? [],
      university: existingUser?.profile.university ?? '',
      faculty: existingUser?.profile.faculty ?? '',
      department: existingUser?.profile.department ?? '',
      level: existingUser?.profile.level ?? '',
      interests: existingUser?.profile.interests ?? [],
      skills: existingUser?.profile.skills ?? [],
      avatar: avatar ?? existingUser?.profile.avatar ?? '',
      coverImage: existingUser?.profile.coverImage ?? '',
    });

    if (!updatedUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.json({
      user: authStore.toPublicUser(updatedUser),
      message: 'Avatar updated',
    });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to upload avatar',
    });
  }
});

profileRouter.patch('/cover', requireAuth, uploadLimiter, upload.single('coverImage'), persistUploads, async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const fileCover = req.file ? `/uploads/${req.file.filename}` : undefined;
    const { coverImage: bodyCover } = req.body as { coverImage?: string };
    const coverImage = fileCover ?? bodyCover;
    if (!coverImage) {
      return res.status(400).json({ error: 'Cover image is required' });
    }

    const existingUser = await authStore.getUserById(req.userId);
    const updatedUser = await authStore.updateProfile(req.userId, {
      username: existingUser?.profile.username ?? '',
      phoneNumber: existingUser?.profile.phoneNumber ?? '',
      showPhoneNumber: existingUser?.profile.showPhoneNumber ?? false,
      bio: existingUser?.profile.bio ?? '',
      location: existingUser?.profile.location ?? '',
      showLocation: existingUser?.profile.showLocation ?? true,
      socialLinks: existingUser?.profile.socialLinks ?? [],
      showSocialLinks: existingUser?.profile.showSocialLinks ?? true,
      graduationYear: existingUser?.profile.graduationYear ?? null,
      profileVisibility: existingUser?.profile.profileVisibility ?? 'PUBLIC',
      showEmail: existingUser?.profile.showEmail ?? false,
      showUniversity: existingUser?.profile.showUniversity ?? true,
      showLeadership: existingUser?.profile.showLeadership ?? true,
      showCertificates: existingUser?.profile.showCertificates ?? true,
      showTimeline: existingUser?.profile.showTimeline ?? true,
      availability: existingUser?.profile.availability ?? 'CLOSED',
      jobSeeking: existingUser?.profile.jobSeeking ?? false,
      internshipSeeking: existingUser?.profile.internshipSeeking ?? false,
      openToRelocation: existingUser?.profile.openToRelocation ?? false,
      allowRecruiterMessages: existingUser?.profile.allowRecruiterMessages ?? true,
      messageDeleteScope: existingUser?.profile.messageDeleteScope ?? 'EVERYONE',
      preferredIndustries: existingUser?.profile.preferredIndustries ?? [],
      university: existingUser?.profile.university ?? '',
      faculty: existingUser?.profile.faculty ?? '',
      department: existingUser?.profile.department ?? '',
      level: existingUser?.profile.level ?? '',
      interests: existingUser?.profile.interests ?? [],
      skills: existingUser?.profile.skills ?? [],
      avatar: existingUser?.profile.avatar ?? '',
      coverImage: coverImage ?? existingUser?.profile.coverImage ?? '',
    });

    if (!updatedUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.json({
      user: authStore.toPublicUser(updatedUser),
      message: 'Cover updated',
    });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to upload cover image',
    });
  }
});

profileRouter.patch('/availability', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const { availability, jobSeeking, internshipSeeking, openToRelocation, preferredIndustries } = req.body as {
      availability?: 'OPEN' | 'CASUAL' | 'CLOSED';
      jobSeeking?: boolean;
      internshipSeeking?: boolean;
      openToRelocation?: boolean;
      preferredIndustries?: string[];
    };
    const user = await authStore.updateCareerPreferences(req.userId, { availability, jobSeeking, internshipSeeking, openToRelocation, preferredIndustries });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    return res.json({ user: authStore.toPublicUser(user), message: 'Availability updated' });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to update availability' });
  }
});

profileRouter.patch('/privacy', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const { profileVisibility, showEmail, showPhoneNumber, showLocation, showSocialLinks, showUniversity, showLeadership, showCertificates, showTimeline, allowRecruiterMessages, messageDeleteScope } = req.body as {
      profileVisibility?: 'PUBLIC' | 'PRIVATE' | 'UNLISTED';
      showEmail?: boolean;
      showPhoneNumber?: boolean;
      showLocation?: boolean;
      showSocialLinks?: boolean;
      showUniversity?: boolean;
      showLeadership?: boolean;
      showCertificates?: boolean;
      showTimeline?: boolean;
      allowRecruiterMessages?: boolean;
      messageDeleteScope?: 'EVERYONE' | 'ME';
    };

    const existingUser = await authStore.getUserById(req.userId);
    if (!existingUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    const updatedUser = await authStore.updateProfile(req.userId, {
      username: existingUser.profile.username,
      phoneNumber: existingUser.profile.phoneNumber,
      showPhoneNumber: showPhoneNumber ?? existingUser.profile.showPhoneNumber,
      bio: existingUser.profile.bio,
      location: existingUser.profile.location,
      showLocation: showLocation ?? existingUser.profile.showLocation,
      socialLinks: existingUser.profile.socialLinks,
      showSocialLinks: showSocialLinks ?? existingUser.profile.showSocialLinks,
      graduationYear: existingUser.profile.graduationYear,
      profileVisibility: profileVisibility ?? existingUser.profile.profileVisibility,
      showEmail: showEmail ?? existingUser.profile.showEmail,
      showUniversity: showUniversity ?? existingUser.profile.showUniversity,
      showLeadership: showLeadership ?? existingUser.profile.showLeadership,
      showCertificates: showCertificates ?? existingUser.profile.showCertificates,
      showTimeline: showTimeline ?? existingUser.profile.showTimeline,
      availability: existingUser.profile.availability,
      jobSeeking: existingUser.profile.jobSeeking,
      internshipSeeking: existingUser.profile.internshipSeeking,
      openToRelocation: existingUser.profile.openToRelocation,
      allowRecruiterMessages: allowRecruiterMessages ?? existingUser.profile.allowRecruiterMessages,
      messageDeleteScope: messageDeleteScope ?? existingUser.profile.messageDeleteScope,
      preferredIndustries: existingUser.profile.preferredIndustries,
      university: existingUser.profile.university,
      faculty: existingUser.profile.faculty,
      department: existingUser.profile.department,
      level: existingUser.profile.level,
      interests: existingUser.profile.interests,
      skills: existingUser.profile.skills,
      avatar: existingUser.profile.avatar,
      coverImage: existingUser.profile.coverImage,
    });

    if (!updatedUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.json({ user: authStore.toPublicUser(updatedUser), message: 'Privacy updated' });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to update privacy' });
  }
});

profileRouter.patch('/password', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const { currentPassword, newPassword } = req.body as { currentPassword?: string; newPassword?: string };
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current password and new password are required' });
    }

    const existingUser = await authStore.getUserById(req.userId);
    if (!existingUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    const passwordMatches = verifyPassword(currentPassword, existingUser.passwordSalt, existingUser.passwordHash);
    if (!passwordMatches) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }

    const updatedUser = await authStore.setPassword(req.userId, newPassword);
    if (!updatedUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    await authStore.revokeTokensForUser(req.userId, 'refresh');

    return res.json({ user: authStore.toPublicUser(updatedUser), message: 'Password updated' });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to update password' });
  }
});

profileRouter.get('/export', requireAuth, dataExportLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const data = await exportUserData(req.userId);
    res.setHeader('Content-Disposition', `attachment; filename="kintriva-my-data.json"`);
    return res.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to export data';
    return res.status(message === 'User not found' ? 404 : 500).json({ error: message });
  }
});

profileRouter.delete('/', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    await authStore.deleteUser(req.userId);
    return res.json({ message: 'Profile deleted' });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to delete profile' });
  }
});

// Guest list choice: listed for everyone, for my department only, or hidden (still counted, never named).
// Private details only the account holder sees (never on public profiles or guest lists).
profileRouter.get('/me/private', requireAuth, async (req: AuthenticatedRequest, res) => {
  const user = await UserModel.findById(req.userId).select('gender showGender pronouns').lean();
  return res.json({ gender: user?.gender ?? '', showGender: user?.showGender === true, pronouns: user?.pronouns ?? '' });
});
profileRouter.patch('/me/private', requireAuth, async (req: AuthenticatedRequest, res) => {
  const { gender, showGender, pronouns } = (req.body ?? {}) as { gender?: string; showGender?: unknown; pronouns?: unknown };
  const set: Record<string, unknown> = {};
  if (gender !== undefined) {
    if (!['', 'FEMALE', 'MALE', 'PREFER_NOT_TO_SAY'].includes(gender)) return res.status(400).json({ error: 'Choose an option' });
    set.gender = gender;
  }
  if (showGender !== undefined) set.showGender = showGender === true;
  if (pronouns !== undefined) {
    const v = typeof pronouns === 'string' ? pronouns.trim().slice(0, 30) : '';
    if (v && !/^[\p{L} /.,'-]+$/u.test(v)) return res.status(400).json({ error: 'Pronouns can only use letters and slashes, e.g. she/her' });
    set.pronouns = v;
  }
  await UserModel.updateOne({ _id: req.userId }, { $set: set });
  const user = await UserModel.findById(req.userId).select('gender showGender pronouns').lean();
  return res.json({ gender: user?.gender ?? '', showGender: user?.showGender === true, pronouns: user?.pronouns ?? '' });
});

profileRouter.get('/me/certificate-name', requireAuth, async (req: AuthenticatedRequest, res) => {
  const user = await UserModel.findById(req.userId).select('fullName certificateName').lean();
  return res.json({ certificateName: user?.certificateName ?? '', fullName: user?.fullName ?? '' });
});
/** The name printed on certificates issued from now on. Empty means the account name. */
profileRouter.patch('/me/certificate-name', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const certificateName = cleanCertificateName((req.body as { certificateName?: unknown })?.certificateName);
    const user = await UserModel.findByIdAndUpdate(req.userId, { $set: { certificateName } }, { new: true }).select('fullName certificateName').lean();
    return res.json({ certificateName: user?.certificateName ?? '', fullName: user?.fullName ?? '' });
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : 'Unable to save the name' });
  }
});

/** Events this person was at on this day in earlier years, with their own photos and certificate. */
profileRouter.get('/me/on-this-day', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    return res.json(await myOnThisDay(req.userId as string));
  } catch {
    return res.status(500).json({ error: 'Unable to load your memories' });
  }
});
/** Turns the yearly On this day alerts on or off. */
profileRouter.patch('/me/on-this-day', requireAuth, async (req: AuthenticatedRequest, res) => {
  const enabled = (req.body as { enabled?: unknown })?.enabled !== false;
  await UserModel.updateOne({ _id: req.userId }, { $set: { onThisDayAlerts: enabled } });
  return res.json({ enabled });
});

profileRouter.get('/me/guest-list', requireAuth, async (req: AuthenticatedRequest, res) => {
  const user = await UserModel.findById(req.userId).select('guestVisibility').lean();
  return res.json({ guestVisibility: user?.guestVisibility ?? 'VISIBLE' });
});
profileRouter.patch('/me/guest-list', requireAuth, async (req: AuthenticatedRequest, res) => {
  const value = (req.body as { guestVisibility?: string })?.guestVisibility;
  if (!value || !['VISIBLE', 'DEPARTMENT_ONLY', 'HIDDEN'].includes(value)) return res.status(400).json({ error: 'Choose how you appear on guest lists' });
  await UserModel.updateOne({ _id: req.userId }, { $set: { guestVisibility: value } });
  return res.json({ guestVisibility: value });
});

profileRouter.get('/:username', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { username } = req.params;
    const requesterRole = req.user?.role;
    const requesterId = req.userId;

    if (requesterRole === 'ADMIN') {
      const result = await authStore.getProfileByUsernameForAdmin(username);
      if (!result) {
        return res.status(404).json({ error: 'User not found' });
      }

      return res.json({ user: authStore.toPublicUser(result.user), profile: result.publicProfile });
    }

    const targetUser = await authStore.getUserByUsername(username);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    const isOwner = requesterId && targetUser.id === requesterId;
    const visibility = targetUser.profile.profileVisibility;

    if (visibility === 'PRIVATE' && !isOwner) {
      return res.status(403).json({ error: 'This profile is private' });
    }

    if (visibility === 'UNLISTED' && !isOwner) {
      return res.status(403).json({ error: 'This profile is unlisted' });
    }

    if (!isOwner) {
      void recordProfileView({
        targetUserId: targetUser.id,
        viewerId: requesterId ?? null,
        viewerRole: (requesterRole as any) ?? 'ANON',
        source: 'PROFILE',
        ip: req.ip,
      });
    }

    // Gender is hidden unless the student chose to show it.
    const extra = await UserModel.findById(targetUser.id).select('gender showGender pronouns').lean();
    const viewerUser = authStore.toViewerUser(targetUser, { includePrivateFields: Boolean(isOwner) });
    // Whether the email is verified, community access and the join date are account details: owner only.
    const { emailVerified: _verified, communityAccessStatus: _access, createdAt: _created, updatedAt: _updated, ...publicUser } = viewerUser;
    return res.json({
      user: isOwner ? viewerUser : publicUser,
      gender: extra?.showGender && extra.gender && extra.gender !== 'PREFER_NOT_TO_SAY' ? extra.gender : '',
      pronouns: extra?.pronouns ?? '',
    });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to load profile' });
  }
});

profileRouter.get('/:username/certificates', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const targetUser = await authStore.getUserByUsername(req.params.username);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }
    const isOwner = req.userId && targetUser.id === req.userId;
    const isAdmin = req.user?.role === 'ADMIN';
    if (targetUser.profile.profileVisibility === 'PRIVATE' && !isOwner && !isAdmin) {
      return res.status(403).json({ error: 'This profile is private' });
    }
    if (targetUser.profile.showCertificates === false && !isOwner && !isAdmin) {
      return res.status(403).json({ error: 'Certificates are hidden on this profile' });
    }
    const certificates = await listUserCertificates(targetUser.id);
    return res.json({ certificates });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to load certificates' });
  }
});

// Your own stamps, by session, so an account without a username still sees them.
profileRouter.get('/attendance/mine', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const stamps = await listAttendanceStamps(String(req.userId));
    return res.json({ stamps });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to load attendance' });
  }
});

// Attendance stamps: every event the person fully attended, certificate or not.
profileRouter.get('/:username/attendance', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const targetUser = await authStore.getUserByUsername(req.params.username);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found' });
    }
    const isOwner = req.userId && targetUser.id === req.userId;
    const isAdmin = req.user?.role === 'ADMIN';
    if (targetUser.profile.profileVisibility === 'PRIVATE' && !isOwner && !isAdmin) {
      return res.status(403).json({ error: 'This profile is private' });
    }
    if (targetUser.profile.showTimeline === false && !isOwner && !isAdmin) {
      return res.status(403).json({ error: 'Attendance is hidden on this profile' });
    }
    const stamps = await listAttendanceStamps(targetUser.id);
    return res.json({ stamps });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to load attendance' });
  }
});

profileRouter.post('/onboarding/complete', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const user = await authStore.getUserById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    user.onboardingCompleted = true;
    await user.save();

    return res.json({
      user: authStore.toPublicUser(user),
      message: 'Onboarding completed',
    });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to complete onboarding',
    });
  }
});