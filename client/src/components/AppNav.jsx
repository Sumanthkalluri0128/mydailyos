// One navigation for the whole app: a grouped sidebar on desktop, a thumb-friendly tab bar + "More" sheet on phones.
// Every page that existed is still here; they are just grouped by what you are trying to do.
import { useEffect, useRef, useState } from "react";
import "./appnav.css";
import { isVisible, useFeatures } from "../utils/features";
import { useT } from "../i18n";
import { useFlag } from "../utils/flagStore";
import { GOALS_FLAG } from "../utils/goalsHub";
import { CHOICES_FLAG } from "../utils/workoutChoice";

export const NAV_GROUPS = [
  { title: "Today", items: [["dashboard", "🏠", "Home", "Your day at a glance"]] },
  { title: "Eat", items: [
    ["foodLogger", "🍽️", "Log food", "Add what you ate"],
    ["planner", "📅", "Meal planner", "Plan the week from what you eat"],
    ["recipes", "🍲", "Recipes", "Cook once, eat by portion"],
    ["food", "🥗", "My foods", "Your food list and barcode items"],
  ] },
  { title: "Move & body", items: [
    ["water", "💧", "Water", "Hydration"],
    ["workouts", "🏋️", "Workout & Body", "7-day plan, body goal, calories, library"],
    ["exercise", "🔥", "Exercise", "Workouts and steps"],
    ["wplanner", "🗓️", "Workout planner", "Plan workouts by week or month"],
    ["gymlog", "📓", "Gym log", "Sets, reps, body weight & measurements (private)"],
    ["weight", "⚖️", "Weight", "Weigh-ins and trend"],
    ["health", "❤️", "Health", "Sleep and measurements"],
  ] },
  { title: "Stay on track", items: [
    ["coach", "🧭", "Coach", "Diet and gym coach, check-in, what changed"],
    ["goals", "🏆", "Goals", "Quests, targets, your journey"],
    ["habit", "🔁", "Habits", "Daily routines and streaks"],
    ["task", "📋", "Tasks", "To-dos and reminders"],
    ["tools", "🧰", "Food tools & fasting", "Saved meals, fasting, barcode, upcoming"],
    ["progress", "📈", "Progress", "History, charts, reports"],
  ] },
];
const TABS = [["dashboard", "🏠", "Home"], ["foodLogger", "🍽️", "Food"], ["planner", "📅", "Plan"], ["workouts", "🏋️", "Workout"], ["progress", "📈", "Progress"]];
// The five-item navigation: Home, Food, Workout, Goals, More. On unless the server flag "simple-nav" switches it off.
// A row is [page, icon, label, hint, name]; name is only given where the row's wording differs from the page's own.
const MAIN = [["dashboard", "🏠", "Home"], ["foodLogger", "🍽️", "Food"], ["workouts", "🏋️", "Workout"], ["goals", "🏆", "Goals"]];
const MORE_GROUPS = [
  { title: "More", items: [["task", "📋", "Tasks", "To-dos and reminders"], ["habit", "🔁", "Habits", "Daily routines"], ["health", "💊", "Medicines", "On the Health page", "medicines"], ["tools", "⏱️", "Fasting", "With saved meals and barcode", "fasting"], ["weight", "📷", "Photos", "On the Weight page", "photos"], ["profile", "🐾", "Companions", "Choose or switch off", "companions"]] },
  { title: "Food", items: [["planner", "📅", "Meal planner"], ["recipes", "🍲", "Recipes"], ["food", "🥗", "My foods"]] },
  { title: "Progress", items: [["progress", "📈", "Progress"], ["weight", "⚖️", "Weight"], ["water", "💧", "Water"], ["health", "❤️", "Health"]] },
  { title: "Coach & logs", items: [["coach", "🧭", "Coach"], ["wplanner", "🗓️", "Workout planner"], ["gymlog", "📓", "Gym log"], ["exercise", "🔥", "Exercise"]] },
];
// flag "workout-choices": the planner is the Week view, the gym log is "Log" and the exercise page is "History"
const CHOICE_NAMES = { wplanner: ["This week", "The Week view of your workouts"], gymlog: ["Log", "Sets, reps, body weight & extra sessions"], exercise: ["History", "Logged exercise and steps"] };
const renamed = (groups) => groups.map((g) => ({ ...g, items: g.items.map((it) => (CHOICE_NAMES[it[0]] ? [it[0], it[1], CHOICE_NAMES[it[0]][0], CHOICE_NAMES[it[0]][1]] : it)) }));
const FOOD_PAGES = ["foodLogger", "food"];
const PILL = [["dashboard", "🏠", "Home"], ["foodLogger", "🍽️", "Log Food"], ["planner", "📅", "Meal Planner"], ["recipes", "🍲", "Recipes"], ["food", "🥗", "My Foods"], ["workouts", "🏋️", "Workout & Body"]];
const PILL_IDS = PILL.map((p) => p[0]);
const KEYS = { dashboard: "home", foodLogger: "log", planner: "planner", recipes: "recipes", food: "food", water: "water", exercise: "exercise", weight: "weight", health: "health", goals: "goals", habit: "habit", task: "task", progress: "progress" };
const GROUP_KEYS = { "Today": "group.today", "Eat": "group.eat", "Move & body": "group.move", "Stay on track": "group.track" };

