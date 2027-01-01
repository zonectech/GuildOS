import { toPersonCard } from '../../utils/public-shapes';
import { resolveOrProposeInstitution } from '../community-school.service';
import { schoolEmailVerification } from '../community-access.service';
import { schoolEmailNeeded } from './chapter-school';
import { randomUUID } from 'node:crypto';
import { hasApprovedCommunityAccess } from '../community-access-policy';
import mongoose from 'mongoose';
import { COMMUNITY_ACCENTS, CommunityModel, type CommunityAccent, type CommunityVerificationMethod, type CommunityRole } from '../../models/community.model';
import { CommunityJoinRequestModel, type CommunityJoinRequestStatus } from '../../models/community-join-request.model';
import { CommunityEndorsementModel } from '../../models/community-endorsement.model';
import { MembershipModel } from '../../models/membership.model';
import { UserModel } from '../../models/user.model';
import { PostModel } from '../../models/post.model';
import { CommunityFollowModel } from '../../models/community-follow.model';
import { EventModel } from '../../models/event.model';
import { EventFeedbackModel } from '../../models/event-feedback.model';
import { MembershipActivityModel } from '../../models/membership-activity.model';
import { authStore } from '../../store/auth-store';
import { canRequestCommunity } from '../community-access-policy';
import { createNotification } from '../notification.service';
import { alertAdminsOfReview } from './review-alerts';
import { communityWalletSnapshot } from './community-wallet.service';
import { isRankingEnabled } from '../ranking/ranking.config';
import { rankCommunitiesForUser } from '../ranking/community-ranking.service';
import {
  slugify,
  normalizeHandle,
  handleProblem,
  handleTaken,
  suggestHandle,
  findCommunityByHandle,
  HANDLE_CHANGE_DAYS,
  ensureNonEmpty,
  validateCommunityFields,
  hasCommunityPermission,
  openLeadershipRole,
  logMembershipActivity,
  LEADER_ROLES,
  ENDORSEMENT_THRESHOLD,
} from './community-shared';
import { listCommunityEndorsements } from './community-endorsement.service';
import { findInstitutionByName, institutionAcceptsEmail } from '../institution.service';
import {
  enforceCommunityCreationQuota,
  enforceSafeCommunityContent,
  enforceUniqueCommunityName,
} from '../community-creation-policy.service';
import { normalizeChatLinks } from '../../utils/chat-links';

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function getEmailDomain(email: string) {
  return normalizeEmail(email).split('@')[1] ?? '';
}

// Consumer providers that can never count as an institutional email.
const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'outlook.com', 'hotmail.com',
  'live.com', 'msn.com', 'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com',
  'gmx.com', 'mail.com', 'zoho.com', 'yandex.com', 'pm.me', 'fastmail.com',
]);
const ACADEMIC_DOMAIN = /(^|\.)(edu|ac|sch)(\.[a-z]{2,})?$/i;

function isAcademicEmail(email: string) {
  const domain = getEmailDomain(email);
  if (!domain || FREE_EMAIL_DOMAINS.has(domain)) return false;
  return ACADEMIC_DOMAIN.test(domain);
}

/**
 * A verified academic inbox is evidence for the community review. Official
 * community status always requires admin approval.
 */
function isVerifiedUniversityEmail(schoolEmail: string, schoolEmailVerified: boolean) {
  return schoolEmailVerified && isAcademicEmail(schoolEmail);
}

export async function communityVerificationPolicy(input: {
  schoolEmail: string;
  schoolEmailVerified: boolean;
  university: string;
  institution: { emailDomains: string[] };
  verificationMethod?: 'UNIVERSITY_EMAIL' | 'ENDORSEMENT' | 'MANUAL' | 'NONE';
}): Promise<{
  allowed: boolean;
  verificationStatus: 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  verificationMethod: CommunityVerificationMethod;
  reason?: string;
}> {
  const universityEmailVerified =
    isVerifiedUniversityEmail(input.schoolEmail, input.schoolEmailVerified) &&
    institutionAcceptsEmail(input.institution, input.schoolEmail);

  // Legacy clients that skip evidence still enter the admin review queue.
  if (input.verificationMethod === 'NONE') {
    return {
      allowed: true,
      verificationStatus: 'PENDING',
      verificationMethod: 'MANUAL',
      reason: 'Admin review is required before official community verification',
    };
  }

  if (input.verificationMethod === 'UNIVERSITY_EMAIL') {
    if (universityEmailVerified) {
      return {
        allowed: true,
        verificationStatus: 'PENDING',
        verificationMethod: 'UNIVERSITY_EMAIL',
      };
    }

    return {
      allowed: true,
      verificationStatus: 'PENDING',
      verificationMethod: 'MANUAL',
      reason: 'Your verified school-email domain must match the selected institution. Admin review is required.',
    };
  }

  if (input.verificationMethod === 'ENDORSEMENT') {
    return {
      allowed: true,
      verificationStatus: 'PENDING',
      verificationMethod: 'ENDORSEMENT',
      reason: `Needs ${ENDORSEMENT_THRESHOLD} endorsements from verified leaders at ${input.university || 'your university'}`,
    };
  }

  if (input.verificationMethod === 'MANUAL') {
    return {
      allowed: true,
      verificationStatus: 'PENDING',
      verificationMethod: 'MANUAL',
      reason: 'Requires admin review',
    };
  }

  if (universityEmailVerified) {
    return {
      allowed: true,
      verificationStatus: 'PENDING',
      verificationMethod: 'UNIVERSITY_EMAIL',
    };
  }

  return {
    allowed: true,
    verificationStatus: 'PENDING',
    verificationMethod: 'MANUAL',
    reason: 'Requires admin review',
  };
}

export async function getUserMemberships(userId: string) {
  const memberships = await MembershipModel.find({ userId }).sort({ joinedAt: -1 }).lean();

  const withCommunity = await Promise.all(
    memberships.map(async (membership) => {
      const community = await CommunityModel.findById(membership.communityId).lean();
      return {
        membershipId: membership._id.toString(),
        role: membership.role,
        status: membership.status,
        joinedAt: membership.joinedAt,
        community: community
          ? {
              id: community._id.toString(),
              name: community.name,
              slug: community.slug,
              logo: community.logo,
              verificationStatus: community.verificationStatus,
            }
          : null,
      };
    }),
  );

  return withCommunity.filter((entry) => entry.community !== null);
}

export async function getCommunityActivity(communityId: string, actorId: string, limit = 50) {
  const community = await CommunityModel.findById(communityId).lean();
  if (!community) {
    throw new Error('Community not found');
  }

  const actor = await MembershipModel.findOne({ communityId, userId: actorId, status: 'ACTIVE' }).lean();
  if (!actor || !hasCommunityPermission(actor.role, 'PRESIDENT')) {
    throw new Error('Insufficient permissions');
  }

  const activity = await MembershipActivityModel.find({ communityId })
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(limit, 1), 100))
    .lean();

  const enriched = await Promise.all(
    activity.map(async (entry) => {
      const actorUser = entry.actorId ? await authStore.getPublicUserById(entry.actorId.toString()) : null;
      const membership = await MembershipModel.findById(entry.membershipId).lean();
      const memberUser = membership ? await authStore.getPublicUserById(membership.userId.toString()) : null;

      return {
        id: entry._id.toString(),
        action: entry.action,
        createdAt: entry.createdAt,
        metadata: entry.metadata ?? {},
        actor: actorUser ? { id: actorUser.id, fullName: actorUser.fullName } : null,
        member: memberUser ? { id: memberUser.id, fullName: memberUser.fullName } : null,
      };
    }),
  );

  return enriched;
}

