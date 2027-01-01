import { requireCommunityAuth, requireCommunityRequester } from '../middleware/community-access';
import { setMemberTitle } from '../services/community/community-membership.service';
import { Router } from 'express';
import { requireAuth, optionalAuth, type AuthenticatedRequest } from '../middleware/auth';
import { startPremiumCheckout, verifyPremiumPayment, listPremiumPayments, getPremiumStatus, reconcileCommunityPayments } from '../services/premium.service';
import { listCommunityReports, moderateCommunityComment, moderateCommunityPost } from '../services/community-moderation.service';
import { sendCommunityAnnouncement } from '../services/community-announcement.service';
import { getCommunityFeedbackInsights } from '../services/event/event-analytics.service';
import { getCommunityReviews } from '../services/community/community-reviews.service';
import { getCommunitySponsors } from '../services/sponsorship.service';
import { clearChapter, getChapterCheck, sendChapterCode, submitChapterProof, updateChapterDisplay, verifyChapterCode } from '../services/community/chapter.service';
import { normalizeHandle, handleProblem, handleTaken, suggestHandle } from '../services/community/community-shared';
import { createCommunity, respondToReview,
  createCommunityInviteLink,
  approveCommunityJoinRequest,
  archiveCommunity,
  createCommunityEndorsement,
  deleteCommunity,
  getCommunityContext,
  getCommunityActivity,
  getCommunityById,
  getCommunityByInviteToken,
  getCommunityBySlug,
  hasCommunityPermission,
    joinCommunity,
    joinCommunityByInvite,
  leaveCommunity,
  listCommunities,
  listManagedCommunities,
  listManagedCommunityHistory,
  listSuggestedCommunities,
  listCommunityEndorsements,
  canUserEndorseCommunity,
  listCommunityRoles,
  rejectCommunityJoinRequest,
  reopenCommunity,
  revokeCommunityInviteLink,
  transferCommunityOwnership,
  updateCommunity,
  updateMemberRole,
  listCommunityLeaders,
  listCommunityLeaderSessions,
  addCommunityLeader,
  updateCommunityLeader,
  removeCommunityLeader,
  dissolveCommunityLeaderSession,
  issueCertificateForLeader,
  bulkCreateCommunityLeaders,
  listLeaderSessionCertificates,
  listCommunityMembersPaged,
  listCommunityMemberPreview,
  listCommunityPeoplePaged,
  getCommunityMemberAnalytics,
  inviteMembersByEmail,
  handoverCommunityLeadership,
  getCommunityWallet,
  requestWalletPayout,
  resolveWalletAccount,
  payMonthlyPremiumFromWallet,
  walletBalanceForPremium,
} from '../services/community.service';
import { CommunityCreationLimitError } from '../services/community-creation-policy.service';
import { bulkInviteLimiter, viewPingLimiter } from '../middleware/rate-limit';
import { CommunityModel } from '../models/community.model';
import { SHORT_CODE } from '../utils/event-short-link';
import { recordAdminAction } from '../services/admin-audit.service';
import type { CertificateNamePlacement } from '../models/event.model';
import { buildCommunityCalendar } from '../services/calendar-feed.service';

import { stripPrivateCommunityFields, toPersonCard } from '../utils/public-shapes';
import { cached, shortPublicCacheHeader } from '../utils/response-cache';

// How long the public browse lists may be reused. Short, so new items still appear quickly.
const LIST_CACHE_TTL_MS = 20_000;

export const communitiesRouter = Router();

communitiesRouter.get('/', async (_req, res) => {
  try {
    // Same public data for everyone, so a short shared cache absorbs bursts (see response-cache.ts).
    const payload = await cached('communities:all', LIST_CACHE_TTL_MS, async () => ({
      communities: (await listCommunities()).map((c) => stripPrivateCommunityFields(c)),
    }));
    res.setHeader('Cache-Control', shortPublicCacheHeader(LIST_CACHE_TTL_MS / 1000));
    return res.json(payload);
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to fetch communities' });
  }
});

// Is this handle free? Answers the request form and Settings while the leader types.
communitiesRouter.get('/handle-check', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const handle = normalizeHandle(req.query.h);
    const except = typeof req.query.except === 'string' && /^[0-9a-f]{24}$/.test(req.query.except) ? req.query.except : undefined;
    const problem = handleProblem(handle);
    if (problem) return res.json({ handle, ok: false, reason: problem });
    if (await handleTaken(handle, except)) return res.json({ handle, ok: false, reason: 'That handle is taken', suggestion: await suggestHandle(handle) });
    return res.json({ handle, ok: true });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to check the handle' });
  }
});

