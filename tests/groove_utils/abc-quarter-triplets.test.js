import { describe, it, expect, beforeAll } from 'vitest';
import { newGrooveUtils } from '../helpers/legacyLoader.js';

// Quarter-note triplets on triplet grids. Two beats whose notes all sit on a
// third of the two beats (slots 0, 8, 16 of 24), with one in each beat, are
// written as one (3:2:3 group of quarter notes instead of two 8th-note
// triplets with rests. Expectations were captured by running the writer and
// checked by eye in abc2svg.

const rests = (n) => '-'.repeat(n);
/** A lane of n steps with `note` on the given slots. */
const lane = (n, slots, note = 'x') =>
  Array.from({ length: n }, (_, i) => (slots.includes(i) ? note : '-')).join('');
/** One 4/4 bar on the 1/48 grid; lanes left out are empty. */
const bar48 = (lanes) =>
  '?TimeSig=4/4&Div=48&Tempo=90&Measures=1' +
  Object.entries({ S: rests(48), K: rests(48), ...lanes })
    .map(([name, notes]) => `&${name}=|${notes}|`)
    .join('');
/** Two 3/4 bars on the 1/48 grid, hi-hat only. */
const waltz48 = (bar1, bar2) =>
  '?TimeSig=3/4&Div=48&Tempo=90&Measures=2' +
  `&H=|${lane(36, bar1)}|${lane(36, bar2)}|` +
  `&S=|${rests(36)}|${rests(36)}|&K=|${rests(36)}|${rests(36)}|`;

// Quarter notes on beats 1 and 2, then a quarter-note triplet over beats 3-4.
const HH = lane(48, [0, 12, 24, 32, 40]);
const HIDE = '[I:tuplets 1 0 0]';
const SHOW = '[I:tuplets 0 0 0]';

describe('ABC: quarter-note triplets', () => {
  let gu;
  beforeAll(async () => {
    gu = await newGrooveUtils();
  });

  /** The voices of the note body. */
  function voices(query, { kickStemsUp = true } = {}) {
    const gd = gu.getGrooveDataFromUrlString(query);
    gd.kickStemsUp = kickStemsUp;
    const body = gu.createABCFromGrooveData(gd, 900).split('V:Stickings\n').pop();
    const [stickings, rest] = body.split('V:Hands stem=up\n%%voicemap drum\n');
    const [hands, feet] = rest.split('V:Feet stem=down\n%%voicemap drum\n');
    return { stickings: stickings.trim(), hands: hands.trim(), feet: feet?.trim() };
  }

  it('writes beats 3-4 as one triplet of quarter notes (the stickings voice hides its bracket)', () => {
    expect(voices(bar48({ H: HH, K: lane(48, [0, 24], 'o') }))).toEqual({
      stickings: `x8 x8 ${HIDE}(3:2:3x8x8x8${SHOW} ||`,
      hands: '[^g8F8] ^g8 (3:2:3[^g8F8]^g8^g8 ||',
      feet: undefined,
    });
  });

  it('keeps a rest inside the triplet', () => {
    expect(voices(bar48({ H: lane(48, [0, 12, 24, 40]) })).hands).toBe('^g8 ^g8 (3:2:3^g8z8^g8 ||');
  });

  it('finds the triplet on beats 2-3, and in a bar with 16th notes', () => {
    expect(voices(bar48({ H: lane(48, [0, 12, 20, 28, 40]) })).hands).toBe(
      '^g8 (3:2:3^g8^g8^g8 (3:3:3z4^g4z4 ||'
    );
    expect(voices(bar48({ H: lane(48, [0, 8, 16, 24, 27, 30, 33, 36, 39, 42, 45]) })).hands).toBe(
      '(3:2:3^g8^g8^g8 ^g2^g2^g2^g2 ^g2^g2^g2^g2 ||'
    );
  });

  it('works on the 1/8-triplet grid too', () => {
    const q = `?TimeSig=4/4&Div=12&Tempo=90&Measures=1&H=|x--x--x-x-x-|&S=|${rests(12)}|&K=|${rests(12)}|`;
    expect(voices(q).hands).toBe('^g8 ^g8 (3:2:3^g8^g8^g8 ||');
  });

  it('puts the 8th-triplet counts on the triplet notes', () => {
    const q = bar48({ H: HH, Stickings: lane(48, [0, 12, 24, 32, 40], 'c') });
    expect(voices(q).stickings).toBe(`"1"x8 "2"x8 ${HIDE}(3:2:3"3"x8"a"x8"&"x8${SHOW} ||`);
  });

  it('stays inside the measure in 3/4', () => {
    expect(voices(waltz48([0, 12, 20, 28], [0, 8, 16, 24])).hands).toBe(
      '^g8 (3:2:3^g8^g8^g8 |\n(3:2:3^g8^g8^g8 ^g8 ||'
    );
    // beat 3 and the next bar's beat 1 would be a triplet, but a bar line splits them
    expect(voices(waltz48([0, 12, 24, 32], [4, 12])).hands).toBe(
      '^g8 ^g8 (3:3:3^g4z4^g4 |\n(3:3:3z4^g4z4 ^g8 z8 ||'
    );
  });

  it('keeps 8th-note triplets when a note falls between the triplet notes', () => {
    // the snare on beat 4 is not on a third of beats 3-4
    const q = bar48({ H: HH, S: lane(48, [12, 36], 'o') });
    expect(voices(q).hands).toBe('^g8 [c8^g8] (3:3:3^g4z4^g4 (3:3:3c4^g4z4 ||');
    // a beat with only the first triplet 8th note: two beats of 8th-note triplets
    expect(voices(bar48({ H: lane(48, [0, 8]) })).hands).toBe('(3:3:3^g4z4^g4 z8 z8 z8 ||');
  });

  describe('with the kick stems down', () => {
    it('writes the feet in the same triplet when the kick plays on its thirds', () => {
      const q = bar48({ H: HH, K: lane(48, [0, 24, 40], 'o') });
      expect(voices(q, { kickStemsUp: false })).toEqual({
        stickings: `x8 x8 ${HIDE}(3:2:3x8x8x8${SHOW} ||`,
        hands: '^g8 ^g8 (3:2:3^g8^g8^g8 ||',
        feet: 'F8 x8 (3:2:3F8x8F8 ||',
      });
    });

    it('writes a kick on the first beat only as a plain quarter note', () => {
      const q = bar48({ H: HH, K: lane(48, [0, 24], 'o') });
      expect(voices(q, { kickStemsUp: false }).feet).toBe('F8 x8 F8x8 ||');
    });

    it('keeps 8th-note triplets when the kick falls between the triplet notes', () => {
      const q = bar48({ H: HH, K: lane(48, [0, 24, 36], 'o') });
      expect(voices(q, { kickStemsUp: false }).hands).toBe(
        '^g8 ^g8 (3:3:3^g4z4^g4 (3:3:3z4^g4z4 ||'
      );
      // with the stems up the kick is in the hands voice, which keeps it out too
      expect(voices(q).hands).toBe('[^g8F8] ^g8 (3:3:3[^g4F4]z4^g4 (3:3:3F4^g4z4 ||');
    });
  });
});
