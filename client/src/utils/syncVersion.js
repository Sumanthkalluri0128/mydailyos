// "Did the OTHER device change something?" Same rules as the phone app (flexfit-mobile/src/utils/syncVersion.ts).
// The server keeps a per-person change number: GET /api/sync/version -> { v: "<boot>.<count>" }. Every successful signed-in
// write adds exactly one (server lib/userCache.js). This page counts its OWN such writes, so:
//   count == last seen + own writes  -> only we changed things: nothing to reload
//   count >  that                    -> the phone (or a widget) wrote: reload what is on screen
//   boot changed                     -> the server restarted (counts start again): reload once to be safe
// A false "changed" costs one extra reload; a missed change is what this exists to prevent.

/** POSTs that only compute an answer: the server does not count them. Keep in step with server lib/userCache.js. */
export const READ_ONLY_POSTS = [
  "/api/coach/next-step", "/api/coach/entry-check", "/api/foods/parse", "/api/foods/cook-ideas", "/api/foods/fit",
  "/api/goals/check-target", "/api/training/parse-sets", "/api/assistant/ask",
];
const NO_BUMP = /^\/api\/(telemetry|tour)\b/;
const pathOf = (u) => {
  let p = String(u || "");
  try { if (/^https?:\/\//i.test(p)) p = new URL(p).pathname; } catch { /* keep as is */ }
  return p.split("?")[0].replace(/\/+$/, "");
};

/** Does a successful signed-in request with this method and URL move the server's change number? */
export function countsAsChange(method, url) {
  const m = String(method || "GET").toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return false;
  const p = pathOf(url);
  if (NO_BUMP.test(p)) return false;
  if (m === "POST" && READ_ONLY_POSTS.includes(p)) return false;
  return true;
}

const parse = (v) => { const m = /^([a-z0-9]+)\.(\d+)$/i.exec(String(v == null ? "" : v)); return m ? { boot: m[1], n: Number(m[2]) } : null; };

export function createChangeWatch() {
  let seen = null;
  let own = 0;    // our counted writes since the last check
  let carry = 0;  // our writes the server had not counted yet at the last check (trusted for ONE more check only)
  return {
    noteOwnWrite() { own++; },
    /** -> "first" | "same" | "changed" | "unknown". Adopts the answer as the new baseline. */
    check(raw) {
      const v = parse(raw);
      if (!v) return "unknown";
      const before = seen, expected = before ? before.n + own + carry : 0, mine = own;
      seen = v; own = 0; carry = 0;
      if (!before) return "first";
      if (v.boot !== before.boot) return "changed";
      if (v.n > expected) return "changed";
      carry = Math.min(expected - v.n, mine);
      return "same";
    },
    reset() { seen = null; own = 0; carry = 0; },
  };
}
