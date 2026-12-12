// Minimal PDF writer (pure; no DOM): pages that each show one JPEG image.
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
 * Build a PDF whose pages are each covered by one JPEG image.
 * @param {{jpeg: Uint8Array, widthPx: number, heightPx: number}[]} images
 *   One per page: JPEG file bytes (baseline, RGB) and the image size in pixels.
 * @param {Object} [options]
 * @param {{width:number,height:number}} [options.page]  Page size in points (default A4).
 * @param {string} [options.title]   Document title (metadata).
 * @param {Date} [options.date]
 * @returns {Uint8Array}
 */
export function imagePdf(images, { page = A4, title = '', date = new Date() } = {}) {
  const w = page.width.toFixed(2);
  const h = page.height.toFixed(2);
  const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
  // Objects: 1 catalog, 2 page tree, then page / image / content per page, then info.
  const pageObj = (i) => 3 + i * 3;
  const infoObj = 3 + images.length * 3;
  const kids = images.map((_, i) => `${pageObj(i)} 0 R`).join(' ');
  const objects = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    [`<< /Type /Pages /Kids [${kids}] /Count ${images.length} >>`],
  ];
  images.forEach(({ jpeg, widthPx, heightPx }, i) => {
    const n = pageObj(i);
    objects.push(
      [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] ` +
          `/Resources << /XObject << /Im0 ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`,
      ],
      [
        `<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
        jpeg,
        '\nendstream',
      ],
      [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`]
    );
  });
  objects.push([
    `<< /Title ${pdfTextString(title)} /Producer (Groove Studio) ` +
      `/CreationDate (${pdfDate(date)}) >>`,
  ]);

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
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${infoObj} 0 R >>\n` +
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
