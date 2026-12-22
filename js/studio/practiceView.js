// Practice tab: plays the open groove with practice settings (tempo or
// automatic speed-up, count-in, click, measure range) and shows the current
// beat as big pads, the current note on the staff, and progress. The groove's
// name opens a list of My Grooves to practice another one; the pick becomes
// the open groove, in the editor too.
//
// Timing for the display comes from the MIDI player's clock (engine.position);
// tempo changes are applied at loop boundaries via the engine's 'loop' event.

import {
  STEP_OPTIONS,
  LOOP_OPTIONS,
  COUNT_IN_OPTIONS,
  normalizePractice,
  storedPractice,
  tempoStages,
  planSummary,
  progressAt,
  practiceGroove,
  beatAt,
  progressionChartSvg,
} from './practice.js';
import { setTempo, grooveBpm, mainBeats, TEMPO_MIN, TEMPO_MAX } from './grooveModel.js';

const $ = (id) => document.getElementById(id);

function escapeHtml(text) {
  return String(text).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}

function countInLabel(bars) {
  if (bars === 0) return 'Off';
  return bars === 1 ? '1 bar' : `${bars} bars`;
}

/** Light pad `beat` (-1: none); count-in beats look different. */
function lightPad(beat, countIn) {
  const pads = $('beatPads').children;
  for (let i = 0; i < pads.length; i++) {
    pads[i].classList.toggle('on', i === beat);
    pads[i].classList.toggle('count-in', countIn && i === beat);
  }
}

/**
 * @param {Object} deps
 * @param {import('./engine.js').StudioEngine} deps.engine
 * @param {() => Object} deps.record   The open library record.
 * @param {() => Object} deps.groove   The open GrooveData.
 * @param {(settings: Object) => void} deps.save  Store practice settings on the record.
 * @param {() => Promise<Object[]>} deps.grooves  The grooves to pick from (no songs).
 * @param {(record: Object) => void} deps.open   Make a groove the open one.
 * @param {(record: Object) => string} deps.describe  "80 BPM · 1 measure · 4/4"
 * @param {(message: string) => void} deps.toast
 */
