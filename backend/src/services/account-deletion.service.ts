import { Types } from 'mongoose';
import { UserModel } from '../models/user.model';
import { MembershipModel } from '../models/membership.model';
import { CommunityModel } from '../models/community.model';
import { EventModel } from '../models/event.model';
import { EventRegistrationModel } from '../models/event-registration.model';
import { CertificateModel } from '../models/certificate.model';
import { PostModel } from '../models/post.model';
import { PostCommentModel } from '../models/post-comment.model';
import { PostLikeModel } from '../models/post-like.model';
import { PollVoteModel } from '../models/poll-vote.model';
import { StatusStoryModel } from '../models/status.model';
import { StatusViewModel } from '../models/status-view.model';
import { EventMemoryModel } from '../models/event-memory.model';
import { CvDocumentModel } from '../models/cv-document.model';
import { CvProjectModel } from '../models/cv-project.model';
import { CvGenerationLogModel } from '../models/cv-generation-log.model';
import { MemberEmailModel } from '../models/member-email.model';
import { PushSubscriptionModel } from '../models/push-subscription.model';
import { AuthTokenModel } from '../models/auth-token.model';
import { EventBookmarkModel } from '../models/event-bookmark.model';
import { CommunityFollowModel } from '../models/community-follow.model';
import { ConnectionModel } from '../models/connection.model';
import { UserBlockModel } from '../models/user-block.model';
import { ProfileViewModel } from '../models/profile-view.model';
import { NotificationModel } from '../models/notification.model';
import { OnboardingAnalyticsModel } from '../models/onboarding-analytics.model';
import { KnowledgeBookmarkModel } from '../models/knowledge-bookmark.model';
import { OpportunityActionModel } from '../models/opportunity-action.model';
import { OpportunityMatchModel } from '../models/opportunity-match.model';
import { ExternalCredentialModel } from '../models/external-credential.model';
import { ReputationScoreModel } from '../models/reputation-score.model';
import { ReputationActivityModel } from '../models/reputation-activity.model';
import { ReputationSnapshotModel } from '../models/reputation-snapshot.model';
import { EventAlertDeliveryModel } from '../models/event-alert-delivery.model';
import { verifyPassword } from '../utils/password';
import { recalcEventCounters } from './event/event-shared';

/**
 * "Delete my account", as the privacy policy and terms promise.
 *
 * What goes: the profile, sign-in details, posts, comments, likes, statuses, album photos, CVs,
 * linked emails, follows, connections, alerts and every saved setting. Places at events that
 * haven't started are cancelled, and memberships end.
 *
 * What stays, without the account: certificates already issued (still checkable by their ID, with
 * the name printed on them, because others may rely on them), past attendance counts, messages sent
 * to other people (shown as from a deleted account) and payment records the law asks us to keep.
 *
 * The account row itself is kept as an empty shell, so links and counts that point at it don't
 * break, but nothing in it identifies the person and nobody can sign in to it again.
 */

export class AccountDeletionError extends Error {
  constructor(message: string, readonly code: 'CONFIRM' | 'PASSWORD' | 'LEADER' | 'GONE') {
    super(message);
  }
}

export const DELETE_CONFIRM_WORD = 'DELETE';
const TOP_ROLES = ['FOUNDER', 'PRESIDENT'] as const;
const HANDOVER_ROLES = ['FOUNDER', 'PRESIDENT', 'VICE_PRESIDENT'];

/** Communities that would be left with nobody in charge if this person left. */
export async function communitiesNeedingHandover(userId: string) {
  const uid = new Types.ObjectId(userId);
  const led = await MembershipModel.find({ userId: uid, status: 'ACTIVE', role: { $in: TOP_ROLES } }).select('communityId').lean();
  if (!led.length) return [];
  const communityIds = led.map((m) => m.communityId);
  const live = await CommunityModel.find({ _id: { $in: communityIds }, archivedAt: null }).select('_id name').lean();
  const blocked: { id: string; name: string }[] = [];
  for (const c of live) {
    const other = await MembershipModel.exists({ communityId: c._id, userId: { $ne: uid }, status: 'ACTIVE', role: { $in: HANDOVER_ROLES } });
    if (!other) blocked.push({ id: String(c._id), name: c.name });
  }
  return blocked;
}

