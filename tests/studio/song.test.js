import {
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
  songLength,
  summarizeSong,
  measureIndexOf,
  writtenGroove,
  playedGroove,
  partGroove,
  playheadAt,
  songAbc,
  sheetLines,
  normalizeSong,
} from '../../js/studio/song.js';
import { LANES, parseGroove, toggleCell } from '../../js/studio/grooveModel.js';
import { songSvg } from '../../js/studio/songSheet.js';
import { newGrooveUtils } from '../helpers/legacyLoader.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const lane = (id) => LANES.find((l) => l.id === id);
// Notes played (not grid slots) in a groove.
const hits = (gd) =>
  [gd.hh_array, gd.snare_array, gd.kick_array, ...gd.toms_array].flat().filter(Boolean).length;
const ROCK_16 =
  '?TimeSig=4/4&Div=16&Measures=3' +
  '&H=|x-x-x-x-x-x-x-x-|x-x-x-x-x-x-x-x-|x-x-x-x-x-x-x-x-|' +
  '&S=|----O-------O---|----O-------O---|----O-------OOOO|' +
  '&K=|o-------o-------|o-------o-------|o-------o-------|';

// A song with: Intro (2 bars, once), Verse (4 bars, ×4).
function sampleSong() {
  const song = newSong();
  const gd = blockGroove(song, song.parts[0].blocks[0]);
  toggleCell(gd, lane('kick'), 0);
  setBlockGroove(song, 0, 0, gd);
  setPartLabel(song, 0, 'Intro');
  addPart(song, 0);
  setPartLabel(song, 1, 'Verse');
  copyBars(song, 1, 0);
  setPartRepeat(song, 1, 4);
  return song;
}

describe('songs: parts and bars', () => {
  it('starts with one part of 2 empty 4/4 measures', () => {
    const song = newSong();
    expect(song.parts).toHaveLength(1);
    expect(song.parts[0]).toMatchObject({ label: '', repeat: 1 });
    expect(songLength(song)).toEqual({ written: 2, played: 2 });
    expect(hits(blockGroove(song, song.parts[0].blocks[0]))).toBe(0);
  });

  it('edits a block’s notes', () => {
    const song = newSong();
    const gd = blockGroove(song, song.parts[0].blocks[0]);
    toggleCell(gd, lane('snare'), 2);
    setBlockGroove(song, 0, 0, gd);
    expect(blockGroove(song, song.parts[0].blocks[0]).snare_array[2]).toBeTruthy();
  });

  it('copies 2 bars into the same part, and adds empty ones', () => {
    const song = sampleSong();
    expect(copyBars(song, 0, 0)).toEqual({ ok: true, block: 1 });
    expect(song.parts[0].blocks[1].query).toBe(song.parts[0].blocks[0].query);
    expect(song.parts[0].blocks[1].id).not.toBe(song.parts[0].blocks[0].id);
    expect(addBars(song, 0, 1)).toEqual({ ok: true, block: 2 });
    expect(hits(blockGroove(song, song.parts[0].blocks[2]))).toBe(0);
    expect(songLength(song).written).toBe(6 + 4);
  });

  it('keeps at least one block per part and one part per song', () => {
    const song = newSong();
    expect(deleteBars(song, 0, 0)).toEqual({ ok: false, reason: 'last-block' });
    expect(deletePart(song, 0)).toEqual({ ok: false, reason: 'last-part' });
  });

  it('copies, moves and deletes parts', () => {
    const song = sampleSong();
    expect(copyPart(song, 1)).toEqual({ ok: true, part: 2 });
    expect(song.parts[2]).toMatchObject({ label: 'Verse', repeat: 4 });
    expect(song.parts[2].blocks).toHaveLength(2);
    expect(movePart(song, 0, 1)).toEqual({ ok: true, part: 1 });
    expect(song.parts.map((p) => p.label)).toEqual(['Verse', 'Intro', 'Verse']);
    expect(movePart(song, 0, -1)).toEqual({ ok: false, reason: 'edge' });
    expect(deletePart(song, 1)).toEqual({ ok: true, part: 1 });
    expect(song.parts.map((p) => p.label)).toEqual(['Verse', 'Verse']);
  });

  it('cleans part names and limits repeats', () => {
    const song = newSong();
    setPartLabel(song, 0, '  "Chorus"\n ');
    expect(song.parts[0].label).toBe('Chorus');
    setPartRepeat(song, 0, 99);
    expect(song.parts[0].repeat).toBe(8);
    setPartRepeat(song, 0, 0);
    expect(song.parts[0].repeat).toBe(1);
  });

  it('counts written and played measures, and summarizes', () => {
    const song = sampleSong();
    expect(songLength(song)).toEqual({ written: 6, played: 2 + 4 * 4 });
    expect(summarizeSong(song)).toBe('Song · 80 BPM · 4/4 · 18 measures');
    expect(measureIndexOf(song, 1, 1)).toBe(4);
  });
});

