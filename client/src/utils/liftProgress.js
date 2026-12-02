// "Am I getting stronger?" in words, for the web app. Pure (no React, no network). The numbers come from GET /api/lifts/summary:
// each lift has `progress` ({ verdict, pct, recent, prior, plateau, needMore, ... }) and the response has `overview`.
// The phone app has the same wording in utils/liftView.ts (it also converts to lb); keep the two in step.
const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
const MINUS = "\u2212";
const pctAbs = (p) => Math.round(Math.abs(num(p)));
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const weeks = (p) => Math.max(1, Math.round(num(p && p.windowDays) / 7) || 4);

/** The pill on the right of a lift. Null when the server did not send progress (older server): the caller then shows the old trend. */
export function verdictChip(x) {
  const p = x && x.progress;
  if (!p) return null;
  if (p.verdict === "up") return { tone: "up", text: `\u25B2 Progressing +${pctAbs(p.pct)}%`, label: `progressing, up ${pctAbs(p.pct)} percent` };
  if (p.verdict === "down") return { tone: "down", text: `\u25BC Down ${MINUS}${pctAbs(p.pct)}%`, label: `down ${pctAbs(p.pct)} percent` };
  if (p.verdict === "same") return { tone: "same", text: `= Same${p.plateau ? ` \u00B7 ${p.plateau.weeks} weeks` : ""}`, label: p.plateau ? `same as before, for ${p.plateau.weeks} weeks` : "same as before" };
  if (p.needMore > 0) return { tone: "wait", text: `Need ${plural(p.needMore, "more day")}`, label: `not enough data yet, ${plural(p.needMore, "day")} more needed` };
  return { tone: "wait", text: "Building history", label: "not enough data yet" };
}

/** One sentence that says WHY (extra reps count, not just weight). `show(kg)` writes a weight in words, e.g. loadText(load, kg). */
export function progressSentence(x, show) {
  const p = x && x.progress;
  if (!p) return "";
  if (p.verdict === "unknown") {
    return p.needMore > 0
      ? `Log ${plural(p.needMore, "more day")} in the last ${weeks(p)} weeks and this will show whether you are progressing.`
      : `There are not enough days in the ${weeks(p)} weeks before to compare with yet. Keep logging and it fills in.`;
  }
  const r = p.recent, b = p.prior;
  if (!r || !b) return "";
  const ago = `${weeks(p)} weeks ago`;
  if (p.metric === "reps") return p.verdict === "same" ? `Your best set is still about ${r.reps} reps, like ${ago}.` : `Your best set went from ${b.reps} to ${r.reps} reps compared with ${ago}.`;
  const sameLoad = Math.abs(num(r.weightKg) - num(b.weightKg)) < 0.05;
  if (p.verdict === "up") {
    return sameLoad && r.reps !== b.reps
      ? `Same ${show(r.weightKg)} as ${ago}, but ${b.reps} reps became ${r.reps}. That\u2019s the +${pctAbs(p.pct)}%.`
      : `Your best set went from ${show(b.weightKg)} \u00D7 ${b.reps} to ${show(r.weightKg)} \u00D7 ${r.reps}.`;
  }
  if (p.verdict === "same") return `Your best set (${show(r.weightKg)} \u00D7 ${r.reps}) is about the same as ${ago}.`;
  return `Your best set went from ${show(b.weightKg)} \u00D7 ${b.reps} to ${show(r.weightKg)} \u00D7 ${r.reps}. A lighter week or a break can cause this. If it lasts, look at sleep, food and rest.`;
}

/** The nudge for a flat lift. A suggestion only: the person decides. */
export function plateauTip(mode, metricIsReps) {
  if (metricIsReps) return "Try one more rep on each set, slow the lowering down, or take a lighter week. It\u2019s your call.";
  if (mode === "assist") return "Try one more rep on each set, use 2 kg less help, or take a lighter week. It\u2019s your call.";
  return `Try one more rep on each set, add ${mode === "each" ? "1 kg" : "2 kg"}, or take a lighter week. It\u2019s your call.`;
}
export const plateauTitle = (name, w) => `${name} has stayed the same for ${w} weeks`;

export const PERIODS = [{ id: "w4", label: "4 weeks" }, { id: "m3", label: "3 months" }, { id: "all", label: "All time" }];

