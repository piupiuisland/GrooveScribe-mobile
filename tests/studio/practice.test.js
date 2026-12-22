import {
  normalizePractice,
  storedPractice,
  tempoStages,
  planSummary,
  progressAt,
  practiceGroove,
  beatAt,
  progressionChartSvg,
} from '../../js/studio/practice.js';
import {
  LANES,
  parseGroove,
  addMeasure,
  toggleCell,
  setTempo,
} from '../../js/studio/grooveModel.js';

const groove = () =>
  parseGroove('?TimeSig=4/4&Div=8&Tempo=80&Measures=1&H=|xxxxxxxx|&S=|----O---|&K=|o-------|');
const speedUp = (extra = {}) =>
  normalizePractice(
    { speedUp: true, startBpm: 60, targetBpm: 100, step: 5, loopsPerStage: 4, ...extra },
    groove()
  );

describe('normalizePractice', () => {
  it('defaults from the groove', () => {
    expect(normalizePractice(undefined, groove())).toEqual({
      bpm: 80,
      speedUp: false,
      startBpm: 60,
      targetBpm: 80,
      step: 5,
      loopsPerStage: 4,
      countIn: 1,
      metronome: true,
      fromMeasure: 1,
      toMeasure: 1,
    });
  });

  it('clamps and repairs bad values', () => {
    const s = normalizePractice(
      {
        bpm: 999,
        startBpm: 200,
        targetBpm: 100,
        step: 3,
        loopsPerStage: 'x',
        countIn: 7,
        fromMeasure: 5,
        toMeasure: -2,
      },
      groove()
    );
    expect(s.bpm).toBe(240);
    expect(s.startBpm).toBe(100); // never above the target
    expect(s.step).toBe(5);
    expect(s.loopsPerStage).toBe(4);
    expect(s.countIn).toBe(1);
    expect([s.fromMeasure, s.toMeasure]).toEqual([1, 1]);
  });
});

describe('storedPractice', () => {
  it('keeps only what the user chose', () => {
    expect(storedPractice(undefined, { countIn: 2 }, groove())).toEqual({ countIn: 2 });
    expect(storedPractice({ countIn: 2 }, { metronome: false }, groove())).toEqual({
      countIn: 2,
      metronome: false,
    });
  });

  it('lets untouched tempos follow the groove', () => {
    const gd = groove();
    const kept = storedPractice(undefined, { countIn: 0 }, gd);
    setTempo(gd, 100); // tempo changed in the editor afterwards
    const s = normalizePractice(kept, gd);
    expect([s.bpm, s.startBpm, s.targetBpm]).toEqual([100, 80, 100]);
    // A practice tempo the user set stays.
    expect(normalizePractice(storedPractice(kept, { bpm: 70 }, gd), gd).bpm).toBe(70);
  });

  it('does not store a tempo equal to what the groove gives anyway', () => {
    expect(storedPractice({}, { bpm: 80, targetBpm: 80, startBpm: 60 }, groove())).toEqual({});
    expect(storedPractice({}, { targetBpm: 120, startBpm: 60 }, groove())).toEqual({
      targetBpm: 120,
    });
    expect(storedPractice({}, { targetBpm: 70, startBpm: 50 }, groove())).toEqual({
      targetBpm: 70,
    });
  });

  it('tidies settings an older version stored in full', () => {
    const old = normalizePractice({ countIn: 2 }, groove()); // what was saved before
    const gd = groove();
    const kept = storedPractice(old, {}, gd);
    expect(kept).toEqual({
      speedUp: false,
      step: 5,
      loopsPerStage: 4,
      countIn: 2,
      metronome: true,
    });
    setTempo(gd, 100);
    addMeasure(gd);
    expect(normalizePractice(kept, gd)).toMatchObject({ bpm: 100, targetBpm: 100, toMeasure: 2 });
  });

  it('starts a speed-up below a target that is under the groove tempo', () => {
    const gd = groove();
    const kept = storedPractice(undefined, { speedUp: true, targetBpm: 100 }, gd);
    setTempo(gd, 150); // the groove got faster than the practice target
    const s = normalizePractice(kept, gd);
    expect([s.startBpm, s.targetBpm]).toEqual([80, 100]);
    expect(tempoStages(s).length).toBeGreaterThan(1);
  });

  it('stores a range to the last measure as "to the end"', () => {
    const gd = groove();
    addMeasure(gd);
    const kept = storedPractice(undefined, { fromMeasure: 2 }, gd);
    expect(kept).toEqual({ fromMeasure: 2 });
    expect(storedPractice(kept, { toMeasure: 2 }, gd)).toEqual({ fromMeasure: 2 });
    expect(storedPractice({}, { fromMeasure: 1, toMeasure: 1 }, gd)).toEqual({ toMeasure: 1 });
    addMeasure(gd); // a measure added in the editor joins the practice range
    expect(normalizePractice(kept, gd)).toMatchObject({ fromMeasure: 2, toMeasure: 3 });
  });
});

