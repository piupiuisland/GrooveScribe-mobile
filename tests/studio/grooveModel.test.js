import {
  LANES,
  beamBeats,
  isCompoundMeter,
  mainBeats,
  grooveBpm,
  bpmText,
  playable,
  SONG_LANES,
  laneHasNotes,
  sliceMeasures,
  concatGrooves,
  DEFAULT_GROOVE_QUERY,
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
  divisionsFor,
} from '../../js/studio/grooveModel.js';

const lane = (id) => LANES.find((l) => l.id === id);
const tab = (query, name) => new URLSearchParams(query).get(name);

describe('groove model: URL round trip', () => {
  it('parses the default groove and serializes it back unchanged', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    expect(gd.title).toBe('Basic Rock Beat');
    expect(gd.tempo).toBe(80);
    expect(gd.notesPerMeasure).toBe(8);
    const query = grooveToQuery(gd);
    expect(tab(query, 'H')).toBe('|xxxxxxxx|');
    expect(tab(query, 'S')).toBe('|--o---o-|');
    expect(tab(query, 'K')).toBe('|o---o---|');
  });

  it('keeps links editable in the classic editor (no Mode=view)', () => {
    expect(grooveToQuery(parseGroove(DEFAULT_GROOVE_QUERY))).not.toMatch(/Mode=view/);
  });

  it('preserves articulations it cannot author (accent, ghost, open hi-hat)', () => {
    const q = '?TimeSig=4/4&Div=8&Tempo=90&Measures=1&H=|xXxoxxxx|&S=|--O-g-o-|&K=|o---o---|';
    const gd = parseGroove(q);
    toggleCell(gd, lane('kick'), 7); // an unrelated edit
    const out = grooveToQuery(gd);
    expect(tab(out, 'H')).toBe('|xXxoxxxx|');
    expect(tab(out, 'S')).toBe('|--O-g-o-|');
    expect(tab(out, 'K')).toBe('|o---o--o|');
  });
});

describe('groove model: cells', () => {
  it('toggles a plain note on and off', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    expect(cellState(gd, lane('snare'), 0).kind).toBe('off');
    toggleCell(gd, lane('snare'), 0);
    expect(cellState(gd, lane('snare'), 0).kind).toBe('on');
    toggleCell(gd, lane('snare'), 0);
    expect(cellState(gd, lane('snare'), 0).kind).toBe('off');
  });

  it('shows other articulations as "alt" with a glyph, and a tap removes them', () => {
    const gd = parseGroove('?TimeSig=4/4&Div=8&Measures=1&H=|Xo------|&S=|O-g-----|&K=|--------|');
    expect(cellState(gd, lane('hh'), 0)).toEqual({ kind: 'alt', glyph: '>' });
    expect(cellState(gd, lane('hh'), 1)).toEqual({ kind: 'alt', glyph: '○' });
    expect(cellState(gd, lane('snare'), 0)).toEqual({ kind: 'alt', glyph: '>' });
    expect(cellState(gd, lane('snare'), 2)).toEqual({ kind: 'alt', glyph: '( )' });
    toggleCell(gd, lane('snare'), 0);
    expect(cellState(gd, lane('snare'), 0).kind).toBe('off');
  });

  it('clear empties every lane, including hidden toms', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY + '&T1=|o-------|');
    clearGroove(gd);
    for (const l of LANES) expect(cellState(gd, l, 0).kind).toBe('off');
    expect(hasTomNotes(gd)).toBe(false);
  });
});

describe('groove model: full kit', () => {
  it('writing a tom note turns the toms on', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    expect(gd.showToms).toBe(false);
    toggleCell(gd, lane('floorTom'), 3);
    expect(gd.showToms).toBe(true);
    expect(tab(grooveToQuery(gd), 'T4')).toBe('|---o----|');
  });

  it('cannot hide toms that have notes', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY + '&T1=|o-------|');
    expect(setFullKit(gd, false)).toBe(true);
    clearGroove(gd);
    expect(setFullKit(gd, false)).toBe(false);
  });
});

