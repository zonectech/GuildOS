import { describe, expect, it } from 'vitest';
import { chapterSponsorFor } from './chapter-sponsor';

describe('chapterSponsorFor', () => {
  const verified = { chapterStatus: 'VERIFIED', parentOrganization: 'Demo Dev Network', parentOrganizationLogo: '/uploads/x.png', chapterAutoSponsor: true };
  it('adds the organization for a verified chapter', () => {
    expect(chapterSponsorFor(verified, {})).toMatchObject({ name: 'Demo Dev Network', logo: '/uploads/x.png', auto: true, hidden: false });
  });
  it('adds nothing before the chapter is verified', () => {
    for (const status of ['NONE', 'PENDING', 'MORE_INFO', 'DECLINED']) expect(chapterSponsorFor({ ...verified, chapterStatus: status }, {})).toBeNull();
  });
  it('adds nothing when the owner turned it off', () => {
    expect(chapterSponsorFor({ ...verified, chapterAutoSponsor: false }, {})).toBeNull();
  });
  it('marks it hidden when the organizer hid it on this event', () => {
    expect(chapterSponsorFor(verified, { hideChapterSponsor: true })?.hidden).toBe(true);
  });
});
