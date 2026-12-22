// Practice mode logic (pure; no DOM, no audio).
//
// Practice settings are stored per groove (record.practice). A practice run
// plays a copy of the groove (optionally only some measures) in a loop; with
// automatic speed-up the tempo climbs in stages, e.g. 60 → 100 BPM in +5 BPM
// steps, 4 loops at each tempo: 9 stages, 36 loops.

import { TEMPO_MIN, TEMPO_MAX, sliceMeasures, grooveBpm, setTempo } from './grooveModel.js';

export const STEP_OPTIONS = [2, 5, 10];
export const LOOP_OPTIONS = [2, 4, 8];
export const COUNT_IN_OPTIONS = [0, 1, 2];

const clampTempo = (n) => Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, Math.round(n)));
const pick = (value, options, fallback) => (options.includes(value) ? value : fallback);

/**
 * @typedef {Object} PracticeSettings
 * @property {number} bpm            Tempo when not speeding up.
 * @property {boolean} speedUp       Automatic tempo progression on/off.
 * @property {number} startBpm
 * @property {number} targetBpm
 * @property {number} step           BPM added per stage (2, 5, 10).
 * @property {number} loopsPerStage  (2, 4, 8)
 * @property {number} countIn        Count-in measures (0, 1, 2).
 * @property {boolean} metronome     Click along.
 * @property {number} fromMeasure    1-based, inclusive.
 * @property {number} toMeasure      1-based, inclusive.
 */

// Speed-up starts 20 BPM below the groove's tempo, or below the target if that is lower.
const defaultStart = (gd, targetBpm) => clampTempo(Math.min(grooveBpm(gd), targetBpm) - 20);

/**
 * Complete, valid settings for a groove from whatever is stored (possibly
 * nothing, or data from an older version / a backup file).
 * @returns {PracticeSettings}
 */
export function normalizePractice(stored, gd) {
  const s = stored && typeof stored === 'object' ? stored : {};
  const num = (v, fallback) => (Number.isFinite(v) ? v : fallback);
  const measures = gd.numberOfMeasures;
  // All tempos here count the groove's beats (dotted quarters in 6/8).
  const bpm = clampTempo(num(s.bpm, grooveBpm(gd)));
  const targetBpm = clampTempo(num(s.targetBpm, grooveBpm(gd)));
  const startBpm = Math.min(targetBpm, clampTempo(num(s.startBpm, defaultStart(gd, targetBpm))));
  let fromMeasure = Math.round(num(s.fromMeasure, 1));
  let toMeasure = Math.round(num(s.toMeasure, measures));
  fromMeasure = Math.min(measures, Math.max(1, fromMeasure));
  toMeasure = Math.min(measures, Math.max(fromMeasure, toMeasure));
  return {
    bpm,
    speedUp: s.speedUp === true,
    startBpm,
    targetBpm,
    step: pick(s.step, STEP_OPTIONS, 5),
    loopsPerStage: pick(s.loopsPerStage, LOOP_OPTIONS, 4),
    countIn: pick(s.countIn, COUNT_IN_OPTIONS, 1),
    metronome: s.metronome !== false,
    fromMeasure,
    toMeasure,
  };
}

/**
 * What to store on the groove after the user changes some settings: only the
 * values the user chose. Everything else keeps following the groove, so a
 * tempo change or a new measure in the editor shows up in Practice. A value
 * equal to what the groove gives anyway is not stored: a tempo equal to the
 * groove's (or, for the start, its default), a range that ends on the last
 * measure ("to the end") or starts on the first. With no changes this also
 * tidies settings that older versions stored in full (all values).
 * @param {Object|undefined} stored  What the record holds now.
 * @param {Object} changes           The values the user just set.
 * @param {import('../grooveData.js').GrooveData} gd  The groove.
 */
export function storedPractice(stored, changes, gd) {
  const next = { ...(stored && typeof stored === 'object' ? stored : {}), ...changes };
  if (next.toMeasure >= gd.numberOfMeasures) delete next.toMeasure;
  if (next.fromMeasure <= 1) delete next.fromMeasure;
  const bpm = grooveBpm(gd);
  if (next.bpm === bpm) delete next.bpm;
  if (next.targetBpm === bpm) delete next.targetBpm;
  const target = clampTempo(Number.isFinite(next.targetBpm) ? next.targetBpm : bpm);
  if (next.startBpm === defaultStart(gd, target)) delete next.startBpm;
  return next;
}

