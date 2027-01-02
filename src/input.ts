/** Keyboard, mouse look, pointer lock, and precision hold-drag Cleave cutting. */
export interface MouseClick {
  button: number;
  dx: number;
  dy: number;
  /** True when the player held left mouse and dragged a precision cut line in time-slow. */
  drawn?: boolean;
  fromNdc?: { x: number; y: number };
  toNdc?: { x: number; y: number };
}

export class Input {
  keys = new Set<string>();
  dx = 0;
  dy = 0;
  locked = false;
  /** Played by touch: looking around needs no pointer lock. */
  touch = false;
  /** When the mouse was last asked for and refused: until it is given, looking around needs a click. */
  refusedAt = 0;
  /** Live mouse-drawn Cleave cut in screen pixels (null unless holding & dragging LMB). */
  mouseCut: { from: { x: number; y: number }; to: { x: number; y: number } } | null = null;

  private pressed = new Set<string>();
  private clicks: MouseClick[] = [];
  private leftDown = false;
  private leftDownAt = 0;
  private cutX = 0;
  private cutY = 0;
  private drawing = false;
  private recentX: number[] = [];
  private recentY: number[] = [];
  private playing = false;
  private asks = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;

  private canvas: HTMLCanvasElement;
  private signal: AbortSignal | undefined;

  constructor(canvas: HTMLCanvasElement, signal?: AbortSignal) {
    this.canvas = canvas;
    this.signal = signal;
    const opts = signal ? { signal } : undefined;
    signal?.addEventListener('abort', () => {
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }, { once: true });
    addEventListener('keydown', (e) => {
      // Arrows and Space must never scroll the page around the game. On the menu Space presses the button in focus.
      const button = e.target instanceof HTMLButtonElement && !this.playing;
      if (e.code.startsWith('Arrow') || (e.code === 'Space' && !button) || (e.code === 'Tab' && this.playing)) e.preventDefault();
      if (e.repeat || !this.playing) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
    }, opts);
    addEventListener('keyup', (e) => this.keys.delete(e.code), opts);
    addEventListener('blur', () => { this.keys.clear(); this.cancelCut(); }, opts);
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      if (this.leftDown && this.dragCut(e.movementX, e.movementY)) return; // lock view while aiming the precision cut line
      this.dx += e.movementX;
      this.dy += e.movementY;
      this.recentX.push(e.movementX);
      this.recentY.push(e.movementY);
      if (this.recentX.length > 6) { this.recentX.shift(); this.recentY.shift(); }
    }, opts);
    canvas.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) {
        this.beginCut();
      } else {
        const dragX = this.recentX.reduce((a, b) => a + b, 0);
        const dragY = this.recentY.reduce((a, b) => a + b, 0);
        this.clicks.push({ button: e.button, dx: dragX, dy: dragY });
      }
    }, opts);
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.endCut();
    }, opts);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opts);
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (this.locked) this.refusedAt = 0; else this.cancelCut();
    }, opts);
    // Chrome refuses the mouse for a second after Esc, so Continue has to ask a few times.
    document.addEventListener('pointerlockerror', () => {
      if (this.asks > 0 && !this.signal?.aborted) {
        clearTimeout(this.retryTimer);
        this.retryTimer = setTimeout(() => {
          this.retryTimer = undefined;
          if (!this.signal?.aborted) this.ask();
        }, 450);
      } else {
        this.refusedAt ||= performance.now();
      }
    }, opts);
  }

  /** Keys and clicks count while playing, not on the menu. */
  get active(): boolean { return this.playing; }
  set active(on: boolean) {
    this.playing = on;
    this.asks = 0;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.refusedAt = 0;
    this.keys.clear();
    this.pressed.clear();
    this.clicks = [];
    this.cancelCut();
  }

  /** Start aiming a Cleave cut: the mouse button or the Cleave button went down. */
  beginCut(): void {
    this.leftDown = true;
    this.leftDownAt = performance.now();
    this.cutX = 0;
    this.cutY = 0;
    this.drawing = false;
    this.mouseCut = null;
  }

  /** Stretch the cut line; true once a line is being drawn. */
  dragCut(dx: number, dy: number): boolean {
    if (!this.leftDown) return false; // let go of by the menu while the thumb stayed down
    this.cutX += dx;
    this.cutY += dy;
    const dist = Math.hypot(this.cutX, this.cutY);
    if (!this.drawing && (dist > 14 || performance.now() - this.leftDownAt > 120)) this.drawing = true;
    if (!this.drawing) return false;
    const cx = innerWidth * 0.5, cy = innerHeight * 0.5;
    const halfX = Math.max(-innerWidth * 0.44, Math.min(innerWidth * 0.44, this.cutX * 0.65));
    const halfY = Math.max(-innerHeight * 0.44, Math.min(innerHeight * 0.44, this.cutY * 0.65));
    this.mouseCut = {
      from: { x: cx - halfX, y: cy - halfY },
      to: { x: cx + halfX, y: cy + halfY },
    };
    return true;
  }

  /** Let the cut go: along the drawn line, or a quick slash when nothing was drawn. */
  endCut(): void {
    if (!this.leftDown) return;
    this.leftDown = false;
    if (this.drawing && this.mouseCut) {
      const { from, to } = this.mouseCut;
      const dx = to.x - from.x, dy = to.y - from.y;
      const fromNdc = { x: (from.x / innerWidth) * 2 - 1, y: 1 - (from.y / innerHeight) * 2 };
      const toNdc = { x: (to.x / innerWidth) * 2 - 1, y: 1 - (to.y / innerHeight) * 2 };
      this.clicks.push({ button: 0, dx, dy, drawn: true, fromNdc, toNdc });
    } else {
      // A tap has no motion of its own; the history is the mouse's, maybe from before a finger took over.
      const dragX = this.touch ? 0 : this.recentX.reduce((a, b) => a + b, 0);
      const dragY = this.touch ? 0 : this.recentY.reduce((a, b) => a + b, 0);
      this.clicks.push({ button: 0, dx: dragX, dy: dragY });
    }
    this.drawing = false;
    this.mouseCut = null;
  }

  cancelCut(): void {
    this.leftDown = false;
    this.drawing = false;
    this.mouseCut = null;
  }

  lock(): void {
    this.asks = 4;
    this.ask();
  }

  private ask(): void {
    if (this.locked || !this.playing) return;
    this.asks--;
    try {
      const r = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch(() => { /* pointerlockerror says so too, in every browser */ });
    } catch { this.refusedAt ||= performance.now(); /* not available in this context */ }
  }

  look(dx: number, dy: number): void {
    this.dx += dx;
    this.dy += dy;
  }

  press(code: string): void {
    this.keys.add(code);
    this.pressed.add(code);
  }

  release(code: string): void { this.keys.delete(code); }

  held(...codes: string[]): boolean { return codes.some((c) => this.keys.has(c)); }

  wasPressed(code: string): boolean { return this.pressed.has(code); }

  takeClicks(): MouseClick[] {
    const c = this.clicks;
    this.clicks = [];
    return c;
  }

  endFrame(): void {
    this.dx = 0;
    this.dy = 0;
    this.pressed.clear();
  }
}
