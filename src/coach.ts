import type { SpellKind } from './hand/gestures.ts';
import { FEW } from './landmarks.ts';

type Step = 'move' | 'look' | SpellKind | 'chain' | 'landmarks';
export type PlayStyle = 'mouse' | 'hand' | 'touch';
interface Tip { step: Step; key: string; text: string }

const CHAIN: Tip = { step: 'chain', key: 'Chain', text: 'Keep breaking things without a pause' };
const GOAL: Tip = { step: 'landmarks', key: 'Landmarks', text: 'Bring down every one in the valley' };
/** What a first visit starts with, in this order. */
const FIRST: Record<PlayStyle, Tip[]> = {
  mouse: [
    { step: 'move', key: 'W A S D', text: 'Walk, and look with the mouse' },
    { step: 'fireball', key: 'Right click', text: 'Throw a fireball at the town' },
    { step: 'cleave', key: 'Hold left click', text: 'Drag a line, let go to slice' },
    { step: 'meteor', key: '4 or Q', text: 'Call down a meteor' },
    CHAIN, GOAL,
  ],
  hand: [
    { step: 'fireball', key: 'Point ☝', text: 'Hold it, then flick forward for a fireball' },
    { step: 'cleave', key: 'Pinch 👌', text: 'Drag a wide line, let go to slice' },
    { step: 'move', key: 'Other hand', text: 'Pinch and drag to walk' },
    { step: 'meteor', key: 'Fist ✊', text: 'Hold it, then slam down for a meteor' },
    CHAIN, GOAL,
  ],
  touch: [
    { step: 'move', key: 'Left thumb', text: 'Drag to walk to the town' },
    { step: 'look', key: 'Right thumb', text: 'Drag to look around' },
    { step: 'fireball', key: 'Flame', text: 'Tap it to throw a fireball' },
    { step: 'cleave', key: 'Blade', text: 'Hold it, drag a line, let go to slice' },
    { step: 'meteor', key: 'Meteor', text: 'Tap it to call one down' },
    CHAIN, GOAL,
  ],
};
/** What comes after that, with some quiet before each one: only what this player has never done, so the first tips can come back too. */
const LATER: Record<PlayStyle, Tip[]> = {
  mouse: [
    GOAL,
    { step: 'push', key: '3 or E', text: 'Push away everything in front of you, cats too' },
    { step: 'bolt', key: '6 or G', text: 'Lightning jumps around, and puffs up cats' },
    { step: 'zenith', key: 'Hold 5 or F', text: 'Raise a small sun, let go to throw it' },
    { step: 'blackhole', key: '7 or B', text: 'Open a black hole and walk into it' },
  ],
  hand: [
    GOAL,
    { step: 'push', key: 'Open palm 🖐', text: 'Hold it, then push at the camera' },
    { step: 'bolt', key: 'Horns 🤘', text: 'Hold the sign, then flick for lightning' },
    { step: 'zenith', key: 'Peace ✌', text: 'Hold it to raise a sun, let go to throw it' },
    { step: 'blackhole', key: 'Thumbs up 👍', text: 'Hold it for a black hole, then walk in' },
  ],
  touch: [
    GOAL,
    { step: 'push', key: 'Waves', text: 'Tap them to push everything away, cats too' },
    { step: 'bolt', key: 'Bolt', text: 'Tap it: lightning, and puffed-up cats' },
    { step: 'zenith', key: 'Sun', text: 'Hold it to charge, let go to throw it' },
    { step: 'blackhole', key: 'Black hole', text: 'Tap it, then walk into it' },
  ],
};
/** Every landmark is down: the way to a new valley. */
const WAY_ON: Record<PlayStyle, Tip> = {
  mouse: { step: 'blackhole', key: '7 or B', text: 'Walk into a black hole for a new world, or press R to rebuild' },
  hand: { step: 'blackhole', key: 'Thumbs up 👍', text: 'Hold it, then walk in for a new world' },
  touch: { step: 'blackhole', key: 'Black hole', text: 'Tap it, then walk in for a new world' },
};
/** Casting by hand is learned separately from playing with a mouse or by touch. */
const DONE_KEY: Record<PlayStyle, string> = { mouse: 'whisker-valley.coached', touch: 'whisker-valley.coached', hand: 'whisker-valley.coached.hand' };
/** What this browser has seen done, so that it is not suggested again. */
const KNOWN_KEY: Record<PlayStyle, string> = { mouse: 'whisker-valley.known', touch: 'whisker-valley.known', hand: 'whisker-valley.known.hand' };
/** A tip nobody follows steps aside after this many seconds of play, and a line with nothing to do after fewer. */
const PATIENCE = 18;
const READ = 9;
/** Seconds of play without a line before each of the later ones, and before the first of them on a later visit. */
const QUIET = 14;
const SOON = 4;
const FADE = 0.3;

