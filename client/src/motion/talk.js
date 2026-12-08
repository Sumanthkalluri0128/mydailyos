// What the characters say. Lines are written per mood, with a personal flavour for each character, and the "ctx"
// (today's progress from /api/goals/journey) lets them comment on how YOU are doing rather than say generic things.
import { CHARS } from "./chars";

const pick = (a, seed) => a[Math.floor((seed ?? Math.random()) * a.length) % a.length];

// A voice for each character (original lines, in the spirit of the character).
export const VOICE = {
  sunny: ["Rise and shine. Let's move a little!", "Every log is a small win. Nice!", "Bright side up: you showed up today.", "Water, a walk, a smile. Repeat!"],
  moss: ["Slow and steady beats rushed.", "Sleep is training too. Respect it.", "One more set. Then stretch.", "Consistency grows quietly, like moss."],
  chomp: ["Is it lunchtime? Log it, then enjoy it!", "Good food is fuel. Chomp chomp!", "Don't skip meals. I never do!", "Hungry? Pick something with protein."],
  blaze: ["Let's fire up that workout!", "Heat it up. One more round?", "A strong body, a steady flame.", "Power comes from rest and good food!"],
  wave: ["Breathe in, breathe out. You're doing fine.", "Small steps still move you forward.", "Drink some water and ride the wave!", "Rest well, eat well, train well."],
  frost: ["Cool and easy. No rush today.", "Treats are fine. Just keep the balance.", "You're consistent. That's the real power.", "Feeling good? Try the harder set."],
  spark: ["Just effort, no pressure!", "Another rep! You've got this!", "I won't quit, and neither will you!", "Louder! Cheer for your own progress!"],
  nova: ["Quiet effort, every day. That's the secret.", "Your streak needs you. Keep it glowing!", "Weaker yesterday, stronger tomorrow.", "Consistency is the brightest star."],
  sage: ["A steady routine is a calm mind.", "Log your meals. Notice the small things.", "Plan the day, then enjoy it.", "Even a calm day counts."],
};

const MOOD = {
  hype: ["Let's go!", "Yes! That's the energy!", "You're on fire today!", "Keep this up!"],
  laugh: ["Haha, nice one!", "Today's a good day.", "Smile — you're making progress!"],
  thumbs: ["Solid work.", "Right on target.", "Good job, really."],
  eat: ["Mmm — fuel for the day!", "Eat well, move well.", "Good food logged = good data."],
  drink: ["Hydration check ✅", "Water makes everything work better."],
  lift: ["Reps build habits.", "Strong body, strong mind."],
  sleep: ["Zzz… recovery is part of the plan.", "Sleep is when you grow."],
  sad: ["It's okay — tomorrow's a fresh start.", "One off day doesn't undo the streak of effort."],
  party: ["Party time — you earned it!", "A win is a win. Celebrate!"],
  think: ["Hmm… what's your next target?", "Plan first, then crush it."],
  cool: ["Easy.", "Cool, calm, consistent."],
  love: ["You're doing this for you — love that.", "Proud of you!"],
  shock: ["Whoa! That's a big number!", "Wait, really?!"],
  angry: ["Let's get back on track!", "One small step now!"],
  game: ["Gaming break? Stand up and stretch after!", "Level up in life too."],
};

// Tone (gentle / strict): the server sends the lines once; "funny" keeps the built-in character lines above.
let TONE = null;
export function setToneBundle(b) { TONE = b && b.mood ? b : null; }

/** One line for a mood, mixing the character's voice in about every other time. */
export function say(who, mood = "hype", seed) {
  const r = seed ?? Math.random();
  if (TONE) {
    const tv = TONE.voice?.[who];
    if (tv && r > 0.5) return pick(tv, (r - 0.5) * 2);
    return pick(TONE.mood[mood] || TONE.mood.hype, r * 2);
  }
  const voice = VOICE[who];
  if (voice && r > 0.5) return pick(voice, (r - 0.5) * 2);
  return pick(MOOD[mood] || MOOD.hype, r * 2);
}

const n0 = (x) => Math.round(x || 0);
const hour = () => new Date().getHours();

/**
 * One line about the next open quest. Protein is judged against a RANGE (e.g. 125 to 160 g), so "88% of 139 g" next to "2 g to go"
 * (2 g to the bottom of the range) used two different yardsticks in one sentence. For protein we say what you have and the distance to the range.
 */
export function questLine(q) {
  if (q.id === "protein" && q.hint) return `${q.title}: ${q.value} g so far. ${q.hint}`.trim();
  return `${q.title}: ${q.value}/${q.target} ${q.unit} (${q.pct}%). ${q.hint || ""}`.trim();
}

