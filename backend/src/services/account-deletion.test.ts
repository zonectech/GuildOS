import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../utils/password';

const USER = '6b2d89643e621eab2457dee1';
const COMMUNITY = '6b2d89643e621eab2457dee2';

const s = vi.hoisted(() => {
  const calls: { model: string; op: string; args: unknown[] }[] = [];
  const state = {
    user: null as null | Record<string, unknown>,
    led: [] as Record<string, unknown>[],
    otherLeader: false,
    communities: [] as Record<string, unknown>[],
  };
  const chain = (value: unknown) => ({ select: () => ({ lean: async () => value }), lean: async () => value });
  const model = (name: string) => ({
    find: vi.fn((...args: unknown[]) => {
      calls.push({ model: name, op: 'find', args });
      if (name === 'MembershipModel') return chain(state.led);
      if (name === 'CommunityModel') return chain(state.communities);
      return chain([]);
    }),
    findById: vi.fn(async () => state.user),
    exists: vi.fn(async () => (state.otherLeader ? { _id: 'x' } : null)),
    updateMany: vi.fn(async (...args: unknown[]) => { calls.push({ model: name, op: 'updateMany', args }); return {}; }),
    updateOne: vi.fn(async (...args: unknown[]) => { calls.push({ model: name, op: 'updateOne', args }); return {}; }),
    deleteMany: vi.fn(async (...args: unknown[]) => { calls.push({ model: name, op: 'deleteMany', args }); return {}; }),
  });
  return { calls, state, model };
});

vi.mock('../models/user.model', () => ({ UserModel: s.model('UserModel') }));
vi.mock('../models/membership.model', () => ({ MembershipModel: s.model('MembershipModel') }));
vi.mock('../models/community.model', () => ({ CommunityModel: s.model('CommunityModel') }));
vi.mock('../models/event.model', () => ({ EventModel: s.model('EventModel') }));
vi.mock('../models/event-registration.model', () => ({ EventRegistrationModel: s.model('EventRegistrationModel') }));
vi.mock('../models/certificate.model', () => ({ CertificateModel: s.model('CertificateModel') }));
vi.mock('../models/post.model', () => ({ PostModel: s.model('PostModel') }));
vi.mock('../models/post-comment.model', () => ({ PostCommentModel: s.model('PostCommentModel') }));
vi.mock('../models/post-like.model', () => ({ PostLikeModel: s.model('PostLikeModel') }));
vi.mock('../models/poll-vote.model', () => ({ PollVoteModel: s.model('PollVoteModel') }));
vi.mock('../models/status.model', () => ({ StatusStoryModel: s.model('StatusStoryModel') }));
vi.mock('../models/status-view.model', () => ({ StatusViewModel: s.model('StatusViewModel') }));
vi.mock('../models/event-memory.model', () => ({ EventMemoryModel: s.model('EventMemoryModel') }));
vi.mock('../models/cv-document.model', () => ({ CvDocumentModel: s.model('CvDocumentModel') }));
vi.mock('../models/cv-project.model', () => ({ CvProjectModel: s.model('CvProjectModel') }));
vi.mock('../models/cv-generation-log.model', () => ({ CvGenerationLogModel: s.model('CvGenerationLogModel') }));
vi.mock('../models/member-email.model', () => ({ MemberEmailModel: s.model('MemberEmailModel') }));
vi.mock('../models/push-subscription.model', () => ({ PushSubscriptionModel: s.model('PushSubscriptionModel') }));
vi.mock('../models/auth-token.model', () => ({ AuthTokenModel: s.model('AuthTokenModel') }));
vi.mock('../models/event-bookmark.model', () => ({ EventBookmarkModel: s.model('EventBookmarkModel') }));
vi.mock('../models/community-follow.model', () => ({ CommunityFollowModel: s.model('CommunityFollowModel') }));
vi.mock('../models/connection.model', () => ({ ConnectionModel: s.model('ConnectionModel') }));
vi.mock('../models/user-block.model', () => ({ UserBlockModel: s.model('UserBlockModel') }));
vi.mock('../models/profile-view.model', () => ({ ProfileViewModel: s.model('ProfileViewModel') }));
vi.mock('../models/notification.model', () => ({ NotificationModel: s.model('NotificationModel') }));
vi.mock('../models/onboarding-analytics.model', () => ({ OnboardingAnalyticsModel: s.model('OnboardingAnalyticsModel') }));
vi.mock('../models/knowledge-bookmark.model', () => ({ KnowledgeBookmarkModel: s.model('KnowledgeBookmarkModel') }));
vi.mock('../models/opportunity-action.model', () => ({ OpportunityActionModel: s.model('OpportunityActionModel') }));
vi.mock('../models/opportunity-match.model', () => ({ OpportunityMatchModel: s.model('OpportunityMatchModel') }));
vi.mock('../models/external-credential.model', () => ({ ExternalCredentialModel: s.model('ExternalCredentialModel') }));
vi.mock('../models/reputation-score.model', () => ({ ReputationScoreModel: s.model('ReputationScoreModel') }));
vi.mock('../models/reputation-activity.model', () => ({ ReputationActivityModel: s.model('ReputationActivityModel') }));
vi.mock('../models/reputation-snapshot.model', () => ({ ReputationSnapshotModel: s.model('ReputationSnapshotModel') }));
vi.mock('../models/event-alert-delivery.model', () => ({ EventAlertDeliveryModel: s.model('EventAlertDeliveryModel') }));
vi.mock('./event/event-shared', () => ({ recalcEventCounters: vi.fn(async () => undefined) }));

