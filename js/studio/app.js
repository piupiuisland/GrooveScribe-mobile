// Groove Studio app controller (studio.html).
//
// State is one GrooveData (see grooveModel.js). Every edit re-renders the sheet
// music and grid, mirrors the groove into the page URL (so reload/share restore
// it) and into localStorage (so launching from the home screen restores it).

import {
  LANES,
  DEFAULT_GROOVE_QUERY,
  TEMPO_MIN,
  TEMPO_MAX,
  TIME_SIGNATURES,
  parseGroove,
  grooveToQuery,
  cellState,
  toggleCell,
  clearGroove,
  setTempo,
  setFullKit,
  hasTomNotes,
  setDivision,
  setTimeSignature,
  addMeasure,
  removeMeasure,
  beatLabels,
  divisionLabel,
  totalNotes,
} from './grooveModel.js';
import { StudioEngine } from './engine.js';
import { registerServiceWorker } from '../pwa.js';

const STORAGE_KEY = 'grooveStudio.current';
const FULL_KIT_KEY = 'grooveStudio.fullKit';

const $ = (id) => document.getElementById(id);
const engine = new StudioEngine();

let groove = parseGroove(initialQuery());
let fullKit = localStorage.getItem(FULL_KIT_KEY) === '1' || groove.showToms;

function initialQuery() {
  // A Groove Scribe link (studio.html?TimeSig=…) wins; then the last session.
  if (/[?&](TimeSig|H|S|K)=/i.test(location.search)) return location.search;
  return localStorage.getItem(STORAGE_KEY) || DEFAULT_GROOVE_QUERY;
}

// ---------------------------------------------------------------- persistence

function persist() {
  const query = grooveToQuery(groove);
  localStorage.setItem(STORAGE_KEY, query);
  history.replaceState(null, '', location.pathname + query);
  $('classicLink').href = 'index.html' + query;
}

// Re-render everything after a change to the groove's notes or shape.
function changed() {
  setFullKit(groove, fullKit);
  engine.setGroove(groove);
  persist();
  render();
}

// ------------------------------------------------------------------ rendering

function render() {
  $('title').value = groove.title;
  renderMeta();
  renderTempo();
  renderSheet();
  renderGrid();
  $('fullKitBtn').setAttribute('aria-pressed', String(groove.showToms));
  $('metronomeBtn').setAttribute('aria-pressed', String(groove.metronomeFrequency > 0));
  $('removeMeasure').disabled = groove.numberOfMeasures <= 1;
}

function renderMeta() {
  const sig = `${groove.numBeats}/${groove.noteValue}`;
  const sigs = TIME_SIGNATURES.includes(sig) ? TIME_SIGNATURES : [sig, ...TIME_SIGNATURES];
  $('timeSig').innerHTML = sigs
    .map((s) => `<option value="${s}"${s === sig ? ' selected' : ''}>${s} time</option>`)
    .join('');

  const divisions = [8, 16];
  if (!divisions.includes(groove.timeDivision)) divisions.push(groove.timeDivision);
  $('divisionChips').innerHTML = divisions
    .map(
      (d) =>
        `<button type="button" class="chip" data-div="${d}" aria-pressed="${d === groove.timeDivision}">${divisionLabel(d)}</button>`
    )
    .join('');
}

function renderTempo() {
  $('tempoValue').textContent = String(groove.tempo);
  $('tempoSlider').value = String(groove.tempo);
  $('tempoDown').disabled = groove.tempo <= TEMPO_MIN;
  $('tempoUp').disabled = groove.tempo >= TEMPO_MAX;
}

function renderSheet() {
  const sheet = $('sheet');
  // abc2svg lays out to this width and CSS scales the SVG to fill the card, so
  // a layout narrower than the card enlarges the notation (readable on a phone).
  const width = Math.round(Math.max(260, Math.min(900, (sheet.clientWidth || 360) * 0.72)));
  sheet.innerHTML = engine.renderSvg(groove, width);
}

function visibleLanes() {
  return LANES.filter((lane) => groove.showToms || !lane.fullKit);
}

function renderGrid() {
  const labels = beatLabels(groove);
  const perMeasure = groove.notesPerMeasure;
  const lanes = visibleLanes();
  let html = '';
  for (let m = 0; m < groove.numberOfMeasures; m++) {
    html += `<div class="measure" style="--cols:${perMeasure}">`;
    if (groove.numberOfMeasures > 1) html += `<div class="measure-num">Measure ${m + 1}</div>`;
    html += '<div class="grid-row counts"><span class="lane-label"></span>';
    for (let i = 0; i < perMeasure; i++) {
      html += `<span class="count${labels[i].match(/^\d/) ? ' beat' : ''}" data-col="${m * perMeasure + i}">${labels[i]}</span>`;
    }
    html += '</div>';
    for (const lane of lanes) {
      html += `<div class="grid-row" data-lane="${lane.id}"><span class="lane-label">${lane.label}</span>`;
      for (let i = 0; i < perMeasure; i++) {
        const index = m * perMeasure + i;
        const cell = cellState(groove, lane, index);
        const count = labels[i] || '·';
        html +=
          `<button type="button" class="cell ${cell.kind}" data-lane="${lane.id}" data-index="${index}" data-col="${index}"` +
          ` aria-pressed="${cell.kind !== 'off'}" aria-label="${lane.label}, measure ${m + 1}, ${count}">${cell.glyph}</button>`;
      }
      html += '</div>';
    }
    html += '</div>';
  }
  $('grid').innerHTML = html;
}

// ------------------------------------------------------------------- feedback

let toastTimer = 0;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2600);
}

