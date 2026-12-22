# GrooveScribe — project guide for Claude

Browser-based drum-notation editor. Runs entirely client-side (no server, no
build step). A groove is encoded in the URL, rendered to sheet music as SVG
(via the vendored `abc2svg`) and played back as MIDI (via `jsmidgen` +
`MIDI.js` soundfonts).

## Running & developing

- **Serve locally:** `npm run serve` (→ http://localhost:8000). You MUST serve
  over HTTP — opening `index.html` via `file://` breaks soundfont loading
  (CORS on the `*-ogg.js` files).
- No compile/bundle: source in `js/` is loaded directly as native ES modules
  (`<script type="module">`). Editing a file = refresh the page.
- **Branches:** `main` is the default branch (there is no `master`); branch off
  `main` and target it with PRs. This repo is a fork of `montulli/GrooveScribe`.

### Verify loop (run after every change; all must stay green)

| Command                | Expectation                                                                                                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`             | Vitest unit suite — **879 tests** (one test expects the checkout dir to be named `GrooveScribe/` and fails in other dir names)                                               |
| `npm run test:e2e`     | Playwright golden-master — **113 pass**. Byte-identical SVG+MIDI snapshots; this is the real proof that a refactor changed nothing functional. Finishes in <5 min by design. |
| `npm run lint`         | ESLint — **0 errors** (~82 SonarJS _warnings_ are an accepted refactor backlog, not failures)                                                                                |
| `npm run typecheck`    | `tsc --noEmit` checkJs via JSDoc — ~296 known errors baseline; changes should be typecheck-**neutral**                                                                       |
| `npm run knip`         | no unused exports/files                                                                                                                                                      |
| `npm run format:check` | Prettier clean (`npm run format` to fix)                                                                                                                                     |
| `npm run check`        | lint + typecheck + format:check + test in one shot                                                                                                                           |

Standing rule for all refactoring here: **nothing functional may change** —
prove it with the golden-master E2E, not by eyeballing.

## Architecture

### Render pipeline (the mental model)

```
URL query string  ──parse──►  grooveData  ──►  ABC notation ──► SVG  (abc2svg)
   (urlSerialization)         (the contract)   (abcNotation)
                                   │
                                   └──────────►  MIDI file   (midiFile + jsmidgen)
```

`grooveData` is the central data contract (js/grooveData.js: `GrooveData`
@typedef + pure `createGrooveData()` factory). Everything flows through it.

### The three top-level objects

- **GrooveUtils** (`js/groove_utils.js`) — shared core engine. Owns URL↔grooveData,
  ABC + MIDI generation (delegates to the pure modules below), MIDI playback,
  tempo/swing, note-array math. Used by both the editor and the embed viewer.
- **GrooveWriter** (`js/groove_writer.js`) — the interactive **editor** controller:
  the clickable note grid, menus/popups, undo/redo, permutation practice modes,
  hotkeys. Instantiated in `js/main.js` for `index.html`.
- **GrooveDisplay** (`js/groove_display.js`) — read-only **embed** renderer
  (used by the `GrooveEmbed*.html` / `grooveDBTest*.html` pages).

### Module map (`js/`, ours — everything else in `js/` is vendored, don't lint/edit)

Pure / low-coupling core (extracted from the two big files, imported back):

- `constants.js` — all `constant_*` values (ABC tokens, MIDI numbers, grid colors).
- `musicMath.js` — pure time-signature / note-scaling math.
- `noteArrays.js` — note-array ↔ tab/ABC conversions.
- `grooveData.js` — `GrooveData` typedef + factory (see above).
- `urlSerialization.js` — URL ↔ grooveData (fully pure; instance flags passed via a `config` arg).
- `midiFile.js` — grooveData → MIDI (takes a GrooveUtils `gu`).
- `abcNotation.js` — grooveData → ABC (takes `gu`).
- `browserInfo.js` — user-agent / touch probes.
- `permutations.js` — pure permutation-mode note-array generators (+ kick-array merge/filter).
- `viewHtml.js` — pure HTML string builders (staff container, permutation-options menu).
- `gridState.js` — the DOM grid **read** layer: per-cell state (`is_*_on`/`get_*_state`)
  and whole-measure array readers (`get32NoteArrayFromClickableUI`, `muteArrayFromClickableUI`).
  Reads the ambient global `document`; caller state injected via ctx/callbacks.

Entry/support: `main.js` (index.html bootstrap, wires `window.myGrooveWriter` etc.),
`grooves.js` (built-in groove library), `pwa.js` (registers the service worker).

### PWA ("Groove Studio")

Installable + offline: `manifest.webmanifest`, `service-worker.js` (app root), icons in
`images/icons/`. Deployed to GitHub Pages by `.github/workflows/pages.yml` (bundle =
`scripts/build-www.mjs` output, served under `/<repo>/` — keep every URL relative).

- **Loading a new file at startup** (script, stylesheet, module, image): add it to
  `PRECACHE_URLS` in `service-worker.js` and bump `CACHE_VERSION`, or the app breaks
  offline. `tests/pwa/precache.test.js` checks the list against `index.html` and the
  `main.js` import graph.
- App code is served network-first (online = always latest deploy), static assets
  cache-first. Only same-origin requests are handled.
- Playwright blocks service workers suite-wide (`serviceWorkers: 'block'`) so the golden
  master is unaffected; `tests-e2e/pwa.spec.js` opts in and tests offline for real.

### Groove Studio editor (`studio.html`, `js/studio/`)

The new mobile-first editor (dark UI, bottom tabs Editor / My Grooves / Practice) and the
installed app's start page (manifest `start_url`). It reuses the engine, not the classic editor's
UI; `index.html` (classic editor) is still served and linked from Settings.

- `grooveModel.js` — pure editing ops on a `GrooveData` (tap, clear, tempo, subdivision, time sig,
  measures). State **is** a GrooveData parsed from / serialized to the Groove Scribe URL, so links
  work in both editors and articulations it can't author survive. Ops that would delete notes
  return `{ ok: false, reason }` and change nothing (callers ask, then pass `{ force: true }`).
- **Beams & print:** in 2/4 and 4/4 one beam joins two beats (1+2, 3+4), in the editors, songs and
  PDFs (`beamBeats` → engine option `beamBeats`; unset = Groove Scribe's beam per beat). PDFs: A4,
  1.4 cm margins, 4 measures per line (`PRINT_MEASURES_PER_LINE`).
- **Beats & tempo:** steps per measure = top × grid ÷ bottom (grids 1/4, 1/8, 1/16, 1/32; no 1/4 when the bottom is 8: `divisionsFor`, and a meter change moves a 1/4 grid to 1/8). Compound meters
  (6/8, 9/8, 12/8) count dotted quarters: `mainBeats` (2/3/4), "1 la li" counts, BPM shown as ♩.
  (`grooveBpm` / `setTempo` / `bpmText`), click and count-in on the dotted quarter (`playable` sets
  the engine's optional `metronomeBeatQuarters`). The URL `Tempo` stays quarter notes (♩. = 60 is
  `Tempo=90`), so links play the same in the classic editor. Song and Practice tempos count beats too.
- `engine.js` — adapter over `GrooveUtils`: overrides `getTempo`/`getSwing` and the
  `midiEventCallbacks` (no classic player widget). `position()` reads the MIDI clock.
- `app.js` — UI controller. The editor always edits one **library record**; edits autosave to
  IndexedDB (400 ms debounce) and are stashed synchronously in `localStorage` first, recovered on
  next launch (iOS can kill a backgrounded PWA mid-write). URL = groove query + `#g=<record id>`:
  reload reopens the record; a link without `#g` is imported as a new record.
- `library.js` — pure My Grooves logic: versioned records `{schemaVersion, id, name, folder,
query, createdAt, updatedAt}` whose content is the Groove Scribe query; search/folders; JSON
  backup (`kind: 'groove-studio-backup'`) and merge-restore (newer `updatedAt` wins, never deletes).
- `storage.js` — IndexedDB store (`groove-studio` db, `grooves` store) + in-memory fallback.
- `libraryView.js` — My Grooves tab DOM (list, action sheet `<dialog>`, import, backup/restore).
- `practice.js` — pure Practice logic: per-groove settings (`record.practice`, saved without bumping
  `updatedAt`; `storedPractice` keeps only the values the user set, so the rest follow the groove:
  its tempo, and a range "to the end" picks up added measures), tempo stages for automatic speed-up, progress by completed loop, the practice copy
  of the groove (measure range, tempo, click), beat-from-position, stepped tempo chart SVG.
- `practiceView.js` — Practice tab DOM. Practice plays the open groove; its name opens a list of
  My Grooves (songs left out), and the pick becomes the open groove (editor too). My Grooves' ⋯
  menu also has "Practice". Tempo steps are applied in the engine's `'loop'` event
  (fired before the next loop's MIDI loads); count-in is a separate count-in MIDI loaded first
  (`engine.countInMeasures`, `engine.inCountIn`). Beat pads follow the MIDI clock — the precise
  Web Audio-clock sync is deferred to a later version.
- `pdf.js` — pure minimal PDF writer: A4 pages that are each one JPEG (so any script in a groove
  name prints without embedding fonts, and no PDF library is bundled).
- `exportPdf.js` — draws the PDF pages on 200-dpi canvases: name and info line on page 1, notation
  (`PRINT_MEASURES_PER_LINE` = 4 measures per line, short last line not stretched, via
  `createABCFromGrooveData`'s optional `{ measuresPerLine, stretchLast }`; abc2svg returns one
  `<svg>` per line, and a line never splits across pages), footer with page numbers ("1/3").
- `files.js` — share sheet or download; `'needs-tap'` when Safari refuses `navigator.share`
  after the async work, and the app shows a "PDF ready" sheet whose tap shares it.
- `gridView.js` — the tap-to-edit grid markup, shared by the editor and the song page.

#### Songs (`song.html`, `songApp.js`)

A wide (laptop-first, still usable on a phone) page for whole songs, opened from My Grooves
(`+ New song`) as `song.html#s=<record id>`; `studio.html#view=library` goes back.

- A song is a library record with `kind: 'song'` and a `song` object instead of `query`
  (`isSong`, `createSongRecord` in `library.js`; backups carry and validate songs). The groove
  editor never opens one.
- `song.js` (pure): a song is **parts** (name, played ×1–×4) of **blocks** of 1–2 measures; each
  block's notes are a Groove Scribe query, so grooveModel ops work on it. One tempo / meter /
  note value per song. `writtenGroove` (each part once, for the sheet) and `playedGroove`
  (with repeats, for playback) join blocks with `concatGrooves`.
- The sheet: `songSheet.js` renders `writtenGroove` one measure per line, then `songAbc` regroups
  it: on screen each part starts a line, `perLine` measures per line (4 on a wide screen, 2 on a
  phone); the PDF (`continuous: true`) fills every line with 4 measures, so a part may start inside
  a line. `|:`…`:|` around a part played ×2 (its `|:` replaces the barline before it; `:|` then `|:`
  becomes `::`); ×3+ has no repeat signs but `||` at its end, as has the last part. Text over a
  part's first bar is abc2svg `"@x,y"` annotations in the Stickings voice, so it starts at the
  staff's left (`TEXT_X` offsets per line start) or at the bar inside a line: "Play Nx" on top,
  then the tempo ("♩ = 80", first part only, `song.showTempo`, the "Tempo on sheet" toggle) and
  the part name (italic, `%%setfont-1`), lifted a row over any sticking in the first measure. On
  a ×2 part the text goes on the first note after the `|:` (abc2svg drops text before a `|:` that
  follows a `:|`). `sheetLines` predicts which line each measure lands on (click-to-select,
  playhead).
- Playback plays the song once (stops on the engine's `'loop'` event) or loops the selected part;
  the engine's note highlighting is turned off (it maps written, not played, notes).
- The song editor's grid is the whole kit (`SONG_LANES`): Crash L / Crash R (own lanes, URL `C1` /
  `C2`, `grooveData.crashes_array`, MIDI 57 / 55), Ride (shares the hi-hat line: `only` / `yields`),
  hi-hat, snare, kick, Tom 1–3, Floor tom. The groove editor's Full kit is Tom 1, Tom 2, Floor tom.
  T2/T3 and C1/C2 are written to the URL only when they hold notes, and the crash lanes join the
  ABC/MIDI only then, so existing grooves render byte-identically. Sample credits:
  `soundfont/NewDrumSamples/CREDITS.md`.

### Tests

- `tests/` — Vitest (jsdom). Subdirs per subject (`groove_utils/`, `groove_writer/`,
  `groove_display/`). Legacy source is loaded via `tests/helpers/` shims. See `tests/README.md`.
- `tests-e2e/` — Playwright (Chromium). `golden-master.spec.js` snapshots SVG+MIDI for a
  groove corpus; `fixtures.js` blocks non-localhost requests for hermetic runs. Snapshots
  are committed for Linux (CI) only; on macOS, generate local `*-darwin.*` baselines from
  unchanged code with `--update-snapshots`, compare, and don't commit them.

## Conventions & gotchas

- **Adding a new `js/*.js` ES module:** add it to the module-files list in
  `eslint.config.js` (else "import/export only allowed with sourceType: module").
  App source is otherwise treated as classic scripts. `tsconfig.json` `include` lists
  only the big files; small modules are checked transitively.
- **Native modules run deferred**, so parse-time `document.write` is gone — DOM is built
  in `main.js` / inline module scripts. Use `import.meta.url` (not `document.currentScript`,
  which is null in modules) for locating the script's own path.
- Extraction pattern used throughout: move code to a new module, leave a **same-name
  delegating wrapper** in the original file so call sites stay untouched; verify byte-identical
  output via the golden master.
- Grid state is read back from **rendered CSS color** — the note setters (still in GrooveWriter)
  paint a cell, the `gridState` readers compare its color against the shared
  `constant_*_on_color_rgb` values in `constants.js` (setters paint the hex form; the browser
  normalizes it to rgb on readback).
- Vendored globals (don't redefine): `Midi`, `MIDI`, `Abc`, `Share`, `ShareButton`, `Pablo`.

## Refactor status (strangler-fig, ES-module migration)

Steps 1–3 complete: native ESM (no build); pure core extracted; `grooveData` contract
formalized. **Step 4 (decomposing GrooveWriter) is paused** with the high-value cuts done —
`permutations.js`, `viewHtml.js`, and the full `gridState.js` read layer are extracted, taking
`groove_writer.js` from ~5,800 → ~3,870 lines. The remainder is mostly irreducible
controller/event-handler/DOM-write glue. If resumed, candidate cuts: the UI→grooveData
**bridge** (`grooveDataFromClickableUI` / `createMidiUrlFromClickableUI` — top-of-graph, needs a
ctx-bag) or the note **setters** (`set_*_state`, the DOM-**write** counterpart to `gridState`).