describe('groove model: lanes', () => {
  const songLane = (id) => SONG_LANES.find((l) => l.id === id);

  it('offers Tom 1, Tom 2 and Floor tom in the groove editor', () => {
    expect(LANES.filter((l) => l.fullKit).map((l) => l.label)).toEqual([
      'Tom 1',
      'Tom 2',
      'Floor tom',
    ]);
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    toggleCell(gd, lane('tom2'), 2);
    expect(tab(grooveToQuery(gd), 'T2')).toBe('|--o-----|');
  });

  it('offers the whole kit in the song editor', () => {
    expect(SONG_LANES.map((l) => l.id)).toEqual([
      'crashL',
      'crashR',
      'ride',
      'hh',
      'snare',
      'kick',
      'tom1',
      'tom2',
      'tom3',
      'floorTom',
    ]);
  });

  it('ride and hi-hat share the hi-hat line: each shows only its own notes', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    toggleCell(gd, songLane('ride'), 1); // replaces the hi-hat on that slot
    expect(tab(grooveToQuery(gd), 'H')).toBe('|xrxxxxxx|');
    expect(cellState(gd, songLane('ride'), 1).kind).toBe('on');
    expect(cellState(gd, songLane('hh'), 1).kind).toBe('off');
    expect(cellState(gd, songLane('ride'), 0).kind).toBe('off');
    toggleCell(gd, songLane('hh'), 1); // and back
    expect(tab(grooveToQuery(gd), 'H')).toBe('|xxxxxxxx|');
    toggleCell(gd, songLane('ride'), 0);
    toggleCell(gd, songLane('ride'), 0); // tapping a ride note removes it
    expect(tab(grooveToQuery(gd), 'H')).toBe('|-xxxxxxx|');
    expect(laneHasNotes(gd, songLane('ride'))).toBe(false);
  });

  it('crash notes sit on their own lanes, with the hi-hat, and keep the kit shown', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    toggleCell(gd, songLane('crashL'), 0);
    toggleCell(gd, songLane('crashR'), 4);
    const query = grooveToQuery(gd);
    expect(tab(query, 'C1')).toBe('|x-------|');
    expect(tab(query, 'C2')).toBe('|----x---|');
    expect(tab(query, 'H')).toBe('|xxxxxxxx|');
    expect(gd.showToms).toBe(true);
    expect(setFullKit(gd, false)).toBe(true);
    expect(tab(grooveToQuery(parseGroove(query)), 'C1')).toBe('|x-------|');
  });

  it('slices and joins the crash lanes with the rest of the groove', () => {
    const gd = parseGroove(
      '?TimeSig=4/4&Div=8&Measures=2&H=|xxxxxxxx|xxxxxxxx|&C1=|x-------|--------|&C2=|--------|x-------|'
    );
    const [a, b] = [sliceMeasures(gd, 0, 1), sliceMeasures(gd, 1, 1)];
    expect(tab(grooveToQuery(b), 'C2')).toBe('|x-------|');
    expect(grooveToQuery(concatGrooves([a, b]))).toBe(grooveToQuery(gd));
    const plain = parseGroove(DEFAULT_GROOVE_QUERY);
    delete plain.crashes_array; // data from before the crash lanes
    expect(tab(grooveToQuery(concatGrooves([plain, a])), 'C1')).toBe('|--------|x-------|');
  });
});

