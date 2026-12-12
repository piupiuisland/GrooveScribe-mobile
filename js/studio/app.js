// Groove Studio app controller (studio.html).
//
// The editor always works on one saved groove (a My Grooves record, see
// library.js). Every edit re-renders the sheet music and grid, mirrors the
// groove into the page URL (so reload and share work) and is autosaved to the
// on-device library. The URL hash carries the record id (#g=…), so a reload
// reopens the same record; a Groove Scribe link without one is imported as a
// new groove.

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
import { createRecord, grooveQueryFromLink } from './library.js';
import { openStore } from './storage.js';
import { createLibraryView } from './libraryView.js';
import { StudioEngine } from './engine.js';
import { createPracticeView } from './practiceView.js';
import { createPdfExporter } from './exportPdf.js';
import { registerServiceWorker } from '../pwa.js';

const CURRENT_ID_KEY = 'grooveStudio.currentId';
const LEGACY_QUERY_KEY = 'grooveStudio.current'; // single-groove storage before My Grooves
const FULL_KIT_KEY = 'grooveStudio.fullKit';
const UNSAVED_KEY = 'grooveStudio.unsaved';
const SAVE_DELAY_MS = 400;

const $ = (id) => document.getElementById(id);
const engine = new StudioEngine();

/** @type {*} */
let store = null;
/** @type {import('./library.js').GrooveRecord} */
let record = null;
/** @type {import('../grooveData.js').GrooveData} */
let groove = null;
let fullKit = localStorage.getItem(FULL_KIT_KEY) === '1';
let library = null;
let practice = null;

// ---------------------------------------------------------------- persistence

let saveTimer = 0;
let pendingSave = null;

// Autosave. Every edit updates `record` at once and stashes it synchronously
// in localStorage, then writes IndexedDB shortly after. If the app is killed
// before that write lands (iOS can do this to a backgrounded PWA), the stash
// is recovered on the next launch, so no edit is lost.

function stageEdit() {
  const query = grooveToQuery(groove);
  const name = groove.title.trim() || 'Untitled groove';
  if (query === record.query && name === record.name) return false;
  record = { ...record, query, name, updatedAt: Date.now() };
  localStorage.setItem(UNSAVED_KEY, JSON.stringify(record));
  return true;
}

function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  const saved = record;
  const write = store.put(saved).then(() => {
    const stash = localStorage.getItem(UNSAVED_KEY);
    if (stash && JSON.parse(stash).updatedAt === saved.updatedAt) {
      localStorage.removeItem(UNSAVED_KEY);
    }
  });
  pendingSave = write.finally(() => {
    if (pendingSave === write) pendingSave = null;
  });
  return pendingSave;
}

function saveSoon() {
  if (!stageEdit()) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, SAVE_DELAY_MS);
}

/** Flush any pending save (before reading the library, or when backgrounded). */
function flushSave() {
  return saveTimer ? saveNow() : pendingSave || Promise.resolve();
}

/** Put an edit stashed by a session that ended before saving into the library. */
async function recoverUnsaved() {
  const stash = localStorage.getItem(UNSAVED_KEY);
  if (!stash) return;
  try {
    const unsaved = JSON.parse(stash);
    const saved = await store.get(unsaved.id);
    if (!saved || unsaved.updatedAt > saved.updatedAt) await store.put(unsaved);
  } catch (error) {
    console.warn('Could not recover the last unsaved edit', error);
  }
  localStorage.removeItem(UNSAVED_KEY);
}

/** Practice settings belong to the groove but changing them isn't an edit. */
function savePractice(settings) {
  record = { ...record, practice: settings };
  const stash = localStorage.getItem(UNSAVED_KEY);
  if (stash) localStorage.setItem(UNSAVED_KEY, JSON.stringify(record));
  if (!saveTimer) saveNow();
}

function persist() {
  const query = grooveToQuery(groove);
  history.replaceState(null, '', `${location.pathname}${query}#g=${encodeURIComponent(record.id)}`);
  $('classicLink').href = 'index.html' + query;
  saveSoon();
}

// Re-render everything after a change to the groove's notes or shape.
function changed() {
  setFullKit(groove, fullKit);
  engine.setGroove(groove);
  persist();
  render();
}