export async function deleteOwnAccount(userId: string, input: { confirm?: string; password?: string }) {
  if ((input.confirm ?? '').trim().toUpperCase() !== DELETE_CONFIRM_WORD) {
    throw new AccountDeletionError(`Type ${DELETE_CONFIRM_WORD} to confirm.`, 'CONFIRM');
  }
  const user = await UserModel.findById(userId);
  if (!user || user.deletedAt) throw new AccountDeletionError('This account is already deleted.', 'GONE');

  // Someone who has a password proves it's them; a Google-only account is already signed in by Google.
  const hasPassword = Boolean(user.passwordHash) && !user.passwordUnset;
  if (hasPassword && !verifyPassword(input.password ?? '', user.passwordSalt, user.passwordHash)) {
    throw new AccountDeletionError('That password isn’t right.', 'PASSWORD');
  }

  const handover = await communitiesNeedingHandover(userId);
  if (handover.length) {
    throw new AccountDeletionError(
      `You lead ${handover.map((c) => c.name).join(', ')}. Make another member president, or archive the community, before you delete your account.`,
      'LEADER',
    );
  }

  const uid = user._id;
  const now = new Date();

  // Places at events that haven't started: cancel them so the seats free up.
  const upcoming = await EventModel.find({ startDate: { $gt: now } }).select('_id').lean();
  const upcomingIds = upcoming.map((e) => e._id);
  const cancelled = await EventRegistrationModel.find({ userId: uid, eventId: { $in: upcomingIds }, status: { $in: ['PENDING_APPROVAL', 'CONFIRMED', 'WAITLISTED'] } }).select('eventId').lean();
  if (cancelled.length) {
    await EventRegistrationModel.updateMany({ _id: { $in: cancelled.map((r) => r._id) } }, { $set: { status: 'CANCELLED' } });
  }

  await Promise.all([
    MembershipModel.updateMany({ userId: uid, status: 'ACTIVE' }, { $set: { status: 'LEFT' } }),
    CertificateModel.updateMany({ userId: uid }, { $set: { userId: null } }),
    PostModel.deleteMany({ userId: uid }),
    PostCommentModel.deleteMany({ userId: uid }),
    PostLikeModel.deleteMany({ userId: uid }),
    PollVoteModel.deleteMany({ userId: uid }),
    StatusStoryModel.deleteMany({ userId: uid }),
    StatusViewModel.deleteMany({ viewerId: uid }),
    EventMemoryModel.deleteMany({ userId: uid }),
    CvDocumentModel.deleteMany({ userId: uid }),
    CvProjectModel.deleteMany({ userId: uid }),
    CvGenerationLogModel.deleteMany({ userId: uid }),
    MemberEmailModel.deleteMany({ userId: uid }),
    PushSubscriptionModel.deleteMany({ userId: uid }),
    AuthTokenModel.deleteMany({ userId: uid }),
    EventBookmarkModel.deleteMany({ userId: uid }),
    CommunityFollowModel.deleteMany({ userId: uid }),
    ConnectionModel.deleteMany({ $or: [{ requesterId: uid }, { addresseeId: uid }] }),
    UserBlockModel.deleteMany({ $or: [{ blockerId: uid }, { blockedId: uid }] }),
    ProfileViewModel.deleteMany({ $or: [{ viewerId: uid }, { targetUserId: uid }] }),
    NotificationModel.deleteMany({ userId: uid }),
    OnboardingAnalyticsModel.deleteMany({ userId: uid }),
    KnowledgeBookmarkModel.deleteMany({ userId: uid }),
    OpportunityActionModel.deleteMany({ userId: uid }),
    OpportunityMatchModel.deleteMany({ userId: uid }),
    ExternalCredentialModel.deleteMany({ userId: uid }),
    ReputationScoreModel.deleteMany({ userId: uid }),
    ReputationActivityModel.deleteMany({ userId: uid }),
    ReputationSnapshotModel.deleteMany({ userId: uid }),
    EventAlertDeliveryModel.deleteMany({ userId: uid }),
  ]);

  // The account becomes an empty shell nobody can sign in to.
  await UserModel.updateOne(
    { _id: uid },
    {
      $set: {
        fullName: 'Deleted account',
        certificateName: '',
        email: `deleted-${String(uid)}@deleted.invalid`,
        passwordHash: '',
        passwordSalt: '',
        passwordUnset: true,
        emailVerified: false,
        newEventEmailEnabled: false,
        recommendationEmailEnabled: false,
        recommendationEmailItems: [],
        onThisDayAlerts: false,
        profile: { profileVisibility: 'PRIVATE', showUniversity: false, showLeadership: false, showCertificates: false, showTimeline: false, allowRecruiterMessages: false },
        communityAccessNote: '',
        communityAccessEmail: '',
        communityAccessEmailVerified: false,
        communityAccessEmailCode: '',
        gender: '',
        showGender: false,
        pronouns: '',
        guestVisibility: 'HIDDEN',
        calendarToken: '',
        deletedAt: now,
      },
    },
    { strict: false },
  );

  await Promise.all([...new Set(cancelled.map((r) => String(r.eventId)))].map((id) => recalcEventCounters(id).catch(() => undefined)));
  return { deletedAt: now };
}