export async function createCommunity(input: {
  name: string;
  shortDescription: string;
  description?: string;
  logo: string;
  coverImage?: string;
  category: string;
  university: string;
  faculty?: string;
  department?: string;
  whatsappLink?: string;
  channelLink?: string;
  chatLinks?: Array<{ platform: string; url: string; label?: string }>;
  visibility?: 'PUBLIC' | 'PRIVATE';
  autoApprove?: boolean;
  verificationMethod?: 'UNIVERSITY_EMAIL' | 'ENDORSEMENT' | 'MANUAL' | 'NONE';
  endorsementLetter?: string;
  /** The applicant's note to reviewers: their role and how to confirm it. */
  requestNote?: string;
  /** The handle the leader picked; one is made from the name when it's left out. */
  handle?: string;
  /** Set when the community is a campus chapter of a bigger organization. */
  parentOrganization?: string;
  /** The creator's title on the team, e.g. Founder or Campus lead. */
  creatorTitle?: string;
  creatorId: string;
}) {
  ensureNonEmpty(input.name, 'Community name');
  ensureNonEmpty(input.shortDescription, 'Short description');
  ensureNonEmpty(input.logo, 'Logo');
  ensureNonEmpty(input.category, 'Category');
  ensureNonEmpty(input.university, 'University');

  // Platform-agnostic chat links; legacy whatsappLink-only clients still work.
  let chatLinks = normalizeChatLinks(input.chatLinks);
  if (!chatLinks.length && input.whatsappLink?.trim()) {
    chatLinks = normalizeChatLinks([{ platform: 'WHATSAPP', url: input.whatsappLink.trim() }]);
  }
  if (!chatLinks.length) {
    throw new Error('Add at least one chat link (WhatsApp, Discord, Telegram, Slack, or other) so members can reach the community');
  }

  validateCommunityFields({
    name: input.name,
    shortDescription: input.shortDescription,
    description: input.description,
    category: input.category,
    university: input.university,
    faculty: input.faculty,
    department: input.department,
  });
  enforceSafeCommunityContent(input.name, input.shortDescription, input.description);

  const creator = await authStore.getPublicUserById(input.creatorId);
  if (!creator) {
    throw new Error('Creator not found');
  }

  if (!(await canRequestCommunity(input.creatorId))) {
    throw new Error('Verify your account email before creating a community');
  }

  const institution = await resolveOrProposeInstitution(input.university);
  if (!institution) throw new Error('Unable to resolve school for review');

  const normalizedName = await enforceUniqueCommunityName(input.name, institution._id.toString());
  await enforceCommunityCreationQuota(input.creatorId);

  const creatorDoc = await UserModel.findById(input.creatorId)
    .select('email emailVerified communityAccessEmail communityAccessEmailVerified')
    .lean();

  const proof = schoolEmailVerification(creatorDoc ?? {});
  // A campus chapter's lead must verify a school email from the chapter's school (one they
  // signed up with counts). Where the school's domains aren't known, any verified school email counts.
  if (String(input.parentOrganization ?? '').trim()) {
    const domains = institution.emailDomains ?? [];
    if (!proof.verified || (domains.length && !institutionAcceptsEmail(institution, proof.email))) throw new Error(schoolEmailNeeded(institution.name));
  }
  const policy = await communityVerificationPolicy({
    schoolEmail: proof.email,
    schoolEmailVerified: proof.verified,
    university: institution.name,
    institution,
    verificationMethod: input.verificationMethod,
  });

  // Cold-start trust rule: anything landing in manual review must carry an
  // endorsement letter from a recognized leader (professor, SUG/MSSN leader,
  // organizational leadership) so admins have evidence to review.
  if (policy.verificationStatus === 'PENDING' && policy.verificationMethod === 'MANUAL' && !proof.verified && !input.endorsementLetter?.trim()) {
    throw new Error(
      'An endorsement letter is required for manual review. Upload a letter from a recognized leader: a professor, SUG or MSSN leader, or other institutional/organizational leadership.',
    );
  }

  let slug: string;
  if (input.handle !== undefined && String(input.handle).trim()) {
    slug = normalizeHandle(input.handle);
    const problem = handleProblem(slug);
    if (problem) throw new Error(problem);
    if (await handleTaken(slug)) throw new Error('That handle is taken. Try another one.');
  } else {
    slug = await suggestHandle(input.name);
  }

  const community = await CommunityModel.create({
    name: input.name.trim(),
    normalizedName,
    slug,
    shortDescription: input.shortDescription.trim(),
    description: input.description?.trim() ?? '',
    logo: input.logo.trim(),
    coverImage: input.coverImage?.trim() ?? '',
    category: input.category.trim(),
    university: institution.name,
    institutionId: institution._id,
    faculty: input.faculty?.trim() ?? '',
    department: input.department?.trim() ?? '',
    whatsappLink: input.whatsappLink?.trim() || chatLinks.find((link) => link.platform === 'WHATSAPP')?.url || '',
    channelLink: input.channelLink?.trim() ?? '',
    chatLinks,
    visibility: input.visibility ?? 'PUBLIC',
    autoApprove: input.autoApprove ?? true,
    verificationStatus: policy.verificationStatus,
    verificationMethod: policy.verificationMethod,
    endorsementLetter: input.endorsementLetter?.trim() ?? '',
    requestNote: String(input.requestNote ?? '').trim().slice(0, 600),
    parentOrganization: String(input.parentOrganization ?? '').trim().slice(0, 80),
    verifiedBy: policy.verificationStatus === 'VERIFIED' ? input.creatorId : null,
    verifiedAt: policy.verificationStatus === 'VERIFIED' ? new Date() : null,
    verificationNotes: policy.reason ?? '',
    founder: input.creatorId,
    archivedAt: null,
    archivedBy: null,
    archiveReason: '',
    memberCount: 1,
    eventCount: 0,
  });

  await MembershipModel.create({
    userId: input.creatorId,
    communityId: community._id,
    role: 'FOUNDER',
    assignedBy: input.creatorId,
    title: String(input.creatorTitle ?? '').trim().slice(0, 60),
  });

  const founderMembership = await MembershipModel.findOne({ communityId: community._id, userId: input.creatorId });
  if (founderMembership) {
    await openLeadershipRole({
      membershipId: founderMembership._id,
      communityId: community._id,
      userId: input.creatorId,
      role: 'FOUNDER',
      assignedBy: input.creatorId,
      verified: community.verificationStatus === 'VERIFIED',
    });
    await logMembershipActivity(founderMembership._id, community._id, 'MEMBER_JOINED', input.creatorId, { role: 'FOUNDER' });
  }

  if (community.verificationStatus === 'PENDING') {
    void alertAdminsOfReview({ kind: 'community', name: community.name, detail: `${community.name} at ${community.university} is waiting for approval.` });
  }

  return community;
}