import { deleteOwnAccount, AccountDeletionError } from './account-deletion.service';

function userWithPassword(password: string) {
  const { salt, hash } = hashPassword(password);
  return { _id: USER, passwordHash: hash, passwordSalt: salt, passwordUnset: false, deletedAt: null };
}

beforeEach(() => {
  s.calls.length = 0;
  s.state.user = userWithPassword('right-pass');
  s.state.led = [];
  s.state.communities = [];
  s.state.otherLeader = false;
});

describe('deleteOwnAccount', () => {
  it('needs the word DELETE', async () => {
    await expect(deleteOwnAccount(USER, { confirm: 'yes', password: 'right-pass' })).rejects.toMatchObject({ code: 'CONFIRM' });
    expect(s.calls.some((c) => c.op === 'deleteMany')).toBe(false);
  });

  it('needs the right password when the account has one', async () => {
    await expect(deleteOwnAccount(USER, { confirm: 'DELETE', password: 'wrong' })).rejects.toBeInstanceOf(AccountDeletionError);
    expect(s.calls.some((c) => c.op === 'deleteMany')).toBe(false);
  });

  it('asks a Google-only account for no password', async () => {
    s.state.user = { _id: USER, passwordHash: '', passwordSalt: '', passwordUnset: true, deletedAt: null };
    await expect(deleteOwnAccount(USER, { confirm: 'delete' })).resolves.toBeTruthy();
  });

  it('stops a president who would leave a community with nobody in charge', async () => {
    s.state.led = [{ communityId: COMMUNITY }];
    s.state.communities = [{ _id: COMMUNITY, name: 'Campus Design Circle' }];
    await expect(deleteOwnAccount(USER, { confirm: 'DELETE', password: 'right-pass' })).rejects.toMatchObject({ code: 'LEADER' });
    expect(s.calls.some((c) => c.op === 'deleteMany')).toBe(false);
  });

  it('lets a president go when another leader stays', async () => {
    s.state.led = [{ communityId: COMMUNITY }];
    s.state.communities = [{ _id: COMMUNITY, name: 'Campus Design Circle' }];
    s.state.otherLeader = true;
    await expect(deleteOwnAccount(USER, { confirm: 'DELETE', password: 'right-pass' })).resolves.toBeTruthy();
  });

  it('removes personal data, keeps certificates without the account, and empties the account', async () => {
    await deleteOwnAccount(USER, { confirm: 'DELETE', password: 'right-pass' });
    const deleted = s.calls.filter((c) => c.op === 'deleteMany').map((c) => c.model);
    for (const m of ['PostModel', 'EventMemoryModel', 'MemberEmailModel', 'AuthTokenModel', 'NotificationModel', 'CvDocumentModel', 'PushSubscriptionModel']) expect(deleted).toContain(m);
    const cert = s.calls.find((c) => c.model === 'CertificateModel' && c.op === 'updateMany');
    expect(cert?.args[1]).toEqual({ $set: { userId: null } });
    const shell = s.calls.find((c) => c.model === 'UserModel' && c.op === 'updateOne');
    const set = (shell?.args[1] as { $set: Record<string, unknown> }).$set;
    expect(set.fullName).toBe('Deleted account');
    expect(String(set.email)).toMatch(/@deleted\.invalid$/);
    expect(set.passwordHash).toBe('');
    expect(set.deletedAt).toBeInstanceOf(Date);
  });

  it('refuses an account that is already deleted', async () => {
    s.state.user = { _id: USER, deletedAt: new Date() };
    await expect(deleteOwnAccount(USER, { confirm: 'DELETE' })).rejects.toMatchObject({ code: 'GONE' });
  });
});
