// Same file as the phone app's src/config/requestPolicy.ts (types removed). Keep the two in step.
// How a request is timed and retried. NO React Native imports, so it is unit tested in plain node (utils/__tests__/serverWake.test.ts).
//
//   * a read that HAS a saved copy waits only ~6 s and then gives up (the caller shows the saved copy): nobody waits 55 s for numbers they can already see
//   * a read WITHOUT a saved copy keeps the long timeout (a sleeping free server needs ~50 s) and is shown with the waking banner
//   * GETs are retried on timeouts, dropped connections and 502/503/504, but the WHOLE read is capped (70 s), not 4 x 55 s
//   * a write is never retried here: the offline queue owns re-sending, and every queued create carries a clientId so a replay can never duplicate
export const SAVED_TIMEOUT_MS = 6_000;
export const LONG_TIMEOUT_MS = 55_000;
export const GET_TOTAL_CAP_MS = 70_000;
export const MIN_ATTEMPT_MS = 3_000;
const WAKING_STATUS = new Set([502, 503, 504]);
/** The server was reached but is still starting up (or nothing answered in time): worth another try, and a saved copy is a fine answer. */
export const isWakingFailure = (e) => !!e && (!!e.timeout || (e.status !== undefined && WAKING_STATUS.has(e.status)));
/** Safe to repeat for a GET. A plain, fast connection failure is usually "no signal": only two quick extra tries, so an offline phone is not kept waiting. */
export const isRetryableGet = (e) => isWakingFailure(e) || !!(e && e.network);
/** cachedGet answers with the saved copy for these (no signal, timeout, server still waking). */
export const canUseSavedCopy = (e) => !!e && (!!e.network || isWakingFailure(e));
export function planFor(method, hasSavedCopy) {
    const get = !method || method.toUpperCase() === 'GET';
    if (!get)
        return { tries: 1, firstTimeoutMs: LONG_TIMEOUT_MS }; // writes: exactly one attempt, ever
    if (hasSavedCopy)
        return { tries: 1, firstTimeoutMs: SAVED_TIMEOUT_MS };
    return { tries: 4, firstTimeoutMs: LONG_TIMEOUT_MS };
}
/** Pause before try number `attempt + 2`. Waking / timeout: 1.5 s, 6 s, 13.5 s. Plain connection failure: 1 s, 2 s. */
export const pauseBefore = (attempt, e) => (isWakingFailure(e) ? 1500 * (attempt + 1) ** 2 : 1000 * (attempt + 1));
const maxTriesFor = (e, tries) => (isWakingFailure(e) ? tries : Math.min(tries, 3));
/** Runs `once` up to `tries` times inside GET_TOTAL_CAP_MS. Each try gets min(first timeout, time left); a try that cannot get 3 s is not started. */
export async function runWithRetry(o) {
    const now = o.now ?? Date.now, sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    const start = now();
    let lastErr;
    for (let attempt = 0; attempt < o.tries; attempt += 1) {
        const left = GET_TOTAL_CAP_MS - (now() - start);
        try {
            return await o.once(Math.max(MIN_ATTEMPT_MS, Math.min(o.firstTimeoutMs, left)));
        }
        catch (e) {
            lastErr = e;
            if (!isRetryableGet(e) || attempt + 1 >= maxTriesFor(e, o.tries))
                throw e;
            const pause = pauseBefore(attempt, e);
            if (now() - start + pause + MIN_ATTEMPT_MS > GET_TOTAL_CAP_MS)
                throw e; // no room for a useful try: stop now, do not run past the cap
            o.onRetry?.(e, attempt);
            await sleep(pause);
        }
    }
    throw lastErr;
}