export async function listCommunities() {
  // Public discovery surfaces verified AND unverified communities (unverified
  // ones run in a restricted tier — no certificates/points/roles/paid events).
  // Pending-review, rejected, private, and archived communities stay hidden.
  return CommunityModel.find({
    verificationStatus: { $in: ['VERIFIED', 'UNVERIFIED'] },
    visibility: 'PUBLIC',
    archivedAt: null,
  })
    .sort({ createdAt: -1 })
    .lean();
}

/**
 * Facebook-style community suggestions for a student: ranks verified public
 * communities the user hasn't joined/followed by how well they match the user's
 * school (university/faculty/department), interests, and location. Falls back to
 * popular communities when there aren't enough personalised matches.
 */
export async function listSuggestedCommunities(userId: string, limit = 6) {
  // Weighted ranking with activity signals (docs/discovery-ranking-algorithms.md §4) when enabled.
  if (isRankingEnabled()) return rankCommunitiesForUser(userId, limit);

  const user = await UserModel.findById(userId).lean();
  const profile = user?.profile;
  const norm = (value?: string) => (value ?? '').trim().toLowerCase();
  const university = norm(profile?.university);
  const faculty = norm(profile?.faculty);
  const department = norm(profile?.department);
  const location = norm(profile?.location);
  const interests = (profile?.interests ?? []).map((i) => norm(i)).filter(Boolean);

  const [memberships, follows, communities] = await Promise.all([
    MembershipModel.find({ userId, status: { $nin: ['REMOVED', 'LEFT'] } }).select('communityId').lean(),
    CommunityFollowModel.find({ userId }).select('communityId').lean(),
    CommunityModel.find({ verificationStatus: 'VERIFIED', visibility: 'PUBLIC', archivedAt: null }).lean(),
  ]);

  const excluded = new Set(
    [...memberships, ...follows].map((row) => row.communityId?.toString()).filter(Boolean) as string[],
  );

  const scored = communities
    .filter((c) => !excluded.has(c._id.toString()))
    .map((c) => {
      const cUni = norm(c.university);
      const cFac = norm(c.faculty);
      const cDep = norm(c.department);
      const cCat = norm(c.category);
      const haystack = [c.name, c.shortDescription, c.description, c.category].filter(Boolean).join(' ').toLowerCase();

      let score = 0;
      let reason = '';

      if (university && cUni && cUni === university) {
        score += 5;
        reason = 'From your school';
      }
      if (department && cDep && cDep === department) {
        score += 4;
        if (!reason) reason = 'Popular in your department';
      } else if (faculty && cFac && cFac === faculty) {
        score += 3;
        if (!reason) reason = 'Popular in your faculty';
      }

      const matchedInterests = interests.filter((i) => cCat.includes(i) || haystack.includes(i));
      if (matchedInterests.length) {
        score += 2 * matchedInterests.length;
        if (!reason) reason = `Matches your interest in ${matchedInterests[0]}`;
      }

      if (location && (cUni.includes(location) || haystack.includes(location))) {
        score += 2;
        if (!reason) reason = 'Near your location';
      }

      const popularity = (c.memberCount ?? 0) + (c.followerCount ?? 0);
      return { community: c, score, popularity, reason: reason || 'Popular on campus' };
    });

  scored.sort((a, b) => b.score - a.score || b.popularity - a.popularity);

  return scored.slice(0, limit).map(({ community, reason }) => ({ ...community, reason }));
}

async function leaderCommunityIds(userId: string) {
  const memberships = await MembershipModel.find({
    userId,
    role: { $in: LEADER_ROLES },
    status: 'ACTIVE',
  })
    .select('communityId')
    .lean();

  return memberships.map((membership) => membership.communityId);
}

/**
 * Communities the given user personally manages (holds a leadership role in).
 * Shows only active communities — verified (approved) and pending. Rejected and
 * archived communities are moved to the history view. Admins should use the
 * admin endpoints for the full list.
 */
export async function listManagedCommunities(userId: string) {
  const ids = await leaderCommunityIds(userId);
  if (!ids.length) {
    return [];
  }

  const communities = await CommunityModel.find({
    _id: { $in: ids },
    archivedAt: null,
    verificationStatus: { $in: ['UNVERIFIED', 'VERIFIED', 'PENDING'] },
  })
    .sort({ createdAt: -1 })
    .lean();
  if (!communities.length) return communities;
  // For the "Set up your community" checklist: how many leaders and events each one has.
  const communityIds = communities.map((c) => c._id);
  const [leaders, events] = await Promise.all([
    MembershipModel.aggregate<{ _id: unknown; n: number }>([
      { $match: { communityId: { $in: communityIds }, role: { $in: LEADER_ROLES }, status: 'ACTIVE' } },
      { $group: { _id: '$communityId', n: { $sum: 1 } } },
    ]),
    EventModel.aggregate<{ _id: unknown; n: number }>([
      { $match: { communityId: { $in: communityIds } } },
      { $group: { _id: '$communityId', n: { $sum: 1 } } },
    ]),
  ]);
  const count = (rows: { _id: unknown; n: number }[]) => new Map(rows.map((r) => [String(r._id), r.n]));
  const leaderCounts = count(leaders);
  const eventCounts = count(events);
  return communities.map((c) => ({ ...c, leaderCount: leaderCounts.get(String(c._id)) ?? 0, eventCount: eventCounts.get(String(c._id)) ?? 0 }));
}

/**
 * Rejected or archived communities the user leads — surfaced only in the
 * owner's history view, never in the normal management list.
 */
export async function listManagedCommunityHistory(userId: string) {
  const ids = await leaderCommunityIds(userId);
  if (!ids.length) {
    return [];
  }

  return CommunityModel.find({
    _id: { $in: ids },
    $or: [{ verificationStatus: 'REJECTED' }, { archivedAt: { $ne: null } }],
  })
    .sort({ updatedAt: -1 })
    .lean();
}

export async function getCommunityBySlug(slug: string) {
  return findCommunityByHandle(slug);
}

export async function getCommunityById(id: string) {
  return CommunityModel.findById(id);
}

export async function setCommunityPremium(id: string, isPremium: boolean) {
  const community = await CommunityModel.findById(id);
  if (!community) {
    throw new Error('Community not found');
  }
  community.isPremium = isPremium;
  await community.save();
  return community;
}

export async function getCommunityByInviteToken(token: string) {
  return CommunityModel.findOne({ inviteToken: token, inviteEnabled: true });
}

export async function getCommunityMembership(communityId: string, userId: string) {
  return MembershipModel.findOne({ communityId, userId, status: 'ACTIVE' });
}

export async function getCommunityJoinRequest(communityId: string, userId: string) {
  return CommunityJoinRequestModel.findOne({ communityId, userId }).lean();
}

export async function getCommunityMembers(communityId: string) {
  const memberships = await MembershipModel.find({ communityId }).sort({ joinedAt: 1 }).lean();

  const members = await Promise.all(
    memberships.map(async (membership) => {
      const user = await authStore.getPublicUserById(membership.userId.toString());
      return user ? { membership, user } : null;
    }),
  );

  return members.filter(Boolean);
}

