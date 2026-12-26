import { authStore } from '../store/auth-store';
import { PostModel } from '../models/post.model';
import { CertificateModel } from '../models/certificate.model';
import { ReputationScoreModel } from '../models/reputation-score.model';
import { ReputationActivityModel } from '../models/reputation-activity.model';
import { EventRegistrationModel } from '../models/event-registration.model';
import { MembershipModel } from '../models/membership.model';
import { ConnectionModel } from '../models/connection.model';
import { CvDocumentModel } from '../models/cv-document.model';
import { EventModel } from '../models/event.model';
import { CommunityModel } from '../models/community.model';
import { EventMemoryModel } from '../models/event-memory.model';
import { MemberEmailModel } from '../models/member-email.model';

/**
 * Self-service GDPR-style data export — everything the platform holds that is directly
 * "about" the requesting user, in one JSON document they can download. Deliberately scoped to
 * data the user themselves created or that describes them (not moderation logs, admin notes,
 * or other users' content that merely references them).
 */
export async function exportUserData(userId: string) {
  const user = await authStore.getUserById(userId);
  if (!user) throw new Error('User not found');

  const [posts, certificates, reputationScore, reputationActivity, eventRegistrations, memberships, connections, cvDocuments] =
    await Promise.all([
      PostModel.find({ userId }).sort({ createdAt: -1 }).lean(),
      CertificateModel.find({ userId }).sort({ createdAt: -1 }).lean(),
      ReputationScoreModel.findOne({ userId }).lean(),
      ReputationActivityModel.find({ userId }).sort({ createdAt: -1 }).lean(),
      EventRegistrationModel.find({ userId }).sort({ createdAt: -1 }).lean(),
      MembershipModel.find({ userId }).sort({ createdAt: -1 }).lean(),
      ConnectionModel.find({ $or: [{ requesterId: userId }, { addresseeId: userId }], status: 'ACCEPTED' })
        .sort({ createdAt: -1 })
        .lean(),
      CvDocumentModel.find({ userId }).sort({ updatedAt: -1 }).lean(),
    ]);
  const [memories, otherEmails] = await Promise.all([
    EventMemoryModel.find({ userId }).sort({ createdAt: -1 }).lean(),
    MemberEmailModel.find({ userId }).lean(),
  ]);
  // Names next to ids, so the file makes sense to the person reading it.
  const eventIds = [...new Set([...eventRegistrations.map((r) => String(r.eventId)), ...memories.map((m) => String(m.eventId))])];
  const communityIds = [...new Set(memberships.map((m) => String(m.communityId)))];
  const [events, communities] = await Promise.all([
    EventModel.find({ _id: { $in: eventIds } }).select('title startDate').lean(),
    CommunityModel.find({ _id: { $in: communityIds } }).select('name').lean(),
  ]);
  const eventTitle = new Map(events.map((e) => [String(e._id), e.title]));
  const eventDate = new Map(events.map((e) => [String(e._id), e.startDate]));
  const communityName = new Map(communities.map((c) => [String(c._id), c.name]));

  return {
    exportedAt: new Date().toISOString(),
    account: authStore.toPublicUser(user),
    posts: posts.map((p) => ({
      id: String(p._id),
      kind: p.kind,
      content: p.content,
      imageUrl: p.imageUrl ?? '',
      likeCount: p.likeCount,
      commentCount: p.commentCount,
      createdAt: p.createdAt,
    })),
    certificates: certificates.map((c) => ({
      serial: c.serial,
      eventTitle: c.eventTitle,
      attendeeName: c.attendeeName,
      type: c.type,
      status: c.status,
      createdAt: c.createdAt,
    })),
    reputation: reputationScore
      ? {
          guildScore: reputationScore.guildScore,
          level: reputationScore.level,
          attendanceScore: reputationScore.attendanceScore,
          leadershipScore: reputationScore.leadershipScore,
          volunteerScore: reputationScore.volunteerScore,
          speakerScore: reputationScore.speakerScore,
          organizerScore: reputationScore.organizerScore,
          projectScore: reputationScore.projectScore ?? 0,
          badges: reputationScore.badges,
        }
      : null,
    reputationActivity: reputationActivity.map((a) => ({
      category: a.category,
      type: a.type,
      scoreAwarded: a.scoreAwarded,
      description: a.description,
      createdAt: a.createdAt,
    })),
    eventRegistrations: eventRegistrations.map((r) => ({
      eventId: String(r.eventId),
      eventTitle: eventTitle.get(String(r.eventId)) ?? '',
      eventDate: eventDate.get(String(r.eventId)) ?? null,
      status: r.status,
      createdAt: r.createdAt,
    })),
    communityMemberships: memberships.map((m) => ({
      communityId: String(m.communityId),
      communityName: communityName.get(String(m.communityId)) ?? '',
      role: m.role,
      status: m.status,
      createdAt: m.createdAt,
    })),
    connections: connections.map((c) => ({
      otherUserId: String(c.requesterId) === userId ? String(c.addresseeId) : String(c.requesterId),
      connectedSince: c.createdAt,
    })),
    albumPhotos: memories.map((m) => ({
      eventTitle: eventTitle.get(String(m.eventId)) ?? '',
      image: m.image,
      caption: m.caption ?? '',
      audience: m.audience,
      createdAt: m.createdAt,
    })),
    otherEmails: otherEmails.filter((e) => e.verifiedAt).map((e) => ({ email: e.email, linkedAt: e.verifiedAt })),
    cvDocuments: cvDocuments.map((d) => ({
      id: String(d._id),
      cvId: d.cvId,
      template: d.template,
      mode: d.mode,
      updatedAt: d.updatedAt,
    })),
  };
}
