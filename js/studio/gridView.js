// The tap-to-edit note grid (HTML only), shared by the editor and the song page.

import { LANES, beatLabels, cellState, laneHasNotes } from './grooveModel.js';

/** Lanes to show: full-kit lanes only with the full kit or when they hold notes. */
function visibleLanes(gd, lanes) {
  return lanes.filter((lane) => !lane.fullKit || gd.showToms || laneHasNotes(gd, lane));
}

/**
 * Grid markup for a groove: one `.measure` per measure, a row of counts and a
 * row of `.cell` buttons per lane. Cells carry data-lane / data-index (the slot
 * in the groove) and data-col (for the playhead).
 * @param {import('../grooveData.js').GrooveData} gd
 * @param {{ measureLabel?: (m: number) => string, lanes?: import('./grooveModel.js').Lane[] }} [options]
 *   `lanes`: the rows to offer (default: the groove editor's).
 */
export function gridHtml(gd, { measureLabel, lanes: allLanes = LANES } = {}) {
  const labels = beatLabels(gd);
  const perMeasure = gd.notesPerMeasure;
  const lanes = visibleLanes(gd, allLanes);
  const label = measureLabel ?? ((m) => (gd.numberOfMeasures > 1 ? `Measure ${m + 1}` : ''));
  let html = '';
  for (let m = 0; m < gd.numberOfMeasures; m++) {
    html += `<div class="measure" style="--cols:${perMeasure}">`;
    const title = label(m);
    if (title) html += `<div class="measure-num">${title}</div>`;
    html += '<div class="grid-row counts"><span class="lane-label"></span>';
    for (let i = 0; i < perMeasure; i++) {
      html += `<span class="count${labels[i].match(/^\d/) ? ' beat' : ''}" data-col="${m * perMeasure + i}">${labels[i]}</span>`;
    }
    html += '</div>';
    for (const lane of lanes) {
      html += `<div class="grid-row" data-lane="${lane.id}"><span class="lane-label">${lane.label}</span>`;
      for (let i = 0; i < perMeasure; i++) {
        const index = m * perMeasure + i;
        const cell = cellState(gd, lane, index);
        const count = labels[i] || '·';
        html +=
          `<button type="button" class="cell ${cell.kind}" data-lane="${lane.id}" data-index="${index}" data-col="${index}"` +
          ` aria-pressed="${cell.kind !== 'off'}" aria-label="${lane.label}, measure ${m + 1}, ${count}">${cell.glyph}</button>`;
      }
      html += '</div>';
    }
    html += '</div>';
  }
  return html;
}
