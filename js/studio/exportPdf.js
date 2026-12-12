// Export a groove or a song as a printable A4 PDF.
//
// Pages are drawn on a canvas at print resolution: the name and an info line
// (tempo / time signature / note value / length) on the first page, the
// notation (abc2svg SVG, one image per line of music, black on white) with
// page breaks between lines, and a footer with the page number. Each canvas
// becomes one JPEG page (pdf.js).

import { A4, imagePdf, pdfFileName } from './pdf.js';
import { divisionLabel, bpmText } from './grooveModel.js';
import { shareOrDownload } from './files.js';

const DPI = 200;
const PX = DPI / 72; // canvas pixels per PDF point
const MARGIN = 40; // points: 1.4 cm, as on a printed chart
const CONTENT_WIDTH = A4.width - 2 * MARGIN;
const FOOTER_Y = A4.height - MARGIN + 12; // baseline of the footer
const NOTATION_BOTTOM = FOOTER_Y - 18;
// abc2svg layout width for print: narrower = bigger notes on the page. 560
// across the 18.2 cm between the margins gives a staff about 7.8 mm tall
// (printed music: ~7 mm), with 4 measures per line as on a printed chart.
export const PRINT_NOTATION_WIDTH = 560;
export const PRINT_MEASURES_PER_LINE = 4;
const FONT = '-apple-system, "Helvetica Neue", "PingFang SC", "Hiragino Sans", Arial, sans-serif';

/** "80 BPM · 4/4 · 1/8 notes · 2 measures" */
export function grooveInfoLine(gd) {
  const measures = `${gd.numberOfMeasures} measure${gd.numberOfMeasures === 1 ? '' : 's'}`;
  return `${bpmText(gd)} · ${gd.numBeats}/${gd.noteValue} · ${divisionLabel(gd.timeDivision)} notes · ${measures}`;
}

/** abc2svg returns one <svg> per line of music: load each as an image. */
function loadSvgLines(markup) {
  const holder = document.createElement('div');
  holder.innerHTML = markup;
  const serializer = new XMLSerializer();
  return Promise.all(
    [...holder.querySelectorAll('svg')].map((svg) => {
      const [, , vbWidth, vbHeight] = (svg.getAttribute('viewBox') || '0 0 600 100')
        .split(/[\s,]+/)
        .map(Number);
      // Highlight boxes are transparent on screen; make sure none print.
      for (const rect of svg.querySelectorAll('.abcr')) rect.remove();
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serializer.serializeToString(svg))}`;
      return image.decode().then(() => ({ image, height: (vbHeight / vbWidth) * CONTENT_WIDTH }));
    })
  );
}

function toJpeg(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not draw the PDF page'))),
      'image/jpeg',
      0.92
    );
  });
}

function newPage() {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(A4.width * PX);
  canvas.height = Math.round(A4.height * PX);
  const ctx = canvas.getContext('2d');
  ctx.scale(PX, PX); // draw in points from here on
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, A4.width, A4.height);
  return { canvas, ctx };
}

/** Name and info line at the top of the first page; returns where notation starts. */
function drawHeading(ctx, name, info) {
  let y = MARGIN;
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'top';
  ctx.font = `600 22px ${FONT}`;
  ctx.fillText(name, MARGIN, y, CONTENT_WIDTH);
  y += 30;
  ctx.fillStyle = '#555';
  ctx.font = `12px ${FONT}`;
  ctx.fillText(info, MARGIN, y, CONTENT_WIDTH);
  y += 22;
  ctx.fillStyle = '#ccc';
  ctx.fillRect(MARGIN, y, CONTENT_WIDTH, 0.75);
  return y + 18;
}

function drawFooter(ctx, text) {
  ctx.fillStyle = '#888';
  ctx.font = `9px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, MARGIN, FOOTER_Y);
}

/**
 * Lay the lines of music out on A4 pages; a line never splits across pages.
 * @returns {Promise<HTMLCanvasElement[]>}
 */
async function drawPages(svg, { name, info, date }) {
  const lines = await loadSvgLines(svg);
  const pages = [newPage()];
  let y = drawHeading(pages[0].ctx, name, info);
  for (const { image, height } of lines) {
    if (y + height > NOTATION_BOTTOM && y > MARGIN) {
      pages.push(newPage());
      y = MARGIN;
    }
    pages.at(-1).ctx.drawImage(image, MARGIN, y, CONTENT_WIDTH, height);
    y += height;
  }
  pages.forEach(({ ctx }, i) => {
    const pageNumber = pages.length > 1 ? ` · ${i + 1}/${pages.length}` : '';
    const title = i > 0 ? `${name} · ` : '';
    drawFooter(ctx, `${title}Groove Studio · ${date.toLocaleDateString()}${pageNumber}`);
  });
  return pages.map((p) => p.canvas);
}

/**
 * @param {Object} deps
 * @param {{ renderSvg: (gd: Object, width: number, options?: Object) => string }} deps.engine
 * @param {(message: string) => void} deps.toast
 * @param {(file: File) => Promise<void>} deps.askToShare  Show a "PDF ready" prompt whose tap shares the file.
 */
export function createPdfExporter({ engine, toast, askToShare }) {
  let busy = false;

  /** A PDF file from notation markup (one <svg> per line). */
  async function makeSvgPdf(svg, { name, info, date = new Date() }) {
    const canvases = await drawPages(svg, { name, info, date });
    const images = [];
    for (const canvas of canvases) {
      const jpeg = new Uint8Array(await (await toJpeg(canvas)).arrayBuffer());
      images.push({ jpeg, widthPx: canvas.width, heightPx: canvas.height });
    }
    const bytes = imagePdf(images, { title: name, date });
    return new File([bytes], pdfFileName(name), { type: 'application/pdf' });
  }

  /** The PDF file for a groove. */
  function makePdf(gd, name, date = new Date()) {
    const svg = engine.renderSvg(gd, PRINT_NOTATION_WIDTH, {
      measuresPerLine: PRINT_MEASURES_PER_LINE,
      stretchLast: false,
    });
    return makeSvgPdf(svg, { name, info: grooveInfoLine(gd), date });
  }

  // Make a PDF and hand it to the user.
  async function deliver(make) {
    if (busy) return;
    busy = true;
    try {
      const file = await make();
      const result = await shareOrDownload(file);
      if (result === 'needs-tap') await askToShare(file);
      else if (result === 'downloaded') toast(`Saved ${file.name}`);
    } catch (error) {
      console.error(error);
      toast('Could not make the PDF');
    } finally {
      busy = false;
    }
  }

  return {
    makePdf,
    makeSvgPdf,
    /** Export a groove. */
    exportPdf: (gd, name) => deliver(() => makePdf(gd, name)),
    /** Export notation markup (e.g. a song) with a name and info line. */
    exportSvg: (svg, details) => deliver(() => makeSvgPdf(svg, details)),
  };
}
