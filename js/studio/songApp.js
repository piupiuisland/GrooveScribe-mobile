// Song editor (song.html): a whole song built from parts, for wide screens.
//
// The song is a library record (kind 'song', see library.js / song.js) opened
// by id from the URL hash (#s=<id>). The sheet shows the whole song with its
// repeats; clicking a line selects that part and those bars for editing in the
// grid below. Edits save automatically, like the groove editor.

import {
  REPEAT_OPTIONS,
  normalizeSong,
  newSong,
  blockGroove,
  setBlockGroove,
  addPart,
  copyPart,
  deletePart,
  movePart,
  setPartRepeat,
  setPartLabel,
  addBars,
  copyBars,
  deleteBars,
  insertGroove,
  setSongTempo,
  setSongDivision,
  setSongTimeSignature,
  measureIndexOf,
  partMeasures,
  playedGroove,
  partGroove,
  playheadAt,
  sheetLines,
} from './song.js';
import {
  SONG_LANES,
  TIME_SIGNATURES,
  divisionsFor,
  isCompoundMeter,
  divisionLabel,
  parseGroove,
  setFullKit,
  toggleCell,
  hasTomNotes,
} from './grooveModel.js';
import { openStore } from './storage.js';
import { isSong, summarize } from './library.js';
import { StudioEngine } from './engine.js';
import { gridHtml } from './gridView.js';
import { songSvg, songInfoLine } from './songSheet.js';
import { createPdfExporter, PRINT_NOTATION_WIDTH, PRINT_MEASURES_PER_LINE } from './exportPdf.js';
import { askToShare } from './files.js';
import { registerServiceWorker } from '../pwa.js';

const UNSAVED_KEY = 'grooveStudio.unsavedSong';
// The song page shows the whole kit unless turned off (its own setting).
const FULL_KIT_KEY = 'grooveStudio.songFullKit';
const SAVE_DELAY_MS = 400;

const $ = (id) => document.getElementById(id);
const engine = new StudioEngine();

let store = null;
let record = null;
/** @type {import('./song.js').Song} */
let song = null;
let part = 0; // selected part
let block = 0; // selected block (2 bars) in that part
let fullKit = localStorage.getItem(FULL_KIT_KEY) !== '0';
let loopPart = false; // play only the selected part, over and over
let playing = null; // what is playing: { part: index } or { part: null } for the song
let lineOf = []; // sheet line of each written measure

function escapeHtml(text) {
  return String(text).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}

// ---------------------------------------------------------------- persistence

let saveTimer = 0;
let pendingSave = null;

// Same scheme as the groove editor: the record is updated and stashed in
// localStorage synchronously, IndexedDB is written shortly after, and a stash
// left by a session that ended first is recovered on the next launch.
function stageEdit() {
  record = { ...record, song, updatedAt: Date.now() };
  localStorage.setItem(UNSAVED_KEY, JSON.stringify(record));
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
  stageEdit();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, SAVE_DELAY_MS);
}

function flushSave() {
  return saveTimer ? saveNow() : pendingSave || Promise.resolve();
}

async function recoverUnsaved() {
  const stash = localStorage.getItem(UNSAVED_KEY);
  if (!stash) return;
  try {
    const unsaved = JSON.parse(stash);
    const saved = await store.get(unsaved.id);
    if (!saved || unsaved.updatedAt > saved.updatedAt) await store.put(unsaved);
  } catch (error) {
    console.warn('Could not recover the last unsaved song edit', error);
  }
  localStorage.removeItem(UNSAVED_KEY);
}

/** After any change to the music: save, redraw, and play the new version. */
function changed() {
  saveSoon();
  render();
  if (engine.playing) engine.setGroove(playingGroove()); // from the next loop
}

// ------------------------------------------------------------------ rendering

let toastTimer = 0;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2600);
}

function render() {
  renderSettings();
  renderSheet();
  renderParts();
  renderPartHead();
  renderBars();
  renderGrid();
}