/** Comments about what is happening in the person's day. Returns [{mood, text}], best first. */
export function insights(ctx, who) {
  if (!ctx) return [];
  const out = [];
  const name = CHARS[who] || "";
  const q = ctx.today, lv = ctx.level, st = ctx.streak;
  if (st?.current >= 3) out.push({ mood: "hype", text: `${st.current}-day streak! ${st.next ? `${st.toNext} more day${st.toNext === 1 ? "" : "s"} to hit ${st.next}.` : "You're a legend."}`, w: 3 });
  else if (st?.current === 0 && st?.best > 0) out.push({ mood: "sad", text: `Your streak reset — best was ${st.best}. Log one thing today and we start again!`, w: 3 });
  if (q?.quests?.length) {
    const open = q.quests.filter((x) => !x.done);
    if (!open.length) out.push({ mood: "party", text: "All of today's quests are done! That's a perfect day. 🎉", w: 4 });
    else {
      const next = [...open].sort((a, b) => b.pct - a.pct)[0];
      out.push({ mood: next.id === "water" ? "drink" : next.id === "move" || next.id === "steps" ? "lift" : next.id === "protein" || next.id === "calories" ? "eat" : "think", text: questLine(next), w: 2 });
    }
    out.push({ mood: "think", text: `${q.done}/${q.total} quests done today — ${q.xpAvailable - q.xpEarned} XP still up for grabs.`, w: 1 });
  }
  if (lv) out.push({ mood: "hype", text: `Level ${lv.level} ${lv.rank} — only ${lv.xpToNext} XP to level ${lv.level + 1}!`, w: 1 });
  const wj = ctx.weightJourney;
  if (wj && !wj.reached) out.push({ mood: "thumbs", text: `${wj.pct}% of the way to your goal weight, about ${wj.weeksLeft} weeks at your pace. Power level rising!`, w: 2 });
  if (wj?.reached) out.push({ mood: "party", text: "You reached your goal weight!! Time to set the next goal.", w: 4 });
  const behind = (ctx.goals || []).find((g) => g.progress?.status === "behind");
  if (behind) out.push({ mood: "angry", text: `"${behind.title}" is slipping behind (${behind.progress.pct}% done, ${behind.progress.daysLeft} days left). Small push today!`, w: 2 });
  const near = (ctx.goals || []).find((g) => g.progress?.status === "active" && g.progress.pct >= 80);
  if (near) out.push({ mood: "hype", text: `"${near.title}" is at ${near.progress.pct}% — almost there!`, w: 3 });
  const h = hour();
  if (h < 10) out.push({ mood: "lift", text: `Good morning! Start with water and a protein-rich breakfast.`, w: 1 });
  else if (h >= 12 && h < 15) out.push({ mood: "eat", text: `Lunchtime — log it so ${name} can keep score.`, w: 1 });
  else if (h >= 22 || h < 5) out.push({ mood: "sleep", text: `It's late — sleep is part of the plan. Good night!`, w: 2 });
  return out.sort((a, b) => b.w - a.w);
}

/** A comment for something that just happened (a toast message), e.g. "Added Ramen" or "Water logged". */
export function reactTo(text = "", type = "success", ctx, who) {
  const t = text.toLowerCase();
  if (type === "error" || type === "warning") return { mood: "sad", text: say(who, "sad") };
  if (/water|ml\b|drink/.test(t)) {
    const w = ctx?.today?.quests?.find((x) => x.id === "water");
    return { mood: "drink", text: w ? (w.done ? "Water goal done! 💧" : `${w.pct}% of your water goal — keep sipping!`) : say(who, "drink") };
  }
  if (/food|meal|calorie|ate |eaten|added|logged|recipe/.test(t)) {
    const c = ctx?.today?.quests?.find((x) => x.id === "calories");
    return { mood: "eat", text: c && c.value ? `${c.value} of ${c.target} kcal so far today (${c.pct}%).` : say(who, "eat") };
  }
  if (/exercise|workout|activity|training|steps?|walk/.test(t)) return { mood: "lift", text: say(who, "lift") };
  if (/weight|weigh/.test(t)) return { mood: "thumbs", text: "Weigh-ins build the picture. Trends matter more than one day." };
  if (/goal/.test(t)) return { mood: "party", text: "A new target! I'll keep you honest." };
  if (/task|habit|streak|done|completed/.test(t)) return { mood: "thumbs", text: say(who, "thumbs") };
  return { mood: "hype", text: say(who, "hype") };
}

/** Answers to the quick chat chips. */
export const CHIPS = ["How am I doing?", "Motivate me", "What's next?", "Tell me a joke"];
const JOKES = ["Why did the banana go to the gym? To get more a-peeling!", "I told my scale a joke. It didn't laugh — it just weighed in.", "Carbs and I broke up. It was too complicated.", "Why don't eggs tell jokes? They'd crack each other up."];
export function reply(chip, who, ctx) {
  const ins = insights(ctx, who);
  if (chip === "How am I doing?") return ins.length ? { mood: ins[0].mood, text: ins.slice(0, 2).map((i) => i.text).join(" ") } : { mood: "think", text: "Log a meal or some water and I'll tell you exactly how you're doing." };
  if (chip === "What's next?") { const q = ctx?.today?.quests?.find((x) => !x.done); return q ? { mood: "think", text: `Next up: ${q.title}. ${q.hint || ""}` } : { mood: "party", text: "Everything's done today. Rest, or get ahead on tomorrow's meals!" }; }
  if (chip === "Tell me a joke") return { mood: "laugh", text: pick(JOKES) };
  return { mood: "hype", text: pick(VOICE[who] || MOOD.hype) };
}
