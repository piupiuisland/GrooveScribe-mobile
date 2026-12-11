import {
  LANES,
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

  it('refuses straight ↔ triplet conversion', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    expect(setDivision(gd, 12)).toEqual({ ok: false, reason: 'triplets' });
  });
});

describe('groove model: time signature and measures', () => {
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

  it('6/8 with 8th-note slots has 6 per measure, counted 1-6', () => {
    const gd = parseGroove(DEFAULT_GROOVE_QUERY);
    setTimeSignature(gd, 6, 8, { force: true });
    expect(gd.notesPerMeasure).toBe(6);
    expect(beatLabels(gd)).toEqual(['1', '2', '3', '4', '5', '6']);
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
