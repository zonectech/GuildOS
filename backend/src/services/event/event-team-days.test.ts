import { describe, expect, it } from 'vitest';
import { teamDayKey, teamQualifies } from './event-team-registration.service';
import { cleanCertificateName } from '../../utils/certificate-name';

const threeDays = { startDate: new Date('2027-01-04T09:00:00+01:00'), endDate: new Date('2027-01-06T17:00:00+01:00'), timezone: 'Africa/Lagos' };

describe('Here marks on multi-day events', () => {
  it('names each day by its date in the event time zone', () => {
    expect([1, 2, 3].map((n) => teamDayKey(threeDays, n))).toEqual(['2027-01-04', '2027-01-05', '2027-01-06']);
  });
  it('needs a mark on every day, unless the event asks for fewer', () => {
    const row = { presentAt: new Date(), presentDays: ['2027-01-04'] };
    expect(teamQualifies(threeDays, row)).toBe(false);
    expect(teamQualifies(threeDays, { ...row, presentDays: ['2027-01-04', '2027-01-05', '2027-01-06'] })).toBe(true);
    expect(teamQualifies({ ...threeDays, minimumAttendanceDays: 1 }, row)).toBe(true);
  });
  it('one mark is enough on a one-day event', () => {
    const oneDay = { startDate: new Date('2027-01-04T09:00:00+01:00'), endDate: new Date('2027-01-04T17:00:00+01:00'), timezone: 'Africa/Lagos' };
    expect(teamQualifies(oneDay, { presentAt: new Date(), presentDays: [] })).toBe(true);
    expect(teamQualifies(oneDay, { presentAt: null, presentDays: [] })).toBe(false);
  });
});

describe('name on certificates', () => {
  it('keeps letters, spaces, hyphens and apostrophes', () => {
    expect(cleanCertificateName('  Kolawole  Abubakar Abiodun ')).toBe('Kolawole Abubakar Abiodun');
    expect(cleanCertificateName("Ọlá O'Neil-Adé")).toBe("Ọlá O'Neil-Adé");
    expect(cleanCertificateName('')).toBe('');
  });
  it('refuses links, digits and one letter', () => {
    expect(() => cleanCertificateName('https://x.co')).toThrow();
    expect(() => cleanCertificateName('Agent 47')).toThrow();
    expect(() => cleanCertificateName('A')).toThrow();
  });
});