function renderSettings() {
  $('songName').value = record.name;
  document.title = `${record.name} · Groove Studio`;
  $('songTempo').value = String(song.tempo);
  $('songTempoUnit').textContent = isCompoundMeter(song.numBeats, song.noteValue) ? ' (♩.)' : '';
  const sig = `${song.numBeats}/${song.noteValue}`;
  const sigs = TIME_SIGNATURES.includes(sig) ? TIME_SIGNATURES : [sig, ...TIME_SIGNATURES];
  $('songTimeSig').innerHTML = sigs
    .map((s) => `<option value="${s}"${s === sig ? ' selected' : ''}>${s} time</option>`)
    .join('');
  const divisions = divisionsFor(song.numBeats, song.noteValue);
  if (!divisions.includes(song.division)) divisions.push(song.division);
  $('songDivision').innerHTML = divisions
    .map(
      (d) =>
        `<button type="button" class="chip" data-div="${d}" aria-pressed="${d === song.division}">${divisionLabel(d)}</button>`
    )
    .join('');
  $('songClickBtn').setAttribute('aria-pressed', String(song.metronome));
  $('songTempoMarkBtn').setAttribute('aria-pressed', String(song.showTempo));
  $('songFullKitBtn').setAttribute('aria-pressed', String(fullKit));
  $('loopPartBtn').setAttribute('aria-pressed', String(loopPart));
  $('songInfo').textContent = songInfoLine(song);
}

// 4 measures to a line where the sheet is wide (a laptop), 2 on a phone.
function sheetLayout() {
  const width = $('songSheet').clientWidth || 360;
  if (width >= 700)
    return { perLine: 4, width: Math.round(Math.min(1000, Math.max(520, width * 0.7))) };
  return { perLine: 2, width: Math.round(Math.max(300, width * 0.9)) };
}

function renderSheet() {
  const layout = sheetLayout();
  const sheet = $('songSheet');
  sheet.innerHTML = songSvg(engine.gu, song, layout);
  // Wrap each line of music so it can be selected and highlighted.
  [...sheet.querySelectorAll(':scope > svg')].forEach((svg, i) => {
    const line = document.createElement('div');
    line.className = 'sheet-line';
    line.dataset.line = String(i);
    svg.replaceWith(line);
    line.appendChild(svg);
  });
  lineOf = sheetLines(song, layout);
  markSelectedLines();
}

function markSelectedLines() {
  const first = measureIndexOf(song, part, 0);
  const from = measureIndexOf(song, part, block);
  const to = from + parseGroove(song.parts[part].blocks[block].query).numberOfMeasures;
  const partLines = new Set();
  for (let m = first; m < first + partMeasures(song.parts[part]); m++) partLines.add(lineOf[m]);
  const barLines = new Set();
  for (let m = from; m < to; m++) barLines.add(lineOf[m]);
  for (const el of $('songSheet').querySelectorAll('.sheet-line')) {
    const line = Number(el.dataset.line);
    el.classList.toggle('selected', barLines.has(line));
    el.classList.toggle('in-part', partLines.has(line));
  }
}

const partTitle = (p, i) => escapeHtml(p.label || `Part ${i + 1}`);

function renderParts() {
  $('partsStrip').innerHTML = song.parts
    .map((p, i) => {
      const bars = partMeasures(p);
      const times = p.repeat > 1 ? ` · ×${p.repeat}` : '';
      return (
        `<button type="button" role="tab" class="part-tab" data-part="${i}" aria-selected="${i === part}">` +
        `${partTitle(p, i)}<small>${bars} bar${bars === 1 ? '' : 's'}${times}</small></button>`
      );
    })
    .join('');
}

function renderPartHead() {
  const current = song.parts[part];
  if (document.activeElement !== $('partName')) $('partName').value = current.label;
  $('repeatChips').innerHTML = REPEAT_OPTIONS.map(
    (n) =>
      `<button type="button" class="chip" data-repeat="${n}" aria-pressed="${n === current.repeat}">×${n}</button>`
  ).join('');
  $('movePartUp').disabled = part === 0;
  $('movePartDown').disabled = part === song.parts.length - 1;
  $('deletePartBtn').disabled = song.parts.length === 1;
}

