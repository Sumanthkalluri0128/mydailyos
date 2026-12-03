// Same file as the phone app's src/config/serverWake.ts (types removed). Keep the two in step.
export function createServerWake(o) {
    const now = o.now ?? Date.now;
    const setT = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms)), clearT = o.clearTimer ?? ((t) => clearTimeout(t));
    const sleep = o.sleep ?? ((ms) => new Promise((r) => setT(r, ms)));
    const minGap = o.minGapMs ?? 20_000, showAfter = o.showAfterMs ?? 2_500, maxAttempts = o.maxAttempts ?? 10, pause = o.pauseMs ?? 2_500;
    let state = { phase: 'idle', since: 0, wokeAfterMs: null };
    let running = null;
    let lastStart = 0;
    let cancel = null;
    let showTimer = null;
    const subs = new Set();
    const set = (next) => { state = { ...state, ...next }; subs.forEach((f) => { try {
        f();
    }
    catch { /* one broken listener must not stop the others */ } }); };
    function finish(ok) {
        if (showTimer) {
            clearT(showTimer);
            showTimer = null;
        }
        const took = now() - state.since;
        set(ok ? { phase: 'up', wokeAfterMs: took > showAfter ? took : null } : { phase: 'idle', wokeAfterMs: null });
    }
    function warmUp(force = false) {
        if (running)
            return running; // overlapping callers share the one check
        if (!force && lastStart > 0 && now() - lastStart < minGap)
            return Promise.resolve();
        lastStart = now();
        const mine = { aborted: false };
        cancel = mine;
        set({ phase: 'checking', since: now(), wokeAfterMs: null });
        showTimer = setT(() => { if (state.phase === 'checking')
            set({ phase: 'waking' }); }, showAfter);
        const p = (async () => {
            let ok = false;
            for (let attempt = 0; attempt < maxAttempts && !mine.aborted; attempt += 1) {
                try {
                    ok = await o.ping(mine);
                }
                catch {
                    ok = false;
                }
                if (ok || mine.aborted)
                    break;
                if (o.isOnline && !o.isOnline())
                    break; // really offline: the offline notice handles that, not "waking"
                await sleep(pause);
            }
            if (mine.aborted)
                return; // markUp() already finished it
            finish(ok);
        })().then(() => { if (running === p)
            running = null; });
        running = p;
        return p;
    }
    /** A real request got an answer: the server is awake. Stops the check and hides the banner now. */
    function markUp() {
        if (state.phase === 'up')
            return;
        if (cancel)
            cancel.aborted = true;
        if (state.phase === 'checking' || state.phase === 'waking')
            finish(true);
        else
            set({ phase: 'up', wokeAfterMs: null });
        running = null;
    }
    return {
        warmUp, markUp,
        getState: () => state,
        subscribe: (fn) => { subs.add(fn); return () => { subs.delete(fn); }; },
    };
}