communitiesRouter.get('/calendar/:slug/events.ics', async (req, res) => {
  try {
    const calendar = await buildCommunityCalendar(req.params.slug);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `inline; filename="${calendar.name.replace(/[^a-z0-9_-]+/gi, '-')}-events.ics"`);
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(calendar.ics);
  } catch {
    return res.status(404).json({ error: 'Community calendar not found' });
  }
});

// Only the communities the signed-in user manages (leadership role). Keeps a
// leader from receiving other people's communities in the management dashboard.
communitiesRouter.get('/managed', requireCommunityRequester, async (req: AuthenticatedRequest, res) => {
  try {
    const communities = await listManagedCommunities(req.userId as string);
    return res.json({ communities });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to fetch communities' });
  }
});

// Rejected or archived communities the user leads — history view only.
communitiesRouter.get('/managed/history', requireCommunityRequester, async (req: AuthenticatedRequest, res) => {
  try {
    const communities = await listManagedCommunityHistory(req.userId as string);
    return res.json({ communities });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to fetch community history' });
  }
});

communitiesRouter.get('/roles', (_req, res) => {
  return res.json({ roles: listCommunityRoles() });
});

// PUBLIC: the "collect your certificate" page for a dissolved leadership session —
// one shareable link for the whole outgoing executive group, no account needed.
// Registered before the '/:id/...' patterns so 'leaders-certificates' isn't captured as an id.
communitiesRouter.get('/leaders-certificates', async (req, res) => {
  try {
    const slug = typeof req.query.slug === 'string' ? req.query.slug : '';
    const session = typeof req.query.session === 'string' ? req.query.session : '';
    if (!slug) {
      return res.status(400).json({ error: 'slug is required' });
    }
    const result = await listLeaderSessionCertificates(slug, session);
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to fetch session certificates';
    return res.status(message === 'Community not found' ? 404 : 500).json({ error: message });
  }
});

communitiesRouter.get('/suggested', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const communities = await listSuggestedCommunities(req.userId as string);
    return res.json({ communities });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to fetch suggestions' });
  }
});

communitiesRouter.get('/:id/roles', (_req, res) => {
  return res.json({ roles: listCommunityRoles() });
});

// Paginated + searchable member roster (COORDINATOR+). Built for large communities:
// ?limit=50&cursor=<lastMembershipId>&q=<name>&role=<ROLE>
communitiesRouter.get('/:id/members', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await listCommunityMembersPaged(req.params.id, req.userId as string, {
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) || undefined : undefined,
      cursor: typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      role: typeof req.query.role === 'string' ? req.query.role : undefined,
    });
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to fetch members';
    return res.status(/permissions/i.test(message) ? 403 : 500).json({ error: message });
  }
});

// PUBLIC sponsor roster: who has sponsored this community's events (social proof; no money figures).
communitiesRouter.get('/:id/sponsors', async (req, res) => {
  try {
    const result = await getCommunitySponsors(req.params.id);
    return res.json(result);
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to fetch sponsors' });
  }
});

// Public profile people list (Twitter/X-style): paged members/followers with search.
communitiesRouter.get('/:id/people', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await listCommunityPeoplePaged(req.params.id, req.userId, {
      kind: req.query.kind === 'followers' ? 'followers' : 'members',
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) || undefined : undefined,
      cursor: typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to fetch people';
    const status =
      message === 'Community not found'
        ? 404
        : message === 'Private community people are hidden'
          ? 403
          : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.get('/:id/member-preview', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await listCommunityMemberPreview(req.params.id, req.userId);
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to fetch community members';
    const status = message === 'Community not found' ? 404 : message === 'Private community people are hidden' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

// Member analytics for managers (COORDINATOR+): growth trend, role mix, engagement split.
communitiesRouter.get('/:id/member-analytics', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const analytics = await getCommunityMemberAnalytics(req.params.id, req.userId as string);
    return res.json({ analytics });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to fetch member analytics';
    return res.status(/permissions/i.test(message) ? 403 : 500).json({ error: message });
  }
});

// Bulk member invites by email (COORDINATOR+, ≤50/batch) — each address gets a branded
// email carrying the community's join link.
communitiesRouter.post('/:id/invite-emails', requireCommunityAuth, bulkInviteLimiter, async (req: AuthenticatedRequest, res) => {
  try {
    const { emails } = req.body as { emails?: string[] };
    const result = await inviteMembersByEmail(req.params.id, req.userId as string, Array.isArray(emails) ? emails.map(String) : []);
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to send invites';
    const status = message === 'Community not found' ? 404 : /permissions/i.test(message) ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

// Premium status for a community (used by the event wizard to unlock premium certificate designs).
communitiesRouter.get('/:id/premium', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const community = await getCommunityById(req.params.id);
    if (!community) {
      return res.status(404).json({ error: 'Community not found' });
    }
    return res.json({ isPremium: Boolean(community.isPremium) });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to fetch premium status' });
  }
});

// Full premium status (price, expiry, whether online payment is configured).
communitiesRouter.get('/:id/premium/status', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const status = await getPremiumStatus(req.params.id);
    // Wallet balance rides along so the premium page can offer "pay from wallet".
    const wallet = await walletBalanceForPremium(req.params.id).catch(() => ({ availableNgn: 0 }));
    return res.json({ ...status, walletAvailableNgn: wallet.availableNgn });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to fetch premium status';
    return res.status(message === 'Community not found' ? 404 : 500).json({ error: message });
  }
});

