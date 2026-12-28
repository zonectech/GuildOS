function escapePdfText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLine(line: string, maxChars: number) {
  if (line.length <= maxChars) return [line];
  const words = line.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars) {
      current = next;
      continue;
    }
    if (current) out.push(current);
    current = word;
  }
  if (current) out.push(current);
  return out.length ? out : [line.slice(0, maxChars)];
}

function splitLines(lines: string[], maxChars: number) {
  const out: string[] = [];
  for (const line of lines) {
    if (!line.trim()) {
      out.push('');
      continue;
    }
    out.push(...wrapLine(line, maxChars));
  }
  return out;
}

export function buildSimpleTextPdf(input: {
  title: string;
  lines: string[];
  footer?: string;
}) {
  const marginLeft = 50;
  const marginTop = 800;
  const lineHeight = 15;
  const maxLinesPerPage = 46;
  const maxChars = 96;
  const allLines = [input.title, '', ...splitLines(input.lines, maxChars)];
  const pages: string[][] = [];
  for (let i = 0; i < allLines.length; i += maxLinesPerPage) {
    pages.push(allLines.slice(i, i + maxLinesPerPage));
  }
  if (!pages.length) pages.push([input.title]);

  const objects: string[] = [];
  const contentObjectIds: number[] = [];
  const pageObjectIds: number[] = [];
  const objectCount = 3 + pages.length * 2;

  const pageObjectsStart = 4 + pages.length;
  for (let i = 0; i < pages.length; i += 1) {
    contentObjectIds.push(4 + i);
    pageObjectIds.push(pageObjectsStart + i);
  }

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

  for (let i = 0; i < pages.length; i += 1) {
    const pageLines = pages[i];
    let y = marginTop;
    const content: string[] = ['BT', '/F1 11 Tf'];
    for (const line of pageLines) {
      content.push(`1 0 0 1 ${marginLeft} ${y} Tm (${escapePdfText(line)}) Tj`);
      y -= lineHeight;
    }
    if (input.footer) {
      content.push('/F1 9 Tf');
      content.push(`1 0 0 1 50 30 Tm (${escapePdfText(input.footer)} · Page ${i + 1}/${pages.length}) Tj`);
    }
    content.push('ET');
    const body = `${content.join('\n')}\n`;
    objects[contentObjectIds[i]] = `<< /Length ${body.length} >>\nstream\n${body}endstream`;
    objects[pageObjectIds[i]] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjectIds[i]} 0 R >>`;
  }

  const chunks: string[] = ['%PDF-1.4\n%\xFF\xFF\xFF\xFF\n'];
  const offsets: number[] = new Array(objectCount + 1).fill(0);
  let position = chunks[0].length;

  for (let id = 1; id <= objectCount; id += 1) {
    const objectBody = objects[id] ?? '';
    offsets[id] = position;
    const serialized = `${id} 0 obj\n${objectBody}\nendobj\n`;
    chunks.push(serialized);
    position += serialized.length;
  }

  const xrefOffset = position;
  chunks.push(`xref\n0 ${objectCount + 1}\n0000000000 65535 f \n`);
  for (let id = 1; id <= objectCount; id += 1) {
    chunks.push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }
  chunks.push(`trailer\n<< /Size ${objectCount + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return Buffer.from(chunks.join(''), 'binary');
}

/**
 * A certificate PDF: the certificate picture filling the first page (landscape or portrait to match
 * it), then the plain signed record on a second page, so the signature details stay with the file.
 */
/** A PDF text string that keeps any letter (names like Adébáyọ̀), written as UTF-16BE hex. */
function pdfUnicode(value: string) {
  const hex = Buffer.from(`\uFEFF${value}`, 'utf16le').swap16().toString('hex').toUpperCase();
  return `<${hex}>`;
}

/** What a PDF reader shows under File › Properties: proof travels with the file, off the design. */
export type PdfInfo = { title: string; author: string; subject: string; keywords: string; creator: string };

export function buildCertificatePdf(input: {
  jpeg: Buffer;
  width: number;
  height: number;
  title: string;
  lines: string[];
  footer?: string;
  info?: PdfInfo;
}) {
  const landscape = input.width >= input.height;
  const [pw, ph] = landscape ? [842, 595] : [595, 842];
  const scale = Math.min(pw / input.width, ph / input.height);
  const iw = +(input.width * scale).toFixed(2);
  const ih = +(input.height * scale).toFixed(2);
  const ix = +((pw - iw) / 2).toFixed(2);
  const iy = +((ph - ih) / 2).toFixed(2);

  const record = [input.title, '', ...splitLines(input.lines, 96)].slice(0, 46);
  const text: string[] = ['BT', '/F1 11 Tf'];
  let y = 800;
  for (const line of record) { text.push(`1 0 0 1 50 ${y} Tm (${escapePdfText(line)}) Tj`); y -= 15; }
  if (input.footer) text.push('/F1 9 Tf', `1 0 0 1 50 30 Tm (${escapePdfText(input.footer)}) Tj`);
  text.push('ET');
  const recordBody = `${text.join('\n')}\n`;
  const pageOneBody = `q ${iw} 0 0 ${ih} ${ix} ${iy} cm /Im1 Do Q\n`;

  // 1 catalog, 2 pages, 3 font, 4 image, 5 page-one content, 6 page one, 7 record content, 8 record page.
  const parts: Buffer[] = [];
  const offsets: number[] = [0];
  let position = 0;
  const push = (chunk: Buffer | string) => { const b = typeof chunk === 'string' ? Buffer.from(chunk, 'binary') : chunk; parts.push(b); position += b.length; };
  const object = (id: number, body: Buffer | string) => { offsets[id] = position; push(`${id} 0 obj\n`); push(body); push('\nendobj\n'); };

  push('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Kids [6 0 R 8 0 R] /Count 2 >>');
  object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  object(4, Buffer.concat([
    Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${input.width} /Height ${input.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${input.jpeg.length} >>\nstream\n`, 'binary'),
    input.jpeg,
    Buffer.from('\nendstream', 'binary'),
  ]));
  object(5, `<< /Length ${pageOneBody.length} >>\nstream\n${pageOneBody}endstream`);
  object(6, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>`);
  object(7, `<< /Length ${Buffer.byteLength(recordBody, 'binary')} >>\nstream\n${recordBody}endstream`);
  object(8, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents 7 0 R >>');

  const info = input.info;
  if (info) {
    object(9, `<< /Title ${pdfUnicode(info.title)} /Author ${pdfUnicode(info.author)} /Subject ${pdfUnicode(info.subject)} /Keywords ${pdfUnicode(info.keywords)} /Creator ${pdfUnicode(info.creator)} /Producer ${pdfUnicode(info.creator)} >>`);
  }
  const count = info ? 10 : 9;
  const xref = position;
  push(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R${info ? ' /Info 9 0 R' : ''} >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}

/** One A4 page showing a picture, such as a drawn report, with optional document properties. */
export function buildImagePdf(input: { jpeg: Buffer; width: number; height: number; info?: PdfInfo }) {
  const landscape = input.width > input.height;
  const [pw, ph] = landscape ? [842, 595] : [595, 842];
  const scale = Math.min(pw / input.width, ph / input.height);
  const iw = +(input.width * scale).toFixed(2);
  const ih = +(input.height * scale).toFixed(2);
  const ix = +((pw - iw) / 2).toFixed(2);
  const iy = +((ph - ih) / 2).toFixed(2);
  const body = `q ${iw} 0 0 ${ih} ${ix} ${iy} cm /Im1 Do Q\n`;
  const parts: Buffer[] = [];
  const offsets: number[] = [0];
  let position = 0;
  const push = (chunk: Buffer | string) => { const b = typeof chunk === 'string' ? Buffer.from(chunk, 'binary') : chunk; parts.push(b); position += b.length; };
  const object = (id: number, content: Buffer | string) => { offsets[id] = position; push(`${id} 0 obj\n`); push(content); push('\nendobj\n'); };
  push('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Kids [5 0 R] /Count 1 >>');
  object(3, Buffer.concat([
    Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${input.width} /Height ${input.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${input.jpeg.length} >>\nstream\n`, 'binary'),
    input.jpeg,
    Buffer.from('\nendstream', 'binary'),
  ]));
  object(4, `<< /Length ${body.length} >>\nstream\n${body}endstream`);
  object(5, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im1 3 0 R >> >> /Contents 4 0 R >>`);
  const info = input.info;
  if (info) {
    object(6, `<< /Title ${pdfUnicode(info.title)} /Author ${pdfUnicode(info.author)} /Subject ${pdfUnicode(info.subject)} /Keywords ${pdfUnicode(info.keywords)} /Creator ${pdfUnicode(info.creator)} /Producer ${pdfUnicode(info.creator)} >>`);
  }
  const count = info ? 7 : 6;
  const xref = position;
  push(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R${info ? ' /Info 6 0 R' : ''} >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}