/**
 * Large-membership member management: paginated, searchable roster.
 * - COORDINATOR+ only (same gate as the full list)
 * - `q` searches member names/usernames server-side (via the user collection first,
 *   then intersecting with this community's memberships — bounded at 200 matches)
 * - cursor = last membership id of the previous page (memberships are immutable per
 *   user+community, and _id order tracks join order)
 * - one batched user lookup per page instead of N+1
 */
export async function listCommunityMembersPaged(
  communityId: string,
  actorId: string,
  options?: { limit?: number; cursor?: string; q?: string; role?: string },
) {
  const actor = await MembershipModel.findOne({ communityId, userId: actorId, status: 'ACTIVE' }).lean();
  if (!actor || !hasCommunityPermission(actor.role, 'COORDINATOR')) {
    throw new Error('Insufficient permissions');
  }

  const limit = Math.min(Math.max(options?.limit ?? 50, 1), 100);
  const query: Record<string, unknown> = { communityId };
  const VALID_MEMBER_ROLES: CommunityRole[] = ['MEMBER', 'VOLUNTEER', 'COORDINATOR', 'ORGANIZER', 'SECRETARY', 'TREASURER', 'VICE_PRESIDENT', 'PRESIDENT', 'FOUNDER'];
  if (options?.role && VALID_MEMBER_ROLES.includes(options.role as CommunityRole)) {
    query.role = options.role;
  }

  const q = options?.q?.trim() ?? '';
  if (q.length >= 2) {
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const matchingUsers = await UserModel.find({ $or: [{ fullName: re }, { 'profile.username': re }] })
      .select('_id')
      .limit(200)
      .lean();
    query.userId = { $in: matchingUsers.map((u) => u._id) };
  }

  if (options?.cursor && mongoose.Types.ObjectId.isValid(options.cursor)) {
    query._id = { $gt: new mongoose.Types.ObjectId(options.cursor) };
  }

  const [memberships, total] = await Promise.all([
    MembershipModel.find(query).sort({ _id: 1 }).limit(limit + 1).lean(),
    MembershipModel.countDocuments({ communityId }),
  ]);

  const page = memberships.slice(0, limit);
  const nextCursor = memberships.length > limit ? page[page.length - 1]._id.toString() : null;

  const users = await authStore.getPublicUsersByIds(page.map((m) => m.userId.toString()));
  const members = page
    .map((membership) => {
      const user = users.get(membership.userId.toString());
      // Email addresses go to the Owner only; admins manage members by name.
      return user ? { membership, user: actor.role === 'FOUNDER' ? user : { ...user, email: '' } } : null;
    })
    .filter(Boolean);

  return { members, nextCursor, total };
}

/**
 * Public-facing paged people list for community profiles (Twitter/X-style):
 * members/followers tabs, server-side name search, cursor-based pagination.
 * - PRIVATE communities: hidden unless the viewer is a member.
 * - Members list includes ACTIVE members only.
 */
export async function listCommunityPeoplePaged(
  communityId: string,
  viewerId?: string,
  options?: { kind?: 'members' | 'followers'; limit?: number; cursor?: string; q?: string },
) {
  const community = await CommunityModel.findById(communityId).select('_id visibility').lean();
  if (!community) {
    throw new Error('Community not found');
  }

  const viewerMembership = viewerId
    ? await MembershipModel.findOne({ communityId, userId: viewerId, status: 'ACTIVE' }).lean()
    : null;
  if (community.visibility === 'PRIVATE' && !viewerMembership) {
    throw new Error('Private community people are hidden');
  }

  const kind = options?.kind === 'followers' ? 'followers' : 'members';
  // Signed out: how many, never who (the same rule as event guest lists).
  if (!viewerId) {
    const total = kind === 'members'
      ? await MembershipModel.countDocuments({ communityId, status: 'ACTIVE' })
      : await CommunityFollowModel.countDocuments({ communityId });
    return { items: [], nextCursor: null, total };
  }
  const limit = Math.min(Math.max(options?.limit ?? 30, 1), 100);
  const q = options?.q?.trim() ?? '';

  let userIdFilter: mongoose.Types.ObjectId[] | null = null;
  if (q.length >= 2) {
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const matchingUsers = await UserModel.find({ $or: [{ fullName: re }, { 'profile.username': re }] })
      .select('_id')
      .limit(300)
      .lean();
    userIdFilter = matchingUsers.map((user) => user._id);
    if (!userIdFilter.length) {
      return { items: [], nextCursor: null, total: 0 };
    }
  }

  if (kind === 'members') {
    const baseQuery: Record<string, unknown> = { communityId, status: 'ACTIVE' };
    if (userIdFilter) baseQuery.userId = { $in: userIdFilter };
    const pageQuery: Record<string, unknown> = { ...baseQuery };
    if (options?.cursor && mongoose.Types.ObjectId.isValid(options.cursor)) {
      pageQuery._id = { $gt: new mongoose.Types.ObjectId(options.cursor) };
    }

    const [memberships, total] = await Promise.all([
      MembershipModel.find(pageQuery).sort({ _id: 1 }).limit(limit + 1).lean(),
      MembershipModel.countDocuments(baseQuery),
    ]);

    const page = memberships.slice(0, limit);
    const nextCursor = memberships.length > limit ? page[page.length - 1]._id.toString() : null;
    const users = await authStore.getPublicUsersByIds(page.map((membership) => membership.userId.toString()));

    const items = page
      .map((membership) => {
        const user = users.get(membership.userId.toString());
        if (!user) return null;
        return {
          id: membership._id.toString(),
          kind: 'MEMBER' as const,
          role: membership.role,
          title: membership.title ?? '',
          timestamp: membership.joinedAt ? new Date(membership.joinedAt).toISOString() : null,
          user: toPersonCard(user),
        };
      })
      .filter((entry): entry is Exclude<typeof entry, null> => entry !== null);

    return { items, nextCursor, total };
  }

  const baseQuery: Record<string, unknown> = { communityId };
  if (userIdFilter) baseQuery.userId = { $in: userIdFilter };
  const pageQuery: Record<string, unknown> = { ...baseQuery };
  if (options?.cursor && mongoose.Types.ObjectId.isValid(options.cursor)) {
    pageQuery._id = { $gt: new mongoose.Types.ObjectId(options.cursor) };
  }

  const [follows, total] = await Promise.all([
    CommunityFollowModel.find(pageQuery).sort({ _id: 1 }).limit(limit + 1).lean(),
    CommunityFollowModel.countDocuments(baseQuery),
  ]);

  const page = follows.slice(0, limit);
  const nextCursor = follows.length > limit ? page[page.length - 1]._id.toString() : null;
  const users = await authStore.getPublicUsersByIds(page.map((follow) => follow.userId.toString()));

  const items = page
    .map((follow) => {
      const user = users.get(follow.userId.toString());
      if (!user) return null;
      return {
        id: follow._id.toString(),
        kind: 'FOLLOWER' as const,
        timestamp: follow.createdAt ? new Date(follow.createdAt).toISOString() : null,
        user: toPersonCard(user),
      };
    })
    .filter((entry): entry is Exclude<typeof entry, null> => entry !== null);

  return { items, nextCursor, total };
}

