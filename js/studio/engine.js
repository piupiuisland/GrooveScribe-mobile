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

export class StudioEngine {
  constructor() {
    this.gu = new GrooveUtils();
    /** @type {import('../grooveData.js').GrooveData | null} */
    this.groove = null;
    this.ready = false;
    this.playing = false;
    this.listeners = { ready: [], play: [], stop: [] };

    const gu = this.gu;
    gu.getTempo = () => (this.groove ? this.groove.tempo : 80);
    gu.getSwing = () => (this.groove ? this.groove.swingPercent : 0);

    const callbacks = gu.midiEventCallbacks;
    callbacks.loadMidiDataEvent = () => {
      if (!this.groove) return;
      gu.loadMIDIFromURL(gu.create_MIDIURLFromGrooveData(this.groove));
      callbacks.noteHasChangedSinceLastDataLoad = false;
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
      this.emit('stop');
    };
    callbacks.pauseEvent = callbacks.stopEvent;
    callbacks.repeatChangeEvent = () => {};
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

  /** Render the groove as sheet music; returns the SVG markup. */
  renderSvg(gd, width) {
    this.gu.setGrooveData(gd);
    // The studio shows the title in its own name field, not above the staff.
    const abc = this.gu.createABCFromGrooveData(
      { ...gd, title: '', author: '', comments: '' },
      width
    );
    return this.gu.renderABCtoSVG(abc).svg;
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
