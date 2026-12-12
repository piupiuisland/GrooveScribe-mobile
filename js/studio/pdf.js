// Minimal PDF writer (pure; no DOM): one page showing one JPEG image.
//
// The studio draws the whole page (title, notation, footer) onto a canvas and
// passes the JPEG here, so any script in a groove name (e.g. Chinese) prints
// correctly without embedding fonts, and no PDF library has to be bundled.

/** A4 in PDF points (1/72 inch). */
export const A4 = { width: 595.28, height: 841.89 };

const ascii = (text) => new TextEncoder().encode(text);

/** A PDF text string that can hold any Unicode text: UTF-16BE with a BOM, in hex. */
export function pdfTextString(text) {
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i++) {
    hex += text.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  }
  return `<${hex}>`;
}

/** D:YYYYMMDDHHmmSSZ */
function pdfDate(date) {
  const p = (n) => String(n).padStart(2, '0');
  return (
    `D:${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}` +
    `${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}Z`
  );
}

/**
 * Build a one-page PDF whose page is covered by a JPEG image.
 * @param {Uint8Array} jpeg      JPEG file bytes (baseline, RGB).
 * @param {Object} options
 * @param {number} options.widthPx   Image size in pixels.
 * @param {number} options.heightPx
 * @param {{width:number,height:number}} [options.page]  Page size in points (default A4).
 * @param {string} [options.title]   Document title (metadata).
 * @param {Date} [options.date]
 * @returns {Uint8Array}
 */
export function imagePdf(jpeg, { widthPx, heightPx, page = A4, title = '', date = new Date() }) {
  const w = page.width.toFixed(2);
  const h = page.height.toFixed(2);
  const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
  const objects = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] ` +
        '/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>',
    ],
    [
      `<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
      jpeg,
      '\nendstream',
    ],
    [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
    [
      `<< /Title ${pdfTextString(title)} /Producer (Groove Studio) ` +
        `/CreationDate (${pdfDate(date)}) >>`,
    ],
  ];

  const chunks = [];
  let length = 0;
  const push = (part) => {
    const bytes = typeof part === 'string' ? ascii(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };

  // The binary comment tells transfer tools the file is binary.
  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const offsets = [];
  objects.forEach((parts, i) => {
    offsets.push(length);
    push(`${i + 1} 0 obj\n`);
    parts.forEach(push);
    push('\nendobj\n');
  });
  const xref = length;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (const offset of offsets) push(`${String(offset).padStart(10, '0')} 00000 n \n`);
  push(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 6 0 R >>\n` +
      `startxref\n${xref}\n%%EOF\n`
  );

  const pdf = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    pdf.set(chunk, at);
    at += chunk.length;
  }
  return pdf;
}

/** A file name for a groove's PDF: the groove name without characters files can't have. */
export function pdfFileName(name) {
  const clean = String(name ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  return `${clean || 'Groove'}.pdf`;
}
