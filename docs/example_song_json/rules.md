# Groove Studio song JSON: format rules

How to write a song for Groove Studio by hand, for example when transcribing a
drum chart. The working example is [`example_song.json`](example_song.json) in
this folder. It passes the app's own import check. For a song with triplets, see
[`example_triplets.json`](example_triplets.json) (the 1/48 grid, below).

**To load a file:** My Grooves → Restore backup → pick the `.json` file. The song
appears in My Grooves. Restoring never deletes anything. A record with the same
`id` is replaced only if the file's `updatedAt` is newer.

## File structure

```
backup
└── grooves[]            one record per song
    └── song
        └── parts[]      Intro, Verse, Chorus … in playing order
            └── blocks[] 1 or 2 measures each
                └── query   the notes (Groove Scribe format)
```

### Backup (top level)

| Field           | Value                                            |
| --------------- | ------------------------------------------------ |
| `kind`          | always `"groove-studio-backup"`                  |
| `schemaVersion` | always `1`                                       |
| `exportedAt`    | any ISO date, e.g. `"2026-12-13T12:00:00.000Z"`  |
| `grooves`       | list of records; one file can hold several songs |

### Song record (each entry of `grooves`)

| Field                    | Value                                                                                                    |
| ------------------------ | -------------------------------------------------------------------------------------------------------- |
| `schemaVersion`          | always `1`                                                                                               |
| `id`                     | unique text, e.g. `"song-back-in-black"`. Same id = same song on restore                                 |
| `kind`                   | always `"song"`                                                                                          |
| `name`                   | the title shown in My Grooves                                                                            |
| `folder`                 | folder name in My Grooves, or `null`                                                                     |
| `createdAt`, `updatedAt` | milliseconds since 1970 (e.g. `1797163200000`). Raise `updatedAt` when you re-import a corrected version |
| `song`                   | the song, below                                                                                          |

### Song

| Field       | Value                                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------- |
| `version`   | always `1`                                                                                                                |
| `numBeats`  | top of the time signature                                                                                                 |
| `noteValue` | bottom of the time signature                                                                                              |
| `division`  | the grid: `4`, `8`, `16` or `32` (1/4 … 1/32 notes). `4` only when `noteValue` is 4. `48` for songs with triplets (below) |
| `tempo`     | beats per minute, 30–240. In 6/8, 9/8, 12/8 a beat is a dotted quarter (♩.)                                               |
| `metronome` | `true` = click while playing                                                                                              |
| `showTempo` | `true` = write "♩ = 92" at the top of the sheet                                                                           |
| `parts`     | list of parts, in playing order                                                                                           |

Time signatures the app offers: 2/4, 3/4, 4/4, 5/4, 6/8, 7/8, 9/8, 12/8.
**The whole song has one time signature, one grid and one tempo.**

### Part

| Field    | Value                                                                                       |
| -------- | ------------------------------------------------------------------------------------------- |
| `id`     | unique text, e.g. `"p-verse-1"`                                                             |
| `label`  | name over the part's first bar ("Intro", "Verse"), max 40 characters, no `"`; `""` for none |
| `repeat` | times played, `1`–`4` (see below)                                                           |
| `blocks` | the part's measures, in order                                                               |

How `repeat` appears on the sheet:

- `1`: played once.
- `2`: repeat signs `|:` … `:|` around the part.
- `3` or `4`: no repeat signs; "Play 3x" / "Play 4x" above the first bar and `||` at the end.

Each part starts a new line on the sheet.

### Block

| Field   | Value                                                     |
| ------- | --------------------------------------------------------- |
| `id`    | unique text, e.g. `"b-verse-1"`                           |
| `query` | the notes, as a Groove Scribe query string (next section) |

A block holds 1 or 2 measures. A part of 8 bars is 4 blocks of 2; a part of 5 bars
is 2 blocks of 2 plus 1 block of 1. A song holds at most 200 blocks.

## The `query` string

```
?TimeSig=4/4&Div=16&Tempo=80&Measures=2&H=|…|…|&S=|…|…|&K=|…|…|&T1=|…|…|
```

