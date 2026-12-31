function escapePdfText(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Generates a valid minimal PDF 1.4 document for clearly-labeled initial preview eBooks.
 * Admins can replace these immediately via Upload PDF in the Admin Dashboard.
 */
export function buildSamplePdfBuffer(options: {
  title: string;
  subtitle: string;
  className: string;
  lines: string[];
}): Buffer {
  const safeLines = options.lines.slice(0, 26);
  const contentOps: string[] = [
    '0.04 0.04 0.04 rg',
    '0 0 612 792 re f',
    '0.79 0.64 0.30 RG',
    '1.5 w',
    '36 36 540 720 re S',
    '0.79 0.64 0.30 rg',
    'BT',
    '/F1 11 Tf',
    '60 710 Td',
    `(KARN BROTHERS PRIVATE LIMITED) Tj`,
    'ET',
    '0.96 0.95 0.93 rg',
    'BT',
    '/F2 22 Tf',
    '60 668 Td',
    `(${escapePdfText(options.title)}) Tj`,
    'ET',
    '0.79 0.64 0.30 rg',
    'BT',
    '/F1 12 Tf',
    '60 640 Td',
    `(${escapePdfText(`${options.className}  |  ${options.subtitle}`)}) Tj`,
    'ET',
    '0.63 0.62 0.58 rg',
    'BT',
    '/F1 9 Tf',
    '60 614 Td',
    `(INITIAL SAMPLE PREVIEW FILE - REPLACE VIA ADMIN > EBOOKS > UPLOAD PDF) Tj`,
    'ET',
    '0.79 0.64 0.30 RG',
    '0.5 w',
    '60 600 m 552 600 l S',
  ];

  let y = 570;
  for (const line of safeLines) {
    contentOps.push(
      '0.90 0.89 0.85 rg',
      'BT',
      '/F1 11 Tf',
      `60 ${y} Td`,
      `(${escapePdfText(line)}) Tj`,
      'ET'
    );
    y -= 20;
    if (y < 80) break;
  }

  contentOps.push(
    '0.63 0.62 0.58 rg',
    'BT',
    '/F1 9 Tf',
    '60 54 Td',
    `(Authorized Digital Edition - For Personal Study Use Only - karnbrothers) Tj`,
    'ET'
  );

  const streamContent = contentOps.join('\n');
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

export function isValidPdfMagicBytes(buffer: Buffer): boolean {
  if (buffer.length < 5) return false;
  return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

export function isValidImageMagicBytes(buffer: Buffer, ext: string): boolean {
  if (buffer.length < 12) return false;
  const lower = ext.toLowerCase();
  if (lower === '.png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (lower === '.jpg' || lower === '.jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (lower === '.webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}
