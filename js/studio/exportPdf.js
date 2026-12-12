// Export a groove as a printable A4 PDF.
//
// The page is drawn on a canvas at print resolution: the groove's name, a line
// with tempo / time signature / note value, the notation (abc2svg SVG, drawn
// black on white), and a footer. The canvas becomes one JPEG page (pdf.js).

import { A4, imagePdf, pdfFileName } from './pdf.js';
import { divisionLabel } from './grooveModel.js';
import { shareOrDownload } from './files.js';

const DPI = 200;
const PX = DPI / 72; // canvas pixels per PDF point
const MARGIN = 48; // points
// abc2svg layout width: narrower = bigger notes on the page. 560 gives a staff
// about 7 mm tall, the usual size for printed music.
const NOTATION_WIDTH = 560;
const MEASURES_PER_LINE = 2;
const FONT = '-apple-system, "Helvetica Neue", "PingFang SC", "Hiragino Sans", Arial, sans-serif';

/** "80 BPM · 4/4 · 1/8 notes · 2 measures" */
export function grooveInfoLine(gd) {
  const measures = `${gd.numberOfMeasures} measure${gd.numberOfMeasures === 1 ? '' : 's'}`;
  return `${gd.tempo} BPM · ${gd.numBeats}/${gd.noteValue} · ${divisionLabel(gd.timeDivision)} notes · ${measures}`;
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
      return image.decode().then(() => ({ image, aspect: vbHeight / vbWidth }));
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

/** Draw the page; returns the canvas. */
async function drawPage(svg, gd, name, date) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(A4.width * PX);
  canvas.height = Math.round(A4.height * PX);
  const ctx = canvas.getContext('2d');
  ctx.scale(PX, PX); // draw in points from here on
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, A4.width, A4.height);

  const contentWidth = A4.width - 2 * MARGIN;
  let y = MARGIN;

  ctx.fillStyle = '#000';
  ctx.textBaseline = 'top';
  ctx.font = `600 22px ${FONT}`;
  ctx.fillText(name, MARGIN, y, contentWidth);
  y += 30;
  ctx.fillStyle = '#555';
  ctx.font = `12px ${FONT}`;
  ctx.fillText(grooveInfoLine(gd), MARGIN, y, contentWidth);
  y += 22;
  ctx.fillStyle = '#ccc';
  ctx.fillRect(MARGIN, y, contentWidth, 0.75);
  y += 18;

  const footerY = A4.height - MARGIN + 12;
  // Lines of music at the full content width, shrunk to fit if they're too tall.
  const lines = await loadSvgLines(svg);
  const total = lines.reduce((sum, line) => sum + line.aspect, 0) * contentWidth;
  const room = footerY - 18 - y;
  const scale = total > room ? room / total : 1;
  for (const { image, aspect } of lines) {
    const width = contentWidth * scale;
    const height = width * aspect;
    ctx.drawImage(image, MARGIN, y, width, height);
    y += height;
  }

  ctx.fillStyle = '#888';
  ctx.font = `9px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(`Groove Studio · ${date.toLocaleDateString()}`, MARGIN, footerY);
  return canvas;
}

/**
 * @param {Object} deps
 * @param {{ renderSvg: (gd: Object, width: number) => string }} deps.engine
 * @param {(message: string) => void} deps.toast
 * @param {(file: File) => Promise<boolean>} deps.askToShare  Show a "PDF ready" prompt whose tap shares the file.
 */
export function createPdfExporter({ engine, toast, askToShare }) {
  let busy = false;

  /** Make the PDF file for a groove. */
  async function makePdf(gd, name, date = new Date(), layout = {}) {
    const svg = engine.renderSvg(gd, layout.width ?? NOTATION_WIDTH, {
      measuresPerLine: layout.measuresPerLine ?? MEASURES_PER_LINE,
      stretchLast: false,
    });
    const canvas = await drawPage(svg, gd, name, date);
    const jpeg = new Uint8Array(await (await toJpeg(canvas)).arrayBuffer());
    const bytes = imagePdf(jpeg, {
      widthPx: canvas.width,
      heightPx: canvas.height,
      title: name,
      date,
    });
    return new File([bytes], pdfFileName(name), { type: 'application/pdf' });
  }

  /** Make the PDF and hand it to the user. */
  async function exportPdf(gd, name) {
    if (busy) return;
    busy = true;
    try {
      const file = await makePdf(gd, name);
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

  return { exportPdf, makePdf };
}
