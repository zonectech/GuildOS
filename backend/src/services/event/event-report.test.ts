import { beforeEach, describe, expect, it, vi } from 'vitest';

// Organizer downloads: the spreadsheet lists everyone with their answers; the PDF is one page of totals.
const shared = vi.hoisted(() => ({ requireEventManager: vi.fn() }));
vi.mock('./event-shared', async (original) => ({ ...(await original<any>()), ...shared }));
const lean = (v: unknown) => ({ sort: () => ({ lean: async () => v }), select: () => ({ lean: async () => v }), lean: async () => v });
const data = vi.hoisted(() => ({ regs: [] as any[], certs: [] as any[], feedback: [] as any[] }));
vi.mock('../../models/event-registration.model', () => ({ EventRegistrationModel: { find: () => lean(data.regs) } }));
vi.mock('../../models/certificate.model', () => ({ CertificateModel: { find: () => lean(data.certs) } }));
vi.mock('../../models/event-feedback.model', () => ({ EventFeedbackModel: { find: () => lean(data.feedback) } }));
vi.mock('../../models/community.model', () => ({ CommunityModel: { findById: () => lean({ name: 'Design Circle' }) } }));
vi.mock('../../store/auth-store', () => ({
  authStore: {
    getPublicUsersByIds: async (ids: string[]) => new Map(ids.map((id) => [id, {
      fullName: id === 'u1' ? 'Adébáyọ̀ Bello' : '=HYPERLINK("x")', email: `${id}@example.com`,
      profile: { university: 'FUT Minna', department: id === 'u1' ? 'Agric Extension' : 'Computer Science' },
    }])),
  },
}));
import { eventReportCsv, eventReportPdf } from './event-report.service';

const start = new Date('2027-01-16T09:00:00Z');
beforeEach(() => {
  shared.requireEventManager.mockResolvedValue({ _id: 'e1', title: 'Design Your First App Screen', communityId: 'c1', startDate: start, venue: 'FUT Minna', timezone: 'Africa/Lagos', capacity: 40 });
  data.regs = [
    { _id: 'r1', userId: 'u1', status: 'COMPLETED', registrationType: 'INDIVIDUAL', registeredAt: start, checkInAt: start, checkOutAt: new Date(start.getTime() + 3 * 3600_000), attendanceMinutes: 180, answers: [{ key: 'q1', label: 'Have you used Figma?', value: 'Yes' }] },
    { _id: 'r2', userId: 'u2', status: 'CONFIRMED', registrationType: 'INDIVIDUAL', registeredAt: start, answers: [{ key: 'q1', label: 'Have you used Figma?', value: 'No' }] },
  ];
  data.certs = [{ registrationId: 'r1', userId: 'u1', serial: 'KTV-123' }];
  data.feedback = [{ rating: 5 }, { rating: 4 }];
});

describe('event report downloads', () => {
  it('lists every person with answers, keeps accents, and defuses formula cells', async () => {
    const { csv, filename } = await eventReportCsv('e1', 'admin');
    expect(filename).toBe('design-your-first-app-screen-report.csv');
    const lines = csv.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(lines[0]).toContain('Have you used Figma?');
    expect(lines[1]).toContain('Adébáyọ̀ Bello');
    expect(lines[1]).toContain('KTV-123');
    expect(lines[1]).toContain('Attended');
    expect(lines[2].startsWith(`"'=HYPERLINK(""x"")"`)).toBe(true);
  });

  it('draws a one-page PDF', async () => {
    const { pdf, filename } = await eventReportPdf('e1', 'admin');
    expect(filename).toBe('design-your-first-app-screen-report.pdf');
    expect(pdf.subarray(0, 8).toString('binary')).toContain('%PDF-1.4');
    expect(pdf.toString('binary')).toContain('/Count 1');
    expect(pdf.length).toBeGreaterThan(10_000);
  });
});
