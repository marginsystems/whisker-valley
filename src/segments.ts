/**
 * A row of choices with one picked. The mark slides to the picked one; Tab reaches the row once and the arrow keys
 * move through it, as a screen reader expects of a radio group.
 */
export class Segments {
  private buttons: HTMLButtonElement[];
  private row: HTMLElement;

  constructor(row: HTMLElement, onPick: (value: string) => void) {
    this.row = row;
    this.buttons = [...row.querySelectorAll('button')];
    row.style.setProperty('--n', String(this.buttons.length));
    const pick = (b: HTMLButtonElement): void => { this.show(b.value); onPick(b.value); };
    for (const [i, b] of this.buttons.entries()) {
      b.addEventListener('click', () => pick(b));
      b.addEventListener('keydown', (e) => {
        const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[e.key];
        if (!step) return;
        const next = this.buttons[(i + step + this.buttons.length) % this.buttons.length]!;
        next.focus();
        pick(next);
      });
    }
  }

  show(value: string): void {
    for (const [i, b] of this.buttons.entries()) {
      const on = b.value === value;
      b.ariaChecked = String(on);
      b.tabIndex = on ? 0 : -1;
      if (on) this.row.style.setProperty('--at', String(i));
    }
  }
}