export function createPracticeView(deps) {
  const { engine } = deps;
  let stored = {}; // only the values the user chose (record.practice)
  let settings = null; // complete settings: stored, the rest from the groove
  let running = false;
  let loop = 0;
  let playing = null; // the GrooveData being played
  let visible = false;
  let lastPad = '';
  let wasCountIn = false;

  // ------------------------------------------------------------- settings

  function load() {
    // Drops values older versions stored that only repeat the groove's own.
    stored = storedPractice(deps.record().practice, {}, deps.groove());
    settings = normalizePractice(stored, deps.groove());
  }

  function update(changes) {
    stored = storedPractice(stored, changes, deps.groove());
    settings = normalizePractice(stored, deps.groove());
    deps.save(stored);
    renderSettings();
    renderPreview();
  }

  const chips = (id, options, value, label) => {
    $(id).innerHTML = options
      .map(
        (o) =>
          `<button type="button" class="chip" data-value="${o}" aria-pressed="${o === value}">${label(o)}</button>`
      )
      .join('');
  };

  function renderSettings() {
    const s = settings;
    $('speedUpBtn').setAttribute('aria-pressed', String(s.speedUp));
    $('fixedTempo').hidden = s.speedUp;
    $('progression').hidden = !s.speedUp;
    $('practiceTempoValue').textContent = String(s.bpm);
    $('practiceTempoSlider').value = String(s.bpm);
    $('startBpm').value = String(s.startBpm);
    $('startBpmValue').value = String(s.startBpm);
    $('targetBpm').value = String(s.targetBpm);
    $('targetBpmValue').value = String(s.targetBpm);
    chips('stepChips', STEP_OPTIONS, s.step, (o) => `${o} BPM`);
    chips('loopChips', LOOP_OPTIONS, s.loopsPerStage, String);
    chips('countInChips', COUNT_IN_OPTIONS, s.countIn, countInLabel);
    $('practiceClickBtn').setAttribute('aria-pressed', String(s.metronome));
    $('practiceClickBtn').textContent = s.metronome ? 'On' : 'Off';

    const { stages, totalLoops } = planSummary(s);
    $('stageCount').textContent = String(stages);
    $('loopCount').textContent = String(totalLoops ?? '∞');
    $('progressionChart').innerHTML = progressionChartSvg(
      s,
      running ? progressAt(s, loop).stage : -1
    );

    const measures = deps.groove().numberOfMeasures;
    $('measureRange').hidden = measures < 2;
    const options = (selected) =>
      Array.from(
        { length: measures },
        (_, i) =>
          `<option value="${i + 1}"${i + 1 === selected ? ' selected' : ''}>${i + 1}</option>`
      ).join('');
    $('fromMeasure').innerHTML = options(s.fromMeasure);
    $('toMeasure').innerHTML = options(s.toMeasure);

    // While running only the fixed tempo can change; everything else applies
    // to the next run.
    for (const el of $('practiceSettings').querySelectorAll('button, input, select')) {
      const live = el.closest('#fixedTempo');
      el.disabled = running && !live;
    }
    $('practicePick').disabled = running;
  }

  // -------------------------------------------------------------- display

  function firstBpm() {
    return progressAt(settings, 0).bpm;
  }

  function renderPreview() {
    const gd = running ? playing : practiceGroove(deps.groove(), settings, firstBpm());
    $('practiceTitle').textContent = deps.record().name;
    $('practiceBpm').textContent = String(grooveBpm(gd));
    const sheet = $('practiceSheet');
    const width = Math.round(Math.max(260, Math.min(900, (sheet.clientWidth || 360) * 0.72)));
    sheet.innerHTML = engine.renderSvg(gd, width);
    $('beatPads').style.setProperty('--beats', String(Math.min(mainBeats(gd), 6)));
    $('beatPads').innerHTML = Array.from(
      { length: mainBeats(gd) },
      (_, i) => `<span class="pad${i === 0 ? ' downbeat' : ''}">${i + 1}</span>`
    ).join('');
    lastPad = '';
    renderStatus();
  }

  function renderStatus() {
    let text;
    if (!running) {
      const { stages, totalLoops } = planSummary(settings);
      text = settings.speedUp
        ? `${settings.startBpm} → ${settings.targetBpm} BPM · ${stages} stages · ${totalLoops} loops`
        : 'Ready';
    } else if (engine.inCountIn) {
      text = 'Count-in…';
    } else if (settings.speedUp) {
      const p = progressAt(settings, loop);
      text = p.finished
        ? 'Target tempo reached. Keep going!'
        : `Stage ${p.stage + 1} of ${p.stages} · loop ${p.loopInStage + 1} of ${settings.loopsPerStage}`;
    } else {
      text = `Loop ${loop + 1}`;
    }
    $('practiceStatus').textContent = text;
  }

  // Light the pad for the current beat, from the MIDI clock.
  function tick() {
    if (!visible) return;
    // The count-in ends between loops without a 'loop' event of its own.
    if (engine.inCountIn !== wasCountIn) {
      wasCountIn = engine.inCountIn;
      if (running) renderStatus();
    }
    const pos = running && playing ? engine.position() : null;
    let key = '';
    let beat = -1;
    if (pos !== null) {
      const measures = engine.inCountIn ? 1 : playing.numberOfMeasures;
      const at = beatAt(pos, measures, mainBeats(playing));
      beat = at.beat;
      key = `${engine.inCountIn ? 'c' : 'p'}${at.measure}:${beat}`;
    }
    if (key !== lastPad) lightPad(beat, engine.inCountIn);
    lastPad = key;
    requestAnimationFrame(tick);
  }

  // ------------------------------------------------------------ playback

  function start() {
    loop = 0;
    playing = practiceGroove(deps.groove(), settings, firstBpm());
    engine.countInMeasures = settings.countIn;
    engine.setGroove(playing);
    running = true;
    renderSettings();
    renderPreview();
    engine.play();
  }

  function stop() {
    engine.stop();
  }

  engine.on('loop', () => {
    if (!running || engine.inCountIn) return; // count-in measures don't count
    loop++;
    const bpm = progressAt(settings, loop).bpm;
    if (bpm !== grooveBpm(playing)) {
      playing = { ...playing };
      setTempo(playing, bpm);
      engine.setGroove(playing); // takes effect for the loop starting now
      $('practiceBpm').textContent = String(bpm);
      $('progressionChart').innerHTML = progressionChartSvg(
        settings,
        progressAt(settings, loop).stage
      );
    }
    renderStatus();
  });

  engine.on('play', () => {
    if (!running) return;
    $('practicePlayBtn').classList.add('is-playing');
    $('practicePlayBtn').setAttribute('aria-label', 'Stop practice');
    renderStatus();
  });

  engine.on('stop', () => {
    if (!running) return;
    running = false;
    engine.countInMeasures = 0;
    $('practicePlayBtn').classList.remove('is-playing');
    $('practicePlayBtn').setAttribute('aria-label', 'Start practice');
    renderSettings();
    renderPreview();
  });

  const enablePlay = () => {
    $('practicePlayBtn').disabled = false;
  };
  if (engine.ready) enablePlay();
  else engine.on('ready', enablePlay);

  // ------------------------------------------------------------- wiring

  $('practicePlayBtn').addEventListener('click', () => (running ? stop() : start()));
  $('speedUpBtn').addEventListener('click', () => update({ speedUp: !settings.speedUp }));

  const fixedTempo = (bpm) => {
    const value = setTempo({ tempo: settings.bpm }, bpm);
    update({ bpm: value });
    if (running && !settings.speedUp) {
      playing = { ...playing };
      setTempo(playing, value);
      engine.setGroove(playing);
      $('practiceBpm').textContent = String(value);
    }
  };
  $('practiceTempoDown').addEventListener('click', () => fixedTempo(settings.bpm - 1));
  $('practiceTempoUp').addEventListener('click', () => fixedTempo(settings.bpm + 1));
  $('practiceTempoSlider').addEventListener('change', (e) => fixedTempo(Number(e.target.value)));
  $('practiceTempoSlider').addEventListener('input', (e) => {
    $('practiceTempoValue').textContent = e.target.value;
  });

  // Start/target BPM: type a number, nudge with −/+, or drag the slider.
  // Start can't pass the target: moving one past the other moves both.
  function setBpm(key, value) {
    if (!Number.isFinite(value)) {
      renderSettings(); // not a number: show the current value again
      return;
    }
    const bpm = Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, Math.round(value)));
    // Store the other one only when it has to move, so it can keep following the groove.
    const changes = { [key]: bpm };
    if (key === 'startBpm' && bpm > settings.targetBpm) changes.targetBpm = bpm;
    if (key === 'targetBpm' && bpm < settings.startBpm) changes.startBpm = bpm;
    update(changes);
  }
  for (const key of ['startBpm', 'targetBpm']) {
    const slider = $(key);
    const number = $(`${key}Value`);
    slider.addEventListener('input', () => {
      number.value = slider.value;
    });
    slider.addEventListener('change', () => setBpm(key, Number(slider.value)));
    number.addEventListener('change', () => {
      setBpm(key, number.value === '' ? NaN : Number(number.value));
    });
    number.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') number.blur();
    });
    number.addEventListener('focus', () => number.select());
  }
  $('progression').addEventListener('click', (e) => {
    const button = e.target.closest('[data-bpm-step]');
    if (!button) return;
    const key = button.dataset.bpmStep;
    setBpm(key, settings[key] + Number(button.dataset.delta));
  });

  const onChip = (id, key) =>
    $(id).addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (chip) update({ [key]: Number(chip.dataset.value) });
    });
  onChip('stepChips', 'step');
  onChip('loopChips', 'loopsPerStage');
  onChip('countInChips', 'countIn');

  $('practiceClickBtn').addEventListener('click', () => update({ metronome: !settings.metronome }));
  $('fromMeasure').addEventListener('change', (e) => {
    const fromMeasure = Number(e.target.value);
    update(
      fromMeasure > settings.toMeasure ? { fromMeasure, toMeasure: fromMeasure } : { fromMeasure }
    );
  });
  $('toMeasure').addEventListener('change', (e) => {
    const toMeasure = Number(e.target.value);
    update(
      toMeasure < settings.fromMeasure ? { toMeasure, fromMeasure: toMeasure } : { toMeasure }
    );
  });

  // ------------------------------------------------------- groove picker

  let choices = [];
  $('practicePick').addEventListener('click', async () => {
    if (running) return;
    try {
      choices = await deps.grooves();
    } catch (error) {
      console.warn('Could not read My Grooves', error);
      deps.toast('Couldn’t load your grooves');
      return;
    }
    const current = deps.record().id;
    $('practicePickList').innerHTML = choices
      .map(
        (r) =>
          `<button value="${escapeHtml(r.id)}"${r.id === current ? ' aria-current="true"' : ''}>` +
          `<span class="pick-name">${escapeHtml(r.name)}</span>` +
          `<span class="pick-meta">${escapeHtml(deps.describe(r))}</span></button>`
      )
      .join('');
    $('practicePicker').showModal();
  });
  $('practicePicker').addEventListener('close', () => {
    const dialog = $('practicePicker');
    const chosen = choices.find((r) => r.id === dialog.returnValue);
    dialog.returnValue = '';
    if (!chosen || chosen.id === deps.record().id) return;
    deps.open(chosen);
    load();
    renderSettings();
    renderPreview();
  });

  return {
    /** The tab is shown: load the open groove's settings and draw. */
    enter() {
      visible = true;
      load();
      renderSettings();
      renderPreview();
      requestAnimationFrame(tick);
    },
    /** The tab is hidden: stop playing. */
    leave() {
      visible = false;
      if (running) stop();
    },
    get running() {
      return running;
    },
    get loop() {
      return loop;
    },
    stages: () => tempoStages(settings),
  };
}
