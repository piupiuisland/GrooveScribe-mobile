// A song's sheet music: the engine renders the song with every part written
// once, then song.js adds the part lines, repeat barlines, "×N" and names.

import { writtenGroove, songAbc, songLength, songBpmText } from './song.js';
import { divisionLabel, beamBeats } from './grooveModel.js';

/**
 * Render a song; returns the SVG markup (one <svg> per line of music).
 * @param {*} gu  The engine's GrooveUtils.
 * @param {import('./song.js').Song} song
 * @param {{ width: number, perLine: number, continuous?: boolean }} layout  abc2svg layout
 *   width; measures per line; `continuous`: every line full, parts may start inside a line.
 */
export function songSvg(gu, song, { width, perLine, continuous = false }) {
  const written = writtenGroove(song);
  const abc = gu.createABCFromGrooveData(written, width, {
    measuresPerLine: 1,
    stretchLast: false,
    beamBeats: beamBeats(written),
  });
  const svg = gu.renderABCtoSVG(songAbc(abc, song, { perLine, continuous })).svg;
  // Playback plays the repeats, so the engine's note highlighting (which maps
  // the written notes) would be wrong: the song page shows the playing line.
  gu.note_mapping_array = null;
  return svg;
}

/** "90 BPM · 4/4 · 1/16 notes · 24 measures (40 with repeats)" */
export function songInfoLine(song) {
  const { written, played } = songLength(song);
  const repeats = played === written ? '' : ` (${played} with repeats)`;
  return (
    `${songBpmText(song)} · ${song.numBeats}/${song.noteValue} · ` +
    `${divisionLabel(song.division)} notes · ${written} measure${written === 1 ? '' : 's'}${repeats}`
  );
}