// Ticket-earnings wallet: balance, recent sales, payout history (Treasurer+).
communitiesRouter.get('/:id/wallet', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const wallet = await getCommunityWallet(req.params.id, req.userId as string);
    return res.json({ wallet });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to fetch wallet';
    const status = message === 'Community not found' ? 404 : message.includes('leaders') ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

// Look up the registered holder name for a payout bank account (Treasurer+).
// The form calls this live so the requester confirms the destination first.
communitiesRouter.get('/:id/wallet/resolve-account', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await resolveWalletAccount(req.params.id, req.userId as string, {
      bankName: String(req.query.bank ?? ''),
      accountNumber: String(req.query.number ?? ''),
    });
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to verify account';
    const status = message === 'Community not found' ? 404 : message.includes('leaders') ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

// Request a payout of ticket earnings to a bank account (Treasurer+).
communitiesRouter.post('/:id/wallet/payouts', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const payout = await requestWalletPayout(req.params.id, req.userId as string, req.body ?? {});
    return res.status(201).json({ payout });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to request payout';
    const status = message === 'Community not found' ? 404 : message.includes('leaders') ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

// Start a Paystack checkout for one month of premium (community leaders only).
communitiesRouter.post('/:id/premium/checkout', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await startPremiumCheckout(req.params.id, req.userId as string);
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to start payment';
    const status = message === 'Community not found' ? 404 : message.includes('leaders') ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

// Pay one month of premium from the community's ticket-earnings wallet (President+; no gateway fee).
communitiesRouter.post('/:id/premium/pay-from-wallet', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await payMonthlyPremiumFromWallet(req.params.id, req.userId as string);
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to pay from wallet';
    const status = message === 'Community not found' ? 404 : message.includes('leaders') ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

// Verify a payment reference after returning from Paystack.
communitiesRouter.get('/:id/premium/verify', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const reference = typeof req.query.reference === 'string' ? req.query.reference : '';
    if (!reference) {
      return res.status(400).json({ error: 'A payment reference is required' });
    }
    const result = await verifyPremiumPayment(reference);
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to verify payment';
    return res.status(message.includes('not found') ? 404 : 400).json({ error: message });
  }
});

// Premium payment history for a community (leaders only).
communitiesRouter.get('/:id/premium/history', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const payments = await listPremiumPayments(req.params.id, req.userId as string);
    return res.json({ payments });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to fetch payment history';
    return res.status(message.includes('leaders') ? 403 : 400).json({ error: message });
  }
});

// Re-check any recent PENDING payments for this community (safety net if a callback was missed).
communitiesRouter.post('/:id/premium/reconcile', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await reconcileCommunityPayments(req.params.id, req.userId as string);
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to check payment';
    return res.status(message.includes('leaders') ? 403 : 400).json({ error: message });
  }
});

// ── Community mod queue (delegated moderation for leaders) ──
function moderationStatus(message: string) {
  if (/not found/i.test(message)) return 404;
  if (/managers/i.test(message)) return 403;
  return 400;
}

communitiesRouter.get('/:id/moderation/reports', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await listCommunityReports(req.params.id, req.userId as string);
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to load reports';
    return res.status(moderationStatus(message)).json({ error: message });
  }
});

communitiesRouter.post('/:id/moderation/posts/:postId', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const action = req.body?.action === 'REMOVE' ? 'REMOVE' : req.body?.action === 'DISMISS' ? 'DISMISS' : null;
    if (!action) return res.status(400).json({ error: 'Invalid action' });
    const result = await moderateCommunityPost(req.params.id, req.userId as string, req.params.postId, action, typeof req.body?.note === 'string' ? req.body.note : '');
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to moderate post';
    return res.status(moderationStatus(message)).json({ error: message });
  }
});