/** Tempo of each stage: start, start+step, …, ending exactly on the target. */
export function tempoStages(settings) {
  if (!settings.speedUp) return [settings.bpm];
  const stages = [];
  for (let bpm = settings.startBpm; bpm < settings.targetBpm; bpm += settings.step) {
    stages.push(bpm);
  }
  stages.push(settings.targetBpm);
  return stages;
}

/** "9 stages, 36 loops" for the settings card. */
export function planSummary(settings) {
  const stages = tempoStages(settings).length;
  return { stages, totalLoops: settings.speedUp ? stages * settings.loopsPerStage : null };
}

/**
 * Where a run is after `loop` completed loops (0 = the first loop is playing):
 * the stage, the loop within it, its tempo, and whether the target is reached
 * (after the last stage it keeps looping at the target tempo).
 */
export function progressAt(settings, loop) {
  const stages = tempoStages(settings);
  if (!settings.speedUp) {
    return { stage: 0, stages: 1, loopInStage: loop, bpm: stages[0], finished: false };
  }
  const per = settings.loopsPerStage;
  const raw = Math.floor(loop / per);
  const stage = Math.min(raw, stages.length - 1);
  return {
    stage,
    stages: stages.length,
    loopInStage: raw > stage ? per : loop % per,
    bpm: stages[stage],
    finished: raw >= stages.length,
  };
}

/**
 * The groove to play: a copy limited to the chosen measures, at `bpm`, with
 * the metronome click as chosen. The original is not modified.
 */
export function practiceGroove(gd, settings, bpm) {
  const copy = {
    ...sliceMeasures(gd, settings.fromMeasure - 1, settings.toMeasure - settings.fromMeasure + 1),
    metronomeFrequency: settings.metronome ? 4 : 0,
  };
  setTempo(copy, bpm);
  return copy;
}

/**
 * Current measure and beat (0-based) from the playback position (0–1) through
 * one loop of `measures` measures of `beats` beats.
 */
export function beatAt(position, measures, beats) {
  const total = measures * beats;
  const index = Math.min(total - 1, Math.max(0, Math.floor(position * total)));
  return { measure: Math.floor(index / beats), beat: index % beats };
}

/** Stepped tempo chart (SVG markup) as in the practice mockup. */
export function progressionChartSvg(settings, currentStage = -1) {
  const stages = tempoStages(settings);
  const W = 320;
  const H = 120;
  const pad = { l: 34, r: 10, t: 10, b: 22 };
  const lo = Math.min(...stages);
  const hi = Math.max(...stages);
  const span = Math.max(1, hi - lo);
  const x = (i) => pad.l + (i / Math.max(1, stages.length - 1)) * (W - pad.l - pad.r);
  const y = (bpm) => H - pad.b - ((bpm - lo) / span) * (H - pad.t - pad.b);
  let path = `M${x(0)},${y(stages[0])}`;
  for (let i = 1; i < stages.length; i++) path += ` H${x(i)} V${y(stages[i])}`;
  const dots = stages
    .map(
      (bpm, i) =>
        `<circle cx="${x(i)}" cy="${y(bpm)}" r="${i === currentStage ? 5 : 3}" class="${i === currentStage ? 'dot current' : 'dot'}"/>`
    )
    .join('');
  const labels = [lo, hi]
    .filter((v, i, a) => a.indexOf(v) === i)
    .map((bpm) => `<text x="${pad.l - 6}" y="${y(bpm) + 4}" text-anchor="end">${bpm}</text>`)
    .join('');
  // Number every stage when they fit; otherwise just the first and last.
  const last = stages.length - 1;
  const ticks = stages
    .map((_, i) =>
      stages.length <= 12 || i === 0 || i === last
        ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${i + 1}</text>`
        : ''
    )
    .join('');
  return (
    `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Tempo stages from ${lo} to ${hi} BPM">` +
    `<path d="${path}" class="line"/>${dots}${labels}${ticks}</svg>`
  );
}
