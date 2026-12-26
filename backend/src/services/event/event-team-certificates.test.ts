import { beforeEach, describe, expect, it, vi } from 'vitest';

const s = vi.hoisted(() => ({
  event: { _id: '6b2d89643e621eab2457dea1', title: 'DevFest', communityId: 'c1', createdBy: 'host', certificateEnabled: true, attendanceFinalizedAt: new Date() as Date | null, certificateMode: 'STANDARD', certificateTemplate: '', certificateTeamTemplate: '', certificateAudience: 'ALL', certificateQrBox: null as any, certificateSignatureBox: null as any, certificateContent: { title: 'Certificate of Participation', presentation: 'This certifies that', message: 'for attending DevFest', signatories: [], logo: '', logoAlign: 'CENTER' }, startDate: new Date() },
  team: [{ userId: 'u1', duty: 'Registration desk', presentAt: new Date() }] as { userId: string; duty: string; presentAt: Date }[],
  existing: null as null | Record<string, any>,
  created: [] as any[],
  regUpdate: vi.fn(async () => ({})),
  notify: vi.fn(async () => ({})),
}));

const lean = <T,>(v: T) => ({ lean: async () => v, select: () => ({ lean: async () => v }) });
vi.mock('../../models/event.model', async (orig) => ({ ...(await orig<typeof import('../../models/event.model')>()), EventModel: { findOne: vi.fn(() => Object.assign(Promise.resolve(s.event), lean(s.event))), updateOne: vi.fn(async () => ({})) } }));
vi.mock('../../models/community.model', () => ({ CommunityModel: { findById: vi.fn(() => lean({ name: 'GDG', verificationStatus: 'VERIFIED', archivedAt: null, adminSuspended: false })) } }));
vi.mock('../../models/event-volunteer.model', () => ({ EventVolunteerModel: { find: vi.fn(() => lean(s.team)) } }));
vi.mock('../../models/user.model', () => ({ UserModel: { findOne: vi.fn(async () => ({ fullName: 'Idowu Taye', email: 'i@example.com', profile: {} })) } }));
vi.mock('../../models/event-registration.model', () => ({ EventRegistrationModel: { findOne: vi.fn(() => lean({ _id: 'r1' })), updateOne: s.regUpdate } }));
vi.mock('../../models/certificate.model', () => ({ CertificateModel: {
  findOne: vi.fn(async () => s.existing),
  create: vi.fn(async (doc: any) => { s.created.push(doc); return { ...doc, serial: 'KT-1' }; }),
  countDocuments: vi.fn(async () => 1),
  exists: vi.fn(async () => null),
} }));
vi.mock('../notification.service', () => ({ createNotification: s.notify }));
vi.mock('../../utils/email', () => ({ sendEmail: vi.fn(async () => ({})), certificateEarnedEmail: vi.fn(() => ({})) }));

import { issueTeamCertificates } from './event-certificate.service';

describe('volunteer certificates for the event team', () => {
  beforeEach(() => { vi.clearAllMocks(); s.created = []; s.existing = null; s.event.certificateEnabled = true; s.event.attendanceFinalizedAt = new Date(); s.event.certificateMode = 'STANDARD'; s.event.certificateTemplate = ''; s.event.certificateTeamTemplate = ''; s.event.certificateAudience = 'ALL'; });

  it('gives a volunteer certificate with the duty and without the attendance wording', async () => {
    expect(await issueTeamCertificates('6b2d89643e621eab2457dea1')).toBe(1);
    expect(s.created[0]).toMatchObject({ type: 'VOLUNTEER', sectionName: 'Registration desk', registrationId: 'r1' });
    expect(s.created[0].content).toMatchObject({ title: '', message: '', presentation: 'This certifies that' });
    expect(s.regUpdate).toHaveBeenCalledWith({ _id: 'r1' }, { $set: { certificateIssued: true } });
    expect(s.notify).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringMatching(/volunteer certificate/) }));
  });

  it('turns an attendance certificate into the volunteer one instead of giving a second', async () => {
    const save = vi.fn(async () => undefined);
    s.existing = { type: 'ATTENDANCE', status: 'VERIFIED', content: s.event.certificateContent, save };
    expect(await issueTeamCertificates('6b2d89643e621eab2457dea1')).toBe(0);
    expect(s.created).toHaveLength(0);
    expect(s.existing).toMatchObject({ type: 'VOLUNTEER', sectionName: 'Registration desk' });
    expect(save).toHaveBeenCalled();
  });

  it('leaves a revoked certificate alone', async () => {
    const save = vi.fn(async () => undefined);
    s.existing = { type: 'ATTENDANCE', status: 'REVOKED', save };
    await issueTeamCertificates('6b2d89643e621eab2457dea1');
    expect(save).not.toHaveBeenCalled();
  });

  it('gives nothing when the event has no certificate or attendance isn\u2019t finalized', async () => {
    s.event.certificateEnabled = false;
    expect(await issueTeamCertificates('6b2d89643e621eab2457dea1')).toBe(0);
    s.event.certificateEnabled = true; s.event.attendanceFinalizedAt = null;
    expect(await issueTeamCertificates('6b2d89643e621eab2457dea1')).toBe(0);
    expect(s.created).toHaveLength(0);
  });

  it('never puts the attendee artwork on a volunteer certificate', async () => {
    s.event.certificateMode = 'CUSTOM'; s.event.certificateTemplate = '/uploads/attendees.png';
    await issueTeamCertificates('6b2d89643e621eab2457dea1');
    expect(s.created[0]).toMatchObject({ mode: 'STANDARD', templateImage: '' });
  });

  it('uses the team artwork when the organizer uploaded one', async () => {
    s.event.certificateMode = 'CUSTOM'; s.event.certificateTemplate = '/uploads/attendees.png'; s.event.certificateTeamTemplate = '/uploads/team.png';
    await issueTeamCertificates('6b2d89643e621eab2457dea1');
    expect(s.created[0]).toMatchObject({ mode: 'CUSTOM', templateImage: '/uploads/team.png' });
  });

  it('swaps the design when an attendance certificate becomes the volunteer one', async () => {
    const save = vi.fn(async () => undefined);
    s.event.certificateMode = 'CUSTOM'; s.event.certificateTemplate = '/uploads/attendees.png';
    s.existing = { type: 'ATTENDANCE', status: 'VERIFIED', mode: 'CUSTOM', templateImage: '/uploads/attendees.png', content: s.event.certificateContent, save };
    await issueTeamCertificates('6b2d89643e621eab2457dea1');
    expect(s.existing).toMatchObject({ type: 'VOLUNTEER', mode: 'STANDARD', templateImage: '' });
  });

  it('gives the team nothing when certificates are for attendees only', async () => {
    s.event.certificateAudience = 'ATTENDEES';
    expect(await issueTeamCertificates('6b2d89643e621eab2457dea1')).toBe(0);
    expect(s.created).toHaveLength(0);
  });
});