function renderBars() {
  const { blocks } = song.parts[part];
  $('barsStrip').innerHTML = blocks
    .map((b, i) => {
      const first = measureIndexOf(song, part, i) + 1;
      const count = parseGroove(b.query).numberOfMeasures;
      const label = count > 1 ? `Bars ${first}–${first + count - 1}` : `Bar ${first}`;
      return `<button type="button" role="tab" class="bars-tab" data-block="${i}" aria-selected="${i === block}">${label}</button>`;
    })
    .join('');
  $('deleteBarsBtn').disabled = blocks.length === 1;
}

function currentGroove() {
  const gd = blockGroove(song, song.parts[part].blocks[block]);
  setFullKit(gd, fullKit);
  return gd;
}

function renderGrid() {
  const first = measureIndexOf(song, part, block);
  $('songGrid').innerHTML = gridHtml(currentGroove(), {
    measureLabel: (m) => `Bar ${first + m + 1}`,
    lanes: SONG_LANES,
  });
}

function select(p, b = 0) {
  part = Math.max(0, Math.min(p, song.parts.length - 1));
  block = Math.max(0, Math.min(b, song.parts[part].blocks.length - 1));
  renderParts();
  renderPartHead();
  renderBars();
  renderGrid();
  markSelectedLines();
}

// --------------------------------------------------------------- playback

function playingGroove() {
  return playing && playing.part !== null ? partGroove(song, playing.part) : playedGroove(song);
}

function startPlaying() {
  playing = { part: loopPart ? part : null };
  engine.setGroove(playingGroove());
  engine.play();
}

// Light the line being played, and its part, from the MIDI clock.
let lastLine = -1;
let lastPart = -1;
function tick() {
  const pos = playing ? engine.position() : null;
  let line = -1;
  let current = -1;
  if (pos !== null) {
    if (playing.part === null) {
      const at = playheadAt(song, pos);
      line = lineOf[at.measure];
      current = at.part;
    } else {
      const count = partMeasures(song.parts[playing.part]);
      const m =
        measureIndexOf(song, playing.part, 0) + Math.min(count - 1, Math.floor(pos * count));
      line = lineOf[m];
      current = playing.part;
    }
  }
  if (line !== lastLine) {
    for (const el of $('songSheet').querySelectorAll('.sheet-line')) {
      el.classList.toggle('playing', Number(el.dataset.line) === line);
    }
    lastLine = line;
  }
  if (current !== lastPart) {
    for (const el of $('partsStrip').querySelectorAll('.part-tab')) {
      el.classList.toggle('playing', Number(el.dataset.part) === current);
    }
    lastPart = current;
  }
  requestAnimationFrame(tick);
}

// ------------------------------------------------------------------ events

const PART_REFUSALS = {
  'max-blocks': 'That’s the longest a song can be',
  'last-part': 'A song needs at least one part',
  'last-block': 'A part needs at least 2 bars; delete the part instead',
  'time-signature': 'That groove is in a different time signature',
  triplets: 'That groove uses triplets; the song doesn’t',
  'would-drop-notes':
    'That groove has notes between the song’s beats. Switch the song to a finer grid first.',
  unsupported: 'That groove can’t be converted to the song’s note value',
};

function refused(result) {
  if (!result.ok) toast(PART_REFUSALS[result.reason] || 'That can’t be done');
  return !result.ok;
}