communitiesRouter.post('/:id/moderation/comments/:commentId', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const action = req.body?.action === 'REMOVE' ? 'REMOVE' : req.body?.action === 'DISMISS' ? 'DISMISS' : null;
    if (!action) return res.status(400).json({ error: 'Invalid action' });
    const result = await moderateCommunityComment(req.params.id, req.userId as string, req.params.commentId, action);
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to moderate comment';
    return res.status(moderationStatus(message)).json({ error: message });
  }
});

// Short community links (/c/<code>) for communities still on a coded address: the code is the tag
// that address ends with. Only verified communities answer, and only with their current address.
communitiesRouter.get('/short/:code', viewPingLimiter, async (req, res) => {
  const code = String(req.params.code ?? '').toLowerCase();
  if (!SHORT_CODE.test(code)) return res.status(404).json({ error: 'Community not found' });
  const tail = new RegExp(`-${code}$`);
  const c = await CommunityModel.findOne({ verificationStatus: 'VERIFIED', $or: [{ slug: tail }, { previousSlugs: tail }] }).select('slug').lean() as { slug?: string } | null;
  if (!c?.slug) return res.status(404).json({ error: 'Community not found' });
  res.set('Cache-Control', 'public, max-age=300');
  return res.json({ slug: c.slug });
});

communitiesRouter.get('/:slug', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const community = await getCommunityBySlug(req.params.slug);
    if (!community) {
      return res.status(404).json({ error: 'Community not found' });
    }

    const context = await getCommunityContext(community._id.toString(), req.userId);
    // The founder and platform reviewers see the review paperwork; everyone else gets the public shape.
    const privileged = Boolean(req.userId && (String(context.community.founder) === req.userId || req.user?.role === 'ADMIN'));
    return res.json({
      ...context,
      community: privileged ? context.community : stripPrivateCommunityFields(context.community),
      // Leaders are public as people (name, photo, school), never as accounts (email, settings).
      // Signed-out visitors get no names at all, leaders included.
      leadership: req.userId ? context.leadership.map((l) => (l ? { membership: l.membership, user: toPersonCard(l.user) } : l)) : [],
    });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to fetch community' });
  }
});

// Public rating and latest written reviews (from checked-in attendees). The website keeps this hidden for now.
communitiesRouter.get('/:id/reviews', async (req, res) => {
  try {
    const limit = Number(req.query.limit) || 10;
    return res.json(await getCommunityReviews(req.params.id, limit));
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to load reviews' });
  }
});

// AI planning brief: digest of all attendee feedback across this community's events.
communitiesRouter.get('/:id/feedback-insights', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const insights = await getCommunityFeedbackInsights(req.params.id, req.userId as string);
    return res.json(insights);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to build feedback insights';
    return res.status(message === 'Insufficient permissions' ? 403 : 400).json({ error: message });
  }
});

// The founder answers a reviewer's "more info needed" while the community is still under review.
communitiesRouter.patch('/:id/review-response', requireCommunityRequester, async (req: AuthenticatedRequest, res) => {
  try {
    const body = (req.body ?? {}) as { note?: string; shortDescription?: string; description?: string; endorsementLetter?: string };
    const community = await respondToReview(req.params.id, req.userId as string, body);
    return res.json({ community });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to update the request';
    return res.status(/not found/i.test(message) ? 404 : /founder/i.test(message) ? 403 : 400).json({ error: message });
  }
});

communitiesRouter.post('/', requireCommunityRequester, async (req: AuthenticatedRequest, res) => {
  try {
    const community = await createCommunity({
      name: req.body.name,
      shortDescription: req.body.shortDescription,
      description: req.body.description,
      logo: req.body.logo,
      coverImage: req.body.coverImage,
      category: req.body.category,
      university: req.body.university,
      faculty: req.body.faculty,
      department: req.body.department,
      whatsappLink: req.body.whatsappLink,
      channelLink: req.body.channelLink,
      chatLinks: req.body.chatLinks,
      visibility: req.body.visibility,
      autoApprove: req.body.autoApprove,
      verificationMethod: req.body.verificationMethod,
      endorsementLetter: req.body.endorsementLetter,
      requestNote: req.body.requestNote,
      handle: req.body.handle,
      parentOrganization: req.body.parentOrganization,
      creatorTitle: req.body.creatorTitle,
      creatorId: req.userId as string,
    });

    await recordAdminAction({
      adminId: req.userId as string,
      action: 'COMMUNITY_CREATED',
      targetType: 'COMMUNITY',
      targetId: community._id.toString(),
      note: `${community.name} · ${community.university} · ${community.verificationStatus}`,
    });

    return res.status(201).json({ community });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to create community';
    await recordAdminAction({
      adminId: req.userId as string,
      action: 'COMMUNITY_CREATION_BLOCKED',
      targetType: 'COMMUNITY',
      targetId: String(req.body?.name ?? '').slice(0, 100),
      note: message,
    });
    if (error instanceof CommunityCreationLimitError) {
      res.setHeader('Retry-After', String(error.retryAfterSeconds));
      return res.status(429).json({ error: message, retryAfterSeconds: error.retryAfterSeconds });
    }
    if (typeof error === 'object' && error && 'code' in error && error.code === 11000) {
      return res.status(409).json({ error: 'A community with this name already exists at the selected institution' });
    }
    return res.status(400).json({ error: message });
  }
});

