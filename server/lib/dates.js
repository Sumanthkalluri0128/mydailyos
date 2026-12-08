// Calendar-date helpers that operate on "YYYY-MM-DD" strings in UTC so there
// are no time-zone surprises on the server.
const pad = (n) => String(n).padStart(2, '0');

function toStr(d) {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
function parse(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function addDays(s, n) {
  const d = parse(s);
  d.setUTCDate(d.getUTCDate() + n);
  return toStr(d);
}
function diffDays(a, b) {
  return Math.round((parse(b) - parse(a)) / 86400000);
}
/** 0 = Sunday … 6 = Saturday */
function weekday(s) {
  return parse(s).getUTCDay();
}
function enumerate(from, to) {
  const out = [];
  for (let c = from; c <= to; c = addDays(c, 1)) out.push(c);
  return out;
}
// "Today". Inside a web request it is the CALLER's local date when the app sent one (X-Local-Date), so an Indian user at 2 AM still gets their own
// day instead of yesterday's UTC date; everywhere else (scheduled jobs) it is the UTC date. The name stays todayUtc for the ~25 existing callers.
const { AsyncLocalStorage } = require('node:async_hooks');
const requestDay = new AsyncLocalStorage();
function todayUtc() {
  const s = requestDay.getStore();
  return s && s.localDate ? s.localDate : toStr(new Date());
}
/** Express middleware: reads X-Local-Date (YYYY-MM-DD). It is believed only when it is within one day of the UTC date (no time zone is further than that), so a wrong or hostile value cannot push "today" far away. */
function localDateMiddleware(req, res, next) {
  const raw = String(req.headers['x-local-date'] || '');
  let localDate = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(`${raw}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && toStr(d) === raw && Math.abs(diffDays(raw, toStr(new Date()))) <= 1) localDate = raw;
  }
  requestDay.run({ localDate }, next);
}

module.exports = { toStr, parse, addDays, diffDays, weekday, enumerate, todayUtc, localDateMiddleware };
