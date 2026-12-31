import { describe, expect, it, vi } from 'vitest';

const lean = (v: unknown) => ({ select: () => ({ lean: async () => v }), lean: async () => v });
const EVENT = { _id: 'e1', communityId: 'c1', title: 'AI Night', status: 'PUBLISHED', visibility: 'PUBLIC', startDate: new Date('2027-01-07T16:00:00Z'), endDate: new Date('2027-01-07T18:00:00Z'), mode: 'IN_PERSON', venue: 'LT 2', certificateEnabled: true, certificateAudience: 'ALL' };
let manager = false;

vi.mock('../models/event.model', () => ({ EventModel: { findOne: () => lean(EVENT) } }));
vi.mock('../models/event-registration.model', () => ({ EventRegistrationModel: { findOne: () => lean(null) } }));
vi.mock('../models/certificate.model', () => ({ CertificateModel: { exists: async () => null, countDocuments: async () => 0 } }));
vi.mock('../models/user.model', () => ({ UserModel: { findById: () => lean({ emailVerified: true, onboardingCompleted: true }) } }));
vi.mock('../models/membership.model', () => ({ MembershipModel: {} }));
vi.mock('../models/community-join-request.model', () => ({ CommunityJoinRequestModel: {} }));
vi.mock('./community/community-core.service', () => ({ getCommunityBySlug: async () => null }));
vi.mock('./event/event-certificate.service', () => ({ getCertificateBySerial: async () => { throw new Error('no'); } }));
vi.mock('./event/event-shared', () => ({
  findEventMemberships: async () => (manager ? [{ role: 'COORDINATOR' }] : []),
  membershipWith: (m: { role: string }[]) => m[0] ?? null,
}));

const { helpFacts } = await import('./help-facts.service');
const USER = '64b7f0c2a1b2c3d4e5f60718';

describe('event facts in Ask', () => {
  it('says the event gives a certificate', async () => {
    manager = false;
    const f = await helpFacts('/events/ai-night', USER);
    expect(f.some((x) => x.startsWith('This event gives a certificate.'))).toBe(true);
    expect(f).toContain('You have not registered.');
  });
  it('tells the organizer they run it, not that they are unregistered', async () => {
    manager = true;
    const f = await helpFacts('/events/ai-night', USER);
    expect(f.some((x) => x.startsWith('You run this event'))).toBe(true);
    expect(f.some((x) => x.startsWith('You have not registered'))).toBe(false);
  });
});
