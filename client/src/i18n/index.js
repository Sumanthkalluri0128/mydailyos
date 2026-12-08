// UI language. English is the source; Hindi, Telugu and Tamil are first drafts (see ./*.json, `_meta.needsReview`).
import { useEffect, useState } from "react";
import enCore from "./en.json";
import enUi from "./ui-en.json";
import { makeT, isLang, LANGS } from "./core";

// English ships with the app (it is the source and the fallback). The other languages are separate files, fetched only when somebody
// actually uses them, which keeps about 150 kB of text out of the first download for everyone else.
// ui-en.json holds screen text that was moved out of the code in v88.1. It is English only for now (no translations yet, see docs/TRANSLATION_REVIEW.md),
// so it is kept apart from en.json, which every shipped language must cover. Both are English; other languages fall back to it.
const en = { ...enCore, ...enUi };
const DICTS = { en };
const LOADERS = { hi: () => import("./hi.json"), te: () => import("./te.json"), ta: () => import("./ta.json") };
const loading = {};
/** Makes sure a language's dictionary is loaded. Resolves when it is ready (or the file could not be fetched: the app then keeps showing English). */
export function ensureLang(l) {
  if (DICTS[l] || !LOADERS[l]) return Promise.resolve();
  return (loading[l] ||= LOADERS[l]().then((m) => { DICTS[l] = m.default || m; }).catch(() => { delete loading[l]; }));
}
const KEY = "ff-lang";
const subs = new Set();
let lang = (() => { try { const v = localStorage.getItem(KEY); return isLang(v) ? v : "en"; } catch { return "en"; } })();
let tFn = makeT(DICTS, lang);
const apply = () => { try { document.documentElement.lang = lang; } catch { /* ignore */ } };
apply();
// A saved non-English language: show English for the moment, then switch as soon as its file has arrived.
if (lang !== "en") ensureLang(lang).then(() => { tFn = makeT(DICTS, lang); subs.forEach((f) => f(lang)); });

export const getLang = () => lang;
export const t = (key, vars) => tFn(key, vars);
export function setLang(next) {
  if (!isLang(next)) return;
  lang = next; tFn = makeT(DICTS, lang);
  try { localStorage.setItem(KEY, lang); } catch { /* private mode */ }
  apply(); subs.forEach((f) => f(lang));
  // The new language's text arrives a moment later (English shows until then); screens re-render when it does.
  if (!DICTS[next]) ensureLang(next).then(() => { if (lang === next) { tFn = makeT(DICTS, lang); subs.forEach((f) => f(lang)); } });
}
export { LANGS };
export const needsReview = (l = lang) => !!DICTS[l]?._meta?.needsReview;
/** Re-renders the component when the language changes. Returns { t, lang }. */
export function useT() {
  const [l, setL] = useState(lang);
  useEffect(() => { subs.add(setL); return () => subs.delete(setL); }, []);
  return { t: (k, v) => tFn(k, v), lang: l };
}