/** Load a record into the editor. The record's name wins over the link title. */
function openRecord(next, { show = true } = {}) {
  if (record && next.id !== record.id) {
    flushSave();
    engine.stop();
  }
  groove = parseGroove(next.query);
  groove.title = next.name;
  setFullKit(groove, fullKit);
  // Store the link in the editor's canonical form without counting it as an
  // edit, so opening a groove doesn't move it to the top of the list.
  record = { ...next, query: grooveToQuery(groove) };
  if (record.query !== next.query) store.put(record);
  localStorage.setItem(CURRENT_ID_KEY, next.id);
  engine.setGroove(groove);
  persist();
  render();
  if (show) showView('editor');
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

  $('title').addEventListener('input', (event) => {
    groove.title = event.target.value;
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
    groove.title = record.name; // reset the notes, keep the groove's name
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
  $('pdfBtn').addEventListener('click', () => exportRecordPdf(record));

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

function shareUrl(query) {
  return `${location.origin}${location.pathname}${query}`;
}

// ------------------------------------------------------------------ PDF

/** "PDF ready" sheet: its button is a fresh tap, which the share sheet needs. */
function askToShare(file) {
  const dialog = $('fileReady');
  $('fileReadyTitle').textContent = file.name;
  return new Promise((resolve) => {
    const share = async () => {
      dialog.close();
      try {
        await navigator.share({ files: [file], title: file.name });
      } catch {
        // cancelled
      }
    };
    $('fileReadyShare').onclick = share;
    dialog.addEventListener('close', () => resolve(), { once: true });
    dialog.showModal();
  });
}

const pdf = createPdfExporter({ engine, toast, askToShare });

/** Export a library record (the open groove or one in My Grooves) as a PDF. */
async function exportRecordPdf(target) {
  const button = $('pdfBtn');
  button.disabled = true;
  toast('Making PDF…');
  try {
    await pdf.exportPdf(parseGroove(target.query), target.name);
  } finally {
    button.disabled = false;
    // The export rendered with the engine; put the editor's notation back.
    if (!$('view-editor').hidden) renderSheet();
  }
}

async function shareLink() {
  const url = shareUrl(grooveToQuery(groove));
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
  if (name === 'practice') {
    engine.stop();
    practice.enter();
    return;
  }
  practice.leave();
  // Practice plays its own copy of the groove; point playback back at the editor's.
  engine.setGroove(groove);
  if (name === 'editor') renderSheet();
  else engine.stop();
  if (name === 'library') library.refresh();
}

// ---------------------------------------------------------------------- start

/** Pick the groove to open at launch, creating one on first run. */
async function initialRecord() {
  const hashId = new URLSearchParams(location.hash.slice(1)).get('g');
  if (hashId) {
    const saved = await store.get(hashId);
    if (saved) return saved;
  }
  // A Groove Scribe link opened in the studio: import it as a new groove.
  const linked = grooveQueryFromLink(location.search);
  if (linked) {
    const imported = createRecord(linked);
    if (imported.name === 'Untitled groove') imported.name = 'Imported groove';
    return store.put(imported);
  }
  const lastId = localStorage.getItem(CURRENT_ID_KEY);
  const last = lastId && (await store.get(lastId));
  if (last) return last;
  const all = await store.list();
  if (all.length) return all.sort((a, b) => b.updatedAt - a.updatedAt)[0];
  // First run (or upgrade from the single-groove version).
  const legacy = localStorage.getItem(LEGACY_QUERY_KEY);
  localStorage.removeItem(LEGACY_QUERY_KEY);
  return store.put(createRecord(legacy || DEFAULT_GROOVE_QUERY));
}

async function start() {
  store = await openStore();
  await recoverUnsaved();
  wire();
  library = createLibraryView({
    store,
    toast,
    shareUrl,
    exportPdf: exportRecordPdf,
    currentId: () => record && record.id,
    open: (next) => openRecord(next),
    beforeRead: flushSave,
    updated: (changedRecord) => {
      // e.g. renamed or restored from a backup while open in the editor
      if (changedRecord.id === record.id) openRecord(changedRecord, { show: false });
    },
    deleted: async (id) => {
      if (id !== record.id) return;
      clearTimeout(saveTimer);
      saveTimer = 0;
      localStorage.removeItem(UNSAVED_KEY);
      const rest = (await store.list()).sort((a, b) => b.updatedAt - a.updatedAt);
      record = null;
      openRecord(rest[0] || (await store.put(createRecord(DEFAULT_GROOVE_QUERY))), { show: false });
    },
  });
  practice = createPracticeView({
    engine,
    record: () => record,
    groove: () => groove,
    save: savePractice,
  });
  openRecord(await initialRecord(), { show: false });
  requestAnimationFrame(tick);
  // Ask the browser not to evict the library under storage pressure.
  navigator.storage?.persist?.().catch(() => {});
}

// iOS may kill a backgrounded PWA without warning: save when leaving.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && record) flushSave();
});
window.addEventListener('pagehide', () => record && flushSave());

const started = start();

window.addEventListener('load', () => {
  engine.init();
  registerServiceWorker();
});

// Exposed for tests and debugging.
window.grooveStudio = {
  engine,
  started,
  flushSave: () => flushSave(),
  get groove() {
    return groove;
  },
  pdf,
  get record() {
    return record;
  },
};