/** Small public-profile-only roster for community pages. Never return private account fields. */
export async function listCommunityMemberPreview(communityId: string, viewerId?: string) {
  const community = await CommunityModel.findById(communityId).select('_id visibility').lean();
  if (!community) throw new Error('Community not found');

  const viewerMembership = viewerId
    ? await MembershipModel.findOne({ communityId, userId: viewerId, status: 'ACTIVE' }).select('_id').lean()
    : null;
  if (community.visibility === 'PRIVATE' && !viewerMembership) {
    throw new Error('Private community people are hidden');
  }

  // Signed out: no faces or names. The page shows the member count from the community itself.
  if (!viewerId) return { members: [] };

  const memberships = await MembershipModel.find({ communityId, status: 'ACTIVE' })
    .sort({ joinedAt: -1 })
    .limit(24)
    .select('userId')
    .lean();
  if (!memberships.length) return { members: [] };

  const users = await UserModel.find({
    _id: { $in: memberships.map((membership) => membership.userId) },
    status: 'ACTIVE',
    deletedAt: null,
    'profile.profileVisibility': 'PUBLIC',
  }).select('_id fullName profile.username profile.avatar').lean();
  const byId = new Map(users.map((user) => [user._id.toString(), user]));
  const members = memberships.flatMap((membership) => {
    const user = byId.get(membership.userId.toString());
    return user ? [{
      id: user._id.toString(),
      fullName: user.fullName,
      username: user.profile?.username ?? '',
      avatar: user.profile?.avatar ?? '',
    }] : [];
  }).slice(0, 6);

  return { members };
}

/**
 * Member analytics for community managers (COORDINATOR+): growth trend, role mix,
 * join/leave counts and an activity split. "Active" = posted in the community OR
 * joined within the last 60 days (a cheap, honest proxy — no heavy attendance joins).
 */
