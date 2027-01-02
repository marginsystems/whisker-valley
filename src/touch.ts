import type { Input } from './input.ts';

/** A device whose main pointer is a finger: no mouse to lock and no keys to press. */
export const touchFirst = (): boolean => matchMedia('(hover: none) and (pointer: coarse)').matches;

const REACH = 52;          // px of drag for a full push on the stick
const DEAD = 0.14;         // share of the reach a resting thumb may drift
const LOOK = 2.1;          // a thumb travels less than a mouse: scale its drag up to mouse pixels
const WALK_SIDE = 0.42;    // the left share of the screen that walks; the rest looks

/** Spell buttons that do more than fire on a tap. */
const HELD_KEY: Record<string, string> = { zenith: 'KeyF', jump: 'Space' };
const TAP_KEY: Record<string, string> = { fireball: 'Digit2', push: 'Digit3', meteor: 'Digit4', bolt: 'Digit6', blackhole: 'Digit7' };

/**
 * Phone and tablet controls: the left thumb walks with a stick that appears where it lands, the right thumb drags to
 * look, and the spell medallions are buttons. They drive the same keys, look and cut the mouse and keyboard do.
 */
export class TouchControls {
  /** Stick deflection, -1..1 each (x right, y down). */
  readonly stick = { x: 0, y: 0 };
  walking = false;
  looked = false;
  // No finger is null, not -1: an iPhone gives touches negative ids.
  private walkId: number | null = null;
  private lookId: number | null = null;
  private fromX = 0;
  private fromY = 0;
  private lastX = 0;
  private lastY = 0;
  private input: Input;

  constructor(input: Input, canvas: HTMLCanvasElement, stickEl: HTMLElement, buttons: HTMLElement, onTouch: () => void, signal?: AbortSignal) {
    this.input = input;
    const opts = signal ? { signal } : undefined;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      onTouch();
      if (!input.touch) return;
      if (e.clientX < innerWidth * WALK_SIDE && this.walkId === null) {
        this.walkId = e.pointerId;
        this.fromX = e.clientX;
        this.fromY = e.clientY;
        this.walking = true;
        stickEl.style.left = `${e.clientX}px`;
        stickEl.style.top = `${e.clientY}px`;
      } else if (this.lookId === null) {
        this.lookId = e.pointerId;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      } else return;
      this.hold(canvas, e.pointerId);
    }, opts);
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.walkId) this.push(e.clientX - this.fromX, e.clientY - this.fromY);
      else if (e.pointerId === this.lookId) {
        input.look((e.clientX - this.lastX) * LOOK, (e.clientY - this.lastY) * LOOK);
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.looked = true;
      }
    }, opts);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(type, (e) => this.lift(e.pointerId), opts);
    // Two quick taps would zoom the page.
    canvas.addEventListener('touchend', (e) => { if (input.touch) e.preventDefault(); }, signal ? { passive: false, signal } : { passive: false });
    for (const el of buttons.querySelectorAll<HTMLElement>('[data-spell]')) this.wire(el, el.dataset['spell']!, signal);
  }

  /** Let go of everything: the menu opened, or the page lost focus. */
  reset(): void {
    this.lift(this.walkId);
    this.lift(this.lookId);
    for (const code of Object.values(HELD_KEY)) this.input.release(code);
    this.input.cancelCut();
  }

  private push(dx: number, dy: number): void {
    const len = Math.hypot(dx, dy), k = Math.min(1, len / REACH);
    const force = k < DEAD ? 0 : (k - DEAD) / (1 - DEAD);
    this.stick.x = len ? (dx / len) * force : 0;
    this.stick.y = len ? (dy / len) * force : 0;
  }

  private lift(id: number | null): void {
    if (id === null) return;
    if (id === this.walkId) { this.walkId = null; this.walking = false; this.stick.x = this.stick.y = 0; }
    if (id === this.lookId) this.lookId = null;
  }

  private hold(el: HTMLElement, id: number): void {
    try { el.setPointerCapture(id); } catch { /* the finger already left */ }
  }

  private wire(el: HTMLElement, spell: string, signal?: AbortSignal): void {
    const { input } = this;
    const opts = signal ? { signal } : undefined;
    let id: number | null = null, x = 0, y = 0;
    el.addEventListener('pointerdown', (e) => {
      if (!input.touch || id !== null) return;
      e.preventDefault();
      id = e.pointerId;
      x = e.clientX;
      y = e.clientY;
      this.hold(el, e.pointerId);
      el.classList.add('held');
      if (spell === 'cleave') input.beginCut();
      else input.press(HELD_KEY[spell] ?? TAP_KEY[spell]!);
    }, opts);
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id || spell !== 'cleave') return;
      input.dragCut((e.clientX - x) * LOOK, (e.clientY - y) * LOOK);
      x = e.clientX;
      y = e.clientY;
    }, opts);
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== id) return;
      id = null;
      el.classList.remove('held');
      if (spell === 'cleave') { if (e.type === 'pointerup') input.endCut(); else input.cancelCut(); } else input.release(HELD_KEY[spell] ?? TAP_KEY[spell]!);
    };
    el.addEventListener('pointerup', end, opts);
    el.addEventListener('pointercancel', end, opts);
    el.addEventListener('lostpointercapture', end, opts);
    el.addEventListener('contextmenu', (e) => e.preventDefault(), opts);
  }
}
