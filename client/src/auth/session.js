// How the website remembers you are signed in. Two modes, chosen at build time:
//  - classic (default): the sign-in token is kept in localStorage and sent as "Authorization: Bearer ...".
//  - cookie  (VITE_COOKIE_AUTH=1, needs COOKIE_AUTH=1 on the server): the token lives ONLY in an httpOnly cookie that page scripts cannot read.
//    The page keeps just a harmless "signed in" marker, and sends a CSRF header with every request.
export const COOKIE_MODE = (import.meta.env && import.meta.env.VITE_COOKIE_AUTH) === "1";
const TOKEN = "mydailyos_token";
const MARK = "mydailyos_session";

export function readCookie(name) {
  if (typeof document === "undefined") return "";
  const hit = document.cookie.split(";").map((s) => s.trim()).find((s) => s.startsWith(`${name}=`));
  try { return hit ? decodeURIComponent(hit.slice(name.length + 1)) : ""; } catch { return ""; }
}

/** The token to send as a Bearer header (classic mode only). */
export const getToken = () => (COOKIE_MODE ? null : localStorage.getItem(TOKEN));
/** Is someone signed in on this browser? */
export const isSignedIn = () => (COOKIE_MODE ? localStorage.getItem(MARK) === "1" : !!localStorage.getItem(TOKEN));
/** After a successful sign-in. In cookie mode the token never reaches this code: only the marker is kept. */
export function startSession(token) {
  if (COOKIE_MODE) { localStorage.setItem(MARK, "1"); localStorage.removeItem(TOKEN); } else if (token) localStorage.setItem(TOKEN, token);
}
export function endSession() {
  const token = localStorage.getItem(TOKEN);   // read BEFORE removing it: the server revokes exactly this token
  localStorage.removeItem(TOKEN); localStorage.removeItem(MARK);
  logoutServer(token);
}
/** Tell the server the session ended, so a copy of the token (or the cookie) stops working at once; cookie mode also has the server remove the httpOnly cookie. Fire and forget. */
function logoutServer(token) {
  if (!COOKIE_MODE && !token) return;
  import("../config").then(({ API_URL }) => fetch(`${API_URL}/api/auth/logout`, COOKIE_MODE
    ? { method: "POST", credentials: "include", headers: { "X-CSRF-Token": readCookie("mdos_csrf") } }
    : { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => {})).catch(() => {});
}
/** Classic mode: the server hands a renewed token back (X-Refreshed-Token) when the one in use is over a day old, so an active person stays signed in. */
export function storeRefreshedToken(token) { if (!COOKIE_MODE && token && localStorage.getItem(TOKEN)) localStorage.setItem(TOKEN, token); }

// ---- Google sign-in uses PKCE: the page keeps a secret (the verifier) and gives the server only its SHA-256 (the challenge). The redirect brings back
// a one-time code that is worthless without the verifier, so the code alone, wherever it leaks, cannot sign anyone in.
const PKCE_KEY = "mdos_pkce";
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
/** Makes and remembers a verifier; returns the challenge to send to /api/google/start. */
export async function newPkceChallenge() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  sessionStorage.setItem(PKCE_KEY, verifier);
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}
/** The remembered verifier, once (it is removed as it is read). */
export function takePkceVerifier() { const v = sessionStorage.getItem(PKCE_KEY) || ""; sessionStorage.removeItem(PKCE_KEY); return v; }
/** Extra request settings for cookie mode (nothing in classic mode). */
export const requestExtras = () => (COOKIE_MODE ? { credentials: "include", headers: { "X-CSRF-Token": readCookie("mdos_csrf") } } : { headers: {} });
/** Sign-in / sign-up requests ask the server to answer with a cookie instead of a token. */
export const signInExtras = () => (COOKIE_MODE ? { credentials: "include", headers: { "X-Session": "cookie" } } : { headers: {} });
