import mongoose from 'mongoose';
import { EventModel } from '../../models/event.model';
import { EventFeedbackModel } from '../../models/event-feedback.model';
import { authStore } from '../../store/auth-store';

export type CommunityReview = {
  rating: number;
  comment: string;
  createdAt: Date;
  event: { title: string; slug: string };
  /** First name and last initial only, so a review never exposes a full name. */
  author: { name: string; avatar: string };
};

export type CommunityReviews = {
  average: number;
  count: number;
  /** How many ratings gave 5, 4, 3, 2 and 1 stars. */
  breakdown: Record<'5' | '4' | '3' | '2' | '1', number>;
  reviews: CommunityReview[];
};

const shortName = (full: string) => {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Attendee';
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
};

/**
 * A community's public rating, Fiverr-style: the average, how the stars split, and the latest written
 * reviews. Ratings come only from checked-in attendees of its events, so they're hard to fake.
 */
export async function getCommunityReviews(communityId: string, limit = 10): Promise<CommunityReviews> {
  if (!mongoose.isValidObjectId(communityId)) return emptyReviews();
  const events = await EventModel.find({ communityId, deletedAt: null }).select('_id title slug').lean();
  return reviewsFor(events, limit);
}

/** One event's rating and reviews, the same way, for its own page. */
export async function getEventReviews(eventId: string, limit = 10): Promise<CommunityReviews> {
  if (!mongoose.isValidObjectId(eventId)) return emptyReviews();
  const events = await EventModel.find({ _id: eventId, deletedAt: null }).select('_id title slug').lean();
  return reviewsFor(events, limit);
}

const emptyReviews = (): CommunityReviews => ({ average: 0, count: 0, breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 }, reviews: [] });

async function reviewsFor(events: { _id: mongoose.Types.ObjectId; title: string; slug: string }[], limit: number): Promise<CommunityReviews> {
  const empty = emptyReviews();
  if (!events.length) return empty;
  const ids = events.map((e) => e._id);
  const [stars, latest] = await Promise.all([
    EventFeedbackModel.aggregate<{ _id: number; n: number }>([
      { $match: { eventId: { $in: ids } } },
      { $group: { _id: '$rating', n: { $sum: 1 } } },
    ]),
    EventFeedbackModel.find({ eventId: { $in: ids }, comment: { $ne: '' } }).sort({ createdAt: -1 }).limit(Math.min(Math.max(limit, 1), 30)).lean(),
  ]);
  const breakdown = { ...empty.breakdown };
  let count = 0, total = 0;
  for (const s of stars) {
    const k = String(Math.round(s._id)) as keyof typeof breakdown;
    if (k in breakdown) { breakdown[k] += s.n; count += s.n; total += s._id * s.n; }
  }
  const byId = new Map(events.map((e) => [String(e._id), e]));
  const reviews = await Promise.all(latest.map(async (f) => {
    const user = await authStore.getPublicUserById(String(f.userId));
    const ev = byId.get(String(f.eventId));
    return {
      rating: f.rating,
      comment: f.comment,
      createdAt: f.createdAt,
      event: { title: ev?.title ?? '', slug: ev?.slug ?? '' },
      author: { name: shortName(user?.fullName ?? ''), avatar: user?.profile?.avatar ?? '' },
    };
  }));
  return { average: count ? Math.round((total / count) * 10) / 10 : 0, count, breakdown, reviews };
}