| Key                 | Value                                                      |
| ------------------- | ---------------------------------------------------------- |
| `TimeSig`           | must equal the song's `numBeats/noteValue`                 |
| `Div`               | must equal the song's `division`                           |
| `Tempo`             | ignored (the song's tempo is used); write `80`             |
| `Measures`          | `1` or `2`                                                 |
| `H`, `S`, `K`       | hi-hat line, snare, kick; always write these three         |
| `T1` `T2` `T3` `T4` | Tom 1, Tom 2, Tom 3, Floor tom; leave out if empty         |
| `C1`, `C2`          | Crash left, Crash right; leave out if empty                |
| `Stickings`         | hand letters shown with the notes; leave out if not needed |

**A block whose `TimeSig` or `Div` doesn't match the song is silently dropped on
import.** If bars go missing after a restore, check these first.

### Lane strings

A lane is one segment per measure between `|` bars: `|measure 1|measure 2|`.
Every segment has exactly **numBeats × division ÷ noteValue** characters, one per
grid step:

| Meter | Grid 1/8 | Grid 1/16 | Grid 1/32 |
| ----- | -------- | --------- | --------- |
| 4/4   | 8        | 16        | 32        |
| 3/4   | 6        | 12        | 24        |
| 2/4   | 4        | 8         | 16        |
| 6/8   | 6        | 12        | 24        |
| 12/8  | 12       | 24        | 48        |

A song with triplets uses the 1/48 grid (`Div=48`, 12 steps per quarter note; the app
labels it "1/32 trip"): 48 steps in 4/4, 36 in 3/4, 24 in 2/4. See "Triplets" below.

4/4 on a 1/16 grid, counted:

```
1 e & a 2 e & a 3 e & a 4 e & a
o - - - o - - - o - - - o - - -     quarter notes
```

`-` means nothing on that step. **Rests are not written:** the sheet works out
note lengths and rests from the empty steps. A hit followed by three empty
16th steps is drawn as a quarter note.

### Characters per lane

| Lane              | Characters                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------ |
| `H` (hi-hat line) | `x` closed hi-hat, `X` accented hi-hat, `o` open hi-hat, `+` closed (with "+" mark), `r` ride, `b` ride bell |
| `S` (snare)       | `o` normal, `O` accent, `g` ghost note, `f` flam, `d` drag, `b` buzz roll, `x` cross-stick                   |
| `K` (kick)        | `o` kick, `x` hi-hat foot, `X` kick + hi-hat foot                                                            |
| `T1`–`T4`         | `o`                                                                                                          |
| `C1`, `C2`        | `x`                                                                                                          |
| `Stickings`       | `R` right, `L` left, `B` both                                                                                |

- One character per step, so **one sound per lane per step**. Hi-hat and ride share
  the `H` lane: they can't sound on the same step.
- The hi-hat foot is on the `K` lane (`x`, or `X` together with the kick).
- Characters not listed for a lane are ignored.

## Transcribing repeats and passes

- **Plain repeat** (same bars played 2–4 times): one part with `repeat` 2–4.
- **Passes that differ** (1st/2nd/3rd endings, a fill on the last time): there are no
  volta brackets. Use separate parts, e.g. `"Verse"` with `repeat: 2` followed by
  `"Verse (ending)"` with the changed bars, or `"Chorus 1"`, `"Chorus 2"`,
  `"Chorus 3"`, each written out.
- **D.S. / D.C. / coda:** write the jumped-to bars out again as new parts in the
  order they are played.

## Triplets

If **any** bar has triplets, write the **whole song** with `"division": 48` (and
`Div=48` in every query), in a meter with a quarter-note beat (2/4, 3/4, 4/4, 5/4).
This doc calls it the 1/48 grid; the app's grid button for it reads **"1/32 trip"**
(32nd-note triplets, 12 per quarter note).
The worked example is [`example_triplets.json`](example_triplets.json): 8th-note
triplets, a sextuplet, a shuffle, quarter-note triplets and a triplet tom fill.
On this grid a quarter note has 12 steps, and straight notes and triplets both fall
exactly on a step:

| Rhythm                              | Steps apart | Positions in a beat (0–11) |
| ----------------------------------- | ----------- | -------------------------- |
| quarter notes                       | 12          | 0                          |
| 8th notes                           | 6           | 0, 6                       |
| 16th notes                          | 3           | 0, 3, 6, 9                 |
| 8th-note triplet                    | 4           | 0, 4, 8                    |
| 16th-note triplet (sextuplet)       | 2           | 0, 2, 4, 6, 8, 10          |
| quarter-note triplet (over 2 beats) | 8           | 0, 8, 16 of the 24 steps   |

Quarter notes on beats 1 and 2, then a quarter-note triplet over beats 3–4:

```
H=|x-----------x-----------x-------x-------x-------|
```

Kick on 1 and 3 under 8th-note triplets on the hi-hat, then kick, kick, snare as a
quarter-note triplet over beats 3–4 (a crash on each):

```
H=|x---x---x---x---x---x---------------------------|
S=|----------------------------------------o-------|
K=|o-----------------------o-------o---------------|
C1=|------------------------x-------x-------x-------|
```

- **Never round triplets onto the 1/16 or 1/32 grid:** they play up to 1/24 of a
  beat off and are drawn as dotted notes.
- The app opens, plays and draws these songs. For a 1/48 song it shows an extra
  **"1/32 trip"** grid button (selected) next to 1/4 … 1/32, but it can't convert
  between triplet and straight grids: the song stays on 1/48. It also can't be
  switched to an 8th-note meter (6/8, …); other x/4 meters work.
- Don't put `Swing` in the queries: on a triplet grid it delays every other step and
  bends the triplets.
- A quarter-note triplet is drawn as three quarter notes under one "3" when every
  note of the voice in those two beats is on a triplet quarter. A note between them
  (a snare on beat 4, say) keeps the two beats as 8th-note triplets. With the kick
  stems up (the default), kick, snare, hi-hat, toms and cymbals are one voice, so all
  of them count. With the kick stems down, the kick is its own voice, and it gets its
  own bracket even when the hands play something else.
- If the sheet shows dotted or triple-dotted notes where the score has a "3", the
  triplet was rounded onto the 1/16 or 1/32 grid. Rewrite the song on the 1/48 grid.
  Example: a quarter-note triplet over beats 3–4, rounded onto 1/32, sits at steps 16,
  21 and 27. On 1/48 it belongs at steps 24, 32 and 40.
- Not possible: 32nd notes in a song that also has triplets, quintuplets and other
  tuplets than 3 and 6.

## Not supported yet

- **Tempo or meter changes inside a song.**
- **Dynamics, text and other markings** besides the part name, "Play Nx" and the tempo.

## Checklist before importing

- [ ] Every `TimeSig` and `Div` in the queries matches the song.
- [ ] Every lane segment has the right number of characters (table above).
- [ ] If any bar has triplets, the song and every query use the 1/48 grid.
- [ ] `Measures` matches the number of segments in each lane.
- [ ] All `id`s are unique.
- [ ] The file is valid JSON (no trailing commas, no comments).