const read = (key: string): string => { try { return localStorage.getItem(key) ?? ''; } catch { return ''; /* storage blocked: teach every visit */ } };
const write = (key: string, value: string): void => { try { localStorage.setItem(key, value); } catch { /* storage blocked */ } };

/** One line at the bottom of the screen: the first things to do, then what else there is, and what is left of the valley. */
export class Coach {
  private el = document.getElementById('coach')!;
  private keyEl = this.el.querySelector('b')!;
  private textEl = this.el.querySelector('span')!;
  private style: PlayStyle | null = null;
  private later: Tip[] = [];
  private done = new Set<Step>();
  private known = new Set<string>();
  /** The first tips were all followed, or passed by, on this visit or an earlier one. */
  private started = false;
  private few: Tip | null = null;
  private flat = false;
  private shown: Tip | null = null;
  private shownFor = 0;
  private shownOn = false;
  private playing = false;
  private gap = 0;
  private quiet = SOON;

  start(style: PlayStyle): void {
    if (style === this.style) return;
    this.style = style;
    this.later = [...LATER[style], ...FIRST[style]];
    this.done.clear();
    this.shown = null;
    this.shownOn = false;
    this.gap = FADE;
    this.quiet = SOON;
    this.el.classList.remove('on');
    this.started = read(DONE_KEY[style]) === '1';
    this.known = new Set(read(KNOWN_KEY[style]).split(',').filter(Boolean));
  }

  did(step: Step): void {
    this.done.add(step);
    if (!this.style || this.known.has(step)) return;
    this.known.add(step);
    write(KNOWN_KEY[this.style], [...this.known].join(','));
  }

  /** Which landmarks still stand. The last few are named; once there are none, the way on stays until some do again. */
  stands(left: string[]): void {
    this.flat = left.length === 0;
    this.few = left.length > 0 && left.length <= FEW
      ? { step: 'landmarks', key: `${left.length} left`, text: left.map((name, i) => (i ? name.toLowerCase() : name)).join(', ') }
      : null;
  }

  /** The spell the line on the screen is about. */
  get spell(): SpellKind | null {
    const step = this.playing ? this.shown?.step : null;
    return !step || step === 'move' || step === 'look' || step === 'chain' || step === 'landmarks' ? null : step;
  }

  /** What should be on the screen now. */
  private wanted(): Tip | null {
    if (this.flat) return WAY_ON[this.style!];
    if (this.few) return this.few;
    const first = this.started ? undefined : FIRST[this.style!].find((t) => !this.done.has(t.step));
    if (first || this.quiet > 0) return first ?? null;
    return this.later.find((t) => !this.done.has(t.step) && !this.known.has(t.step)) ?? null;
  }

  /** It was up long enough. */
  private pass(tip: Tip): void {
    if (tip === this.few) this.few = null;
    else if (tip.step === 'landmarks') this.did('landmarks');
    else this.done.add(tip.step);
  }

  update(dt: number, playing: boolean): void {
    if (!this.style) return;
    this.playing = playing;
    const on = playing && this.shown !== null;
    if (on !== this.shownOn) {
      this.shownOn = on;
      this.el.classList.toggle('on', on);
    }
    if (!playing) return;
    if (!this.started && FIRST[this.style].every((t) => this.done.has(t.step))) {
      this.started = true;
      write(DONE_KEY[this.style], '1');
    }
    const { shown } = this;
    if (shown) {
      this.shownFor += dt;
      if (this.shownFor > (shown.step === 'landmarks' ? READ : PATIENCE)) this.pass(shown);
      // Leave a followed tip up long enough to read, then fade it before the next one's words go in.
      if (this.wanted() === shown || this.shownFor < 0.9) return;
      this.shown = null;
      this.gap = FADE;
      this.quiet = QUIET;
      return;
    }
    this.gap -= dt;
    this.quiet -= dt;
    const next = this.gap > 0 ? null : this.wanted();
    if (!next) return;
    this.shown = next;
    this.shownFor = 0;
    this.keyEl.textContent = next.key;
    this.textEl.textContent = next.text;
  }
}
