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

/** The bytes of a response, saying how many have arrived as they come in. */
async function readBody(response: Response, got: (bytes: number) => void): Promise<ArrayBuffer> {
  if (!response.body) return response.arrayBuffer();
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      size += value.byteLength;
      got(size);
    }
  } finally {
    reader.releaseLock();
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.byteLength; }
  return all.buffer;
}

/** A cold arcade asset can stall while a second request hits the edge cache.
 * Give the retry longer for genuinely slow connections. Bound body reads too. */
export async function download(url: string, signal: AbortSignal, retry: () => void, got: (bytes: number) => void = () => {}): Promise<ArrayBuffer> {
  for (const ms of [15000, 60000]) {
    const attempt = AbortSignal.any([signal, AbortSignal.timeout(ms)]);
    try {
      const response = await fetch(url, { signal: attempt });
      if (!response.ok) throw new Error('Download failed');
      return await readBody(response, got);
    } catch {
      signal.throwIfAborted();
      if (ms === 15000) retry();
    }
  }
  throw new DOMException('The hand tracker did not download.', 'NetworkError');
}

/** What to tell a player whose hand did not start, by what went wrong. `instead` is the other way to play. */
export function startProblem(error: unknown, instead: string): string {
  switch (error instanceof Error || error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
    case 'SecurityError': return `The camera is off. Allow it and try again, or ${instead}.`;
    case 'NotFoundError':
    case 'OverconstrainedError': return `No camera found. Connect one and try again, or ${instead}.`;
    case 'NotReadableError':
    case 'AbortError': return `The camera did not start. Close other apps that use it and try again, or ${instead}.`;
    case 'NotSupportedError': return `This browser cannot open a camera here, but you can ${instead}.`;
    case 'NetworkError': return `The hand tracker did not download. Check your connection and try again, or ${instead}.`;
    case 'TimeoutError': return `That took too long. Try again, or ${instead}.`;
    default: return `Hand tracking could not start on this device. Try again, or ${instead}.`;
  }
}