describe('songs: adding saved grooves', () => {
  it('adds a groove as a named part, 2 measures per block', () => {
    const song = newSong({ division: 16 });
    const result = insertGroove(song, 0, parseGroove(ROCK_16), 'Rock');
    expect(result).toEqual({ ok: true, part: 1 });
    expect(song.parts[1].label).toBe('Rock');
    expect(song.parts[1].blocks.map((b) => parseGroove(b.query).numberOfMeasures)).toEqual([2, 1]);
    // the last measure's fill is in the second block
    expect(blockGroove(song, song.parts[1].blocks[1]).snare_array.filter(Boolean)).toHaveLength(5);
  });

  it('converts 8ths into a 16th-note song, refuses what would lose notes', () => {
    const eights = parseGroove(
      '?TimeSig=4/4&Div=8&Measures=1&H=|xxxxxxxx|&S=|--O---O-|&K=|o---o---|'
    );
    const sixteenSong = newSong({ division: 16 });
    expect(insertGroove(sixteenSong, 0, eights).ok).toBe(true);
    expect(parseGroove(sixteenSong.parts[1].blocks[0].query).timeDivision).toBe(16);

    const eighthSong = newSong({ division: 8 });
    expect(insertGroove(eighthSong, 0, parseGroove(ROCK_16))).toEqual({
      ok: false,
      reason: 'would-drop-notes',
    });
    expect(eighthSong.parts).toHaveLength(1);
  });

  it('refuses a groove in another time signature', () => {
    const waltz = parseGroove('?TimeSig=3/4&Div=8&Measures=1&H=|xxxxxx|&S=|------|&K=|o-----|');
    expect(insertGroove(newSong(), 0, waltz)).toEqual({ ok: false, reason: 'time-signature' });
  });
});

describe('songs: song-wide settings', () => {
  it('sets the tempo within range', () => {
    const song = newSong();
    setSongTempo(song, 500);
    expect(song.tempo).toBe(240);
    expect(blockGroove(song, song.parts[0].blocks[0]).tempo).toBe(240);
  });

  it('changes every block’s note value, all or nothing', () => {
    const song = sampleSong();
    expect(setSongDivision(song, 16)).toEqual({ ok: true });
    expect(song.division).toBe(16);
    expect(
      song.parts.every((p) => p.blocks.every((b) => parseGroove(b.query).timeDivision === 16))
    ).toBe(true);

    const gd = blockGroove(song, song.parts[1].blocks[1]);
    toggleCell(gd, lane('hh'), 1); // a 16th note
    setBlockGroove(song, 1, 1, gd);
    const before = JSON.stringify(song);
    expect(setSongDivision(song, 8)).toEqual({ ok: false, reason: 'would-drop-notes' });
    expect(JSON.stringify(song)).toBe(before);
  });

  it('changes the time signature of every block', () => {
    const song = sampleSong();
    expect(setSongTimeSignature(song, 3, 4)).toEqual({ ok: true });
    expect(song.numBeats).toBe(3);
    expect(parseGroove(song.parts[1].blocks[0].query).numBeats).toBe(3);
  });

  it('a 1/48 song keeps its grid in another x/4 meter, and is refused in 6/8', () => {
    const query =
      '?TimeSig=4/4&Div=48&Tempo=90&Measures=1' +
      '&H=|x-----------x-----------x-------x-------x-------|' +
      `&S=|${'-'.repeat(48)}|&K=|o${'-'.repeat(47)}|`;
    const song = normalizeSong({
      numBeats: 4,
      noteValue: 4,
      division: 48,
      tempo: 90,
      parts: [{ label: 'Verse', repeat: 1, blocks: [{ query }] }],
    });
    expect(song.division).toBe(48);
    expect(setSongTimeSignature(song, 3, 4, { force: true })).toEqual({ ok: true });
    expect(song.division).toBe(48);
    expect(parseGroove(song.parts[0].blocks[0].query).timeDivision).toBe(48);
    const before = JSON.stringify(song);
    expect(setSongTimeSignature(song, 6, 8, { force: true })).toEqual({
      ok: false,
      reason: 'unsupported',
    });
    expect(JSON.stringify(song)).toBe(before);
  });

  it('a 1/4 song moves to 1/8 in an 8th-note meter', () => {
    const song = sampleSong();
    expect(setSongDivision(song, 4)).toEqual({ ok: true });
    expect(setSongTimeSignature(song, 6, 8, { force: true })).toEqual({ ok: true });
    expect(song.division).toBe(8);
    expect(parseGroove(song.parts[1].blocks[0].query).timeDivision).toBe(8);
  });
});

