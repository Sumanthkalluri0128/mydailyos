# FlexFit Web Client

## API address

`npm run dev` with no `.env` talks to a server on this computer (http://localhost:5001), never the live site; set `API_URL` to point it elsewhere. Only `VITE_*` variables (plus `API_URL`) reach the browser bundle.

One value, two ways to use it. Code always imports `API_URL` from `src/config.js` and builds requests as `${API_URL}/api/...`.

| | Classic mode (default) | Cookie mode (`VITE_COOKIE_AUTH=1`) |
|---|---|---|
| `API_URL` in the browser | the server address, e.g. `https://mydailyos-268d.onrender.com` | empty: requests go to `/api/...` on the page's own address |
| Where the real server address is read | the `API_URL` environment variable (build time) | **`client/vercel.json`**, the `/api/:path*` rewrite `destination`. The `API_URL` variable is ignored by the browser in this mode |
| Why | the token is sent in an `Authorization` header | the session cookie must be first-party, or Safari / Chrome block it |
| `npm run dev` | works | does not work as is: Vite has no `/api` proxy, so `/api/...` goes to the dev server. Use classic mode locally |

- Classic: set `API_URL=https://mydailyos-268d.onrender.com` (Vercel Production variable, or `client/.env`). It is exposed by `vite.config.js` (`import.meta.env.API_URL`), trailing `/` characters are removed, and the cleaned value is exported as `SERVER_URL` (`API_URL` is equal to it in this mode).
- Cookie mode: also set `COOKIE_AUTH=1` on the server. If the server moves, change the rewrite in `client/vercel.json`; changing `API_URL` alone does nothing. Steps and rollback: `docs/COOKIE_AUTH.md`.
- If neither is set, the built-in default is `https://mydailyos-268d.onrender.com`.

## Authentication

All authenticated API calls use `src/config/api.js`, which reads the current JWT from `localStorage` and sends it as:

```text
Authorization: Bearer <token>
```

This is intentionally explicit instead of monkey-patching `window.fetch`, so dashboard and page requests consistently include the authentication token.