communitiesRouter.patch('/:id', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const community = await updateCommunity(req.params.id, req.userId as string, {
      name: req.body.name,
      shortDescription: req.body.shortDescription,
      description: req.body.description,
      logo: req.body.logo,
      coverImage: req.body.coverImage,
      category: req.body.category,
      university: req.body.university,
      faculty: req.body.faculty,
      department: req.body.department,
      whatsappLink: req.body.whatsappLink,
      channelLink: req.body.channelLink,
      chatLinks: req.body.chatLinks,
      rules: req.body.rules,
      handle: req.body.handle,
      visibility: req.body.visibility,
      autoApprove: req.body.autoApprove,
      gallery: req.body.gallery,
      accentColor: req.body.accentColor,
      replyIdentity: req.body.replyIdentity,
      socialLinks: req.body.socialLinks,
      parentOrganization: req.body.parentOrganization,
    });

    return res.json({ community });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to update community';
    const status = message === 'Community not found' ? 404 : message === 'Only the founder can update the community' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.delete('/:id', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await deleteCommunity(req.params.id, req.userId as string);
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to delete community';
    const status = message === 'Community not found' ? 404 : message === 'Only the founder can delete the community' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.patch('/:id/archive', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { reason = '' } = req.body as { reason?: string };
    const community = await archiveCommunity(req.params.id, req.userId as string, reason);
    return res.json({ community });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to archive community';
    const status = message === 'Community not found' ? 404 : message === 'Only the founder can archive the community' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.patch('/:id/reopen', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const community = await reopenCommunity(req.params.id, req.userId as string);
    return res.json({ community });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to reopen community';
    const status = message === 'Community not found' ? 404 : message === 'Only the founder can reopen the community' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.post('/:id/invite-link', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const community = await createCommunityInviteLink(req.params.id, req.userId as string);
    return res.json({ inviteLink: `/communities/join/${community.inviteToken}` });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to create invite link';
    const status = message === 'Community not found' ? 404 : message === 'Only the founder can manage invite links' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

// Official announcement to every active member (VP+ only; in-app + optional branded email).
communitiesRouter.post('/:id/announce', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { title, body, emailToo } = req.body as { title?: string; body?: string; emailToo?: boolean };
    const result = await sendCommunityAnnouncement({
      communityId: req.params.id,
      actorId: req.userId as string,
      title: title ?? '',
      body: body ?? '',
      emailToo: Boolean(emailToo),
    });
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to send announcement';
    const status = message === 'Community not found' ? 404 : /senior leaders/.test(message) ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.delete('/:id/invite-link', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    await revokeCommunityInviteLink(req.params.id, req.userId as string);
    return res.json({ message: 'Invite link revoked successfully' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to revoke invite link';
    const status = message === 'Community not found' ? 404 : message === 'Only the founder can manage invite links' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.post('/join/:token', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const community = await getCommunityByInviteToken(req.params.token);
    if (!community) {
      return res.status(404).json({ error: 'Invalid or revoked invite link' });
    }

    const result = await joinCommunityByInvite(community._id.toString(), req.userId as string);
    return res.status(result.alreadyMember ? 200 : 201).json({
      community: result.community,
      message: result.alreadyMember ? 'Already a member' : 'Joined community successfully',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to join community';
    const status = message === 'Community not found' ? 404 : message === 'Private communities require an invitation' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.post('/:id/join', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await joinCommunity(req.params.id, req.userId as string);
    return res.status(result.alreadyMember ? 200 : 201).json({
      community: result.community,
      message: result.alreadyMember ? 'Already a member' : result.joined ? 'Joined community successfully' : 'Join request submitted',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to join community';
    const status =
      message === 'Community not found' ? 404 : message === 'Private communities require an invitation' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.post('/:id/leave', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    await leaveCommunity(req.params.id, req.userId as string);
    return res.json({ message: 'Left community successfully' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to leave community';
    const status =
      message === 'Community not found' ? 404 : message === 'Membership not found' ? 404 : message === 'Founder cannot leave the community' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.get('/:id/members', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const context = await getCommunityContext(req.params.id, req.userId);
    if (!context.viewerMembership && context.community.visibility === 'PRIVATE') {
      return res.status(403).json({ error: 'Private community members are hidden' });
    }

    return res.json({ members: context.members });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to fetch members';
    const status = message === 'Community not found' ? 404 : 400;
    return res.status(status).json({ error: message });
  }
});

// Team titles ("Publicity Secretary"): the Owner sets them; members can't set their own.
communitiesRouter.patch('/:id/members/:memberId/title', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const membership = await setMemberTitle(req.params.id, req.params.memberId, req.userId as string, (req.body as { title?: unknown })?.title);
    return res.json({ membership });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to set the title';
    return res.status(/not found/i.test(message) ? 404 : /only the owner/i.test(message) ? 403 : 400).json({ error: message });
  }
});

communitiesRouter.patch('/:id/members/:memberId/role', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { role } = req.body as { role?: string };
    if (!role) {
      return res.status(400).json({ error: 'role is required' });
    }

    const community = await getCommunityById(req.params.id);
    if (!community) {
      return res.status(404).json({ error: 'Community not found' });
    }

    const updaterMembership = await getCommunityContext(req.params.id, req.userId);
    if (!updaterMembership.viewerMembership) {
      return res.status(403).json({ error: 'Membership required' });
    }

    if (!hasCommunityPermission(updaterMembership.viewerMembership.role, 'VICE_PRESIDENT')) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    const membership = await updateMemberRole(req.params.id, req.params.memberId, role as any, req.userId as string);
    return res.json({ membership });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to update member role';
    const status = message === 'Membership not found' ? 404 : /rank|manage a member|assign a role|founder role|ownership transfer/i.test(message) ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

// Curated leadership roster — free-text name/title/session/bio entries for a community's
// public profile (e.g. "Amirah", elected each session). Independent of `Membership`: an entry
// doesn't need to be a registered Kintriva account, though `linkedUserId` can optionally tag one.
// By default returns every entry; pass ?status=ACTIVE|ARCHIVED|PAST to narrow it, or
// ?session=<label> to browse one specific session's roster (current + archived + past).
communitiesRouter.get('/:id/leaders', async (req, res) => {
  try {
    const status = req.query.status as 'ACTIVE' | 'ARCHIVED' | 'PAST' | undefined;
    const session = typeof req.query.session === 'string' ? req.query.session : undefined;
    const leaders = await listCommunityLeaders(req.params.id, { status, session });
    return res.json({ leaders });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to fetch leaders' });
  }
});

// Lightweight session directory (label + total/active/archived/past counts) for browsing past
// leaders by session without pulling every leader's full payload up front.
communitiesRouter.get('/:id/leaders/sessions', async (req, res) => {
  try {
    const sessions = await listCommunityLeaderSessions(req.params.id);
    return res.json({ sessions });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to fetch leader sessions' });
  }
});

// Dissolve a session: every currently-ACTIVE leader tagged with it moves to PAST together
// (the normal end-of-term transition) — distinct from archiving one person who left early.
// Optional `certificate` issues verifiable LEADERSHIP certificates to the outgoing set:
// { mode: 'STANDARD' | 'CUSTOM', templateImage?, theme?, style?, content? }.
communitiesRouter.post('/:id/leaders/dissolve', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { session, certificate, demoteOutgoing } = req.body as {
      session?: string;
      demoteOutgoing?: boolean;
      certificate?: {
        mode?: string;
        templateImage?: string;
        namePlacement?: Partial<CertificateNamePlacement>;
        qrBox?: { x: number; y: number; size: number } | null;
        theme?: Record<string, string>;
        style?: string;
        content?: { title?: string; presentation?: string; message?: string; signatories?: { name?: string; title?: string; image?: string }[] };
        reissueExisting?: boolean;
      } | null;
    };
    if (typeof session !== 'string') {
      return res.status(400).json({ error: 'session is required' });
    }

    let certificateOptions = null;
    if (certificate && (certificate.mode === 'STANDARD' || certificate.mode === 'CUSTOM')) {
      certificateOptions = {
        mode: certificate.mode as 'STANDARD' | 'CUSTOM',
        templateImage: typeof certificate.templateImage === 'string' ? certificate.templateImage.slice(0, 300) : undefined,
        namePlacement: certificate.namePlacement && typeof certificate.namePlacement === 'object' ? certificate.namePlacement : undefined,
        qrBox: certificate.qrBox ?? undefined,
        theme: certificate.theme,
        style: certificate.style,
        content: certificate.content,
        reissueExisting: Boolean(certificate.reissueExisting),
      };
    }

    const result = await dissolveCommunityLeaderSession(req.params.id, session, req.userId as string, certificateOptions, {
      demoteOutgoing: Boolean(demoteOutgoing),
    });
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to dissolve session';
    const status = message === 'Community not found' ? 404 : /permissions|archived/i.test(message) ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

// "Issue anyway": per-person certificate for an ARCHIVED (left early) or skipped PAST
// leader — the explicit exception to the archived-get-nothing dissolve default. VP+.
communitiesRouter.post('/:id/leaders/:leaderId/certificate', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const certificate = await issueCertificateForLeader(req.params.id, req.params.leaderId, req.userId as string);
    return res.json({ certificate });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to issue certificate';
    const status = /not found/i.test(message) ? 404 : /permissions|archived/i.test(message) ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

// Year-end permission bridge: turn roster entries with linked Kintriva accounts into REAL
// Membership roles (creating memberships where needed), optionally transferring ownership.
// VP+ (rank guards inside prevent assigning at/above your own rank).
communitiesRouter.post('/:id/leaders/handover', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { assignments, transferOwnershipToLeaderId } = req.body as {
      assignments?: Array<{ leaderId?: string; role?: string }>;
      transferOwnershipToLeaderId?: string | null;
    };
    const cleanAssignments = (Array.isArray(assignments) ? assignments : [])
      .filter((a) => typeof a.leaderId === 'string' && typeof a.role === 'string')
      .map((a) => ({ leaderId: a.leaderId as string, role: a.role as never }));
    if (cleanAssignments.length === 0 && typeof transferOwnershipToLeaderId !== 'string') {
      return res.status(400).json({ error: 'Pick at least one role to assign or a new owner' });
    }

    const result = await handoverCommunityLeadership(
      req.params.id,
      req.userId as string,
      cleanAssignments,
      { transferOwnershipToLeaderId: typeof transferOwnershipToLeaderId === 'string' ? transferOwnershipToLeaderId : null },
    );
    return res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to hand over leadership';
    const status = message === 'Community not found' ? 404 : /permissions|archived/i.test(message) ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

// Bulk-create leaders under one shared session — the commit step of "Import from document"
// (upload a PDF -> AI-extracted candidates reviewed/edited on the client -> committed here).
communitiesRouter.post('/:id/leaders/bulk', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { session, entries } = req.body as {
      session?: string;
      entries?: Array<{ name?: string; title?: string; department?: string; level?: string; phone?: string }>;
    };
    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ error: 'entries is required' });
    }

    const created = await bulkCreateCommunityLeaders(
      req.params.id,
      req.userId as string,
      session ?? '',
      entries.map((e) => ({ name: e.name ?? '', title: e.title, department: e.department, level: e.level, phone: e.phone })),
    );
    return res.status(201).json({ created: created.length, leaders: created });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to create leaders';
    const status = message === 'Community not found' ? 404 : /permissions|archived/i.test(message) ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.post('/:id/leaders', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { name, title, session, bio, photo, phone, department, level, displayRank, linkedUserId, assignRole } = req.body as {
      name?: string; title?: string; session?: string; bio?: string; photo?: string; phone?: string; department?: string; level?: string; displayRank?: number | null; linkedUserId?: string | null; assignRole?: string;
    };
    if (!name?.trim()) {
      return res.status(400).json({ error: 'Name is required' });
    }

    const leader = await addCommunityLeader(req.params.id, req.userId as string, { name, title, session, bio, photo, phone, department, level, displayRank, linkedUserId, assignRole });
    return res.status(201).json({ leader });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to add leader';
    const status = message === 'Community not found' ? 404 : /permissions|archived/i.test(message) ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.patch('/:id/leaders/:leaderId', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { name, title, session, bio, photo, phone, department, level, displayRank, linkedUserId, status, assignRole } = req.body as {
      name?: string; title?: string; session?: string; bio?: string; photo?: string; phone?: string; department?: string; level?: string; displayRank?: number | null; linkedUserId?: string | null; status?: 'ACTIVE' | 'ARCHIVED' | 'PAST'; assignRole?: string;
    };

    const leader = await updateCommunityLeader(req.params.leaderId, req.userId as string, { name, title, session, bio, photo, phone, department, level, displayRank, linkedUserId, status, assignRole });
    return res.json({ leader });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to update leader';
    const status = /not found/i.test(message) ? 404 : /permissions|archived/i.test(message) ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.delete('/:id/leaders/:leaderId', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    await removeCommunityLeader(req.params.leaderId, req.userId as string);
    return res.json({ message: 'Leader removed' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to remove leader';
    const status = /not found/i.test(message) ? 404 : /permissions|archived/i.test(message) ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.patch('/:id/ownership', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { memberId } = req.body as { memberId?: string };
    if (!memberId) {
      return res.status(400).json({ error: 'memberId is required' });
    }

    const community = await transferCommunityOwnership(req.params.id, req.userId as string, memberId);
    return res.json({ community });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to transfer ownership';
    const status = message === 'Community not found' ? 404 : message === 'Membership not found' ? 404 : message === 'Only the founder can transfer ownership' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

// Campus chapter check: owner only. The proof never leaves these routes or the admin review.
communitiesRouter.get('/:id/chapter', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try { return res.json({ chapter: await getChapterCheck(req.params.id, req.userId as string) }); }
  catch (error) { const m = error instanceof Error ? error.message : 'Unable to load the chapter check'; return res.status(m === 'Community not found' ? 404 : m.startsWith('Only') ? 403 : 400).json({ error: m }); }
});
communitiesRouter.post('/:id/chapter', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try { return res.json({ chapter: await submitChapterProof(req.params.id, req.userId as string, req.body ?? {}) }); }
  catch (error) { const m = error instanceof Error ? error.message : 'Unable to send the chapter check'; return res.status(m === 'Community not found' ? 404 : m.startsWith('Only') ? 403 : 400).json({ error: m }); }
});
communitiesRouter.post('/:id/chapter/code', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try { return res.json(await sendChapterCode(req.params.id, req.userId as string)); }
  catch (error) { const m = error instanceof Error ? error.message : 'Unable to send the code'; return res.status(m.startsWith('Only') ? 403 : m.startsWith('Wait') ? 429 : 400).json({ error: m }); }
});
communitiesRouter.post('/:id/chapter/verify', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try { return res.json(await verifyChapterCode(req.params.id, req.userId as string, String(req.body?.code ?? ''))); }
  catch (error) { const m = error instanceof Error ? error.message : 'Unable to check the code'; return res.status(m.startsWith('Only') ? 403 : 400).json({ error: m }); }
});
communitiesRouter.patch('/:id/chapter', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try { return res.json({ chapter: await updateChapterDisplay(req.params.id, req.userId as string, { logo: req.body?.logo, autoSponsor: req.body?.autoSponsor }) }); }
  catch (error) { const m = error instanceof Error ? error.message : 'Unable to save'; return res.status(m.startsWith('Only') ? 403 : 400).json({ error: m }); }
});
communitiesRouter.delete('/:id/chapter', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try { return res.json({ chapter: await clearChapter(req.params.id, req.userId as string) }); }
  catch (error) { const m = error instanceof Error ? error.message : 'Unable to change this'; return res.status(m.startsWith('Only') ? 403 : 400).json({ error: m }); }
});

communitiesRouter.get('/:id/join-requests', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const context = await getCommunityContext(req.params.id, req.userId);
    if (!context.viewerMembership || !hasCommunityPermission(context.viewerMembership.role, 'PRESIDENT')) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    return res.json({ joinRequests: context.joinRequests ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to fetch join requests';
    const status = message === 'Community not found' ? 404 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.get('/:id/activity', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const activity = await getCommunityActivity(req.params.id, req.userId as string);
    return res.json({ activity });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to fetch activity';
    const status = message === 'Community not found' ? 404 : message === 'Insufficient permissions' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.get('/:id/endorsements', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const endorsements = await listCommunityEndorsements(req.params.id);
    const viewerCanEndorse = await canUserEndorseCommunity(req.params.id, req.userId);
    return res.json({ endorsements, viewerCanEndorse });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to fetch endorsements';
    const status = message === 'Community not found' ? 404 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.post('/:id/endorsements', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { note = '' } = req.body as { note?: string };
    const endorsement = await createCommunityEndorsement(req.params.id, req.userId as string, note);
    return res.status(201).json({ endorsement });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to create endorsement';
    const status = message === 'Community not found' ? 404 : message === 'Community is not pending verification' ? 400 : message === 'Only verified community leaders can endorse communities' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.patch('/:id/join-requests/:requestId/approve', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const request = await approveCommunityJoinRequest(req.params.id, req.params.requestId, req.userId as string);
    return res.json({ request });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to approve join request';
    const status = message === 'Community not found' ? 404 : message === 'Join request not found' ? 404 : message === 'Insufficient permissions' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});

communitiesRouter.patch('/:id/join-requests/:requestId/reject', requireCommunityAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const request = await rejectCommunityJoinRequest(req.params.id, req.params.requestId, req.userId as string);
    return res.json({ request });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to reject join request';
    const status = message === 'Community not found' ? 404 : message === 'Join request not found' ? 404 : message === 'Insufficient permissions' ? 403 : 400;
    return res.status(status).json({ error: message });
  }
});