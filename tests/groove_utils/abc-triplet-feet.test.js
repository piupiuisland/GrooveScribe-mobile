import { describe, it, expect, beforeAll } from 'vitest';
import { newGrooveUtils } from '../helpers/legacyLoader.js';

// With the kick stems down, the triplet writer puts the kick in its own Feet
// voice. Beats the hands write as a plain quarter, 8ths, 16ths or a quarter
// rest used to write nothing (or only the kicks on the hands' notes) in the
// feet, so every later kick in the bar was drawn too early. Each feet beat must
// now last exactly as long as the hands' beat, and a beat is only written
// plainly when the kick fits that rhythm too.

/** A lane of n steps with `note` on the given slots. */
const lane = (n, slots, note = 'x') =>
  Array.from({ length: n }, (_, i) => (slots.includes(i) ? note : '-')).join('');
/** One 4/4 bar on the 1/48 grid. */
const bar48 = (H, K, S = lane(48, [])) =>
  `?TimeSig=4/4&Div=48&Tempo=90&Measures=1&H=|${H}|&S=|${S}|&K=|${K}|`;
// 8th-note triplets on beats 1, 3 and 4; beat 2 varies.
const TRIPS = [0, 4, 8, 24, 28, 32, 36, 40, 44];
const KICKS = [0, 24, 36];