// Highlight the grid column under the playhead, driven by the MIDI clock.
let lastCol = -1;
function tick() {
  const pos = engine.position();
  const col =
    pos === null ? -1 : Math.min(totalNotes(groove) - 1, Math.floor(pos * totalNotes(groove)));
  if (col !== lastCol) {
    for (const el of document.querySelectorAll('.playing')) el.classList.remove('playing');
    if (col >= 0) {
      for (const el of document.querySelectorAll(`[data-col="${col}"]`))
        el.classList.add('playing');
    }
    lastCol = col;
  }
  requestAnimationFrame(tick);
}

// --------------------------------------------------------------------- events

function wire() {
  $('grid').addEventListener('click', (event) => {
    const cell = event.target.closest('.cell');
    if (!cell) return;
    const lane = LANES.find((l) => l.id === cell.dataset.lane);
    toggleCell(groove, lane, Number(cell.dataset.index));
    changed();
  });

  $('title').addEventListener('change', (event) => {
    groove.title = event.target.value.trim();
    persist();
  });

  $('timeSig').addEventListener('change', (event) => {
    const [top, bottom] = event.target.value.split('/').map(Number);
    let result = setTimeSignature(groove, top, bottom);
    if (!result.ok && result.reason === 'would-drop-notes') {
      if (confirm('The shorter measure will cut off notes at the end of each measure. Continue?')) {
        result = setTimeSignature(groove, top, bottom, { force: true });
      }
    }
    if (!result.ok && result.reason === 'unsupported')
      toast(`Can't use ${top}/${bottom} with this subdivision`);
    changed();
  });

  $('divisionChips').addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    const result = setDivision(groove, Number(chip.dataset.div));
    if (!result.ok) {
      toast(
        result.reason === 'would-drop-notes'
          ? 'This groove has notes between the 8ths. Remove them first.'
          : "Can't convert between triplets and straight notes"
      );
      return;
    }
    changed();
  });

  const tempoTo = (bpm) => {
    setTempo(groove, bpm);
    engine.setGroove(groove);
    renderTempo();
  };
  $('tempoDown').addEventListener('click', () => {
    tempoTo(groove.tempo - 1);
    persist();
  });
  $('tempoUp').addEventListener('click', () => {
    tempoTo(groove.tempo + 1);
    persist();
  });
  $('tempoSlider').addEventListener('input', (event) => tempoTo(event.target.value));
  $('tempoSlider').addEventListener('change', persist);

  $('metronomeBtn').addEventListener('click', () => {
    groove.metronomeFrequency = groove.metronomeFrequency > 0 ? 0 : 4;
    changed();
  });

  $('fullKitBtn').addEventListener('click', () => {
    if (groove.showToms && hasTomNotes(groove)) {
      toast('Remove the tom notes first to hide the toms');
      return;
    }
    fullKit = !groove.showToms;
    localStorage.setItem(FULL_KIT_KEY, fullKit ? '1' : '0');
    changed();
  });

  $('addMeasure').addEventListener('click', () => {
    if (!addMeasure(groove).ok) toast('That’s the maximum number of measures');
    changed();
  });
  $('removeMeasure').addEventListener('click', () => {
    const result = removeMeasure(groove);
    if (
      !result.ok &&
      result.reason === 'would-drop-notes' &&
      confirm('Remove the last measure and its notes?')
    ) {
      removeMeasure(groove, { force: true });
    }
    changed();
  });

  $('clearBtn').addEventListener('click', () => {
    clearGroove(groove);
    changed();
  });
  $('resetBtn').addEventListener('click', () => {
    if (!confirm('Replace this groove with the basic rock beat?')) return;
    groove = parseGroove(DEFAULT_GROOVE_QUERY);
    changed();
  });

  $('playBtn').addEventListener('click', () => engine.toggle());
  engine.on('ready', () => {
    $('playBtn').disabled = false;
    $('audioStatus').textContent = '';
  });
  engine.on('play', () => {
    $('playBtn').classList.add('is-playing');
    $('playBtn').setAttribute('aria-label', 'Stop');
  });
  engine.on('stop', () => {
    $('playBtn').classList.remove('is-playing');
    $('playBtn').setAttribute('aria-label', 'Play');
  });

  $('shareBtn').addEventListener('click', shareLink);

  for (const button of document.querySelectorAll('[data-nav]')) {
    button.addEventListener('click', () => showView(button.dataset.nav));
  }

  // Re-layout the notation when the width changes (rotation, split view).
  let lastWidth = $('sheet').clientWidth;
  window.addEventListener('resize', () => {
    const width = $('sheet').clientWidth;
    if (Math.abs(width - lastWidth) > 24) {
      lastWidth = width;
      renderSheet();
    }
  });
}

async function shareLink() {
  const url = location.href;
  try {
    if (navigator.share) {
      await navigator.share({ title: groove.title || 'Groove', url });
    } else {
      await navigator.clipboard.writeText(url);
      toast('Link copied');
    }
  } catch {
    // User cancelled the share sheet; nothing to do.
  }
}

function showView(name) {
  for (const view of document.querySelectorAll('.view')) view.hidden = view.id !== `view-${name}`;
  for (const button of document.querySelectorAll('.tabbar [data-nav]')) {
    if (button.dataset.nav === name) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (name === 'editor') renderSheet();
  else engine.stop();
}

// ---------------------------------------------------------------------- start

wire();
setFullKit(groove, fullKit);
engine.setGroove(groove);
persist();
render();
requestAnimationFrame(tick);

window.addEventListener('load', () => {
  engine.init();
  registerServiceWorker();
});

// Exposed for tests and debugging.
window.grooveStudio = {
  engine,
  get groove() {
    return groove;
  },
};