export async function getCommunityMemberAnalytics(communityId: string, actorId: string) {
  const actor = await MembershipModel.findOne({ communityId, userId: actorId, status: 'ACTIVE' }).lean();
  if (!actor || !hasCommunityPermission(actor.role, 'COORDINATOR')) {
    throw new Error('Insufficient permissions');
  }

  const cid = new mongoose.Types.ObjectId(communityId);
  const now = new Date();
  const twelveMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [activeTotal, departedTotal, newLast30, roleAgg, joinsAgg, recentPosters, followerCount] = await Promise.all([
    MembershipModel.countDocuments({ communityId, status: 'ACTIVE' }),
    MembershipModel.countDocuments({ communityId, status: { $in: ['LEFT', 'REMOVED'] } }),
    MembershipModel.countDocuments({ communityId, status: 'ACTIVE', joinedAt: { $gte: thirtyDaysAgo } }),
    MembershipModel.aggregate<{ _id: string; count: number }>([
      { $match: { communityId: cid, status: 'ACTIVE' } },
      { $group: { _id: '$role', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    MembershipModel.aggregate<{ _id: string; count: number }>([
      { $match: { communityId: cid, joinedAt: { $gte: twelveMonthsAgo } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$joinedAt' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    PostModel.distinct('userId', { communityId: cid, createdAt: { $gte: sixtyDaysAgo } }),
    CommunityFollowModel.countDocuments({ communityId }),
  ]);

  // Members counted "active" when they posted recently or joined recently.
  const posterIds = new Set(recentPosters.map((id) => id.toString()));
  const recentJoiners = await MembershipModel.find({ communityId, status: 'ACTIVE', joinedAt: { $gte: sixtyDaysAgo } })
    .select('userId')
    .lean();
  for (const m of recentJoiners) posterIds.add(m.userId.toString());
  const activeMembers = await MembershipModel.countDocuments({
    communityId,
    status: 'ACTIVE',
    userId: { $in: [...posterIds].filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id)) },
  });

  // Fill the last 12 months so the chart never has holes.
  const joinsByMonth: { month: string; count: number }[] = [];
  const joinMap = new Map(joinsAgg.map((j) => [j._id, j.count]));
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    joinsByMonth.push({ month: key, count: joinMap.get(key) ?? 0 });
  }

  return {
    totalMembers: activeTotal,
    departedMembers: departedTotal,
    newLast30Days: newLast30,
    followerCount,
    engagedLast60Days: activeMembers,
    dormantMembers: Math.max(0, activeTotal - activeMembers),
    roleBreakdown: roleAgg.map((r) => ({ role: r._id, count: r.count })),
    joinsByMonth,
  };
}

export async function getCommunityLeadership(communityId: string) {
  const memberships = await MembershipModel.find({
    communityId,
    role: { $in: ['FOUNDER', 'PRESIDENT', 'VICE_PRESIDENT', 'TREASURER', 'SECRETARY', 'ORGANIZER', 'COORDINATOR'] },
  }).sort({ joinedAt: 1 });

  const leadership = await Promise.all(
    memberships.map(async (membership) => {
      const user = await authStore.getPublicUserById(membership.userId.toString());
      return user ? { membership, user } : null;
    }),
  );

  return leadership.filter(Boolean);
}

export const MAX_COMMUNITY_GALLERY = 6;

/** Only our own upload paths (or absolute https URLs from storage), deduped and capped. */
export function normalizeCommunityGallery(value: unknown): string[] {
  if (!Array.isArray(value)) throw new Error('Gallery must be a list of images');
  const clean = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.startsWith('/uploads/') || item.startsWith('https://'));
  return [...new Set(clean)].slice(0, MAX_COMMUNITY_GALLERY);
}

/**
 * An Instagram or X profile as a full https URL. Accepts a URL on that site or a bare handle
 * ("@aibuilders"); anything else is refused so a link never points somewhere unexpected.
 */
export const SOCIAL_SITES = ['instagram', 'x', 'tiktok', 'linkedin', 'youtube', 'facebook', 'website'] as const;
export type SocialSite = typeof SOCIAL_SITES[number];
const SOCIAL_RULES: Record<Exclude<SocialSite, 'website'>, { hosts: string[]; label: string; fromHandle?: (h: string) => string }> = {
  instagram: { hosts: ['instagram.com'], label: 'Instagram', fromHandle: (h) => `https://instagram.com/${h}` },
  x: { hosts: ['x.com', 'twitter.com'], label: 'X', fromHandle: (h) => `https://x.com/${h}` },
  tiktok: { hosts: ['tiktok.com'], label: 'TikTok', fromHandle: (h) => `https://tiktok.com/@${h}` },
  // LinkedIn pages differ (/company/, /in/, /school/), so only a full link is taken.
  linkedin: { hosts: ['linkedin.com'], label: 'LinkedIn' },
  youtube: { hosts: ['youtube.com', 'youtu.be'], label: 'YouTube', fromHandle: (h) => `https://youtube.com/@${h}` },
  facebook: { hosts: ['facebook.com', 'fb.com'], label: 'Facebook', fromHandle: (h) => `https://facebook.com/${h}` },
};

/** A handle ("@club", "club") or a profile link, saved as a clean https link to that site. */
export function normalizeSocialLink(value: string | undefined, site: SocialSite): string {
  const v = (value ?? '').trim();
  if (!v) return '';
  if (site === 'website') {
    let url: URL;
    try { url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`); } catch { throw new Error('Enter your website address'); }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Enter your website address');
    if (!url.hostname.includes('.') || /^(localhost|127\.|10\.|192\.168\.)/.test(url.hostname)) throw new Error('Enter your website address');
    return `https://${url.hostname}${url.pathname.replace(/\/+$/, '')}`;
  }
  const rule = SOCIAL_RULES[site];
  const handle = v.replace(/^@/, '');
  if (rule.fromHandle && /^[A-Za-z0-9._]{1,30}$/.test(handle)) return rule.fromHandle(handle);
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`); } catch { throw new Error(`Enter your ${rule.label} ${rule.fromHandle ? 'handle or ' : ''}page link`); }
  const host = url.hostname.replace(/^(www\.|m\.)/, '').toLowerCase();
  if (!rule.hosts.includes(host) || url.pathname.length < 2) throw new Error(`Enter your ${rule.label} ${rule.fromHandle ? 'handle or ' : ''}page link`);
  return `https://${rule.hosts[0]}${url.pathname.replace(/\/+$/, '')}`;
}

export async function updateCommunity(
  communityId: string,
  updaterId: string,
  input: Partial<{
    name: string;
    shortDescription: string;
    description: string;
    logo: string;
    coverImage: string;
    gallery: string[];
    category: string;
    university: string;
    faculty: string;
    department: string;
    whatsappLink: string;
    channelLink: string;
    chatLinks: Array<{ platform: string; url: string; label?: string }>;
    rules: string[];
    visibility: 'PUBLIC' | 'PRIVATE';
    autoApprove: boolean;
    accentColor: string;
    replyIdentity: string;
    socialLinks: Partial<Record<SocialSite, string>>;
    handle: string;
    parentOrganization: string;
  }>,
) {
  const community = await CommunityModel.findById(communityId);
  if (!community) {
    throw new Error('Community not found');
  }

  if (community.archivedAt) {
    throw new Error('Community is archived');
  }

  if (community.founder.toString() !== updaterId) {
    throw new Error('Only the founder can update the community');
  }

  validateCommunityFields(input);

  const nextName = input.name?.trim() ?? community.name;
  const nextShortDescription = input.shortDescription?.trim() ?? community.shortDescription;
  const nextDescription = input.description?.trim() ?? community.description;
  enforceSafeCommunityContent(nextName, nextShortDescription, nextDescription);

  let institutionId = community.institutionId;
  let universityName = community.university;
  if (input.university !== undefined) {
    const institution = await resolveOrProposeInstitution(input.university);
    if (!institution) throw new Error('Unable to resolve school');
    if (String(institution._id) !== String(community.institutionId)) { community.verificationStatus = 'PENDING'; community.verifiedAt = null; }
    institutionId = institution._id;
    universityName = institution.name;
  }
  if (!institutionId) {
    const institution = await findInstitutionByName(universityName);
    if (!institution) throw new Error('This legacy community must be linked to a verified institution before it can be updated');
    institutionId = institution._id;
    universityName = institution.name;
  }
  const normalizedName = await enforceUniqueCommunityName(nextName, institutionId.toString(), communityId);

  if (input.handle !== undefined && String(input.handle).trim()) {
    const next = normalizeHandle(input.handle);
    if (next !== community.slug) {
      const problem = handleProblem(next);
      if (problem) throw new Error(problem);
      const last = community.slugChangedAt ? new Date(community.slugChangedAt).getTime() : 0;
      const until = last + HANDLE_CHANGE_DAYS * 86_400_000;
      if (last && until > Date.now()) {
        throw new Error(`You can change the handle again on ${new Date(until).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' })}.`);
      }
      // Taken unless it's one of this community's own old handles.
      if (await handleTaken(next, community._id)) throw new Error('That handle is taken. Try another one.');
      const old = community.slug;
      community.previousSlugs = [old, ...(community.previousSlugs ?? []).filter((s) => s !== old && s !== next)].slice(0, 10);
      community.slug = next;
      community.slugChangedAt = new Date();
    }
  }
  if (input.name !== undefined) community.name = input.name.trim();
  community.normalizedName = normalizedName;
  if (input.shortDescription !== undefined) community.shortDescription = input.shortDescription.trim();
  if (input.description !== undefined) community.description = input.description.trim();
  if (input.logo !== undefined) community.logo = input.logo.trim();
  if (input.coverImage !== undefined) community.coverImage = input.coverImage.trim();
  if (input.gallery !== undefined) community.gallery = normalizeCommunityGallery(input.gallery);
  if (input.category !== undefined) community.category = input.category.trim();
  community.university = universityName;
  community.institutionId = institutionId;
  if (input.faculty !== undefined) community.faculty = input.faculty.trim();
  if (input.department !== undefined) community.department = input.department.trim();
  if (input.whatsappLink !== undefined) community.whatsappLink = input.whatsappLink.trim();
  if (input.channelLink !== undefined) community.channelLink = input.channelLink.trim();
  if (input.chatLinks !== undefined) {
    const nextLinks = normalizeChatLinks(input.chatLinks);
    if (!nextLinks.length) {
      throw new Error('Keep at least one chat link (WhatsApp, Discord, Telegram, Slack, or other) so members can reach the community');
    }
    community.chatLinks = nextLinks;
    // Keep the legacy field in sync for old clients.
    community.whatsappLink = nextLinks.find((link) => link.platform === 'WHATSAPP')?.url ?? '';
  }
  if (input.rules !== undefined) {
    if (!Array.isArray(input.rules)) throw new Error('Rules must be a list');
    community.rules = input.rules
      .filter((r): r is string => typeof r === 'string')
      .map((r) => r.trim().slice(0, 200))
      .filter(Boolean)
      .slice(0, 10);
  }
  if (input.visibility !== undefined) community.visibility = input.visibility;
  if (input.parentOrganization !== undefined) {
    const next = String(input.parentOrganization ?? '').trim().slice(0, 80);
    // A new organization needs a new chapter check.
    if (next !== (community.parentOrganization ?? '')) { community.parentOrganization = next; community.chapterStatus = 'NONE'; }
  }
  if (input.autoApprove !== undefined) community.autoApprove = input.autoApprove;
  if (input.accentColor !== undefined) {
    if (!(COMMUNITY_ACCENTS as readonly string[]).includes(input.accentColor)) throw new Error('Pick one of the accent colours offered');
    community.accentColor = input.accentColor as CommunityAccent;
  }
  if (input.replyIdentity !== undefined) {
    if (input.replyIdentity !== 'NAME_AND_TITLE' && input.replyIdentity !== 'TITLE_ONLY') throw new Error('Choose how replies appear');
    community.replyIdentity = input.replyIdentity;
  }
  if (input.socialLinks !== undefined) {
    // Sites left out of the request keep what they had.
    const current = (community.socialLinks ?? {}) as Partial<Record<SocialSite, string>>;
    community.socialLinks = Object.fromEntries(SOCIAL_SITES.map((site) => [site,
      input.socialLinks?.[site] === undefined ? (current[site] ?? '') : normalizeSocialLink(input.socialLinks[site], site)])) as typeof community.socialLinks;
    community.markModified('socialLinks');
  }

  await community.save();
  return community;
}

export async function deleteCommunity(communityId: string, requesterId: string) {
  const community = await CommunityModel.findById(communityId);
  if (!community) {
    throw new Error('Community not found');
  }

  if (community.founder.toString() !== requesterId) {
    throw new Error('Only the founder can delete the community');
  }

  // MONEY SAFETY: deletion is forever — refuse while ticket money or live events are
  // in flight. The founder is told exactly what to settle first instead of Kintriva
  // silently orphaning refunds, held escrow, or sold tickets.
  const liveEvents = await EventModel.countDocuments({ communityId, deletedAt: null, status: { $in: ['PUBLISHED', 'CHECK_IN', 'CHECK_OUT'] } });
  if (liveEvents > 0) {
    throw new Error(`Cancel or complete your ${liveEvents} live event${liveEvents === 1 ? '' : 's'} first. Attendees and ticket buyers must be settled before the community can be deleted`);
  }
  const wallet = await communityWalletSnapshot(communityId);
  if (wallet.availableNgn > 0 || wallet.heldNgn > 0 || wallet.pendingPayoutNgn > 0) {
    const parts = [
      wallet.availableNgn > 0 ? `₦${wallet.availableNgn.toLocaleString()} available` : '',
      wallet.heldNgn > 0 ? `₦${wallet.heldNgn.toLocaleString()} held` : '',
      wallet.pendingPayoutNgn > 0 ? `₦${wallet.pendingPayoutNgn.toLocaleString()} pending payout` : '',
    ].filter(Boolean);
    throw new Error(`Withdraw your wallet first. The community still has ${parts.join(', ')}`);
  }

  // Members hear it from Kintriva, not from a vanished page.
  const members = await MembershipModel.find({ communityId, status: 'ACTIVE' }).select('userId').lean();
  for (const m of members) {
    if (m.userId.toString() === requesterId) continue;
    void createNotification({
      userId: m.userId.toString(),
      type: 'SYSTEM',
      title: `${community.name} has been closed`,
      body: 'The community was permanently deleted by its founder. Your certificates and attendance records remain valid.',
      link: '/communities',
    }).catch(() => undefined);
  }

  await MembershipModel.deleteMany({ communityId });
  await CommunityFollowModel.deleteMany({ communityId });
  await CommunityJoinRequestModel.deleteMany({ communityId });
  await community.deleteOne();

  return { message: 'Community deleted successfully' };
}

export async function archiveCommunity(communityId: string, requesterId: string, reason = '') {
  const community = await CommunityModel.findById(communityId);
  if (!community) {
    throw new Error('Community not found');
  }

  if (community.founder.toString() !== requesterId) {
    throw new Error('Only the founder can archive the community');
  }

  community.archivedAt = new Date();
  community.archivedBy = requesterId as any;
  community.archiveReason = reason.trim();
  community.inviteEnabled = false;
  community.inviteToken = '';

  // Archiving is a reversible soft-hide: content (members, followers, posts,
  // events) is retained and hidden at read time so a reopen fully restores it.
  await community.save();

  // Members get a bell so the community doesn't just silently disappear from their view.
  const members = await MembershipModel.find({ communityId, status: 'ACTIVE' }).select('userId').lean();
  for (const m of members) {
    if (m.userId.toString() === requesterId) continue;
    void createNotification({
      userId: m.userId.toString(),
      type: 'SYSTEM',
      title: `${community.name} has been archived`,
      body: 'The founder has archived the community. Joining and invites are paused. It may be reopened later.',
      link: `/communities/${community.slug}`,
    }).catch(() => undefined);
  }

  return community;
}

/**
 * Reopen an archived community. Founder-only; clears the archived flags so it
 * becomes active again under its existing verification status. (Rejected
 * communities are not reopened this way — they need admin re-verification.)
 */
export async function reopenCommunity(communityId: string, requesterId: string) {
  const community = await CommunityModel.findById(communityId);
  if (!community) {
    throw new Error('Community not found');
  }

  if (community.founder.toString() !== requesterId) {
    throw new Error('Only the founder can reopen the community');
  }

  if (!community.archivedAt) {
    throw new Error('Community is not archived');
  }
  if (community.adminSuspended || !community.archivedBy) throw new Error('Only an admin can restore a suspended community');

  community.archivedAt = null;
  community.archivedBy = null;
  community.archiveReason = '';

  await community.save();
  return community;
}

/** Admin-only: suspend (archive) or restore any community regardless of ownership. */
export async function adminSetCommunityArchived(communityId: string, archived: boolean, reason = '') {
  const community = await CommunityModel.findById(communityId);
  if (!community) {
    throw new Error('Community not found');
  }
  community.adminSuspended = archived;
  if (archived) {
    community.archivedAt = new Date();
    community.archiveReason = reason.trim();
    community.inviteEnabled = false;
    community.inviteToken = '';
  } else {
    community.archivedAt = null;
    community.archivedBy = null;
    community.archiveReason = '';
  }
  await community.save();
  return community;
}

/** Admin-only: all verified communities (active + suspended) for platform moderation. */
export async function listCommunitiesForAdmin() {
  const communities = await CommunityModel.find({ verificationStatus: 'VERIFIED' })
    .sort({ name: 1 })
    .lean();

  // Verification provenance: founder's verified school email (email route),
  // peer endorsers (endorsement route), or the uploaded letter (manual route) —
  // so admins can always answer "who vouched for this community?".
  const founderIds = [...new Set(communities.map((c) => c.founder?.toString()).filter(Boolean))];
  const founders = founderIds.length
    ? await UserModel.find({ _id: { $in: founderIds } }).select('fullName communityAccessEmail communityAccessEmailVerified').lean()
    : [];
  const founderById = new Map(founders.map((u) => [u._id.toString(), u]));

  const endorsements = await CommunityEndorsementModel.find({ communityId: { $in: communities.map((c) => c._id) } })
    .select('communityId endorserId note')
    .lean();
  const endorserIds = [...new Set(endorsements.map((e) => e.endorserId.toString()))];
  const endorsers = endorserIds.length
    ? await UserModel.find({ _id: { $in: endorserIds } }).select('fullName').lean()
    : [];
  const endorserById = new Map(endorsers.map((u) => [u._id.toString(), u.fullName]));
  const endorsementsByCommunity = new Map<string, { name: string; note: string }[]>();
  for (const e of endorsements) {
    const key = e.communityId.toString();
    const list = endorsementsByCommunity.get(key) ?? [];
    list.push({ name: endorserById.get(e.endorserId.toString()) ?? 'Former member', note: e.note ?? '' });
    endorsementsByCommunity.set(key, list);
  }

  return communities.map((c) => {
    const founder = founderById.get(c.founder?.toString() ?? '');
    return {
      id: c._id.toString(),
      name: c.name,
      slug: c.slug,
      university: c.university,
      category: c.category,
      memberCount: c.memberCount,
      eventCount: c.eventCount,
      suspended: Boolean(c.archivedAt),
      archiveReason: c.archiveReason ?? '',
      isPremium: Boolean(c.isPremium),
      founderName: founder?.fullName ?? '',
      verificationMethod: c.verificationMethod ?? null,
      verificationNotes: c.verificationNotes ?? '',
      verifiedAt: c.verifiedAt ?? null,
      endorsementLetter: c.endorsementLetter ?? '',
      verifiedEmail:
        c.verificationMethod === 'UNIVERSITY_EMAIL' && founder?.communityAccessEmailVerified
          ? founder.communityAccessEmail ?? ''
          : '',
      endorsedBy: endorsementsByCommunity.get(c._id.toString()) ?? [],
    };
  });
}

export async function transferCommunityOwnership(communityId: string, requesterId: string, newFounderMembershipId: string) {
  const community = await CommunityModel.findById(communityId);
  if (!community) {
    throw new Error('Community not found');
  }

  if (community.founder.toString() !== requesterId) {
    throw new Error('Only the founder can transfer ownership');
  }

  const currentFounderMembership = await MembershipModel.findOne({ communityId, userId: requesterId, status: 'ACTIVE' });
  const nextFounderMembership = await MembershipModel.findById(newFounderMembershipId);

  if (!currentFounderMembership || !nextFounderMembership || nextFounderMembership.communityId.toString() !== communityId) {
    throw new Error('Membership not found');
  }

  if (nextFounderMembership.role === 'FOUNDER') {
    return community;
  }

  if (nextFounderMembership.status && nextFounderMembership.status !== 'ACTIVE') {
    throw new Error('Ownership can only be transferred to an active member');
  }

  // The new owner must hold Community Mode access themselves — otherwise the
  // community ends up owned by an account that cannot use the leader dashboard.
  const nextOwner = await UserModel.findById(nextFounderMembership.userId).select('role communityAccessStatus deletedAt').lean();
  if (!nextOwner || nextOwner.deletedAt) {
    throw new Error('The selected member account is no longer available');
  }
  if (!await hasApprovedCommunityAccess(String(nextFounderMembership.userId))) {
    throw new Error('This member can’t own a community yet. They need leader access first, which comes when a community of theirs is approved.');
  }

  if (currentFounderMembership) {
    currentFounderMembership.role = 'PRESIDENT';
    currentFounderMembership.assignedBy = requesterId as any;
    await currentFounderMembership.save();
  }

  nextFounderMembership.role = 'FOUNDER';
  nextFounderMembership.assignedBy = requesterId as any;
  await nextFounderMembership.save();

  community.founder = nextFounderMembership.userId;
  await community.save();

  return community;
}

export async function createCommunityInviteLink(communityId: string, requesterId: string) {

  const community = await CommunityModel.findById(communityId);
  if (!community) {
    throw new Error('Community not found');
  }

  if (community.founder.toString() !== requesterId) {
    throw new Error('Only the founder can manage invite links');
  }

  if (community.archivedAt) {
    throw new Error('Community is archived');
  }

    const token = randomUUID();
  community.inviteToken = token;
  community.inviteEnabled = true;

  await community.save();

  return community;
}

export async function revokeCommunityInviteLink(communityId: string, requesterId: string) {
  const community = await CommunityModel.findById(communityId);
  if (!community) {
    throw new Error('Community not found');
  }

  if (community.founder.toString() !== requesterId) {
    throw new Error('Only the founder can manage invite links');
  }

    community.inviteToken = '';
  community.inviteEnabled = false;

  await community.save();

  return community;
}

export async function getCommunityContext(communityId: string, viewerId?: string) {
  const community = await CommunityModel.findById(communityId).lean();
  if (!community) {
    throw new Error('Community not found');
  }

  const viewerMembership = viewerId ? await MembershipModel.findOne({ communityId, userId: viewerId, status: 'ACTIVE' }).lean() : null;
  const viewerJoinRequest = viewerId ? await CommunityJoinRequestModel.findOne({ communityId, userId: viewerId }).lean() : null;
  const leadership = await getCommunityLeadership(communityId);
  const endorsements = await listCommunityEndorsements(communityId);

  // Public trust signal: average attendee rating across all this community's events
  // (ratings come only from checked-in attendees, so they're hard to fake).
  const communityEventIds = await EventModel.find({ communityId, deletedAt: null }).select('_id').lean();
  const eventRatingAgg = communityEventIds.length
    ? await EventFeedbackModel.aggregate<{ average: number; count: number }>([
        { $match: { eventId: { $in: communityEventIds.map((e) => e._id) } } },
        { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } },
      ])
    : [];
  const eventRating = eventRatingAgg[0]
    ? { average: Math.round(eventRatingAgg[0].average * 10) / 10, count: eventRatingAgg[0].count }
    : { average: 0, count: 0 };

  const approvedManager = Boolean(viewerId && await hasApprovedCommunityAccess(viewerId));
  const showMembers = Boolean(approvedManager && viewerMembership && hasCommunityPermission(viewerMembership.role, 'COORDINATOR'));
  // Large-membership guard: the context ships only the FIRST page of the roster —
  // the frontend pages/searches the rest through GET /:id/members.
  const memberPage = showMembers && viewerId
    ? await listCommunityMembersPaged(communityId, viewerId, { limit: 50 })
    : { members: [], nextCursor: null, total: 0 };
  const members = memberPage.members;
  const showJoinRequests = Boolean(approvedManager && viewerMembership && hasCommunityPermission(viewerMembership.role, 'PRESIDENT'));
  const pendingRequests = showJoinRequests
    ? await CommunityJoinRequestModel.find({ communityId, status: 'PENDING' }).sort({ requestedAt: 1 }).lean()
    : [];
  const joinRequests = await Promise.all(
    pendingRequests.map(async (request) => {
      const user = await authStore.getPublicUserById(request.userId.toString());
      return {
        ...request,
        user: user ? { id: user.id, fullName: user.fullName } : null,
      };
    }),
  );

  return {
    community,
    viewerMembership,
    viewerJoinRequest,
    leadership,
    endorsements,
    eventRating,
    members,
    membersTotal: memberPage.total,
    membersNextCursor: memberPage.nextCursor,
    joinRequests,
  };
}

/**
 * The founder answers "more info needed" while the community is still under review: an updated
 * description, a new endorsement letter, and a note to the reviewer. Nothing else changes, and the
 * community goes back into the queue marked as updated.
 */
export async function respondToReview(communityId: string, founderId: string, input: { note?: string; shortDescription?: string; description?: string; endorsementLetter?: string }) {
  const community = await CommunityModel.findById(communityId);
  if (!community) throw new Error('Community not found');
  if (community.founder.toString() !== founderId) throw new Error('Only the founder can update this request');
  if (community.verificationStatus !== 'PENDING') throw new Error('This request is no longer under review');
  if (!community.infoRequest?.message) throw new Error('No information was requested for this community');
  const note = String(input.note ?? '').trim();
  if (note.length < 10) throw new Error('Tell the reviewer what you changed or added (at least a sentence)');
  if (input.shortDescription !== undefined) { ensureNonEmpty(input.shortDescription, 'Short description'); community.shortDescription = String(input.shortDescription).trim(); }
  if (input.description !== undefined) community.description = String(input.description).trim();
  if (input.shortDescription !== undefined || input.description !== undefined) {
    validateCommunityFields({ name: community.name, shortDescription: community.shortDescription, description: community.description, category: community.category, university: community.university });
    enforceSafeCommunityContent(community.name, community.shortDescription, community.description);
  }
  if (input.endorsementLetter?.trim()) community.endorsementLetter = input.endorsementLetter.trim();
  community.infoRequest = { ...community.infoRequest, response: note.slice(0, 1000), respondedAt: new Date() };
  await community.save();
  return community;
}