describe('groove model: compound meters count dotted quarters', () => {
  const sixEight = () =>
    parseGroove('?TimeSig=6/8&Div=8&Tempo=90&Measures=1&H=|xxxxxx|&S=|---o--|&K=|o-----|');

  it('6/8, 9/8, 12/8 are compound; 7/8 and 3/4 are not', () => {
    expect(isCompoundMeter(6, 8) && isCompoundMeter(9, 8) && isCompoundMeter(12, 8)).toBe(true);
    expect(isCompoundMeter(7, 8) || isCompoundMeter(3, 4) || isCompoundMeter(3, 8)).toBe(false);
    expect(mainBeats(sixEight())).toBe(2);
  });

  it('shows BPM in dotted quarters but keeps quarter notes in the link', () => {
    const gd = sixEight();
    expect(grooveBpm(gd)).toBe(60); // Tempo=90 quarters = 60 dotted quarters
    expect(bpmText(gd)).toBe('60 BPM (♩.)');
    expect(setTempo(gd, 61)).toBe(61);
    expect(grooveBpm(gd)).toBe(61);
    expect(tab(grooveToQuery(gd), 'Tempo')).toBe('92'); // 91.5 rounded; shows as 61
    expect(grooveBpm(parseGroove(DEFAULT_GROOVE_QUERY))).toBe(80);
  });

  it('keeps the BPM on screen when switching between simple and compound meters', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY); // 80 BPM in 4/4
    setTimeSignature(gd, 6, 8, { force: true });
    expect(grooveBpm(gd)).toBe(80);
    expect(gd.tempo).toBe(120);
    setTimeSignature(gd, 4, 4);
    expect(gd.tempo).toBe(80);
  });

  it('asks the engine for a dotted-quarter click only in compound meters', () => {
    expect(playable(sixEight()).metronomeBeatQuarters).toBe(1.5);
    const simple = parseGroove(DEFAULT_GROOVE_QUERY);
    expect(playable(simple)).toBe(simple);
  });

  it('counts 12/8 in four and 9/8 in three', () => {
    const gd = sixEight();
    setTimeSignature(gd, 12, 8);
    expect(beatLabels(gd).filter((l) => /^\d/.test(l))).toEqual(['1', '2', '3', '4']);
    setTimeSignature(gd, 9, 8, { force: true });
    expect(beatLabels(gd)).toEqual(['1', 'la', 'li', '2', 'la', 'li', '3', 'la', 'li']);
  });
});

describe('groove model: beams', () => {
  it('joins two beats per beam in 2/4 and 4/4, one beat elsewhere', () => {
    const at = (q) => beamBeats(parseGroove(q));
    expect(at('?TimeSig=4/4&Div=16')).toBe(2);
    expect(at('?TimeSig=2/4&Div=8')).toBe(2);
    expect(at('?TimeSig=3/4&Div=8')).toBe(1);
    expect(at('?TimeSig=6/8&Div=8')).toBe(1);
    expect(at('?TimeSig=4/4&Div=12')).toBe(1); // triplets keep their groups
  });
});

describe('groove model: tempo', () => {
  it('clamps and rounds', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    expect(setTempo(gd, 10)).toBe(30);
    expect(setTempo(gd, 999)).toBe(240);
    expect(setTempo(gd, '101.6')).toBe(102);
    expect(setTempo(gd, 'abc')).toBe(102);
  });
});

