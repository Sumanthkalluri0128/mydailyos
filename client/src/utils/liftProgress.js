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

/** The headline card: "▲ +4% over the last 4 weeks". */
export function overviewView(o) {
  if (!o) return null;
  const w = `${weeks(o)} weeks`;
  if (o.status === "unknown" || !o.lifts) return { tone: "wait", big: "Not enough data yet", sub: "", note: `Train the same lift on at least 2 days in the last ${w} and 2 days in the ${w} before, and your progress shows here.`, label: "Strength progress: not enough data yet" };
  const tone = o.status === "up" ? "up" : o.status === "down" ? "down" : "same";
  const big = tone === "up" ? `\u25B2 +${pctAbs(o.pct)}%` : tone === "down" ? `\u25BC ${MINUS}${pctAbs(o.pct)}%` : "= Steady";
  return {
    tone, big, sub: `over the last ${w}`,
    note: `Compared with the ${w} before, using your estimated max for each lift, so extra reps count too.${o.lifts === 1 ? " Based on 1 lift." : ""}`,
    label: `Strength ${tone === "up" ? "up" : tone === "down" ? "down" : "steady"} ${pctAbs(o.pct)} percent over the last ${w}. ${o.up} progressing, ${o.same} same, ${o.down} down.`,
  };
}

/**
 * Estimated max of the last few workouts as a line with dots, best day ringed. The y range is padded so a small change stays small
 * (the old bars stretched lowest-to-highest, so 1 kg looked huge). Null with fewer than 2 scored days.
 */
export function liftChart(x, { width = 326, height = 96, max = 7 } = {}) {
  const pts = (x.series || []).slice(-max).filter((p) => num(p.score) > 0);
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
    title: `${reps ? "Best reps in a set" : "Estimated max"}, last ${pts.length} workouts`,
    label: `${reps ? "Best reps" : "Estimated max"} from ${show(vals[0])} to ${show(vals[vals.length - 1])} over ${pts.length} workouts${isNew ? ", ending on a new best" : ""}`,
  };
}