function wireSettings() {
  $('songName').addEventListener('input', (e) => {
    record = { ...record, name: e.target.value.trim() || 'Untitled song' };
    document.title = `${record.name} · Groove Studio`;
    saveSoon();
  });

  const tempoTo = (bpm) => {
    if (!Number.isFinite(bpm)) {
      $('songTempo').value = String(song.tempo);
      return;
    }
    setSongTempo(song, bpm);
    $('songTempo').value = String(song.tempo);
    $('songInfo').textContent = songInfoLine(song);
    saveSoon();
    if (engine.playing) engine.setGroove(playingGroove());
  };
  $('songTempoDown').addEventListener('click', () => tempoTo(song.tempo - 1));
  $('songTempoUp').addEventListener('click', () => tempoTo(song.tempo + 1));
  $('songTempo').addEventListener('change', (e) =>
    tempoTo(e.target.value === '' ? NaN : Number(e.target.value))
  );
  $('songTempo').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') e.target.blur();
  });

  $('songTimeSig').addEventListener('change', (e) => {
    const [top, bottom] = e.target.value.split('/').map(Number);
    let result = setSongTimeSignature(song, top, bottom);
    if (
      !result.ok &&
      result.reason === 'would-drop-notes' &&
      confirm('The shorter measures will cut off notes at the end of measures. Continue?')
    ) {
      result = setSongTimeSignature(song, top, bottom, { force: true });
    }
    if (!result.ok && result.reason === 'unsupported') {
      toast(`Can't use ${top}/${bottom} with this note value`);
    }
    changed();
  });

  $('songDivision').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    const division = Number(chip.dataset.div);
    const result = setSongDivision(song, division);
    if (!result.ok) {
      toast(
        result.reason === 'would-drop-notes'
          ? `The song has notes between the ${divisionLabel(division)} notes. Remove them first.`
          : "Can't convert between triplets and straight notes"
      );
      return;
    }
    changed();
  });

  $('songClickBtn').addEventListener('click', () => {
    song.metronome = !song.metronome;
    changed();
  });

  $('songTempoMarkBtn').addEventListener('click', () => {
    song.showTempo = !song.showTempo;
    changed();
  });

  $('songFullKitBtn').addEventListener('click', () => {
    const anyToms = song.parts.some((p) => p.blocks.some((b) => hasTomNotes(parseGroove(b.query))));
    if (fullKit && anyToms) {
      toast('Remove the tom and crash notes first to hide them');
      return;
    }
    fullKit = !fullKit;
    localStorage.setItem(FULL_KIT_KEY, fullKit ? '1' : '0');
    renderSettings();
    renderGrid();
  });
}

function wireParts() {
  $('partsStrip').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-part]');
    if (tab) select(Number(tab.dataset.part));
  });
  $('partName').addEventListener('input', (e) => {
    setPartLabel(song, part, e.target.value);
    changed();
  });
  $('repeatChips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-repeat]');
    if (!chip) return;
    setPartRepeat(song, part, Number(chip.dataset.repeat));
    changed();
  });
  const partOp = (result) => {
    if (refused(result)) return;
    part = result.part;
    block = 0;
    changed();
  };
  $('movePartUp').addEventListener('click', () => partOp(movePart(song, part, -1)));
  $('movePartDown').addEventListener('click', () => partOp(movePart(song, part, 1)));
  $('copyPartBtn').addEventListener('click', () => partOp(copyPart(song, part)));
  $('newPartBtn').addEventListener('click', () => partOp(addPart(song, part)));
  $('deletePartBtn').addEventListener('click', () => {
    const name = song.parts[part].label || `Part ${part + 1}`;
    if (!confirm(`Delete “${name}” and its notes?`)) return;
    partOp(deletePart(song, part));
  });

  $('barsStrip').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-block]');
    if (tab) select(part, Number(tab.dataset.block));
  });
  const barsOp = (result) => {
    if (refused(result)) return;
    block = result.block;
    changed();
  };
  $('addBarsBtn').addEventListener('click', () => barsOp(addBars(song, part, block)));
  $('copyBarsBtn').addEventListener('click', () => barsOp(copyBars(song, part, block)));
  $('deleteBarsBtn').addEventListener('click', () => {
    if (!confirm('Delete these bars and their notes?')) return;
    barsOp(deleteBars(song, part, block));
  });

  $('fromGroovesBtn').addEventListener('click', openPicker);
  $('pickerList').addEventListener('click', async (e) => {
    const button = e.target.closest('[data-id]');
    if (!button) return;
    $('groovePicker').close();
    const source = await store.get(button.dataset.id);
    const result = insertGroove(song, part, parseGroove(source.query), source.name);
    partOp(result);
    if (result.ok) toast(`Added “${source.name}”`);
  });
}