describe('groove model: subdivision never silently drops notes', () => {
  it('1/8 → 1/16 keeps every note at the same musical position', () => {
    const gd = parseGroove(
      '?TimeSig=4/4&Div=8&Measures=2&H=|xxxxxxxx|x-x-x-x-|&S=|--o---o-|--------|&K=|o---o---|o---o---|'
    );
    expect(setDivision(gd, 16)).toEqual({ ok: true });
    expect(gd.notesPerMeasure).toBe(16);
    const q = grooveToQuery(gd);
    expect(tab(q, 'H')).toBe('|x-x-x-x-x-x-x-x-|x---x---x---x---|');
    expect(tab(q, 'S')).toBe('|----o-------o---|----------------|');
  });

  it('1/16 → 1/8 works when every note is on an 8th', () => {
    const gd = parseGroove(
      '?TimeSig=4/4&Div=16&Measures=1&H=|x-x-x-x-x-x-x-x-|&S=|----o-------o---|&K=|o-------o-------|'
    );
    expect(setDivision(gd, 8)).toEqual({ ok: true });
    expect(tab(grooveToQuery(gd), 'H')).toBe('|xxxxxxxx|');
  });

  it('1/16 → 1/8 is refused, unchanged, when there are 16th notes', () => {
    const q =
      '?TimeSig=4/4&Div=16&Measures=1&H=|xxxxxxxxxxxxxxxx|&S=|----o-------o---|&K=|o-------o-------|';
    const gd = parseGroove(q);
    const before = grooveToQuery(gd);
    expect(setDivision(gd, 8)).toEqual({ ok: false, reason: 'would-drop-notes' });
    expect(grooveToQuery(gd)).toBe(before);
  });

  it('1/8 → 1/4 works when every note is on a beat, and back to 1/8', () => {
    const gd = parseGroove('?TimeSig=4/4&Div=8&Measures=1&H=|x-x-x-x-|&S=|--o---o-|&K=|o---o---|');
    expect(setDivision(gd, 4)).toEqual({ ok: true });
    expect(gd.notesPerMeasure).toBe(4);
    const q = grooveToQuery(gd);
    expect(tab(q, 'H')).toBe('|xxxx|');
    expect(tab(q, 'S')).toBe('|-o-o|');
    expect(beatLabels(gd)).toEqual(['1', '2', '3', '4']);
    expect(setDivision(gd, 8)).toEqual({ ok: true });
    expect(tab(grooveToQuery(gd), 'K')).toBe('|o---o---|');
  });

  it('1/8 → 1/4 is refused when there are notes on the &', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    expect(setDivision(gd, 4)).toEqual({ ok: false, reason: 'would-drop-notes' });
  });

  it('offers the 1/4 grid only when the beat is a quarter note', () => {
    expect(divisionsFor(4, 4)).toEqual([4, 8, 16, 32]);
    expect(divisionsFor(3, 4)).toEqual([4, 8, 16, 32]);
    expect(divisionsFor(6, 8)).toEqual([8, 16, 32]);
    expect(divisionsFor(7, 8)).toEqual([8, 16, 32]);
  });

  it('refuses straight ↔ triplet conversion', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    expect(setDivision(gd, 12)).toEqual({ ok: false, reason: 'triplets' });
  });
});

