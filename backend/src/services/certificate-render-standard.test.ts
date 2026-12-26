import { describe, expect, it } from 'vitest';
import { renderCertificateJpeg } from './certificate-render.service';

const base = {
  serial: 'KTV-2026-TEST0001',
  status: 'VERIFIED',
  attendeeName: 'Amina Yusuf',
  eventTitle: 'Portfolio Review Night',
  communityName: 'Campus Design Circle',
  verificationUrl: 'https://kintriva.vercel.app/certificates/KTV-2026-TEST0001',
  mode: 'STANDARD',
  brandName: 'Kintriva',
};

describe('Kintriva standard certificate', () => {
  it('draws two signers and survives a logo it cannot read', async () => {
    const out = await renderCertificateJpeg({
      ...base,
      communityLogo: '/uploads/does-not-exist.png',
      content: { signatories: [{ name: 'Tunde Bello', title: 'President, Campus Design Circle' }, { name: 'Ngozi Okafor', title: 'Event lead' }] },
    });
    expect(out.width).toBe(2339);
    expect(out.jpeg.length).toBeGreaterThan(10_000);
  });

  it('draws with no logo and no signers', async () => {
    const out = await renderCertificateJpeg({ ...base, communityLogo: '', content: null });
    expect(out.jpeg.subarray(0, 2).toString('hex')).toBe('ffd8');
  });
});