/** The headline card: "▲ +4% over the last 4 weeks", or for 3 months / since you started. Null when the server (older) has no such period. */
export function overviewView(o, period = "w4") {
  if (!o) return null;
  const h = period === "w4" ? o : period === "m3" ? o.periods && o.periods["3m"] : o.periods && o.periods.all;
  if (!h) return null;
  const w = weeks(o);
  const span = period === "all" ? "since you started" : period === "m3" ? "over the last 3 months" : `over the last ${w} weeks`;
  const vs = period === "all" ? "your first days" : period === "m3" ? "the 3 months before" : `the ${w} weeks before`;
  if (h.status === "unknown" || !h.lifts) {
    return { tone: "wait", big: "Not enough data yet", sub: "", head: h, label: "Strength progress: not enough data yet",
      note: period === "all" ? "Keep logging for 2 weeks or more and your progress since you started shows here." : `Train the same lift on at least 2 days in the period and 2 days in ${vs}, and your progress shows here.` };
  }
  const tone = h.status === "up" ? "up" : h.status === "down" ? "down" : "same";
  const big = tone === "up" ? `\u25B2 +${pctAbs(h.pct)}%` : tone === "down" ? `\u25BC ${MINUS}${pctAbs(h.pct)}%` : "= Steady";
  return {
    tone, big, sub: span, head: h,
    note: `Compared with ${vs}, using your estimated max for each lift, so extra reps count too.${h.lifts === 1 ? " Based on 1 lift." : ""}`,
    label: `Strength ${tone === "up" ? "up" : tone === "down" ? "down" : "steady"} ${pctAbs(h.pct)} percent ${span}. ${h.up} progressing, ${h.same} same, ${h.down} down.`,
  };
}

/** The line under an opened lift: "Since you started (12 Mar): +38%". Empty until there are 2 weeks of history. */
export function sinceStartedText(x, fmtDate) {
  const a = x && x.progress && x.progress.allTime;
  if (!a) return "";
  const p = pctAbs(a.pct);
  return `Since you started (${fmtDate(a.since)}): ${a.verdict === "up" ? `+${p}%` : a.verdict === "down" ? `${MINUS}${p}%` : "about the same"}`;
}

/**
 * Estimated max of the last few workouts as a line with dots, best day ringed. The y range is padded so a small change stays small
 * (the old bars stretched lowest-to-highest, so 1 kg looked huge). Null with fewer than 2 scored days.
 */
export function liftChart(x, { width = 326, height = 96, max = 7, all = false } = {}) {
  const pts = (x.series || []).slice(all ? -40 : -max).filter((p) => num(p.score) > 0);
  if (pts.length < 2) return null;
  const reps = x.progress && x.progress.metric === "reps";
  const vals = pts.map((p) => num(p.score));
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = Math.max((hi - lo) * 0.25, hi * 0.04, 0.5);
  lo -= pad; hi += pad;
  const top = 24, bottom = height - 18, left = 12, right = width - 14;
  const bestIndex = vals.indexOf(Math.max(...vals));
  const r1 = (v) => Math.round(v * 10) / 10;
  const points = vals.map((v, i) => ({ x: r1(left + ((right - left) * i) / (vals.length - 1)), y: r1(bottom - ((v - lo) / (hi - lo)) * (bottom - top)), score: v, best: i === bestIndex }));
  const show = (v) => (reps ? `${Math.round(v)} reps` : `${r1(v)} kg`);
  const isNew = bestIndex === vals.length - 1 && !!(x.progress && x.progress.newBest);
  return {
    points, polyline: points.map((p) => `${p.x},${p.y}`).join(" "), gridY: [top - 4, (top + bottom) / 2, bottom + 4], width, height, bestIndex,
    bestLabel: `${isNew ? "New best" : "Best"} ${show(vals[bestIndex])}`, lowLabel: show(Math.min(...vals)),
    title: `${reps ? "Best reps in a set" : "Estimated max"}, ${all ? `all ${pts.length} logged days` : `last ${pts.length} workouts`}`,
    label: `${reps ? "Best reps" : "Estimated max"} from ${show(vals[0])} to ${show(vals[vals.length - 1])} over ${pts.length} workouts${isNew ? ", ending on a new best" : ""}`,
  };
}
