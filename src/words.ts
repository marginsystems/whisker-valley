import { uiSpring } from './util.ts';

/** A change waits this long after the one before it when the words are set every frame. */
const SETTLE_MS = 160;

/**
 * Words that change without a jump: the old ones fade where they stand, the new ones rise in, and the box behind them
 * springs to its new size. The old words keep an element of their own, so a change during a change is smooth too.
 */
export class Words {
  text: string;
  private box: HTMLElement;
  private seen: HTMLElement;
  private now: HTMLElement;
  private changedAt = -1e9;

  /** `seen` is the element that fades in and out around the words: while it is out of sight they just change. */
  constructor(box: HTMLElement, seen = box) {
    this.box = box;
    this.seen = seen;
    this.text = box.textContent!.trim();
    this.now = this.line();
    box.classList.add('words');
    box.replaceChildren(this.now);
  }

  /** For words that are set every frame: a flicker between two of them does not pile up. */
  follow(text: string): void {
    if (text !== this.text && performance.now() - this.changedAt > SETTLE_MS) this.set(text);
  }

  set(text: string): void {
    if (text === this.text) return;
    const { box } = this, old = this.now, look = getComputedStyle(box);
    this.text = text;
    this.changedAt = performance.now();
    this.now = this.line();
    if (Number(getComputedStyle(this.seen).opacity) < 0.05) { box.replaceChildren(this.now); return; }

    const from = { width: look.width, height: look.height };
    old.classList.add('old');
    old.ariaHidden = 'true';
    box.append(this.now);
    for (const a of box.getAnimations()) if (a.id === 'words') a.cancel();
    const to = { width: look.width, height: look.height };
    const spring = uiSpring();
    if (from.width !== to.width || from.height !== to.height) box.animate([from, to], { ...spring, id: 'words' });
    this.now.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], spring);
    old.animate([{ opacity: getComputedStyle(old).opacity }, { opacity: 0 }], { duration: 140, easing: 'ease-in', fill: 'forwards' })
      .onfinish = () => old.remove();
  }

  private line(): HTMLElement {
    const el = document.createElement('span');
    el.textContent = this.text;
    return el;
  }
}
