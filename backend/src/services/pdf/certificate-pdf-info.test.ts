import { describe, expect, it } from 'vitest';
import { buildCertificatePdf } from './simple-pdf';

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const hex = (s: string) => Buffer.from(`\uFEFF${s}`, 'utf16le').swap16().toString('hex').toUpperCase();

describe('certificate PDF file details', () => {
  it('puts the certificate ID in the file details, kept off the design', () => {
    const pdf = buildCertificatePdf({
      jpeg, width: 100, height: 70, title: 'Record', lines: ['Serial: KTV-2026-AAAA'],
      info: { title: 'Certificate of Attendance: Adébáyọ̀ Ọlá', author: 'Campus Design Circle', subject: 'Check it', keywords: 'KTV-2026-AAAA; signature abc', creator: 'Kintriva' },
    }).toString('binary');
    expect(pdf).toContain('/Info 9 0 R');
    expect(pdf).toContain('/Size 10');
    expect(pdf).toContain(`/Keywords <${hex('KTV-2026-AAAA; signature abc')}>`);
    expect(pdf).toContain(`/Title <${hex('Certificate of Attendance: Adébáyọ̀ Ọlá')}>`);
    const xref = Number(/startxref\n(\d+)/.exec(pdf)?.[1]);
    expect(pdf.slice(xref, xref + 4)).toBe('xref');
    const nine = Number(/xref\n0 10\n(?:\d{10} \d{5} [fn] \n){9}(\d{10})/.exec(pdf)?.[1]);
    expect(pdf.slice(nine, nine + 7)).toBe('9 0 obj');
  });

  it('still writes a plain file without details', () => {
    const pdf = buildCertificatePdf({ jpeg, width: 100, height: 70, title: 'Record', lines: [] }).toString('binary');
    expect(pdf).not.toContain('/Info');
    expect(pdf).toContain('/Size 9');
  });
});
