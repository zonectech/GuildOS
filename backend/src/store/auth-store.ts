import { userSearchTerms } from '../utils/user-search';
import { createHash, randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { AuthTokenModel } from '../models/auth-token.model';
import { UserModel } from '../models/user.model';
import { ReputationScoreModel } from '../models/reputation-score.model';
import type { ProfileData, PublicUser, UserRole } from '../types';
import { hashPassword } from '../utils/password';
import { createRandomToken, createToken, verifyToken } from '../utils/token';

function toObjectId(value: string) {
  return new Types.ObjectId(value);
}

// Short-TTL cache of public user projections. List endpoints enrich rows one
// user at a time (feed authors, member lists, registrations), which turns into
// an N+1 query storm — this collapses repeats within a 30s window.
const PUBLIC_USER_CACHE_TTL_MS = 30_000;
const PUBLIC_USER_CACHE_MAX = 2_000;
const publicUserCache = new Map<string, { value: PublicUser | null; expires: number }>();

function normalizeAvatarUrl(avatar?: string) {
  if (!avatar) return '';
  // "pattern:<id>" is a built-in cover pattern (new website), not an uploaded file.
  if (avatar.startsWith('http://') || avatar.startsWith('https://') || avatar.startsWith('/') || /^pattern:[a-z]+$/.test(avatar)) {
    return avatar;
  }
  return `/uploads/${avatar}`;
}

function normalizeUsername(username?: string) {
  return (username ?? '').trim().toLowerCase();
}

function ensureUsernameFormat(username: string) {
  if (!username) return;
  if (username.length < 3 || username.length > 30) {
    throw new Error('Username must be between 3 and 30 characters');
  }
  if (!/^[a-z0-9_]+$/.test(username)) {
    throw new Error('Username may only contain letters, numbers, and underscores');
  }
}

/** How often a username may change: old profile links stop working, so not on a whim. */
export const USERNAME_CHANGE_DAYS = 30;
/** Names a person can't take when they change their username, so nobody passes as the team. */
const RESERVED_USERNAMES = new Set(['admin', 'administrator', 'kintriva', 'support', 'help', 'moderator', 'mod', 'official', 'team', 'staff', 'security']);

function normalizeProfile(profile?: Partial<ProfileData>): ProfileData {
  const username = normalizeUsername(profile?.username);
  return {
    username,
    phoneNumber: profile?.phoneNumber?.trim() ?? '',
    showPhoneNumber: profile?.showPhoneNumber ?? false,
    bio: profile?.bio?.trim() ?? '',
    tagline: (profile?.tagline ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
    location: profile?.location?.trim() ?? '',
    showLocation: profile?.showLocation ?? true,
    socialLinks: profile?.socialLinks ?? [],
    showSocialLinks: profile?.showSocialLinks ?? true,
    graduationYear: profile?.graduationYear ?? null,
    profileVisibility: profile?.profileVisibility ?? 'PUBLIC',
    showEmail: profile?.showEmail ?? false,
    showUniversity: profile?.showUniversity ?? true,
    showLeadership: profile?.showLeadership ?? true,
    showCertificates: profile?.showCertificates ?? true,
    // New accounts show their stamps on their profile; anyone can turn it off in Settings.
    showTimeline: profile?.showTimeline ?? true,
    availability: profile?.availability ?? 'CLOSED',
    jobSeeking: profile?.jobSeeking ?? false,
    internshipSeeking: profile?.internshipSeeking ?? false,
    openToRelocation: profile?.openToRelocation ?? false,
    allowRecruiterMessages: profile?.allowRecruiterMessages ?? true,
    messageDeleteScope: profile?.messageDeleteScope ?? 'EVERYONE',
    preferredIndustries: profile?.preferredIndustries ?? [],
    university: profile?.university?.trim() ?? '',
    faculty: profile?.faculty?.trim() ?? '',
    department: profile?.department?.trim() ?? '',
    level: profile?.level?.trim() ?? '',
    interests: profile?.interests ?? [],
    skills: profile?.skills ?? [],
    avatar: normalizeAvatarUrl(profile?.avatar?.trim() ?? ''),
    coverImage: normalizeAvatarUrl(profile?.coverImage?.trim() ?? ''),
  };
}


function toPublicUser(user: {
  _id: Types.ObjectId;
  fullName: string;
  email: string;
  role: UserRole;
  emailVerified: boolean;
  profile: ProfileData;
  onboardingCompleted: boolean;
  communityAccessStatus?: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: Date;
  updatedAt: Date;
}): PublicUser {
  const normalizedProfile = normalizeProfile(user.profile);
  return {
    id: user._id.toString(),
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    emailVerified: user.emailVerified,
    profileComplete: Boolean(
      normalizedProfile.interests.length &&
      user.onboardingCompleted,
    ),
    profile: normalizedProfile,
    communityAccessStatus: user.communityAccessStatus ?? 'NONE',
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function toPublicProfile(user: {
  _id: Types.ObjectId;
  fullName: string;
  profile: ProfileData;
  createdAt: Date;
  updatedAt: Date;
}) {
  const profile = user.profile;
  const isPrivate = profile.profileVisibility === 'PRIVATE';
  const showAcademic = profile.showUniversity !== false;

  if (isPrivate) {
    return {
      id: user._id.toString(),
      fullName: user.fullName,
      profileVisibility: profile.profileVisibility,
      avatar: normalizeAvatarUrl(profile.avatar),
      createdAt: user.createdAt.toISOString(),

      updatedAt: user.updatedAt.toISOString(),
    };
  }

  return {
    id: user._id.toString(),
    fullName: user.fullName,
    profileVisibility: profile.profileVisibility,
    avatar: normalizeAvatarUrl(profile.avatar),
    coverImage: normalizeAvatarUrl(profile.coverImage),
    university: showAcademic ? profile.university : '',
    faculty: showAcademic ? profile.faculty : '',
    department: showAcademic ? profile.department : '',
    level: showAcademic ? profile.level : '',
    interests: profile.interests,
    skills: profile.skills,
    bio: profile.bio,
    location: profile.location,
    socialLinks: profile.socialLinks,
    showPhoneNumber: profile.showPhoneNumber,
    showEmail: profile.showEmail,
    showLocation: profile.showLocation,
    showSocialLinks: profile.showSocialLinks,
    graduationYear: showAcademic ? profile.graduationYear : null,
    showLeadership: profile.showLeadership,
    showCertificates: profile.showCertificates,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function toViewerUser(
  user: {
    _id: Types.ObjectId;
    fullName: string;
    email: string;
    role: UserRole;
    emailVerified: boolean;
    profile: ProfileData;
    onboardingCompleted: boolean;
    communityAccessStatus?: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
    createdAt: Date;
    updatedAt: Date;
  },
  options: { includePrivateFields: boolean },
): PublicUser {
  if (options.includePrivateFields) {
    return toPublicUser(user);
  }
  const profile = normalizeProfile(user.profile);
  const showAcademic = profile.showUniversity !== false;
  return {
    ...toPublicUser(user),
    email: profile.showEmail ? user.email : '',
    profile: {
      ...profile,
      avatar: normalizeAvatarUrl(profile.avatar),
      coverImage: normalizeAvatarUrl(profile.coverImage),
      university: showAcademic ? profile.university : '',
      faculty: showAcademic ? profile.faculty : '',
      department: showAcademic ? profile.department : '',
      level: showAcademic ? profile.level : '',
      graduationYear: showAcademic ? profile.graduationYear : null,
      phoneNumber: profile.showPhoneNumber ? profile.phoneNumber : '',
      location: profile.showLocation ? profile.location : '',
      socialLinks: profile.showSocialLinks ? profile.socialLinks : [],
    },
  };
}

class AuthStore {
  /** Busts the short-TTL public projection cache after any user mutation. */
  invalidatePublicUser(id: string) {
    publicUserCache.delete(id);
  }

  async createUser(input: {
    fullName: string;
    email: string;
    password: string;
    role?: UserRole;
    profile?: Partial<ProfileData>;
  }) {
    const normalizedEmail = input.email.toLowerCase();

    const existing = await UserModel.findOne({ email: normalizedEmail });
    if (existing) {
      throw new Error('Email is already registered');
    }

    const { salt, hash } = hashPassword(input.password);
    const user = await UserModel.create({
      fullName: input.fullName.trim(),
      email: normalizedEmail,
      passwordHash: hash,
      passwordSalt: salt,
      role: input.role ?? 'STUDENT',
      emailVerified: false,
      profile: normalizeProfile(input.profile),
    });

    return user;
  }

  async getUserByEmail(email: string) {
    return UserModel.findOne({ email: email.toLowerCase() });
  }

  async getUserByUsername(username: string) {
    return UserModel.findOne({ 'profile.username': username.trim().toLowerCase() });
  }

  async getUserById(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      return null;
    }

    return UserModel.findById(toObjectId(id));
  }

  async searchPublicUsers(query: string, limit = 10) {
    const terms=userSearchTerms(query);
    if (!terms.length || query.trim().length < 2) return [] as Array<{id:string;fullName:string;email:string;username:string}>;
    const users=await UserModel.find({status:'ACTIVE',deletedAt:null,$and:terms.map(re=>({$or:[{fullName:re},{email:re},{'profile.username':re}]}))}).sort({fullName:1,_id:1}).limit(Math.min(Math.max(limit,1),30));
    return users.map((user) => ({
      id: user._id.toString(),
      fullName: user.fullName,
      email: user.email,
      username: user.profile?.username ?? '',
    }));
  }

  /**
   * Find a person to add as a helper, speaker or walk-in. Organizers see names, usernames and a masked
   * email only, so a search can't be used to collect students' addresses. A query with "@" matches one
   * whole email exactly; anything else matches names and usernames, from 3 characters.
   */
  async searchUsersForOrganizer(query: string, limit = 10, scope?: { userIds?: string[] }) {
    const q = query.trim();
    if (q.length < 3) return [] as Array<{ id: string; fullName: string; email: string; username: string }>;
    const filter: Record<string, unknown> = { status: 'ACTIVE', deletedAt: null };
    if (scope?.userIds) filter._id = { $in: scope.userIds };
    if (q.includes('@')) filter.email = q.toLowerCase();
    else {
      const terms = userSearchTerms(q);
      if (!terms.length) return [];
      filter.$and = terms.map((re) => ({ $or: [{ fullName: re }, { 'profile.username': re }] }));
    }
    const users = await UserModel.find(filter).select('fullName email profile.username').sort({ fullName: 1, _id: 1 }).limit(Math.min(Math.max(limit, 1), 20));
    return users.map((user) => ({ id: user._id.toString(), fullName: user.fullName, email: maskEmail(user.email), username: user.profile?.username ?? '' }));
  }

  async searchUsersForAdmin(query: string, options: { page?: number; limit?: number } = {}) {
    const q = query.trim();
    let filter: Record<string, unknown> = {};
    if (q.length >= 2) {
      const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter = { $or: [{ fullName: re }, { email: re }, { 'profile.username': re }] };
    }
    const limit = Math.min(Math.max(options.limit ?? 25, 1), 50);
    const page = Math.max(options.page ?? 1, 1);
    const skip = (page - 1) * limit;
    const [rows, total] = await Promise.all([
      UserModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      UserModel.countDocuments(filter),
    ]);
    const users = rows.map((user) => ({
      id: user._id.toString(),
      fullName: user.fullName,
      email: user.email,
      username: user.profile?.username ?? '',
      role: user.role,
      emailVerified: user.emailVerified,
      status: user.status ?? 'ACTIVE',
      blocked: user.status === 'BLOCKED',
      blockReason: user.blockReason ?? '',
      deleted: Boolean(user.deletedAt),
      createdAt: user.createdAt.toISOString(),
    }));
    return { users, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
  }

  async setUserRole(id: string, role: UserRole) {
    const user = await this.getUserById(id);
    if (!user) {
      return null;
    }
    user.role = role;
    await user.save();
    return user;
  }

  async setUserBlocked(id: string, blocked: boolean, reason = '') {
    const user = await this.getUserById(id);
    if (!user) {
      return null;
    }
    user.status = blocked ? 'BLOCKED' : 'ACTIVE';
    user.blockedAt = blocked ? new Date() : null;
    user.blockReason = blocked ? reason : '';
    await user.save();
    if (blocked) {
      await this.revokeTokensForUser(id, 'refresh');
    }
    return user;
  }

  async setUserDeleted(id: string, deleted: boolean) {
    const user = await this.getUserById(id);
    if (!user) {
      return null;
    }
    user.deletedAt = deleted ? new Date() : null;
    await user.save();
    if (deleted) {
      await this.revokeTokensForUser(id, 'refresh');
    }
    return user;
  }

  async searchPublicPeople(query: string, limit = 10) {
    const terms=userSearchTerms(query);
    if(query.trim().length<2 || !terms.length)return [];
    const users=await UserModel.find({status:{$ne:'BLOCKED'},deletedAt:null,'profile.username':{$nin:['',null]},'profile.profileVisibility':{$ne:'PRIVATE'},$and:terms.map(re=>({$or:[{fullName:re},{'profile.username':re}]}))}).sort({fullName:1,_id:1}).limit(Math.min(Math.max(limit,1),20));
    return users.map((user) => ({
      id: user._id.toString(),
      fullName: user.fullName,
      username: user.profile?.username ?? '',
      avatar: normalizeAvatarUrl(user.profile?.avatar ?? ''),
      headline: [user.profile?.department, user.profile?.university].filter(Boolean).join(' · '),
    }));
  }

  async verifyEmail(id: string) {
    const user = await this.getUserById(id);
    if (!user) {
      return null;
    }

    user.emailVerified = true;
    await user.save();
    this.invalidatePublicUser(id);
    return user;
  }

  async updateProfile(id: string, input: ProfileData & { fullName?: string }) {
    const user = await this.getUserById(id);
    if (!user) {
      return null;
    }

    if (input.fullName) {
      user.fullName = input.fullName.trim();
    }

    const { fullName: _fullName, ...profile } = input;
    const nextProfile = normalizeProfile(profile);
    // Most callers pass the whole profile without the tagline; keep the saved one unless it was sent.
    if (profile.tagline === undefined) nextProfile.tagline = normalizeProfile(user.profile).tagline;
    ensureUsernameFormat(nextProfile.username);

    const currentUsername = normalizeUsername(user.profile.username);
    const nextUsername = normalizeUsername(nextProfile.username);
    if (currentUsername && nextUsername !== currentUsername) {
      if (!nextUsername) throw new Error('Username is required');
      if (RESERVED_USERNAMES.has(nextUsername)) throw new Error('That username is reserved. Try another.');
      const last = user.usernameChangedAt ? new Date(user.usernameChangedAt).getTime() : 0;
      const nextAllowed = last + USERNAME_CHANGE_DAYS * 24 * 60 * 60 * 1000;
      if (last && Date.now() < nextAllowed) {
        const when = new Date(nextAllowed).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
        throw new Error(`You can change your username again on ${when}.`);
      }
      user.usernameChangedAt = new Date();
    }

    user.profile = nextProfile;
    await user.save();
    this.invalidatePublicUser(id);
    return user;
  }

  async updateCareerPreferences(
    id: string,
    prefs: {
      availability?: 'OPEN' | 'CASUAL' | 'CLOSED';
      jobSeeking?: boolean;
      internshipSeeking?: boolean;
      openToRelocation?: boolean;
      preferredIndustries?: string[];
    },
  ) {
    const user = await this.getUserById(id);
    if (!user) {
      return null;
    }
    if (prefs.availability !== undefined && ['OPEN', 'CASUAL', 'CLOSED'].includes(prefs.availability)) {
      user.profile.availability = prefs.availability;
    }
    if (prefs.jobSeeking !== undefined) user.profile.jobSeeking = Boolean(prefs.jobSeeking);
    if (prefs.internshipSeeking !== undefined) user.profile.internshipSeeking = Boolean(prefs.internshipSeeking);
    if (prefs.openToRelocation !== undefined) user.profile.openToRelocation = Boolean(prefs.openToRelocation);
    if (prefs.preferredIndustries !== undefined && Array.isArray(prefs.preferredIndustries)) {
      user.profile.preferredIndustries = prefs.preferredIndustries.map(String).filter(Boolean).slice(0, 10);
    }
    user.markModified('profile');
    await user.save();
    this.invalidatePublicUser(id);

    // Keep the reputation aggregate's denormalized availability in sync for candidate search.
    await ReputationScoreModel.updateOne(
      { userId: id },
      { $set: { availability: user.profile.availability, jobSeeking: user.profile.jobSeeking } },
    );

    return user;
  }

  async setPassword(id: string, password: string) {
    const user = await this.getUserById(id);
    if (!user) {
      return null;
    }

    const { salt, hash } = hashPassword(password);
    user.passwordHash = hash;
    user.passwordSalt = salt;
    user.passwordUnset = false;
    await user.save();
    return user;
  }

  async issueOpaqueToken(userId: string, purpose: 'email-verification' | 'password-reset', ttlMs: number) {
    const token = createRandomToken();
    const tokenHash = createHash('sha256').update(token).digest('hex');

    await AuthTokenModel.create({
      userId: toObjectId(userId),
      purpose,
      tokenHash,
      expiresAt: new Date(Date.now() + ttlMs),
    });

    return token;
  }

  async issueRefreshToken(userId: string, ttlMs: number) {
    const token = createToken(
      {
        sub: userId,
        purpose: 'refresh',
        jti: randomUUID(),
      },
      ttlMs,
    );
    const tokenHash = createHash('sha256').update(token).digest('hex');

    await AuthTokenModel.create({
      userId: toObjectId(userId),
      purpose: 'refresh',
      tokenHash,
      expiresAt: new Date(Date.now() + ttlMs),
    });

    return token;
  }

  async consumeToken(token: string, purpose: 'email-verification' | 'password-reset') {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const record = await AuthTokenModel.findOne({ tokenHash, purpose });

    if (!record || record.revokedAt || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
      return null;
    }

    record.usedAt = new Date();
    await record.save();
    return record;
  }

  async consumeRefreshToken(token: string) {
    const payload = verifyToken(token);
    if (!payload || payload.purpose !== 'refresh') {
      return null;
    }

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const record = await AuthTokenModel.findOne({ tokenHash, purpose: 'refresh' });

    if (!record || record.revokedAt || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
      return null;
    }

    record.usedAt = new Date();
    await record.save();
    return { payload, record };
  }

  async revokeTokensForUser(userId: string, purpose?: 'refresh' | 'email-verification' | 'password-reset') {
    await AuthTokenModel.updateMany(
      {
        userId: toObjectId(userId),
        ...(purpose ? { purpose } : {}),
        revokedAt: null,
        usedAt: null,
      },
      {
        $set: { revokedAt: new Date() },
      },
    );
  }

  async getPublicUserById(id: string) {
    // Hot path: list endpoints (feed, members, registrations) enrich rows one
    // user at a time. A short-TTL cache collapses those repeated lookups
    // without meaningful staleness (profile edits bust the entry immediately).
    const cached = publicUserCache.get(id);
    if (cached && cached.expires > Date.now()) {
      return cached.value;
    }
    const user = await this.getUserById(id);
    const value = user ? toPublicUser(user) : null;
    if (publicUserCache.size >= PUBLIC_USER_CACHE_MAX) {
      // Simple bound: drop the oldest entry (insertion order).
      const oldest = publicUserCache.keys().next().value;
      if (oldest !== undefined) publicUserCache.delete(oldest);
    }
    publicUserCache.set(id, { value, expires: Date.now() + PUBLIC_USER_CACHE_TTL_MS });
    return value;
  }

  /**
   * Batch variant of getPublicUserById for paged lists (members, registrations):
   * cache hits are reused, ALL misses resolve in ONE query instead of N — the
   * fix for the N+1 enrichment storm on large communities.
   */
  async getPublicUsersByIds(ids: string[]): Promise<Map<string, PublicUser | null>> {
    const result = new Map<string, PublicUser | null>();
    const misses: string[] = [];
    for (const id of ids) {
      const cached = publicUserCache.get(id);
      if (cached && cached.expires > Date.now()) result.set(id, cached.value);
      else if (Types.ObjectId.isValid(id)) misses.push(id);
      else result.set(id, null);
    }

    if (misses.length) {
      const users = await UserModel.find({ _id: { $in: misses.map((id) => toObjectId(id)) } });
      const byId = new Map(users.map((u) => [u._id.toString(), u]));
      for (const id of misses) {
        const user = byId.get(id);
        const value = user ? toPublicUser(user) : null;
        if (publicUserCache.size >= PUBLIC_USER_CACHE_MAX) {
          const oldest = publicUserCache.keys().next().value;
          if (oldest !== undefined) publicUserCache.delete(oldest);
        }
        publicUserCache.set(id, { value, expires: Date.now() + PUBLIC_USER_CACHE_TTL_MS });
        result.set(id, value);
      }
    }

    return result;
  }

  toViewerUser(
    user: NonNullable<Awaited<ReturnType<AuthStore['getUserById']>>>,
    options: { includePrivateFields: boolean },
  ) {
    return toViewerUser(user, options);
  }

  async getActivePublicUserById(id: string) {
    const user = await this.getUserById(id);
    if (!user || user.status === 'BLOCKED' || user.deletedAt) {
      return null;
    }
    return toPublicUser(user);
  }

  async getPublicProfileByUsername(username: string) {
    const user = await this.getUserByUsername(username);
    if (!user) {
      return null;
    }

    if (user.status === 'BLOCKED' || user.deletedAt) {
      return null;
    }

    if (user.profile.profileVisibility === 'PRIVATE') {
      return null;
    }

    return toPublicProfile(user);
  }

  async getProfileByUsernameForAdmin(username: string) {
    const user = await this.getUserByUsername(username);
    if (!user) {
      return null;
    }

    return {
      user,
      publicProfile: toPublicProfile(user),
      publicUser: toPublicUser(user),
    };
  }

  async deleteUser(id: string) {
    await UserModel.findByIdAndDelete(toObjectId(id));
    await AuthTokenModel.deleteMany({ userId: toObjectId(id) });
    this.invalidatePublicUser(id);
  }

  toPublicUser(user: NonNullable<Awaited<ReturnType<AuthStore['getUserById']>>>) {
    return toPublicUser(user);
  }
}

/** "kolawole@gmail.com" -> "ko•••@gmail.com". */
export function maskEmail(email: string) {
  const [name, domain] = String(email ?? '').split('@');
  if (!domain) return '';
  return `${name.slice(0, Math.min(2, name.length))}•••@${domain}`;
}

export const authStore = new AuthStore();
export { toPublicUser };
