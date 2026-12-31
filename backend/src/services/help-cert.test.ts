import { describe, expect, it, vi } from 'vitest';

vi.mock('./event/event-certificate.service', () => ({
  getCertificateBySerial: vi.fn(async (serial: string) => {
    if (serial === 'KTV-2026-7WQ4K9TB') return { verified: true, status: 'VERIFIED', attendeeName: 'Ada Obi', eventTitle: 'AI Night', communityName: 'Tech Club', eventDate: new Date('2026-12-20T15:00:00Z') };
    if (serial === 'KTV-2026-REVOKED1') return { verified: false, status: 'REVOKED', attendeeName: 'Ada Obi', eventTitle: 'AI Night', communityName: '', eventDate: null };
    throw new Error('Certificate not found');
  }),
}));

const { certificateCheck } = await import('./help-facts.service');

describe('certificate check in Ask', () => {
  it('ignores questions with no code', async () => {
    expect(await certificateCheck('how do I get my certificate')).toBeNull();
  });
  it('confirms a real one from the record', async () => {
    const r = await certificateCheck('is ktv-2026-7wq4k9tb real?');
    expect(r?.serial).toBe('KTV-2026-7WQ4K9TB');
    expect(r?.text).toMatch(/^Yes, KTV-2026-7WQ4K9TB is a real Kintriva certificate\. It was issued to Ada Obi for AI Night by Tech Club on 20 December 2026\.$/);
  });
  it('says when one was withdrawn', async () => {
    expect((await certificateCheck('check KTV-2026-REVOKED1'))?.text).toMatch(/withdrawn by the organizer/);
  });
  it('says when no certificate has the code', async () => {
    expect((await certificateCheck('KTV-2026-NOPE1234 please'))?.text).toMatch(/^No Kintriva certificate has the code KTV-2026-NOPE1234/);
  });
});