export default function AppNav({ current, go, theme, onToggleTheme, onRefresh, avatar, name, streak, onAsk }) {
  useFeatures(); // re-render when something unlocks or the switch changes
  const { t } = useT();
  const label = (id, fallback) => (KEYS[id] ? t(`nav.${KEYS[id]}`) : fallback);
  const simple = useFlag("simple-nav", true);
  const hub = useFlag(GOALS_FLAG, false); // Meal planner, Recipes and My foods live under Food instead of More
  const foodPages = simple && hub ? [...FOOD_PAGES, "planner", "recipes"] : FOOD_PAGES;
  const moreGroups = hub ? MORE_GROUPS.filter((g) => g.title !== "Food") : MORE_GROUPS;
  const choices = useFlag(CHOICES_FLAG, false);
  const shownGroups = simple ? moreGroups : NAV_GROUPS;
  const groups = (choices ? renamed(shownGroups) : shownGroups).map((g) => ({ ...g, items: g.items.filter(([id]) => id === "profile" || isVisible(id)) })).filter((g) => g.items.length);
  const pill = (simple ? MAIN : PILL).filter(([id]) => isVisible(id));
  const [more, setMore] = useState(false);
  const [menu, setMenu] = useState(false);
  const moreRef = useRef(null);
  const moreOn = !(simple ? MAIN.map((p) => p[0]) : PILL_IDS).includes(current) && !(simple && hub && foodPages.includes(current)) && current !== "bodyPlan" && current !== "profile";
  useEffect(() => { setMenu(false); }, [current]);
  useEffect(() => {
    if (!menu) return undefined;
    const off = (e) => { if (moreRef.current && !moreRef.current.contains(e.target)) setMenu(false); };
    const esc = (e) => e.key === "Escape" && setMenu(false);
    document.addEventListener("pointerdown", off); window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", off); window.removeEventListener("keydown", esc); };
  }, [menu]);
  useEffect(() => { setMore(false); }, [current]);
  useEffect(() => {
    if (!more) return undefined;
    const esc = (e) => e.key === "Escape" && setMore(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [more]);
  const is = (id) => current === id || (id === "workouts" && current === "bodyPlan") || (id === "foodLogger" && foodPages.includes(current)) || (id === "planner" && current === "recipes");
  const flame = streak?.current > 0 ? <span className="nv-streak" title="Logging streak">🔥 {streak.current}</span> : null;

  return (
    <>
      {/* desktop: floating top bar with a pill of the everyday pages and a "More" menu for the rest */}
      <header className="nv-bar" aria-label="Main navigation">
        <button type="button" className="nv-brand" onClick={() => go("dashboard")} aria-label="FlexFit home">
          <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" width="44" height="44" />
          <span><b>FlexFit</b><small>Eat. Move. Improve.</small></span>
        </button>
        <nav className="nv-pill" aria-label="Pages">
          {pill.map(([id, icon, lbl]) => (
            <button key={id} type="button" className={`nv-pi ${current === id || (id === "workouts" && current === "bodyPlan") || (simple && hub && id === "foodLogger" && foodPages.includes(current)) ? "is-on" : ""}`} onClick={() => go(id)} aria-current={current === id ? "page" : undefined}><span aria-hidden="true">{icon}</span>{label(id, lbl)}</button>
          ))}
          <div className="nv-more-wrap" ref={moreRef}>
            <button type="button" className={`nv-pi ${moreOn || menu ? "is-on" : ""}`} onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu"><span aria-hidden="true">⋯</span>{t("nav.more")}</button>
            {menu && (
              <div className="nv-menu" role="menu">
                {groups.filter((g) => simple || (g.title !== "Today" && g.title !== "Eat")).map((g) => (
                  <div key={g.title} className="nv-group">
                    <div className="nv-title">{(simple ? g.title : t(GROUP_KEYS[g.title] || "group.today"))}</div>
                    {g.items.map(([id, icon, lbl, hint, name]) => (
                      <button key={name || id} type="button" role="menuitem" className={`nv-item ${is(id) ? "is-on" : ""}`} onClick={() => { setMenu(false); go(id); }}>
                        <span className="nv-ic" aria-hidden="true">{icon}</span><span><b>{simple || (choices && CHOICE_NAMES[id]) ? lbl : label(id, lbl)}</b><small>{hint}</small></span>
                      </button>
                    ))}
                  </div>
                ))}
                <button type="button" role="menuitem" className={`nv-item nv-prof ${current === "profile" ? "is-on" : ""}`} onClick={() => { setMenu(false); go("profile"); }}>
                  <span className="nv-ic" aria-hidden="true">⚙️</span><span><b>{t("nav.profile")}</b><small>Targets, units, characters</small></span>
                </button>
              </div>
            )}
          </div>
        </nav>
        <div className="nv-right">
          <button type="button" className="nv-round nv-quick" onClick={() => window.dispatchEvent(new Event("ff:palette"))} aria-label="Quick add (Ctrl K)" title="Quick add (Ctrl K)">＋</button>
          {onRefresh && <button type="button" className="nv-round" onClick={onRefresh} aria-label="Refresh this page" title="Refresh this page (keeps your place)">↻</button>}
          <button type="button" className="nv-round" onClick={() => go("task")} aria-label="Tasks and reminders" title="Tasks and reminders">🔔</button>
          {flame}
          <button type="button" className="nv-round" onClick={onToggleTheme} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} title="Light / dark">{theme === "dark" ? "☀️" : "🌙"}</button>
          <button type="button" className={`nv-me ${current === "profile" ? "is-on" : ""}`} onClick={() => go("profile")} aria-label="Profile and settings"><span className="nv-avatar">{avatar}</span><span className="nv-chev" aria-hidden="true">⌄</span></button>
        </div>
      </header>

      {/* phone: slim header + bottom tabs */}
      <header className="nv-top">
        <button type="button" className="nv-brand" onClick={() => go("dashboard")} aria-label="FlexFit home">
          <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" width="32" height="32" /><b>FlexFit</b>
        </button>
        <div className="nv-top-actions">
          {flame}
          {onRefresh && <button type="button" className="nv-theme" onClick={onRefresh} aria-label="Refresh this page">↻</button>}
          <button type="button" className="nv-theme" onClick={onToggleTheme} aria-label="Toggle dark mode">{theme === "dark" ? "☀️" : "🌙"}</button>
          <button type="button" className="nv-avatar" onClick={() => go("profile")} aria-label="Profile">{avatar}</button>
        </div>
      </header>
      <nav className="nv-tabs" aria-label="Main navigation" style={simple ? { gridTemplateColumns: "repeat(5, 1fr)" } : undefined}>
        {(simple ? MAIN : TABS).map(([id, icon, lbl]) => (
          <button key={id} type="button" className={`nv-tab ${is(id) ? "is-on" : ""}`} onClick={() => go(id)} aria-current={is(id) ? "page" : undefined}><span aria-hidden="true">{icon}</span>{simple ? lbl : ({ dashboard: t("tab.home"), foodLogger: t("tab.food"), planner: t("tab.plan"), progress: t("tab.progress") })[id] || lbl}</button>
        ))}
        <button type="button" className={`nv-tab ${more ? "is-on" : ""}`} onClick={() => setMore(!more)} aria-expanded={more} aria-haspopup="dialog"><span aria-hidden="true">⋯</span>{t("nav.more")}</button>
      </nav>
      {more && (
        <div className="nv-sheet-wrap" onClick={() => setMore(false)}>
          <div className="nv-sheet" role="dialog" aria-label="All features" onClick={(e) => e.stopPropagation()}>
            <div className="nv-sheet-head"><b>Everything in FlexFit</b><button type="button" onClick={() => setMore(false)} aria-label="Close">✕</button></div>
            {groups.map((g) => (
              <div key={g.title} className="nv-group">
                <div className="nv-title">{(simple ? g.title : t(GROUP_KEYS[g.title] || "group.today"))}</div>
                <div className="nv-grid">
                  {g.items.map(([id, icon, lbl, hint, name]) => (
                    <button key={name || id} type="button" className={`nv-tile ${is(id) ? "is-on" : ""}`} onClick={() => go(id)}><span aria-hidden="true">{icon}</span><b>{simple || (choices && CHOICE_NAMES[id]) ? lbl : label(id, lbl)}</b><small>{hint}</small></button>
                  ))}
                </div>
              </div>
            ))}
            <button type="button" className="nv-tile nv-wide" onClick={() => go("profile")}><span aria-hidden="true">⚙️</span><b>{t("nav.profile")}</b><small>Targets, units, characters</small></button>
          </div>
        </div>
      )}
    </>
  );
}