describe('tempo progression', () => {
  it('climbs from start to target, ending exactly on the target', () => {
    expect(tempoStages(speedUp())).toEqual([60, 65, 70, 75, 80, 85, 90, 95, 100]);
    expect(tempoStages(speedUp({ step: 10, targetBpm: 95 }))).toEqual([60, 70, 80, 90, 95]);
    expect(tempoStages(speedUp({ startBpm: 100 }))).toEqual([100]);
  });

  it('summarizes stages and repetitions', () => {
    expect(planSummary(speedUp())).toEqual({ stages: 9, totalLoops: 36 });
    expect(planSummary(normalizePractice({}, groove()))).toEqual({ stages: 1, totalLoops: null });
  });

  it('tracks the stage and tempo loop by loop', () => {
    const s = speedUp();
    expect(progressAt(s, 0)).toEqual({
      stage: 0,
      stages: 9,
      loopInStage: 0,
      bpm: 60,
      finished: false,
    });
    expect(progressAt(s, 3)).toMatchObject({ stage: 0, loopInStage: 3, bpm: 60 });
    expect(progressAt(s, 4)).toMatchObject({ stage: 1, loopInStage: 0, bpm: 65 });
    expect(progressAt(s, 35)).toMatchObject({ stage: 8, bpm: 100, finished: false });
    expect(progressAt(s, 36)).toMatchObject({ stage: 8, bpm: 100, finished: true });
    expect(progressAt(s, 99)).toMatchObject({ bpm: 100, finished: true });
  });

  it('keeps a fixed tempo without speed-up', () => {
    const s = normalizePractice({ bpm: 72 }, groove());
    expect(progressAt(s, 10)).toMatchObject({ bpm: 72, finished: false });
  });
});

describe('practiceGroove', () => {
  it('plays the chosen measures at the given tempo without touching the original', () => {
    const gd = groove();
    addMeasure(gd);
    toggleCell(
      gd,
      LANES.find((l) => l.id === 'kick'),
      gd.notesPerMeasure + 2
    );
    const before = JSON.stringify(gd);
    const s = normalizePractice({ fromMeasure: 2, toMeasure: 2, metronome: false }, gd);
    const p = practiceGroove(gd, s, 120);
    expect(JSON.stringify(gd)).toBe(before);
    expect(p.tempo).toBe(120);
    expect(p.numberOfMeasures).toBe(1);
    expect(p.metronomeFrequency).toBe(0);
    expect(p.kick_array).toEqual(gd.kick_array.slice(gd.notesPerMeasure));
    expect(p.toms_array.every((a) => a.length === gd.notesPerMeasure)).toBe(true);
  });
});

describe('beatAt', () => {
  it('maps the playback position to measure and beat', () => {
    expect(beatAt(0, 2, 4)).toEqual({ measure: 0, beat: 0 });
    expect(beatAt(0.3, 2, 4)).toEqual({ measure: 0, beat: 2 });
    expect(beatAt(0.5, 2, 4)).toEqual({ measure: 1, beat: 0 });
    expect(beatAt(1, 2, 4)).toEqual({ measure: 1, beat: 3 });
    expect(beatAt(-1, 1, 3)).toEqual({ measure: 0, beat: 0 });
  });
});

describe('progressionChartSvg', () => {
  it('draws a dot per stage and marks the current one', () => {
    const svg = progressionChartSvg(speedUp(), 2);
    expect(svg.match(/<circle/g)).toHaveLength(9);
    expect(svg.match(/dot current/g)).toHaveLength(1);
    expect(svg).toContain('from 60 to 100 BPM');
  });

  it('labels only the ends when there are many stages', () => {
    const svg = progressionChartSvg(speedUp({ startBpm: 30, targetBpm: 240, step: 2 }));
    expect(svg.match(/text-anchor="middle"/g)).toHaveLength(2);
  });
});