async function openPicker() {
  const grooves = (await store.list())
    .filter((r) => !isSong(r))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  $('pickerList').innerHTML = grooves.length
    ? grooves
        .map(
          (r) =>
            `<button type="button" data-id="${escapeHtml(r.id)}">${escapeHtml(r.name)}<small>${escapeHtml(summarize(r))}</small></button>`
        )
        .join('')
    : '<p class="muted">No grooves yet. Make some in the editor first.</p>';
  $('groovePicker').showModal();
}

function wire() {
  wireSettings();
  wireParts();

  $('songGrid').addEventListener('click', (e) => {
    const cell = e.target.closest('.cell');
    if (!cell) return;
    const gd = currentGroove();
    toggleCell(
      gd,
      SONG_LANES.find((l) => l.id === cell.dataset.lane),
      Number(cell.dataset.index)
    );
    setBlockGroove(song, part, block, gd);
    changed();
  });

  // Click a line of music to edit the bars at its start.
  $('songSheet').addEventListener('click', (e) => {
    const line = e.target.closest('.sheet-line');
    if (!line) return;
    const measure = lineOf.indexOf(Number(line.dataset.line));
    if (measure < 0) return;
    for (let p = 0; p < song.parts.length; p++) {
      for (let b = 0; b < song.parts[p].blocks.length; b++) {
        const from = measureIndexOf(song, p, b);
        const count = parseGroove(song.parts[p].blocks[b].query).numberOfMeasures;
        if (measure >= from && measure < from + count) {
          select(p, b);
          return;
        }
      }
    }
  });

  $('songPlayBtn').addEventListener('click', () =>
    engine.playing ? engine.stop() : startPlaying()
  );
  $('loopPartBtn').addEventListener('click', () => {
    loopPart = !loopPart;
    renderSettings();
    if (engine.playing) {
      engine.stop();
      startPlaying();
    }
  });
  engine.on('ready', () => {
    $('songPlayBtn').disabled = false;
  });
  engine.on('play', () => {
    $('songPlayBtn').classList.add('is-playing');
    $('songPlayBtn').setAttribute('aria-label', 'Stop');
  });
  engine.on('stop', () => {
    playing = null;
    $('songPlayBtn').classList.remove('is-playing');
    $('songPlayBtn').setAttribute('aria-label', 'Play song');
  });
  // The whole song plays once; a looped part keeps going.
  engine.on('loop', () => {
    if (playing && playing.part === null) engine.stop();
  });

  const pdf = createPdfExporter({ engine, toast, askToShare });
  $('songPdfBtn').addEventListener('click', async () => {
    $('songPdfBtn').disabled = true;
    toast('Making PDF…');
    try {
      const svg = songSvg(engine.gu, song, {
        width: PRINT_NOTATION_WIDTH,
        perLine: PRINT_MEASURES_PER_LINE,
        continuous: true, // four measures on every printed line
      });
      await pdf.exportSvg(svg, { name: record.name, info: songInfoLine(song) });
    } finally {
      $('songPdfBtn').disabled = false;
    }
  });

  let lastWidth = $('songSheet').clientWidth;
  window.addEventListener('resize', () => {
    const width = $('songSheet').clientWidth;
    if (Math.abs(width - lastWidth) > 24) {
      lastWidth = width;
      renderSheet();
    }
  });
}

// ---------------------------------------------------------------------- start

async function start() {
  store = await openStore();
  await recoverUnsaved();
  const id = new URLSearchParams(location.hash.slice(1)).get('s');
  const saved = id ? await store.get(id) : null;
  if (!saved || !isSong(saved)) {
    $('songMissing').hidden = false;
    return;
  }
  record = saved;
  song = normalizeSong(saved.song) ?? newSong();
  $('songMain').hidden = false;
  wire();
  render();
  requestAnimationFrame(tick);
}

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
window.grooveSong = {
  engine,
  started,
  flushSave: () => flushSave(),
  get song() {
    return song;
  },
  get record() {
    return record;
  },
  get selection() {
    return { part, block };
  },
};