describe('groove model: time signature and measures', () => {
  // A quarter-note triplet over beats 3–4 on the 1/48 grid (a Song JSON file can have it).
  const TRIPLETS_48 =
    '?TimeSig=4/4&Div=48&Tempo=90&Measures=1' +
    '&H=|x-----------x-----------x-------x-------x-------|' +
    `&S=|${'-'.repeat(48)}|&K=|o${'-'.repeat(47)}|`;

  it('a triplet grid keeps its grid in another x/4 meter (it used to recurse forever)', () => {
    const gd = parseGroove(TRIPLETS_48);
    expect(setTimeSignature(gd, 5, 4)).toEqual({ ok: true });
    expect(gd.timeDivision).toBe(48);
    expect(tab(grooveToQuery(gd), 'H')).toBe(
      `|x-----------x-----------x-------x-------x-------${'-'.repeat(12)}|`
    );
    expect(setTimeSignature(gd, 4, 4)).toEqual({ ok: true });
    expect(grooveToQuery(gd)).toContain('H=|x-----------x-----------x-------x-------x-------|');
  });

  it('a triplet grid is refused in an 8th-note meter, unchanged', () => {
    const gd = parseGroove(TRIPLETS_48);
    const before = grooveToQuery(gd);
    expect(setTimeSignature(gd, 6, 8, { force: true })).toEqual({
      ok: false,
      reason: 'unsupported',
    });
    expect(grooveToQuery(gd)).toBe(before);
  });

  it('a longer measure pads with rests', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    expect(setTimeSignature(gd, 5, 4)).toEqual({ ok: true });
    expect(tab(grooveToQuery(gd), 'K')).toBe('|o---o-----|');
    expect(grooveToQuery(gd)).toMatch(/TimeSig=5\/4/);
  });

  it('a shorter measure that cuts notes needs force', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    expect(setTimeSignature(gd, 3, 4)).toEqual({ ok: false, reason: 'would-drop-notes' });
    expect(gd.numBeats).toBe(4);
    expect(setTimeSignature(gd, 3, 4, { force: true })).toEqual({ ok: true });
    expect(tab(grooveToQuery(gd), 'S')).toBe('|--o---|');
  });

  it('6/8 with 8th-note slots has 6 per measure, counted in two: 1 la li 2 la li', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    setTimeSignature(gd, 6, 8, { force: true });
    expect(gd.notesPerMeasure).toBe(6);
    expect(beatLabels(gd)).toEqual(['1', 'la', 'li', '2', 'la', 'li']);
  });

  it('steps per measure = top × grid ÷ bottom, for every meter and grid', () => {
    const steps = (sig, division) => {
      const gd = parseGroove(DEFAULT_GROOVE_QUERY);
      const [top, bottom] = sig.split('/').map(Number);
      setTimeSignature(gd, top, bottom, { force: true });
      clearGroove(gd);
      expect(setDivision(gd, division)).toEqual({ ok: true });
      return gd.notesPerMeasure;
    };
    expect([4, 8, 16, 32].map((d) => steps('2/4', d))).toEqual([2, 4, 8, 16]);
    expect([4, 8, 16, 32].map((d) => steps('3/4', d))).toEqual([3, 6, 12, 24]);
    expect([4, 8, 16, 32].map((d) => steps('4/4', d))).toEqual([4, 8, 16, 32]);
    expect([8, 16, 32].map((d) => steps('6/8', d))).toEqual([6, 12, 24]);
    expect([8, 16, 32].map((d) => steps('7/8', d))).toEqual([7, 14, 28]);
    expect([8, 16, 32].map((d) => steps('9/8', d))).toEqual([9, 18, 36]);
    expect([8, 16, 32].map((d) => steps('12/8', d))).toEqual([12, 24, 48]);
  });

  it('a 1/4 grid becomes 1/8 in an 8th-note meter, keeping the notes', () => {
    const gd = parseGroove('?TimeSig=4/4&Div=4&Measures=1&H=|xxxx|&S=|-o-o|&K=|o-o-|');
    expect(setTimeSignature(gd, 7, 8)).toEqual({ ok: true });
    expect(gd.timeDivision).toBe(8);
    expect(tab(grooveToQuery(gd), 'K')).toBe('|o---o--|');
  });

  it('a refused meter change from a 1/4 grid changes nothing', () => {
    const q = '?TimeSig=4/4&Div=4&Measures=1&H=|xxxx|&S=|-o-o|&K=|o-o-|';
    const gd = parseGroove(q);
    const before = grooveToQuery(gd);
    expect(setTimeSignature(gd, 6, 8)).toEqual({ ok: false, reason: 'would-drop-notes' });
    expect(grooveToQuery(gd)).toBe(before);
  });

  it('adds an empty measure and removes it again', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    expect(addMeasure(gd)).toEqual({ ok: true });
    expect(tab(grooveToQuery(gd), 'K')).toBe('|o---o---|--------|');
    expect(removeMeasure(gd)).toEqual({ ok: true });
    expect(gd.numberOfMeasures).toBe(1);
    expect(removeMeasure(gd)).toEqual({ ok: false, reason: 'min-measures' });
  });

  it('removing a measure with notes needs force', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    addMeasure(gd);
    toggleCell(gd, lane('snare'), 8 + 2);
    expect(removeMeasure(gd)).toEqual({ ok: false, reason: 'would-drop-notes' });
    expect(removeMeasure(gd, { force: true })).toEqual({ ok: true });
  });

  it('stops at the maximum number of measures', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    for (let i = 1; i < 10; i++) expect(addMeasure(gd).ok).toBe(true);
    expect(addMeasure(gd)).toEqual({ ok: false, reason: 'max-measures' });
  });
});

describe('groove model: labels', () => {
  it('counts 8ths, 16ths and triplets', () => {
    expect(beatLabels(parseGroove(DEFAULT_GROOVE_QUERY))).toEqual([
      '1',
      '&',
      '2',
      '&',
      '3',
      '&',
      '4',
      '&',
    ]);
    expect(beatLabels(parseGroove('?TimeSig=4/4&Div=16')).slice(0, 4)).toEqual([
      '1',
      'e',
      '&',
      'a',
    ]);
    expect(beatLabels(parseGroove('?TimeSig=4/4&Div=12')).slice(0, 3)).toEqual([
      '1',
      'trip',
      'let',
    ]);
  });

  it('names subdivisions', () => {
    expect(divisionLabel(8)).toBe('1/8');
    expect(divisionLabel(16)).toBe('1/16');
    expect(divisionLabel(12)).toBe('1/8 trip');
  });
});
