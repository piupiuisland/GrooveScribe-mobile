import { A4, imagePdf, pdfFileName, pdfTextString } from '../../js/studio/pdf.js';
import { grooveInfoLine } from '../../js/studio/exportPdf.js';
import { parseGroove, DEFAULT_GROOVE_QUERY } from '../../js/studio/grooveModel.js';

const latin1 = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');
const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

const page = { jpeg: fakeJpeg, widthPx: 1654, heightPx: 2339 };
function build(title = 'Rock', pages = [page]) {
  return imagePdf(pages, { title, date: new Date(Date.UTC(2026, 11, 12, 9, 30, 5)) });
}

describe('imagePdf', () => {
  it('writes a well-formed one-page PDF', () => {
    const text = latin1(build());
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.endsWith('%%EOF\n')).toBe(true);
    expect(text).toContain('/Type /Pages /Kids [3 0 R] /Count 1');
    expect(text).toContain(`/MediaBox [0 0 ${A4.width.toFixed(2)} ${A4.height.toFixed(2)}]`);
    expect(text).toContain('/Width 1654 /Height 2339');
    expect(text).toContain('/CreationDate (D:20261212093005Z)');
  });

  it('has a cross-reference table that points at every object', () => {
    const text = latin1(build());
    const startxref = Number(text.match(/startxref\n(\d+)\n%%EOF/)[1]);
    expect(text.slice(startxref, startxref + 4)).toBe('xref');
    const offsets = [...text.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) =>
      Number(m[1])
    );
    expect(offsets).toHaveLength(6);
    offsets.forEach((offset, i) => {
      expect(text.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
  });

  it('makes one page per image, every object reachable', () => {
    const text = latin1(build('Song', [page, page, page]));
    expect(text).toContain('/Type /Pages /Kids [3 0 R 6 0 R 9 0 R] /Count 3');
    const startxref = Number(text.match(/startxref\n(\d+)\n%%EOF/)[1]);
    const offsets = [...text.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) =>
      Number(m[1])
    );
    expect(offsets).toHaveLength(12); // catalog, pages, 3 × (page, image, content), info
    offsets.forEach((offset, i) => {
      expect(text.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
    expect(text).toContain('/Info 12 0 R');
    expect(text).toContain('/Resources << /XObject << /Im0 10 0 R >> >> /Contents 11 0 R');
  });

  it('embeds the JPEG bytes unchanged with their exact length', () => {
    const pdf = build();
    const text = latin1(pdf);
    expect(text).toContain(`/Filter /DCTDecode /Length ${fakeJpeg.length} >>\nstream\n`);
    const start = text.indexOf('stream\n', text.indexOf('/DCTDecode')) + 'stream\n'.length;
    expect(Array.from(pdf.slice(start, start + fakeJpeg.length))).toEqual(Array.from(fakeJpeg));
    expect(text.slice(start + fakeJpeg.length, start + fakeJpeg.length + 10)).toBe('\nendstream');
  });

  it('stores any title as Unicode', () => {
    expect(pdfTextString('Rock')).toBe('<FEFF0052006F0063006B>');
    expect(pdfTextString('练习')).toBe('<FEFF7EC34E60>');
    expect(latin1(build('练习'))).toContain('/Title <FEFF7EC34E60>');
  });
});

describe('pdfFileName', () => {
  it('uses the groove name, without characters files cannot have', () => {
    expect(pdfFileName('Basic Rock Beat')).toBe('Basic Rock Beat.pdf');
    expect(pdfFileName('练习 01')).toBe('练习 01.pdf');
    expect(pdfFileName('AC/DC: "Back in Black"?')).toBe('AC DC Back in Black.pdf');
    expect(pdfFileName('...hidden')).toBe('hidden.pdf');
    expect(pdfFileName('  ')).toBe('Groove.pdf');
    expect(pdfFileName(undefined)).toBe('Groove.pdf');
  });
});

describe('grooveInfoLine', () => {
  it('summarizes tempo, meter, note value and length', () => {
    expect(grooveInfoLine(parseGroove(DEFAULT_GROOVE_QUERY))).toBe(
      '80 BPM · 4/4 · 1/8 notes · 1 measure'
    );
  });
});
