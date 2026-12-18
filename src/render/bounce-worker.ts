// The bounce-light bake worker, inlined and started from a blob as a classic worker. On Open Web Arcade the game
// runs with an opaque origin, where a worker loaded from the game's own URL or a module worker cannot start, and
// the bake then fell back to the main thread (a few hundred milliseconds of stalls per rebake). A classic worker
// from a blob starts there and everywhere else.
import BounceWorker from '../three-kit/bounce-light/worker.ts?worker&inline';

export function createBounceWorker(): Worker | null {
  try {
    return new BounceWorker();
  } catch {
    return null;
  }
}
