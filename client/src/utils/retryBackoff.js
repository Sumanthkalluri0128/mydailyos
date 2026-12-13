// Waits between retries of a background send that failed (server asleep, no signal): 15 s, 30 s, 1 min, 2 min, then every 5 min.
// The gym senders used to give up silently until the next edit or tab focus, so a change made while the server slept
// never reached the phone. (Same as the phone's retryBackoff.ts.)
export const BACKOFF_MS = [15000, 30000, 60000, 120000, 300000];
export const backoffFor = (failures) => BACKOFF_MS[Math.min(Math.max(failures, 1), BACKOFF_MS.length) - 1];
/** Worth trying again later: no connection, a timeout, a waking server (502/503/504) or 429. A refusal (400, 401, 404...) is not. */
export const isTemporaryStatus = (status) => !status || [408, 429, 502, 503, 504].includes(status);
