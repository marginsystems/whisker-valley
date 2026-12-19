/** Abort a wait even when the browser API itself doesn't accept a signal.
 * Dispose late results (e.g. permission granted after returning to mouse play). */
export async function waitFor<T>(
  task: Promise<T>, signal: AbortSignal, dispose?: (value: T) => void,
): Promise<T> {
  let cancel!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
  });
  try {
    return await Promise.race([task, cancelled]);
  } catch (error) {
    if (signal.aborted && dispose) void task.then(dispose, () => {});
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

/** A cold arcade asset can stall while a second request hits the edge cache.
 * Give the retry longer for genuinely slow connections. Bound body reads too. */
export async function download(url: string, signal: AbortSignal, retry: () => void): Promise<ArrayBuffer> {
  for (const ms of [15000, 60000]) {
    const attempt = AbortSignal.any([signal, AbortSignal.timeout(ms)]);
    try {
      const response = await fetch(url, { signal: attempt });
      if (!response.ok) throw new Error('Download failed');
      return await response.arrayBuffer();
    } catch {
      signal.throwIfAborted();
      if (ms === 15000) retry();
    }
  }
  throw new Error('Hand tracker download failed. Check your connection and try again.');
}
