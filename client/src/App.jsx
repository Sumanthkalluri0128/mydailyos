import { startReturnRefetch } from "./utils/returnRefetch";
import { useEffect, useRef, useState, useSyncExternalStore, Suspense, lazy } from "react";
import ErrorBoundary from "./components/ErrorBoundary";
import { loadWithRetry } from "./utils/chunkRecovery";
import "./components/errorBoundary.css";
// Every tab sits in its own error boundary (reported to Sentry with the tab name); switching tabs clears the error.
// "Refresh this page" bumps a counter; the key makes the open page start over (and fetch again) without reloading the app.
const TabSuspense = ({ tab, children }) => {
  const n = useSyncExternalStore(subscribeRefresh, refreshCount, refreshCount);
  return <ErrorBoundary scope="tab" name={String(tab || "")} resetKey={`${tab}:${n}`}><Suspense key={n} fallback={<PageSkeleton variant="list" />}>{children}</Suspense></ErrorBoundary>;
};
import { refreshFlags } from "./utils/flagStore";
import { subscribeRefresh, refreshCount, refreshThisPage } from "./utils/pageRefresh";
import { installScrollSaver, restoreScroll, savedScroll, saveScrollNow } from "./utils/scrollRestore";
import { loadTone } from "./utils/coachTone";
import { loadFeatures } from "./utils/features";
import "./App.css";

const FoodPage = lazy(loadWithRetry(() => import("./pages/FoodPage")));
const FoodLogger = lazy(loadWithRetry(() => import("./pages/FoodLogger")));
const ExercisePage = lazy(loadWithRetry(() => import("./pages/ExercisePage")));
const TaskPage = lazy(loadWithRetry(() => import("./pages/TaskPage")));
const HabitPage = lazy(loadWithRetry(() => import("./pages/HabitPage")));
const WaterPage = lazy(loadWithRetry(() => import("./pages/WaterPage")));
const ToolsPage = lazy(loadWithRetry(() => import("./pages/ToolsPage")));
const HealthPage = lazy(loadWithRetry(() => import("./pages/HealthPage")));
const WeightPage = lazy(loadWithRetry(() => import("./pages/WeightPage")));
const ProfilePage = lazy(loadWithRetry(() => import("./pages/ProfilePage")));
const ProgressPage = lazy(loadWithRetry(() => import("./pages/ProgressPage")));
const GoalsPage = lazy(loadWithRetry(() => import("./pages/GoalsPage")));
const CoachPage = lazy(loadWithRetry(() => import("./pages/CoachPage")));
const WorkoutPlanPage = lazy(loadWithRetry(() => import("./pages/WorkoutPlanPage")));
const GymLogPage = lazy(loadWithRetry(() => import("./pages/GymLogPage")));
const WorkoutPlannerPage = lazy(loadWithRetry(() => import("./pages/WorkoutPlannerPage")));
const PlannerPage = lazy(loadWithRetry(() => import("./pages/PlannerPage")));
const RecipesPage = lazy(loadWithRetry(() => import("./pages/RecipesPage")));
const OnboardingPage = lazy(loadWithRetry(() => import("./pages/OnboardingPage")));
const AdminPage = lazy(loadWithRetry(() => import("./pages/AdminPage")));
import { resolveTargets } from "./utils/energy";
import { currentOwner } from "./utils/cacheOwner";
import { PageSkeleton } from "./motion/PageTransition";
import { withTransition } from "./motion/motion";
import { pageFromHash, urlForPage } from "./utils/pageRoute";
import AppNav from "./components/AppNav";
import LateMount from "./components/LateMount";
import MedReminderHost from "./components/MedReminderHost";
import "./components/wide.css";
import "./utils/a11yPrefs";
import HomeDashboard from "./components/home/HomeDashboard";
import TourHost from "./tour/TourHost";
import { queueTour } from "./tour/tourStore";
import InstantOpenStrip from "./components/InstantOpenStrip";
import { usableCopy } from "./utils/freshness";
import { currentBoost } from "./utils/weatherStore";

import { getLocalDate } from "./utils/date";
import { apiFetch } from "./config/api";
import { startGymSync } from "./utils/gymSyncRunner";
import { setMainWeight } from "./utils/mainWeight";
import { startRecordSync } from "./utils/gymRecordRunner";
import { API_URL } from "./config";