describe('ABC: the feet voice on triplet grids, kick stems down', () => {
  let gu;
  beforeAll(async () => {
    gu = await newGrooveUtils();
  });

  function voices(query, kickStemsUp) {
    const gd = gu.getGrooveDataFromUrlString(query);
    gd.kickStemsUp = kickStemsUp;
    const body = gu.createABCFromGrooveData(gd, 900).split('V:Stickings\n').pop();
    const [, rest] = body.split('V:Hands stem=up\n%%voicemap drum\n');
    const [hands, feet] = rest.split('V:Feet stem=down\n%%voicemap drum\n');
    return { hands: hands.trim(), feet: feet?.trim() };
  }

  /** A voice's length in ABC units, timed the way abc2svg times it. */
  function units(voice) {
    // a chord lasts as long as its first note
    const flat = voice
      .split(/[[\]]/)
      .map((part, i) => (i % 2 ? ` c${/\d+/.exec(part)[0]} ` : part))
      .join('');
    let total = 0;
    let factor = 1;
    let left = 0;
    for (const [, p, q, r, len] of flat.matchAll(/\((\d+):(\d+):(\d+)|(\d+)/g)) {
      if (p) [factor, left] = [Number(q) / Number(p), Number(r)];
      else {
        total += Number(len) * (left > 0 ? factor : 1);
        left--;
      }
    }
    return total;
  }

  it('a quarter rest in the hands: the feet rest too, or play their kick', () => {
    expect(voices(bar48(lane(48, TRIPS), lane(48, KICKS, 'o')), false).feet).toBe(
      'F4x4x4 x8 F4x4x4 F4x4x4 ||'
    );
    const q = bar48(lane(48, TRIPS), lane(48, [...KICKS, 12], 'o'));
    expect(voices(q, false)).toEqual({
      hands: '(3:3:3^g4^g4^g4 z8 (3:3:3^g4^g4^g4 (3:3:3^g4^g4^g4 ||',
      feet: 'F4x4x4 F8 F4x4x4 F4x4x4 ||',
    });
  });

  it('a plain quarter note in the hands: the feet rest under it', () => {
    expect(voices(bar48(lane(48, [...TRIPS, 12]), lane(48, KICKS, 'o')), false).feet).toBe(
      'F4x4x4 x8 F4x4x4 F4x4x4 ||'
    );
  });

  it('a kick on the "&" of a hands quarter note: the beat is written as 8ths', () => {
    const q = bar48(lane(48, [...TRIPS, 12]), lane(48, [...KICKS, 18], 'o'));
    expect(voices(q, false)).toEqual({
      hands: '(3:3:3^g4^g4^g4 ^g4z4 (3:3:3^g4^g4^g4 (3:3:3^g4^g4^g4 ||',
      feet: 'F4x4x4 x4F4 F4x4x4 F4x4x4 ||',
    });
  });

  it('a kick between the hands 8ths on a triplet: the beat stays a triplet', () => {
    const q = bar48(lane(48, [...TRIPS, 12, 18]), lane(48, [...KICKS, 20], 'o'));
    expect(voices(q, false)).toEqual({
      hands: '(3:3:3^g4^g4^g4 (6:6:6^g2z2z2^g2z2z2 (3:3:3^g4^g4^g4 (3:3:3^g4^g4^g4 ||',
      feet: 'F4x4x4 x2x2x2x2F2x2 F4x4x4 F4x4x4 ||',
    });
    // a kick on slot 16 instead is the third note of a quarter-note triplet with beat 1
    const q16 = bar48(lane(48, [...TRIPS, 12, 18]), lane(48, [...KICKS, 16], 'o'));
    expect(voices(q16, false).feet).toBe('(3:3:3F8x8F8  F4x4x4 F4x4x4 ||');
  });

  it('plain 8ths and 16ths keep the kicks between the hands notes', () => {
    const q = bar48(lane(48, [0, 12, 24, 36]), lane(48, [0, 6, 24, 30], 'o'));
    expect(voices(q, false)).toEqual({
      hands: '^g4z4 ^g8 ^g4z4 ^g8 ||',
      feet: 'F4F4 x8 F4F4 x8 ||',
    });
    const q16 = bar48(lane(48, [0, 6, 12, 24, 36]), lane(48, [0, 3, 24, 36], 'o'));
    expect(voices(q16, false).feet).toBe('F2F2x2x2 x8 F8 F8 ||');
  });

  it('the feet always last as long as the hands', () => {
    const bars = [
      [lane(48, TRIPS), lane(48, KICKS, 'o')],
      [lane(48, [...TRIPS, 12]), lane(48, [...KICKS, 18], 'o')],
      [lane(48, [0, 12, 24, 32, 40]), lane(48, [0, 12, 36], 'o')],
      [lane(48, [0, 9, 12, 24, 30]), lane(48, [3, 15, 27, 33, 45], 'o')],
      [lane(48, []), lane(48, [0, 20, 30], 'o')],
    ];
    for (const [H, K] of bars) {
      const { hands, feet } = voices(bar48(H, K), false);
      expect(units(feet), `${H} / ${K}`).toBeCloseTo(units(hands), 6);
    }
  });

  describe('a quarter-note triplet in the kick alone', () => {
    const KICK_TRIPLET = [0, 8, 16, 24];

    it('under plain hands: (3:2:3 in the feet, the hands written on their own', () => {
      expect(voices(bar48(lane(48, [0, 12, 24, 36]), lane(48, KICK_TRIPLET, 'o')), false)).toEqual({
        hands: '^g8 ^g8 ^g8 ^g8 ||',
        feet: '(3:2:3F8F8F8  F8 x8 ||',
      });
      const eighths = lane(48, [0, 6, 12, 18, 24, 30, 36, 42]);
      expect(voices(bar48(eighths, lane(48, [24, 32, 40], 'o')), false)).toEqual({
        hands: '^g4^g4 ^g4^g4 ^g4^g4 ^g4^g4 ||',
        feet: 'x4x4 x4x4 (3:2:3F8F8F8  ||',
      });
    });

    it('under silent hands: the hands rest', () => {
      expect(voices(bar48(lane(48, [24, 36]), lane(48, KICK_TRIPLET, 'o')), false)).toEqual({
        hands: 'z8 z8 ^g8 ^g8 ||',
        feet: '(3:2:3F8F8F8  F8 x8 ||',
      });
    });

    it('under two beats of hands triplets: (3:3:3, which lasts as long as two triplet groups', () => {
      const H = lane(48, [0, 4, 8, 12, 16, 20, 24, 36]);
      expect(voices(bar48(H, lane(48, KICK_TRIPLET, 'o')), false)).toEqual({
        hands: '(3:3:3^g4^g4^g4 (3:3:3^g4^g4^g4 ^g8 ^g8 ||',
        feet: '(3:3:3F8F8F8  F8 x8 ||',
      });
    });

    it('under a triplet beat next to a plain beat: (3:3:3, the plain beat as a triplet group', () => {
      const H = lane(48, [0, 4, 8, 12, 24, 36]);
      expect(voices(bar48(H, lane(48, KICK_TRIPLET, 'o')), false)).toEqual({
        hands: '(3:3:3^g4^g4^g4 (3:3:3^g4z4z4 ^g8 ^g8 ||',
        feet: '(3:3:3F8F8F8  F8 x8 ||',
      });
      // the other way round, with 8ths and 16ths in the plain beat
      const H2 = lane(48, [0, 6, 12, 16, 20, 24, 36]);
      expect(voices(bar48(H2, lane(48, KICK_TRIPLET, 'o')), false)).toEqual({
        hands: '(6:6:6^g2z2z2^g2z2z2 (3:3:3^g4^g4^g4 ^g8 ^g8 ||',
        feet: '(3:3:3F8F8F8  F8 x8 ||',
      });
    });

    it('the feet still last as long as the hands', () => {
      const bars = [
        [lane(48, [0, 12, 24, 36]), lane(48, KICK_TRIPLET, 'o')],
        [lane(48, [0, 4, 8, 12, 16, 20, 24, 36]), lane(48, KICK_TRIPLET, 'o')],
        [lane(48, [0, 6, 12, 15, 24, 30, 36, 42]), lane(48, [12, 20, 28], 'o')],
        [lane(48, []), lane(48, [8, 16, 32, 40], 'o')],
        [lane(48, [0, 4, 8, 12, 24, 36]), lane(48, KICK_TRIPLET, 'o')],
        [lane(48, [0, 3, 6, 9, 12, 16, 20, 36]), lane(48, [0, 8, 16, 36], 'o')],
      ];
      for (const [H, K] of bars) {
        const { hands, feet } = voices(bar48(H, K), false);
        expect(units(feet), `${H} / ${K}`).toBeCloseTo(units(hands), 6);
      }
    });
  });

  it('with the stems up the output is unchanged (no feet voice)', () => {
    const q = bar48(lane(48, [...TRIPS, 12]), lane(48, [...KICKS, 18], 'o'));
    expect(voices(q, true)).toEqual({
      hands: '(3:3:3[^g4F4]^g4^g4 ^g4F4 (3:3:3[^g4F4]^g4^g4 (3:3:3[^g4F4]^g4^g4 ||',
      feet: undefined,
    });
  });
});
