// The API address. The pages use API_URL; it is the server address in classic mode and "" in cookie mode.
// The one explanation of both modes (and where the real address must be changed) is client/README.md, section "API address".
// (vite.config.js decides the fallback: a dev server falls back to http://localhost:5001, never to the live site; a production build to the hosted API.)
const rawApiUrl =
  import.meta.env.API_URL || (import.meta.env && import.meta.env.DEV ? "http://localhost:5001" : "https://mydailyos-268d.onrender.com");

/** The server's own address, trailing "/" removed. */
export const SERVER_URL = rawApiUrl.replace(/\/+$/, "");

/** What every request starts with. Classic: SERVER_URL. Cookie mode (VITE_COOKIE_AUTH=1): "" = the page's own address, so the session cookie is first-party. */
export const API_URL = (import.meta.env && import.meta.env.VITE_COOKIE_AUTH) === "1" ? "" : SERVER_URL;