const THEME_KEY = "mydailyos_theme";

function getInitialTheme() {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // localStorage can throw in some privacy modes — fall through.
  }
  if (
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "light";
}

// After the first screen is up, fetch the other pages' code in the background so tapping a tab is instant.
const warmPages = () => Promise.all([
  import("./pages/FoodLogger"), import("./pages/PlannerPage"), import("./pages/ProgressPage"), import("./pages/WaterPage"),
  import("./pages/ExercisePage"), import("./pages/WeightPage"), import("./pages/ProfilePage"),
]).catch(() => {});

function App() {
  useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.connection?.saveData) return undefined; // respect Data Saver
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
    const handle = idle(warmPages);
    return () => (window.cancelIdleCallback ? window.cancelIdleCallback(handle) : clearTimeout(handle));
  }, []);

  // The page lives in the address (#/food, #/weight ...), so reloading stays on it. #admin still opens the plain admin page (the server still checks).
  const [currentPage, setCurrentPageRaw] =
    useState(() => (typeof location !== "undefined" ? pageFromHash(location.hash) : "dashboard"));
  const restoreNext = useRef(true); // true for the first screen after a reload
  const pageRef = useRef(currentPage); pageRef.current = currentPage;
  const setCurrentPage = (page) => withTransition(() => {
    saveScrollNow(pageRef.current); // keep where the page being left was scrolled to (for the back button)
    restoreNext.current = false;    // a tap on a tab opens the page at its top
    try {
      if (typeof location !== "undefined" && pageFromHash(location.hash) !== page) history.pushState(null, "", urlForPage(page, location));
    } catch { /* the address is only a bonus: the page still switches */ }
    setCurrentPageRaw(page);
  });
  // Back / forward, or someone editing the address: follow it.
  useEffect(() => {
    const sync = () => { saveScrollNow(pageRef.current); restoreNext.current = true; setCurrentPageRaw(pageFromHash(location.hash)); }; // back / forward: return to where that page was left
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => { window.removeEventListener("popstate", sync); window.removeEventListener("hashchange", sync); };
  }, []);

  // Where each page is scrolled to is kept (sessionStorage) so a reload, or the back button, comes back to the same spot.
  // Tapping a tab still opens that page at its top, instantly.
  useEffect(() => installScrollSaver(() => pageRef.current), []);
  useEffect(() => {
    if (restoreNext.current) { // first screen after a reload, or after back / forward
      const y = savedScroll(currentPage);
      if (y > 0) return restoreScroll(y);
    }
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    return undefined;
  }, [currentPage]);
  useEffect(() => { refreshFlags(); }, []); // feature flags: from the saved copy now, from the server when it is older than 6 hours

  // Bumped when changes made offline finish syncing, so the dashboard reloads with the real numbers.
  const [syncTick, setSyncTick] = useState(0);

  // Logging streak for the header chip and the coach line. Optional: the dashboard works without it.
  const [streak, setStreak] = useState(null);
  useEffect(() => {
    let alive = true;
    apiFetch(`/api/progress/streaks?today=${getLocalDate()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d?.streaks) setStreak({ current: d.streaks.current, loggedToday: d.streaks.loggedToday }); })
      .catch(() => {});
    return () => { alive = false; };
  }, [syncTick]);
  useEffect(() => { const f = () => setSyncTick((n) => n + 1); window.addEventListener("ff:refresh", f); return () => window.removeEventListener("ff:refresh", f); }, []);
  useEffect(() => startReturnRefetch(), []); // coming back to the tab (or back online) reloads Home, at most once every 20 s
  useEffect(() => { startRecordSync(); }, []); // the Gym log itself, across devices (only when the person turned it on)
  useEffect(() => { startGymSync(); }, []); // gym log exercises -> calories burned and exercise minutes on Exercise and Home

  useEffect(() => {
    const go = (e) => {
      const d = e.detail || {};
      if (d.healthy) { try { sessionStorage.setItem("ff_open_healthy", "1"); } catch { /* ignore */ } window.dispatchEvent(new Event("ff:healthyday")); }
      if (d.fix) { try { sessionStorage.setItem("ff_open_fix", "1"); } catch { /* ignore */ } window.dispatchEvent(new Event("ff:fixday")); }
      if (d.page) setCurrentPage(d.page);
    };
    window.addEventListener("ff:goto", go);
    return () => window.removeEventListener("ff:goto", go);
  }, []);

  useEffect(() => {
    const bump = () => setSyncTick((n) => n + 1);
    window.addEventListener("flexfit:synced", bump);
    return () => window.removeEventListener("flexfit:synced", bump);
  }, []);

  // ============================================================
  // THEME (light / dark)
  // ============================================================

  const [theme, setTheme] = useState(getInitialTheme);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Best-effort — a failed write just means the choice won't
      // persist across reloads, which isn't worth surfacing to the user.
    }
  }, [theme]);

  const toggleTheme = () =>
    setTheme((current) => (current === "dark" ? "light" : "dark"));

  // ============================================================
  // DAILY NUTRITION
  // ============================================================

  const [cachedAt, setCachedAt] = useState(null); // time of the saved copy on screen, while it is still being refreshed
  const [dailySummary, setDailySummary] = useState({
    calories: 0,
    protein: 0,
    carbohydrates: 0,
    fat: 0,
    fiber: 0,
    sugar: 0,

    meals: {
      breakfast: 0,
      lunch: 0,
      dinner: 0,
      snacks: 0,
    },
  });

  // ============================================================
  // ACTIVITY
  // ============================================================

  const [activitySummary, setActivitySummary] =
    useState({
      caloriesBurned: 0,
      workoutCalories: 0,
      stepCalories: 0,
      steps: 0,
      totalMinutes: 0,
    });

  // ============================================================
  // TASKS
  // ============================================================

  const [tasks, setTasks] = useState([]);

  // ============================================================
  // HABITS
  // ============================================================

  const [habits, setHabits] = useState([]);
  const [habitLogs, setHabitLogs] = useState([]);

  // ============================================================
  // WATER
  // ============================================================

  const [waterSummary, setWaterSummary] =
    useState({
      totalMl: 0,
      totalLiters: 0,
    });

  // ============================================================
  // WEIGHT
  // ============================================================

  const [latestWeight, setLatestWeight] =
    useState(null);

  const [weightHistory, setWeightHistory] =
    useState([]);

  // ============================================================
  // PROFILE
  // ============================================================

  const [profile, setProfile] = useState(null);

  // The one body weight for the whole app: the Gym log, Exercise and Workout plans read it from here (utils/mainWeight.js).
  useEffect(() => {
    setMainWeight({ logs: weightHistory, profileKg: profile?.currentWeightKg ?? latestWeight });
  }, [weightHistory, profile, latestWeight]);


  // ============================================================
  // TODAY
  // ============================================================

  const today = getLocalDate();

  // ============================================================
  // LOAD DASHBOARD DATA
  // ============================================================

  useEffect(() => {
    // Paint instantly from the last saved copy (same day only), then refresh from the server below. On a free-tier host
    // the server can take seconds to answer; this makes the dashboard appear immediately instead of sitting empty.
    try {
      const saved = JSON.parse(localStorage.getItem("mydailyos_dash_v1") || "null");
      if (usableCopy(saved, { date: today, owner: currentOwner() })) {
        setCachedAt(saved.at || null);
        if (saved.food) setDailySummary(saved.food);
        if (saved.activity) setActivitySummary(saved.activity);
        if (saved.tasks) setTasks(saved.tasks);
        if (saved.habits) setHabits(saved.habits);
        if (saved.habitLogs) setHabitLogs(saved.habitLogs);
        if (saved.water) setWaterSummary(saved.water);
        if (saved.weight) setWeightHistory(saved.weight);
        if (saved.profile) { setProfile(saved.profile); setLatestWeight(saved.profile.currentWeightKg ?? null); }
      }
    } catch { /* ignore a corrupt cache */ }

    const fetchDailySummary = async () => {
      try {
        // ======================================================
        // Every dashboard section used to be fetched one after
        // another with sequential `await`s -- seven round trips
        // back-to-back, each one waiting on the last to finish.
        // On a real network that's the single biggest cause of a
        // slow dashboard load. Firing them together with
        // Promise.all lets the browser run all seven requests at
        // once, so total load time is roughly the slowest single
        // request instead of the sum of all of them.
        // ======================================================

        loadTone(); // coach tone and gentle mode (cached on this device; never blocks)
        loadFeatures(); // simple / advanced mode: which screens are unlocked

        const [
          foodResponse,
          activityResponse,
          taskResponse,
          habitResponse,
          habitLogResponse,
          waterResponse,
          weightResponse,
          profileResponse,
        ] = await Promise.all([
          apiFetch(`${API_URL}/api/food-logs/summary?date=${today}`),
          apiFetch(`${API_URL}/api/activities/summary?date=${today}`),
          apiFetch(`${API_URL}/api/tasks?date=${today}`),
          apiFetch(`${API_URL}/api/habits`),
          apiFetch(`${API_URL}/api/habits/logs?date=${today}`),
          apiFetch(`${API_URL}/api/water?date=${today}`),
          apiFetch(`${API_URL}/api/weight`),
          apiFetch(`${API_URL}/api/profile`),
        ]);

        const [
          foodData,
          activityData,
          taskData,
          habitData,
          habitLogData,
          waterData,
          weightData,
          profileData,
        ] = await Promise.all([
          foodResponse.json(),
          activityResponse.json(),
          taskResponse.json(),
          habitResponse.json(),
          habitLogResponse.json(),
          waterResponse.json(),
          weightResponse.json(),
          profileResponse.json(),
        ]);

        if (foodData.success) {
          setDailySummary(foodData.summary);
        }

        if (activityData.success) {
          setActivitySummary(activityData.summary);
        }

        if (taskData.success) {
          setTasks(taskData.tasks);
        }

        if (habitData.success) {
          setHabits(habitData.habits);
        }

        if (habitLogData.success) {
          setHabitLogs(habitLogData.logs);
        }

        if (waterData.success) {
          setWaterSummary({
            totalMl: waterData.totalMl,
            totalLiters: waterData.totalLiters,
          });
        }

        if (weightData.success) {
          setWeightHistory(weightData.logs || []);
        }

        // Profile is the source of truth for the Dashboard
        // current weight.
        if (profileData.success) {
          const currentProfile = profileData.profile;

          setProfile(currentProfile);

          if (
            currentProfile.currentWeightKg !== null &&
            currentProfile.currentWeightKg !== undefined
          ) {
            setLatestWeight(currentProfile.currentWeightKg);
          } else {
            setLatestWeight(null);
          }
        }

        try {
          localStorage.setItem("mydailyos_dash_v1", JSON.stringify({
            date: today,
            at: Date.now(),
            owner: currentOwner(),
            food: foodData.success ? foodData.summary : undefined,
            activity: activityData.success ? activityData.summary : undefined,
            tasks: taskData.success ? taskData.tasks : undefined,
            habits: habitData.success ? habitData.habits : undefined,
            habitLogs: habitLogData.success ? habitLogData.logs : undefined,
            water: waterData.success ? { totalMl: waterData.totalMl, totalLiters: waterData.totalLiters } : undefined,
            weight: weightData.success ? (weightData.logs || []) : undefined,
            profile: profileData.success ? profileData.profile : undefined,
          }));
        } catch { /* storage full / private mode */ }
        if (navigator.onLine) setCachedAt(null); // fresh data is on screen now
      } catch (error) {
        console.error(
          "Failed to fetch dashboard data:",
          error
        );
      }
    };

    fetchDailySummary();
  }, [today, currentPage, syncTick]);

  // ============================================================
  // FIRST-RUN ONBOARDING + AVATAR INITIAL
  // ============================================================

  const avatarInitial = (profile?.name || "").trim().charAt(0).toUpperCase() || "?";

  // One navigation + the "Ask FlexFit" assistant, shared by every page.
  const openAssistant = (detail) => window.dispatchEvent(new CustomEvent("flexfit:ask", { detail }));
  const shell = (
    <>
      <AppNav
        current={currentPage}
        go={setCurrentPage}
        theme={theme}
        onToggleTheme={toggleTheme}
        onRefresh={refreshThisPage}
        avatar={avatarInitial}
        name={(profile?.name || "").split(" ")[0]}
        streak={streak}
        onAsk={() => openAssistant()}
      />
      {/* rarely needed overlays: loaded after the first screen, or the moment they are asked for */}
      <LateMount load={() => import("./components/AssistantPanel")} events={["flexfit:ask"]} keys={(e) => e.key === "?"} go={setCurrentPage} />
      <LateMount load={() => import("./components/CommandPalette")} events={["ff:palette"]} keys={(e) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k"} go={setCurrentPage} />
      <MedReminderHost />
      <TourHost page={currentPage} go={setCurrentPage} profile={profile} />
    </>
  );

  if (profile && profile.onboarded === false) {
    return (
      <TabSuspense tab={currentPage}>
      <OnboardingPage
        profile={profile}
        onDone={(updated) => {
          queueTour();
          setProfile(updated);
          try {
            const saved = JSON.parse(localStorage.getItem("mydailyos_dash_v1") || "null");
            if (saved) localStorage.setItem("mydailyos_dash_v1", JSON.stringify({ ...saved, profile: updated }));
          } catch { /* ignore */ }
        }}
      />
      </TabSuspense>
    );
  }

  // ============================================================
  // FOOD LOGGER PAGE
  // ============================================================

  if (currentPage === "foodLogger") {
    return (
      <div className="app">

        {shell}

        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
          <FoodLogger
            date={today}
            goTo={setCurrentPage}
            onBack={() =>
              setCurrentPage("dashboard")
            }
          />
        </TabSuspense>
        </main>

      </div>
    );
  }

  // ============================================================
  // EXERCISE PAGE
  // ============================================================

  if (currentPage === "health") {
    return (
      <div className="app">
        {shell}
        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
            <HealthPage onBack={() => setCurrentPage("dashboard")} />
          </TabSuspense>
        </main>
      </div>
    );
  }

  if (currentPage === "exercise") {
    return (
      <div className="app">

        {shell}

        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
          <ExercisePage
            onBack={() =>
              setCurrentPage("dashboard")
            }
          />
        </TabSuspense>
        </main>

      </div>
    );
  }

  // ============================================================
  // TASK PAGE
  // ============================================================

  if (currentPage === "task") {
    return (
      <div className="app">

        {shell}

        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
          <TaskPage
            onBack={() =>
              setCurrentPage("dashboard")
            }
          />
        </TabSuspense>
        </main>

      </div>
    );
  }

  // ============================================================
  // HABIT PAGE
  // ============================================================

  if (currentPage === "habit") {
    return (
      <div className="app">

        {shell}

        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
          <HabitPage
            onBack={() =>
              setCurrentPage("dashboard")
            }
          />
        </TabSuspense>
        </main>

      </div>
    );
  }

  // ============================================================
  // WATER PAGE
  // ============================================================

  if (currentPage === "water") {
    return (
      <div className="app">

        {shell}

        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
          <WaterPage
            onBack={() =>
              setCurrentPage("dashboard")
            }
          />
        </TabSuspense>
        </main>

      </div>
    );
  }

  // ============================================================
  // WEIGHT PAGE
  // ============================================================

  if (currentPage === "weight") {
    return (
      <div className="app">

        {shell}

        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
          <WeightPage
            onBack={() =>
              setCurrentPage("dashboard")
            }
          />
        </TabSuspense>
        </main>

      </div>
    );
  }

  // ============================================================
  // PROFILE PAGE
  // ============================================================

  if (currentPage === "profile") {
    return (
      <div className="app">

        {shell}

        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
          <ProfilePage
            onBack={() =>
              setCurrentPage("dashboard")
            }
          />
        </TabSuspense>
        </main>

      </div>
    );
  }

  // ============================================================
  // PROGRESS PAGE
  // ============================================================

  if (currentPage === "admin") {
    return (
      <div className="app">
        {shell}
        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
            <AdminPage onBack={() => { try { history.replaceState(null, "", location.pathname + location.search); } catch { /* ignore */ } setCurrentPage("dashboard"); }} />
          </TabSuspense>
        </main>
      </div>
    );
  }

  // Body plan and Workouts are one page now ("bodyPlan" still works as a link: it opens the Body tab).
  if (currentPage === "workouts" || currentPage === "bodyPlan") {
    return (
      <div className="app">
        {shell}
        <main key="workouts" className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
            <WorkoutPlanPage key={currentPage} profile={profile} startView={currentPage === "bodyPlan" ? "body" : undefined} />
          </TabSuspense>
        </main>
      </div>
    );
  }

  // Gym log: sets/reps, body weight and measurements. Stored in this browser only (never uploaded).
  if (currentPage === "wplanner") {
    return (
      <div className="app">
        {shell}
        <main key="wplanner" className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
            <WorkoutPlannerPage onBack={() => setCurrentPage("workouts")} onStart={() => setCurrentPage("exercise")} />
          </TabSuspense>
        </main>
      </div>
    );
  }

  if (currentPage === "gymlog") {
    return (
      <div className="app">
        {shell}
        <main key="gymlog" className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
            <GymLogPage onBack={() => setCurrentPage("workouts")} onOpenWeight={() => setCurrentPage("weight")} />
          </TabSuspense>
        </main>
      </div>
    );
  }

  if (currentPage === "tools") {
    return (
      <div className="app">
        {shell}
        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
            <ToolsPage onBack={() => setCurrentPage("dashboard")} />
          </TabSuspense>
        </main>
      </div>
    );
  }

  if (currentPage === "coach") {
    return (
      <div className="app">
        {shell}
        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
            <CoachPage onBack={() => setCurrentPage("dashboard")} />
          </TabSuspense>
        </main>
      </div>
    );
  }

  if (currentPage === "goals") {
    return (
      <div className="app">
        {shell}
        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
          <GoalsPage onBack={() => setCurrentPage("dashboard")} />
        </TabSuspense>
        </main>
      </div>
    );
  }

  if (currentPage === "progress") {
    return (
      <div className="app">
        {shell}
        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
          <ProgressPage onBack={() => setCurrentPage("dashboard")} />
        </TabSuspense>
        </main>
      </div>
    );
  }

  if (currentPage === "planner" || currentPage === "recipes") {
    return (
      <div className="app">
        {shell}
        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
            {currentPage === "planner"
              ? <PlannerPage onBack={() => setCurrentPage("dashboard")} goTo={setCurrentPage} />
              : <RecipesPage onBack={() => setCurrentPage("foodLogger")} />}
          </TabSuspense>
        </main>
      </div>
    );
  }

  // ============================================================
  // FOOD PAGE
  // ============================================================

  if (currentPage === "food") {
    return (
      <div className="app">

        {shell}

        <main key={currentPage} className="dashboard fx-page">
          <TabSuspense tab={currentPage}>
          <FoodPage />
        </TabSuspense>
        </main>

      </div>
    );
  }

  // Targets follow body weight when it is known; saved goals are the fallback.
  // The calorie budget, ring and plan all come from the one shared model (DashboardHero / CalorieBalance).

  const waterTarget = currentBoost(resolveTargets(profile)?.waterMl ?? 3000).goalMl; // plus the optional hot-day boost

  // ============================================================
  // WEIGHT GOAL CALCULATIONS
  // ============================================================

  const sortedWeightHistory = [
    ...weightHistory,
  ].sort((a, b) => {
    const dateComparison =
      String(a.date).localeCompare(String(b.date));

    if (dateComparison !== 0) {
      return dateComparison;
    }

    return (
      new Date(a.createdAt || 0) -
      new Date(b.createdAt || 0)
    );
  });

  // ============================================================
  // DASHBOARD
  // ============================================================

  return (
    <div className="app">

      {/* ====================================================== */}
      {/* TOP BAR */}
      {/* ====================================================== */}

      {shell}

      <main key={currentPage} className="dashboard fx-page">

        {cachedAt && <InstantOpenStrip at={cachedAt} refreshing={navigator.onLine} />}

        <HomeDashboard
          profile={profile}
          summary={dailySummary}
          activity={activitySummary}
          water={waterSummary}
          waterTarget={waterTarget}
          latestWeight={latestWeight}
          weightHistory={sortedWeightHistory}
          tasks={tasks}
          setTasks={setTasks}
          habits={habits}
          habitLogs={habitLogs}
          setHabitLogs={setHabitLogs}
          goTo={setCurrentPage}
          onAsk={openAssistant}
          syncTick={syncTick}
          onChanged={() => setSyncTick((t) => t + 1)}
        />

      </main>

    </div>
  );
}

export default App;
