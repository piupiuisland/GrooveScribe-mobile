// Groove Studio engine adapter.
//
// Drives the existing Groove Scribe engine (GrooveUtils: abc2svg notation,
// jsmidgen + MIDI.js playback) from studio state instead of from the classic
// editor's DOM. GrooveUtils normally reads tempo/swing from its own player
// widgets and updates them from MIDI callbacks; here those hooks are pointed at
// the current GrooveData and at plain listeners, and the classic player widget
// is never added to the page.
//
// Requires the vendored classic scripts (MIDI.js, abc2svg, jsmidgen, unmute)
// to be loaded by the page, exactly as for index.html.

import { GrooveUtils } from '../groove_utils.js';
import { beatQuarters, beamBeats, playable } from './grooveModel.js';

export class StudioEngine {
  constructor() {
    this.gu = new GrooveUtils();
    /** @type {import('../grooveData.js').GrooveData | null} */
    this.groove = null;
    this.ready = false;
    this.playing = false;
    this.listeners = { ready: [], play: [], stop: [], loop: [] };
    /** Count-in measures played before the groove when playback starts. */
    this.countInMeasures = 0;
    this.countInLeft = 0;
    /** True while the loaded MIDI is a count-in measure. */
    this.inCountIn = false;
    this.savedNoteMapping = null;

    const gu = this.gu;
    gu.getTempo = () => (this.groove ? this.groove.tempo : 80);
    gu.getSwing = () => (this.groove ? this.groove.swingPercent : 0);

    const callbacks = gu.midiEventCallbacks;
    callbacks.loadMidiDataEvent = (_root, playStarting) => {
      if (!this.groove) return;
      if (playStarting) this.countInLeft = this.countInMeasures;
      if (this.countInLeft > 0) {
        // A measure of clicks, loaded as its own loop; the groove follows.
        this.countInLeft--;
        this.setCountIn(true);
        gu.loadMIDIFromURL(
          gu.MIDI_build_midi_url_count_in_track(
            this.groove.numBeats,
            this.groove.noteValue,
            beatQuarters(this.groove)
          )
        );
        gu.midiNoteHasChanged(); // reload at the next repeat
        return;
      }
      if (this.inCountIn) {
        this.setCountIn(false);
        gu.resetMetronomeOptionsOffsetClickStartRotation();
      }
      gu.loadMIDIFromURL(gu.create_MIDIURLFromGrooveData(playable(this.groove)));
      callbacks.noteHasChangedSinceLastDataLoad = false;
    };
    // Fires at the end of every loop, before the next loop's MIDI is loaded,
    // so a listener can change the groove (e.g. its tempo) for the next loop.
    callbacks.notePlaying = (_root, type) => {
      if (type === 'complete') this.emit('loop');
    };
    callbacks.midiInitialized = () => {
      this.ready = true;
      this.emit('ready');
    };
    callbacks.playEvent = () => {
      this.playing = true;
      this.emit('play');
    };
    callbacks.stopEvent = () => {
      this.playing = false;
      this.setCountIn(false);
      this.emit('stop');
    };
    callbacks.pauseEvent = callbacks.stopEvent;
    callbacks.repeatChangeEvent = () => {};
  }

  // While count-in clicks play, the engine's note-highlighting would map them
  // onto the groove's notes; hide the mapping so nothing is highlighted.
  setCountIn(on) {
    if (on === this.inCountIn) return;
    this.inCountIn = on;
    if (on) {
      this.savedNoteMapping = this.gu.note_mapping_array;
      this.gu.note_mapping_array = null;
    } else {
      this.gu.note_mapping_array = this.savedNoteMapping ?? this.gu.note_mapping_array;
      this.savedNoteMapping = null;
    }
  }

  on(event, fn) {
    this.listeners[event].push(fn);
  }

  emit(event) {
    for (const fn of this.listeners[event]) fn();
  }

  /** Load the drum soundfont. Call once at startup; 'ready' fires when done. */
  init() {
    if (typeof MIDI === 'undefined') return;
    this.gu.oneTimeInitializeMidi();
  }

  /** Point playback at a groove. Takes effect at the next loop if playing. */
  setGroove(gd) {
    this.groove = gd;
    this.gu.setGrooveData(gd);
    this.gu.midiNoteHasChanged();
  }

  /**
   * Render the groove as sheet music; returns the SVG markup.
   * options.measuresPerLine: measures on each line (default: the engine's choice).
   */
  renderSvg(gd, width, options) {
    this.gu.setGrooveData(gd);
    // The studio shows the title in its own name field, not above the staff.
    const abc = this.gu.createABCFromGrooveData(
      { ...gd, title: '', author: '', comments: '' },
      width,
      { beamBeats: beamBeats(gd), ...options }
    );
    const svg = this.gu.renderABCtoSVG(abc).svg;
    if (this.inCountIn) {
      // keep highlighting off until the count-in ends (see setCountIn)
      this.savedNoteMapping = this.gu.note_mapping_array;
      this.gu.note_mapping_array = null;
    }
    return svg;
  }

  play() {
    if (!this.ready || !this.groove) return;
    this.gu.startMIDI_playback();
  }

  stop() {
    this.gu.stopMIDI_playback();
  }

  toggle() {
    if (this.playing) this.stop();
    else this.play();
  }

  /**
   * Playback position as a fraction (0–1) of the whole groove, read from the
   * MIDI player's clock; null when stopped. Drives the grid/beat highlight.
   */
  position() {
    if (!this.playing || typeof MIDI === 'undefined' || !MIDI.Player.endTime) return null;
    return Math.min(1, Math.max(0, MIDI.Player.currentTime / MIDI.Player.endTime));
  }
}