describe('songs: playing', () => {
  it('writes every part once and plays the repeats', () => {
    const song = sampleSong();
    expect(writtenGroove(song).numberOfMeasures).toBe(6);
    const played = playedGroove(song);
    expect(played.numberOfMeasures).toBe(18);
    expect(played.kick_array).toHaveLength(18 * played.notesPerMeasure);
    expect(played.kick_array[0]).toBeTruthy(); // the Intro's first kick
    expect(partGroove(song, 1).numberOfMeasures).toBe(4);
  });

  it('finds the part, pass and sheet measure under the playhead', () => {
    const song = sampleSong(); // 18 played measures
    expect(playheadAt(song, 0)).toEqual({ part: 0, pass: 0, block: 0, measure: 0 });
    expect(playheadAt(song, 2.5 / 18)).toEqual({ part: 1, pass: 0, block: 0, measure: 2 });
    // the verse's 3rd time through, its 4th bar = sheet measure 5
    expect(playheadAt(song, (2 + 4 * 2 + 3.5) / 18)).toEqual({
      part: 1,
      pass: 2,
      block: 1,
      measure: 5,
    });
    expect(playheadAt(song, 1)).toMatchObject({ part: 1, pass: 3, measure: 5 });
  });
});

describe('songs: the sheet', () => {
  let gu;
  beforeEach(async () => {
    gu = await newGrooveUtils();
  });

  const abcFor = (song, perLine) =>
    songAbc(
      gu.createABCFromGrooveData(writtenGroove(song), 560, {
        measuresPerLine: 1,
        stretchLast: false,
      }),
      song,
      { perLine }
    );
  const voiceLines = (abc, voice) => {
    const lines = abc.split('\n');
    const start = lines.findIndex((l) => l.startsWith(`V:${voice}`)) + 1;
    const music = [];
    for (let i = start; i < lines.length && !lines[i].startsWith('V:'); i++) {
      if (lines[i] && !lines[i].startsWith('%%')) music.push(lines[i]);
    }
    return music;
  };

  it('puts each part on its own lines; ×3 and ×4 say "Play Nx" on the first bar, no repeat signs', () => {
    const song = sampleSong();
    for (const times of [3, 4]) {
      setPartRepeat(song, 1, times);
      const abc = abcFor(song, 4);
      const hands = voiceLines(abc, 'Hands');
      expect(hands).toHaveLength(2); // Intro, Verse (4 bars on one line)
      expect(hands[0].endsWith('|')).toBe(true);
      expect(hands.join('')).not.toContain(':');
      expect(hands[1].endsWith('||')).toBe(true);
      expect(hands[1].split('|').filter(Boolean)).toHaveLength(4);
      const stickings = voiceLines(abc, 'Stickings');
      expect(stickings[0]).toContain('$1Intro$0"');
      const firstBar = stickings[1].split('|')[0];
      // "Play Nx" is the top row, the part name (italic, $1) under it.
      const rows = [...firstBar.matchAll(/"@(-?\d+),(\d+) ([^"]*)"/g)];
      expect(rows.map((r) => r[3])).toEqual([`Play ${times}x`, '$1Verse$0']);
      expect(Number(rows[0][2])).toBeGreaterThan(Number(rows[1][2]));
      expect(rows[0][1]).toBe(rows[1][1]); // both start at the left of the staff
      expect(stickings[1].match(/Play/g)).toHaveLength(1);
    }
  });

  it('writes the tempo at the top of the sheet, then the first part’s name', () => {
    const song = sampleSong();
    let stickings = voiceLines(abcFor(song, 4), 'Stickings');
    expect(stickings[0]).toMatch(/^"@-?\d+,\d+ \$2\u2669\$0 = 80\u00a0{3}\$1Intro\$0"/);
    expect(stickings.slice(1).join('')).not.toContain('= 80');

    setPartRepeat(song, 0, 3); // "Play 3x" goes above the tempo
    stickings = voiceLines(abcFor(song, 4), 'Stickings');
    const rows = [...stickings[0].matchAll(/"@-?\d+,(\d+) ([^"]*)"/g)];
    expect(rows.map((r) => r[2])).toEqual([
      'Play 3x',
      '$2\u2669$0 = 80\u00a0\u00a0\u00a0$1Intro$0',
    ]);
    expect(Number(rows[0][1])).toBeGreaterThan(Number(rows[1][1]));

    song.showTempo = false;
    stickings = voiceLines(abcFor(song, 4), 'Stickings');
    expect(stickings.join('')).not.toContain('= 80');
    expect(stickings[0]).toContain(' $1Intro$0"');
  });

  it('marks a compound-meter tempo with a dotted quarter', () => {
    const song = newSong({ numBeats: 6, noteValue: 8, tempo: 60 });
    const stickings = voiceLines(abcFor(song, 4), 'Stickings');
    expect(stickings[0]).toContain('$2\u2669.$0 = 60');
  });

  it('shows the tempo by default, also for songs saved before the option', () => {
    expect(newSong().showTempo).toBe(true);
    const raw = JSON.parse(JSON.stringify(sampleSong()));
    delete raw.showTempo;
    expect(normalizeSong(raw).showTempo).toBe(true);
    raw.showTempo = false;
    expect(normalizeSong(raw).showTempo).toBe(false);
  });

  it('writes ×2 as repeat signs alone, and a single part with a final barline', () => {
    const song = sampleSong();
    setPartRepeat(song, 1, 2);
    const hands2 = voiceLines(abcFor(song, 4), 'Hands');
    expect(hands2[1].startsWith('|:')).toBe(true);
    expect(hands2[1].endsWith(':|')).toBe(true);
    const stickings = voiceLines(abcFor(song, 4), 'Stickings');
    expect(stickings[1]).not.toContain('×');
    setPartRepeat(song, 1, 1);
    const hands = voiceLines(abcFor(song, 4), 'Hands');
    expect(hands[1].endsWith('||')).toBe(true);
    expect(hands.join('')).not.toContain(':');
  });

  it('wraps long parts at perLine, repeat signs only at the part’s ends', () => {
    const song = sampleSong();
    setPartRepeat(song, 1, 2);
    const hands = voiceLines(abcFor(song, 2), 'Hands');
    expect(hands).toHaveLength(3); // Intro; Verse bars 3–4; Verse bars 5–6
    expect(hands[1].startsWith('|:')).toBe(true);
    expect(hands[1].endsWith(':|')).toBe(false);
    expect(hands[2].endsWith(':|')).toBe(true);
    expect(sheetLines(song, { perLine: 2 })).toEqual([0, 0, 1, 1, 2, 2]);
    expect(sheetLines(song, { perLine: 4 })).toEqual([0, 0, 1, 1, 1, 1]);
  });

  describe('continuous (the PDF): four measures on every line', () => {
    const abcFor4 = (song) =>
      songAbc(
        gu.createABCFromGrooveData(writtenGroove(song), 560, {
          measuresPerLine: 1,
          stretchLast: false,
        }),
        song,
        { perLine: 4, continuous: true }
      );
    const measuresOn = (line) => line.split(/\||::/).filter((m) => m.trim() && m !== ':').length;

    it('fills every line, a part starting inside one with its name at its first bar', () => {
      const song = sampleSong(); // Intro 2 bars, Verse 4 bars
      const hands = voiceLines(abcFor4(song), 'Hands');
      expect(hands).toHaveLength(2);
      expect(hands.map(measuresOn)).toEqual([4, 2]);
      const stickings = voiceLines(abcFor4(song), 'Stickings');
      expect(stickings[0]).toMatch(/\|"@-6,60 Play 4x""@-6,44 \$1Verse\$0"/);
      // the default sheet is unchanged: each part on its own lines
      expect(voiceLines(abcFor(song, 4), 'Hands')).toHaveLength(2);
      expect(voiceLines(abcFor(song, 4), 'Hands')[0].split('|').filter(Boolean)).toHaveLength(2);
    });

    it('lets a part’s |: take the place of the barline before it, or join :| as ::', () => {
      const song = sampleSong();
      setPartRepeat(song, 1, 2);
      let hands = voiceLines(abcFor4(song), 'Hands').join('\n');
      expect(hands).toContain('|:');
      expect(hands).not.toMatch(/\|\s*\|:|\|\|:/);
      setPartRepeat(song, 0, 2);
      hands = voiceLines(abcFor4(song), 'Hands').join('\n');
      expect(hands).toContain('::');
      expect(hands).not.toContain(':|:');
      expect(hands).not.toContain(':||:');
    });

    it('lifts a part’s name over the stickings of its first measure', () => {
      const bar = (stickings) =>
        '?TimeSig=4/4&Div=8&Tempo=80&Measures=1&H=|x-x-x-x-|&S=|--o---o-|&K=|o---o---|' +
        (stickings ? `&Stickings=|${stickings}|` : '');
      const song = normalizeSong({
        version: 1,
        numBeats: 4,
        noteValue: 4,
        division: 8,
        tempo: 80,
        showTempo: false,
        parts: [
          { id: 'a', label: 'Plain', repeat: 1, blocks: [{ id: 'a1', query: bar('') }] },
          { id: 'b', label: 'Sticks', repeat: 1, blocks: [{ id: 'b1', query: bar('R-L-R-L-') }] },
          { id: 'c', label: 'Again', repeat: 2, blocks: [{ id: 'c1', query: bar('R-------') }] },
        ],
      });
      for (const continuous of [false, true]) {
        const abc = songAbc(
          gu.createABCFromGrooveData(writtenGroove(song), 560, {
            measuresPerLine: 1,
            stretchLast: false,
          }),
          song,
          { perLine: 4, continuous }
        );
        const text = voiceLines(abc, 'Stickings').join('\n');
        expect(text).toMatch(/"@-?\d+,44 \$1Plain\$0"/);
        expect(text).toMatch(/"@-?\d+,60 \$1Sticks\$0"/);
        // on the note after |:, as high as on any other first note
        expect(text).toMatch(/\|:"@-?\d+,60 \$1Again\$0"/);
      }
    });
  });

  // abc2svg drops text written before a |: that follows a :|, so this checks
  // the rendered SVG, not only the ABC.
  it('prints the name of a part played twice right after another one', () => {
    const src = fs.readFileSync(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../js/abc2svg-1.js'),
      'utf8'
    );
    globalThis.Abc = new Function(`${src}\n;return Abc;`)();
    try {
      const bar = (stickings) =>
        '?TimeSig=4/4&Div=8&Tempo=80&Measures=1&H=|x-x-x-x-|&S=|--o---o-|&K=|o---o---|' +
        (stickings ? `&Stickings=|${stickings}|` : '');
      const part = (id, label, measures, stickings) => ({
        id,
        label,
        repeat: 2,
        blocks: Array.from({ length: measures }, (_, k) => ({ id: `${id}${k}`, query: bar(stickings) })),
      });
      for (const stickings of ['', 'R-L-R-L-']) {
        const song = normalizeSong({
          version: 1,
          numBeats: 4,
          noteValue: 4,
          division: 8,
          tempo: 80,
          showTempo: true,
          // 4 + 4: Chorus starts a line; 3 + 3: Bridge starts inside one (::)
          parts: [
            part('a', 'Verse', 4, stickings),
            part('b', 'Chorus', 4, stickings),
            part('c', 'Bridge', 3, stickings),
            part('d', 'Outro', 3, stickings),
          ],
        });
        for (const continuous of [false, true]) {
          const svg = songSvg(gu, song, { width: 800, perLine: 4, continuous });
          for (const name of ['Verse', 'Chorus', 'Bridge', 'Outro']) expect(svg).toContain(name);
        }
      }
    } finally {
      delete globalThis.Abc;
    }
  });

  it('returns ABC it does not understand unchanged', () => {
    expect(songAbc('X:1\nV:Hands\nnot music\n', sampleSong())).toBe('X:1\nV:Hands\nnot music\n');
  });
});

describe('songs: stored data', () => {
  it('round-trips through JSON', () => {
    const song = sampleSong();
    expect(normalizeSong(JSON.parse(JSON.stringify(song)))).toEqual(song);
  });

  it('drops what doesn’t fit and rejects nonsense', () => {
    const song = sampleSong();
    const raw = JSON.parse(JSON.stringify(song));
    raw.parts[0].blocks.push({ id: 'x', query: '?TimeSig=3/4&Div=8&Measures=1&H=|------|' });
    raw.parts.push({ label: 'empty', blocks: [] });
    raw.parts[1].repeat = 'lots';
    const clean = normalizeSong(raw);
    expect(clean.parts).toHaveLength(2);
    expect(clean.parts[0].blocks).toHaveLength(1);
    expect(clean.parts[1].repeat).toBe(1);
    expect(normalizeSong(null)).toBeNull();
    expect(normalizeSong({ parts: [] })).toBeNull();
    expect(normalizeSong({ ...raw, division: 'x' })).toBeNull();
  });
});
