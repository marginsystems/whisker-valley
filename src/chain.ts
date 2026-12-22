/** The shatter chain: every piece broken without a pause longer than CHAIN_GAP adds to one number, and the best one is the score. */
export const CHAIN_GAP = 2.4;
/** A chain can run for minutes, so a new best is sent while it runs, at most this often (seconds). */
const CHECKPOINT_EVERY = 2;
/** Small knocks (one fence plank) are not worth showing. */
export const CHAIN_MIN = 4;

export class ShatterChain {
  count = 0;
  best: number;
  /** True from the moment this chain passes the old best until it ends. */
  isBest = false;
  private report: (score: number, running: boolean) => void;
  private until = 0;
  private sent = 0;
  private sentAt = -Infinity;
  /** The last report was a checkpoint: the arcade holds those back, so the end of the chain has to confirm it. */
  private unconfirmed = false;

  constructor(best: number, report: (score: number, running: boolean) => void) {
    this.best = best;
    this.report = report;
  }

  /** True when the next piece starts a new chain. */
  expired(now: number): boolean {
    return now > this.until;
  }

  add(pieces: number, now: number): void {
    if (pieces <= 0) return;
    if (this.expired(now)) this.update(now); // a break in the frame the gap ran out: finish the old chain first
    this.count += pieces;
    this.until = now + CHAIN_GAP;
    if (this.count >= CHAIN_MIN && this.count > this.best) {
      this.best = this.count;
      this.isBest = true;
    }
  }

  /** Call every frame. Returns the finished chain once, when it ends. */
  update(now: number): number {
    if (this.count === 0) return 0;
    const over = this.expired(now);
    // Every report beats the last one of this visit. It may be below the saved best: the board keeps the higher score, and it may not have the old one.
    const better = this.count > this.sent;
    const send = over ? better || this.unconfirmed : better && this.isBest && now - this.sentAt >= CHECKPOINT_EVERY;
    if (this.count >= CHAIN_MIN && send) {
      this.sent = this.count;
      this.sentAt = now;
      this.unconfirmed = !over;
      this.report(this.count, !over);
    }
    if (!over) return 0;
    const done = this.count;
    this.count = 0;
    this.isBest = false;
    return done;
  }
}
