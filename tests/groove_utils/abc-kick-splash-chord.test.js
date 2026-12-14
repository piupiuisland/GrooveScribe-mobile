import { describe, it, expect, beforeAll } from 'vitest';
import { newGrooveUtils } from '../helpers/legacyLoader.js';

// The kick and hi-hat foot together (K=X) are the chord "[F^d,]". When more notes sound on
// the same step, that chord's brackets are dropped to make one bigger chord. Its length used
// to stay only on the last note ("[F^d,8A8]"), so the kick had none: abc2svg read the chord
// as a 1/32 note with three flags, every bar came out short, and the following bars slid
// onto the wrong lines. The triplet grid writes the kick before the toms, so a bar of kick,
// hi-hat foot and floor tom on 1/48 always hit it. Every note in a chord now has its length.

/** A lane of n steps with `note` on the given slots. */
const lane = (n, slots, note) =>
  Array.from({ length: n }, (_, i) => (slots.includes(i) ? note : '-')).join('');
/** One 4/4 bar with kick + hi-hat foot and floor tom on every beat, snare on 2 and 4. */
function bar(div, { snare = true } = {}) {
  const beat = div / 4;
  const beats = [0, beat, 2 * beat, 3 * beat];
  const S = lane(div, snare ? [beat, 3 * beat] : [], 'o');
  return (
    `?TimeSig=4/4&Div=${div}&Tempo=80&Measures=1&H=|${lane(div, [], 'x')}|&S=|${S}|` +
    `&K=|${lane(div, beats, 'X')}|&T4=|${lane(div, beats, 'o')}|`
  );
}

describe('ABC: the kick + hi-hat foot chord keeps its length', () => {
  let gu;
  beforeAll(async () => {
    gu = await newGrooveUtils();
  });

  function hands(query) {
    const gd = gu.getGrooveDataFromUrlString(query);
    const abc = gu.createABCFromGrooveData(gd, 900);
    return abc.split('V:Hands stem=up\n%%voicemap drum\n').pop().split('\n')[0].trim();
  }

  /** Every note inside a [chord] has its own length. */
  function chordNotesHaveLengths(voice) {
    let inChord = false;
    for (let i = 0; i < voice.length; i++) {
      const ch = voice[i];
      if (ch === '[') inChord = true;
      else if (ch === ']') inChord = false;
      else if (inChord && /[A-Ga-g]/.test(ch)) {
        let j = i + 1;
        while (voice[j] === ',' || voice[j] === "'") j++;
        if (!/\d/.test(voice[j] ?? '')) return false;
      }
    }
    return true;
  }

  /** The length written right after a chord's first note, or 1 when there is none. */
  function firstNoteLength(chord) {
    let i = 0;
    while ('_^='.includes(chord[i])) i++;
    i++; // the note letter
    while (chord[i] === ',' || chord[i] === "'") i++;
    let digits = '';
    while (/\d/.test(chord[i] ?? '')) digits += chord[i++];
    return digits || '1';
  }

  /** A voice's length in ABC units, timed the way abc2svg times it. */
  function units(voice) {
    // a chord lasts as long as its first note; a note with no length is one unit
    const flat = voice
      .split(/[[\]]/)
      .map((part, i) => (i % 2 ? ` c${firstNoteLength(part)} ` : part))
      .join('');
    let total = 0;
    for (const [, len] of flat.matchAll(/[A-Ga-gxz][,']*(\d+)/g)) total += Number(len);
    return total;
  }

  it('on the 1/48 grid, with no snare: quarters, not 32nds', () => {
    const voice = hands(bar(48, { snare: false }));
    expect(voice).toBe('[F8^d,8A8] [F8^d,8A8] [F8^d,8A8] [F8^d,8A8] ||');
    expect(units(voice)).toBe(32);
  });

  it('on the 1/48 grid, with snare on 2 and 4', () => {
    const voice = hands(bar(48));
    expect(chordNotesHaveLengths(voice)).toBe(true);
    expect(units(voice)).toBe(32);
  });

  it.each([16, 32])('on the 1/%i grid', (div) => {
    for (const snare of [false, true]) {
      const voice = hands(bar(div, { snare }));
      expect(chordNotesHaveLengths(voice), voice).toBe(true);
      expect(units(voice), voice).toBe(32);
    }
  });

  it('a kick + hi-hat foot alone is written as before', () => {
    const q =
      `?TimeSig=4/4&Div=16&Tempo=80&Measures=1&H=|${lane(16, [], 'x')}|` +
      `&S=|${lane(16, [], 'o')}|&K=|${lane(16, [0, 4, 8, 12], 'X')}|`;
    expect(hands(q)).toBe('[F^d,]8 [F^d,]8 [F^d,]8 [F^d,]8 ||');
  });
});
