// History smoke test: workouts that only the SERVER has (done on the phone / another browser) show in History, with the single muscle picture and progress.
//   API_URL=http://api.test npx vite build --outDir /tmp/dist-e2e && DIST=/tmp/dist-e2e node e2e/history.mjs      (SHOTS=/dir saves a screenshot)
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url); const { chromium } = require("playwright");
const DIST = path.resolve(process.env.DIST || "dist"); const API = "http://api.test";
const T = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".json": "application/json" };
const server = http.createServer((req, res) => { const p = decodeURIComponent(new URL(req.url, "http://x").pathname); let f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, "index.html"); res.writeHead(200, { "content-type": T[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res); });
await new Promise((r) => server.listen(0, "127.0.0.1", r)); const BASE = `http://127.0.0.1:${server.address().port}`;
let failed = 0; const check = (n, ok, x = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : "  " + x}`); if (!ok) failed++; };
const d = new Date(); const pad = (n) => String(n).padStart(2, "0"); const iso = (x) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
const ex = (name, n, w) => ({ id: name, name, sets: Array.from({ length: n }, () => ({ r: 8, w, tk: w, done: true })) });
let workouts = [{ id: "srv1", date: iso(d), title: "Day 1: Lower", minutes: 42, kcal: 210, smart: true, exercises: [ex("Barbell Squat", 4, 30), ex("Romanian Deadlift (Barbell)", 3, 30)] }];
const deletes = [];
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {}); const user = { id: "u1", email: "hist@flexfit.test", name: "H" };
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1100 } });
await ctx.route(`${API}/**`, async (route) => {
  const req = route.request(); const p = new URL(req.url()).pathname; const m = req.method();
  const json = (b, s = 200) => route.fulfill({ status: s, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }, body: JSON.stringify(b) });
  if (m === "OPTIONS") return json({});
  if (p === "/api/lifts/workouts") return json({ success: true, workouts });
  if (m === "DELETE") { deletes.push(p); if (p.startsWith("/api/body-plan/session")) workouts = []; return json({ success: true }); }
  if (p === "/api/account/me") return json({ success: true, user });
  if (p === "/api/flags") return json({ success: true, flags: {} });
  if (p === "/api/telemetry") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
  if (p === "/api/profile") return json({ success: true, profile: { currentWeightKg: 78, goals: {}, notify: {} } });
  return json({ success: true, logs: [], items: [], data: [], activities: [], tasks: [], habits: [], streaks: {}, exercises: [] });
});
await ctx.addInitScript((u) => { localStorage.setItem("mydailyos_token", "t"); localStorage.setItem("mydailyos_user", JSON.stringify(u)); localStorage.setItem("ff_onboarded", "1"); }, user);
const page = await ctx.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(e.message));
try {
  await page.goto(BASE); await page.waitForSelector(".nv-bar, .nv-tabs", { timeout: 20000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("ff:goto", { detail: { page: "workouts" } })));
  await page.locator("button", { hasText: "History" }).first().waitFor({ timeout: 15000 });
  await page.locator("button", { hasText: "History" }).first().click();
  await page.waitForSelector(".hp-figure", { timeout: 10000 });
  check("the server's workout shows in History with nothing saved in this browser", (await page.locator(".wp-hist > li").count()) === 1);
  check("the stats count it (1 workout)", (await page.locator(".wp-stats > div b").first().innerText()).trim() === "1");
  check("one body picture is drawn", (await page.locator(".hp-figure").count()) === 1);
  const lit = await page.locator(".hp-figure path[fill='#E11D48']").count();
  check("muscles of squat / deadlift are lit (red)", lit > 4, String(lit));
  check("the muscle list names the legs", (await page.locator(".hp-groups").innerText()).includes("Legs"));
  check("8 weekly bars", (await page.locator(".hp-bars > div").count()) === 8);
  await page.locator(".wp-hist-row").first().click();
  check("a synced badge marks it", (await page.locator(".wp-badge-src").count()) === 1);
  check("its exercises are listed", (await page.locator(".wp-hist-body").innerText()).includes("Barbell Squat"));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/history.png`, fullPage: true });
  page.once("dialog", (x) => x.accept());
  await page.locator(".wp-link.danger", { hasText: "Delete this workout" }).click();
  await page.locator("button", { hasText: /^Delete$/ }).click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(800);
  check("deleting a server-only workout removes it and asks the server (smart session)", (await page.locator(".wp-hist > li").count()) === 0 && deletes.some((x) => x.startsWith("/api/body-plan/session")), JSON.stringify(deletes));
  check("no page errors", errors.length === 0, errors.join(" | "));
} catch (e) { console.log("FAIL  exception", e.message); failed++; }
await browser.close(); server.close(); process.exit(failed ? 1 : 0);
