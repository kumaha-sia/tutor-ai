/* Timeout fetch admin (audit 47 M9): API yang menggantung tidak boleh
   membuat UI loading selamanya. Murni + teruji: tests/timeout.test.ts. */

export class FetchTimeoutError extends Error {
  readonly timeoutMs: number;
  constructor(timeoutMs: number) {
    super(`Permintaan melebihi batas ${Math.round(timeoutMs / 1000)} detik.`);
    this.name = "FetchTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

/** Jalankan fn dengan AbortSignal yang dibatalkan sesudah timeoutMs.
 *  Batas mencakup seluruh fn (fetch + baca body), bukan hanya header.
 *  Penolakan karena abort timeout diubah jadi FetchTimeoutError;
 *  error lain diteruskan apa adanya. */
export async function withTimeout<T>(
  timeoutMs: number,
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  try {
    return await fn(ctrl.signal);
  } catch (err) {
    if (timedOut) throw new FetchTimeoutError(timeoutMs);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
