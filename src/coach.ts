import type { SpellKind } from './hand/gestures.ts';

type Step = 'move' | 'look' | SpellKind | 'chain';
export type PlayStyle = 'mouse' | 'hand' | 'touch';
interface Tip { step: Step; key: string; text: string }

const MOUSE: Tip[] = [
  { step: 'move', key: 'W A S D', text: 'Walk, and look with the mouse' },
  { step: 'fireball', key: 'Right click', text: 'Throw a fireball at the town' },
  { step: 'cleave', key: 'Hold left click', text: 'Drag a line, let go to slice' },
  { step: 'meteor', key: 'Q', text: 'Call down a meteor' },
  { step: 'chain', key: 'Chain', text: 'Keep breaking things without a pause' },
];
const HAND: Tip[] = [
  { step: 'fireball', key: 'Point', text: 'Hold it, then flick forward for a fireball' },
  { step: 'cleave', key: 'Pinch', text: 'Drag a wide line, let go to slice' },
  { step: 'move', key: 'Other hand', text: 'Pinch and drag to walk' },
  { step: 'meteor', key: 'Fist', text: 'Hold it, then slam down for a meteor' },
  { step: 'chain', key: 'Chain', text: 'Keep breaking things without a pause' },
];
const TOUCH: Tip[] = [
  { step: 'move', key: 'Left thumb', text: 'Drag to walk to the town' },
  { step: 'look', key: 'Right thumb', text: 'Drag to look around' },
  { step: 'fireball', key: 'Flame', text: 'Tap it to throw a fireball' },
  { step: 'cleave', key: 'Blade', text: 'Hold it, drag a line, let go to slice' },
  { step: 'meteor', key: 'Meteor', text: 'Tap it to call one down' },
  { step: 'chain', key: 'Chain', text: 'Keep breaking things without a pause' },
];
const TIPS: Record<PlayStyle, Tip[]> = { mouse: MOUSE, hand: HAND, touch: TOUCH };
/** Casting by hand is learned separately from playing with a mouse or by touch. */
const DONE_KEY: Record<PlayStyle, string> = { mouse: 'wizard.coached', touch: 'wizard.coached', hand: 'wizard.coached.hand' };
/** A tip nobody follows steps aside after this many seconds of play. */
const PATIENCE = 18;
const FADE = 0.3;

/** One line at the bottom of the screen that teaches the first things to do, once per browser. */
export class Coach {
  private el = document.getElementById('coach')!;
  private keyEl = this.el.querySelector('b')!;
  private textEl = this.el.querySelector('span')!;
  private style: PlayStyle | null = null;
  private tips: Tip[] = [];
  private done = new Set<Step>();
  private shown: Tip | null = null;
  private shownFor = 0;
  private gap = 0;
  private finished = false;

  start(style: PlayStyle): void {
    if (style === this.style) return;
    this.style = style;
    this.tips = TIPS[style];
    this.done.clear();
    this.shown = null;
    this.gap = FADE;
    this.el.classList.remove('on');
    this.finished = false;
    try { this.finished = localStorage.getItem(DONE_KEY[style]) === '1'; } catch { /* storage blocked: teach every visit */ }
  }

  did(step: Step): void { this.done.add(step); }

  update(dt: number, playing: boolean): void {
    if (this.finished || !this.style) return;
    this.el.classList.toggle('on', playing && this.shown !== null);
    if (!playing) return;
    if (this.shown) {
      this.shownFor += dt;
      if (this.shownFor > PATIENCE) this.done.add(this.shown.step);
      // Leave a followed tip up long enough to read, then fade it before the next one's words go in.
      if (!this.done.has(this.shown.step) || this.shownFor < 0.9) return;
      this.shown = null;
      this.gap = FADE;
      return;
    }
    this.gap -= dt;
    if (this.gap > 0) return;
    const next = this.tips.find((t) => !this.done.has(t.step));
    if (!next) {
      this.finished = true;
      try { localStorage.setItem(DONE_KEY[this.style], '1'); } catch { /* storage blocked */ }
      return;
    }
    this.shown = next;
    this.shownFor = 0;
    this.keyEl.textContent = next.key;
    this.textEl.textContent = next.text;
  }
}
