import RecordsCard from "../components/RecordsCard";
import { confirmAction } from "../utils/confirm";
import { undoGate } from "../utils/undo";
import Buddy, { BuddyEmpty } from "../motion/Buddy";
import { notify } from "../utils/notify";
import { apiFetch } from "../config/api";
import { useEffect, useState } from "react";
import { API_URL } from "../config";
import { getLocalDate } from "../utils/date";
import { estimateBurn } from "../utils/energy";
import { mainKgNow, useMainWeight } from "../utils/mainWeight";
import { editRequest } from "../utils/logEdit";
import Training from "../components/Training";
import { useFlag } from "../utils/flagStore";
import { CHOICES_FLAG } from "../utils/workoutChoice";
// ONE logger for everything you do: the same screen as the Gym log (sets x reps x weight for lifts, seconds for holds, minutes + pace for cardio).
// What you log here lands in the Gym log and is counted once in Exercise and Home (utils/gymSyncRunner.js), so nothing is entered twice.
import ExerciseLogger from "../components/exercise/ExerciseLogger";
import ExerciseMuscles from "../components/exercise/ExerciseMuscles";

function ExercisePage({ onBack }) {
  const choices = useFlag(CHOICES_FLAG, false); // this page is then "History": logging lives on "Log"
  const [activities, setActivities] = useState([]);
  const [logs, setLogs] = useState([]);

  const [selectedActivity, setSelectedActivity] =
    useState("");

  const [duration, setDuration] = useState("");
  const mainState = useMainWeight();
  const weight = mainKgNow(mainState) ? String(mainKgNow(mainState)) : ""; // never typed here: it is the weight from the main Weight page
  const [notes, setNotes] = useState("");
  const [calories, setCalories] = useState(""); // optional: calories burned typed by the person
  const [history, setHistory] = useState([]);
  const [historyDays, setHistoryDays] = useState(14);
  const [profileWeight, setProfileWeight] = useState(null);

  const [loading, setLoading] = useState(false);

  // Local date (the old UTC date was a day behind early in the morning in India).
  const today = getLocalDate();
  const dayOffset = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    const pad = (v) => String(v).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  // ============================================================
  // FETCH ACTIVITIES
  // ============================================================

  const fetchActivities = async () => {
    try {
      const response = await apiFetch(
        `${API_URL}/api/activities`
      );

      const data = await response.json();

      if (data.success) {
        setActivities(data.activities);
      }
    } catch (error) {
      console.error(
        "Failed to fetch activities:",
        error
      );
    }
  };

  // ============================================================
  // FETCH TODAY'S LOGS
  // ============================================================

  const fetchLogs = async () => {
    try {
      const response = await apiFetch(
        `${API_URL}/api/activities/logs?date=${today}`
      );

      const data = await response.json();

      if (data.success) {
        setLogs(data.logs);
      }
    } catch (error) {
      console.error(
        "Failed to fetch activity logs:",
        error
      );
    }
  };

  const fetchHistory = async () => {
    try {
      const response = await apiFetch(
        `${API_URL}/api/activities/logs?from=${dayOffset(-(historyDays - 1))}&to=${today}`
      );
      const data = await response.json();
      if (data.success) setHistory(data.logs);
    } catch (error) {
      console.error("Failed to fetch exercise history:", error);
    }
  };

  useEffect(() => {
    fetchActivities();
    fetchLogs();
    (async () => {
      try {
        const r = await apiFetch(`${API_URL}/api/profile`);
        const d = await r.json();
        if (d.success && d.profile?.currentWeightKg) {
          setProfileWeight(Number(d.profile.currentWeightKg));
        }
      } catch (error) {
        console.error("Failed to fetch profile:", error);
      }
    })();
  }, []);

  useEffect(() => {
    fetchHistory();
  }, [historyDays]);

  // A gym log exercise just reached the server (utils/gymSyncRunner.js): show it here with its calories.
  useEffect(() => {
    const reload = () => { fetchLogs(); fetchHistory(); };
    window.addEventListener("ff:refresh", reload);
    return () => window.removeEventListener("ff:refresh", reload);
  }, [historyDays]);

  // ============================================================
  // LOG ACTIVITY
  // ============================================================

  const handleAddActivity = async (event) => {
    event.preventDefault();

    if (!selectedActivity) {
      notify("Please select an activity.", "error");
      return;
    }

    if (!duration || Number(duration) <= 0) {
      notify("Please enter a valid duration.", "error");
      return;
    }

    if (calories !== "" && !(Number(calories) >= 0)) {
      notify("Calories burned must be a number (or leave it blank).", "error");
      return;
    }
    if (calories === "" && !(Number(weight) || profileWeight)) {
      notify("Add your weight on the Weight page, or type the calories yourself.", "error");
      return;
    }

    setLoading(true);

    try {
      const response = await apiFetch(
        `${API_URL}/api/activities/logs`,
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            activityId: selectedActivity,
            date: today,
            durationMinutes: Number(duration),
            weightKg: Number(weight) || undefined,
            // blank -> the server estimates it from MET x weight x time
            caloriesBurned: calories === "" ? undefined : Number(calories),
            notes,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        notify(
          data.message ||
            "Failed to add activity."
        , "error");

        return;
      }

      // Clear form
      setSelectedActivity("");
      setDuration("");
      setNotes("");
      setCalories("");

      // Refresh today's activities + history
      fetchLogs();
      fetchHistory();

    } catch (error) {
      console.error(error);

      notify(
        "Could not connect to the backend."
      , "error");
    } finally {
      setLoading(false);
    }
  };

  // ============================================================
  // FIX A LOGGED WORKOUT (minutes, calories, day, note)
  // ============================================================

  const [editLog, setEditLog] = useState(null);   // { id, minutes, kcal, notes, date, kcalTouched }
  const startEdit = (log) => setEditLog({ id: log._id, minutes: String(log.durationMinutes), kcal: String(Math.round(log.caloriesBurned)), notes: log.notes || "", date: log.date, kcalTouched: false, orig: { durationMinutes: log.durationMinutes, caloriesBurned: log.caloriesBurned, notes: log.notes || "", date: log.date } });
  const saveEdit = async () => {
    const e = editLog;
    const r = editRequest(e.orig, e, dayOffset(1));   // only what changed is sent, so a note-only edit cannot reset calories typed by hand
    if (!r.ok) { notify(r.error, "error"); return; }
    if (!r.changed) { setEditLog(null); return; }
    try {
      const response = await apiFetch(`${API_URL}/api/activities/logs/${e.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(r.body) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not save the change.");
      notify("Workout updated.", "success");
      setEditLog(null); fetchLogs(); fetchHistory();
    } catch (err) { notify(err.message || "Could not save the change.", "error"); }
  };

  // ============================================================
  // DELETE ACTIVITY
  // ============================================================

  const handleDelete = async (id) => {
    const go = await undoGate({ what: "Activity", hide: () => setLogs((cur) => cur.filter((x) => x._id !== id)), restore: () => fetchLogs() });
    if (!go) return;

    try {
      const response = await apiFetch(
        `${API_URL}/api/activities/logs/${id}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (data.success) {
        fetchLogs();
        fetchHistory();
      } else {
        notify(
          data.message ||
            "Failed to delete activity."
        , "error");
      }
    } catch (error) {
      console.error(error);

      notify(
        "Could not connect to the backend."
      , "error");
    }
  };

  // ============================================================
  // TOTAL CALORIES
  // ============================================================

  // A row with source "gymlog" is the server copy of an exercise you logged above (same entry, same calories). The logger shows it with its sets
  // and lets you edit or delete it, so this list keeps only the rest (typed by time, Health Connect, finished workouts). Totals still count every row once.
  const otherLogs = logs.filter((l) => l.source !== "gymlog");
  const totalCalories = logs.reduce(
    (total, log) =>
      total +
      Number(log.caloriesBurned || 0),
    0
  );

  const totalMinutes = logs.reduce(
    (total, log) =>
      total +
      Number(log.durationMinutes || 0),
    0
  );

  // Dropdown order: everyday movement and gym first, then classes and sports, A-Z inside each group (was one long A-Z list).
  const CAT_FIRST = ["Strength", "Walking", "Running", "Cycling", "Cardio", "HIIT", "Swimming", "Mind & Mobility", "Cult.fit", "Sports", "Outdoor"];
  const groupedActivities = (() => {
    const m = new Map();
    for (const a of activities) { const c = a.category || "Other"; if (!m.has(c)) m.set(c, []); m.get(c).push(a); }
    const rank = (c) => { const i = CAT_FIRST.indexOf(c); return i < 0 ? 99 : i; };
    return [...m.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
      .map(([c, l]) => [c, [...l].sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }))]);
  })();
  const chosen = activities.find((a) => a._id === selectedActivity);
  const estimate =
    chosen && Number(duration) > 0 && (Number(weight) || profileWeight) > 0
      ? estimateBurn(chosen.met, Number(weight) || profileWeight, Number(duration))
      : 0;

  const byDay = history.reduce((m, log) => {
    (m[log.date] = m[log.date] || []).push(log);
    return m;
  }, {});
  const historyDates = Object.keys(byDay).sort().reverse();
  const historyCalories = history.reduce((t, l) => t + Number(l.caloriesBurned || 0), 0);

  const timeForm = (
    <div className="xl-timeform">
      <p className="xl-muted">Pick the activity and how long you did it. Calories are estimated from the activity, your weight and the time, or type your own number.</p>
<form
          className="exercise-form"
          onSubmit={handleAddActivity}
        >

          {/* Activity */}

          <div className="form-group">

            <label>
              Activity
            </label>

            <select
              value={selectedActivity}
              onChange={(event) =>
                setSelectedActivity(
                  event.target.value
                )
              }
            >

              <option value="">
                Select an activity
              </option>

              {groupedActivities.map(([category, list]) => (
                <optgroup key={category} label={category}>
                  {list.map((activity) => (
                    <option key={activity._id} value={activity._id}>{activity.name}</option>
                  ))}
                </optgroup>
              ))}

            </select>

          </div>


          {/* Duration */}

          <div className="form-group">

            <label>
              Duration
            </label>

            <div className="input-with-unit">

              <input
                type="number"
                min="1"
                placeholder="45"
                value={duration}
                onChange={(event) =>
                  setDuration(
                    event.target.value
                  )
                }
              />

              <span>
                minutes
              </span>

            </div>

          </div>


          {/* Weight: read from the main Weight page, not typed here */}

          <div className="form-group">
            <label>Weight</label>
            <p className="xl-muted" style={{ margin: 0 }}>{weight ? `${weight} kg` : "Not logged yet"} · taken from your Weight page (Home)</p>
            {!weight && !profileWeight && <p className="xl-muted" role="status">Add your weight on the Weight page to get a calorie estimate, or type the calories yourself.</p>}
          </div>


          {/* Calories burned */}

          <div className="form-group">

            <label>
              Calories burned (optional)
            </label>

            <div className="input-with-unit">

              <input
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                placeholder={
                  estimate
                    ? `Auto: about ${Math.round(estimate)}`
                    : "Leave blank to auto-estimate"
                }
                value={calories}
                onChange={(event) =>
                  setCalories(event.target.value)
                }
              />

              <span>kcal</span>

            </div>

            {estimate > 0 && calories === "" && (
              <small>
                Estimated {Math.round(estimate)} kcal for {chosen.name} ·{" "}
                {duration} min. Type your own number (e.g. from a watch) to override it.
              </small>
            )}

          </div>


          {/* Notes */}

          <div className="form-group">

            <label>
              Notes
            </label>

            <textarea
              placeholder="Optional notes"
              value={notes}
              onChange={(event) =>
                setNotes(
                  event.target.value
                )
              }
            />

          </div>


          <button
            className="primary-button"
            type="submit"
            disabled={loading}
          >
            {loading
              ? "Saving..."
              : "Add Exercise"}
          </button>

        </form>
    </div>
  );

  return (
    <div className="exercise-page">
      <RecordsCard />

      {/* ======================================================
          HEADER
      ====================================================== */}

      <div className="page-header">

        <div>
          <div className="bd-head"><h1>{choices ? "History" : "Exercise"}</h1><Buddy who="goku" scene="lift" size={76} says="Let's lift!" /></div>

          <p>
            Track your activities and calories burned.
          </p>
        </div>

        <button
          className="secondary-button"
          onClick={onBack}
        >
          ← Dashboard
        </button>

      </div>



      {/* ======================================================
          TODAY SUMMARY
      ====================================================== */}

      <div className="exercise-summary-grid">

        <div className="card">
          <span className="card-icon">
            🔥
          </span>

          <p>Calories Burned</p>

          <h3>
            {Math.round(totalCalories)}
            <small> kcal</small>
          </h3>
        </div>


        <div className="card">
          <span className="card-icon">
            ⏱️
          </span>

          <p>Exercise Time</p>

          <h3>
            {totalMinutes}
            <small> min</small>
          </h3>
        </div>


        <div className="card">
          <span className="card-icon">
            🏃
          </span>

          <p>Activities</p>

          <h3>
            {logs.length}
          </h3>
        </div>

      </div>


      {/* ======================================================
          LOG AN EXERCISE (the same logger as the Gym log: the form follows the exercise you pick)
      ====================================================== */}

      {choices ? (
        // History first: logging is one tap away here (and still has the "By time" form the Log page does not)
        <details className="large-card">
          <summary>＋ Log something</summary>
          <ExerciseLogger timeForm={timeForm} />
        </details>
      ) : (
      <div className="large-card">
        <div className="section-header">
          <div>
            <h2>Log an exercise</h2>
            <p>Search, tap, fill the sets, save. Yoga, sports and anything without sets go under “By time”.</p>
          </div>
        </div>
        <ExerciseLogger timeForm={timeForm} />
      </div>
      )}

      {!choices && <Training activities={activities} onLogged={fetchLogs} />}

      <ExerciseMuscles logs={history} refreshKey={logs.length} />



      {/* ======================================================
          TODAY'S ACTIVITIES
      ====================================================== */}

      <div className="large-card">

        <div className="section-header">

          <div>
            <h2>
              Today's Activities
            </h2>

            <p>
              {otherLogs.length} other activit{otherLogs.length === 1 ? "y" : "ies"} today. Exercises you log above are listed in the logger.
            </p>
          </div>

        </div>


        {logs.length === 0 ? (

          <BuddyEmpty scene="sad" title="No exercise yet today">
            Even 10 minutes counts. Add your first activity above and I will cheer you on!
          </BuddyEmpty>

        ) : otherLogs.length === 0 ? (

          <p className="md-sub">Nothing else today. Your logged exercises are in the logger above.</p>

        ) : (

          <div className="activity-list">

            {otherLogs.map((log) => (

              <div
                className={`activity-row${editLog && editLog.id === log._id ? " is-editing" : ""}`}
                key={log._id}
              >

                <div className="activity-info">

                  <strong>
                    {log.activityName}
                  </strong>

                  <span>
                    {log.durationMinutes} min
                    {" • "}
                    {log.weightKg} kg
                    {" • "}
                    MET {log.met}
                    {" • "}
                    {log.caloriesSource === "manual" ? "entered by you" : "estimated"}
                    {log.source === "healthconnect" ? ` • from ${log.sourceApp || "Health Connect"}${log.avgHeartRate ? ` • avg ${log.avgHeartRate} bpm` : ""}` : ""}
                  </span>

                </div>


                <div className="activity-calories">

                  <strong>
                    {Math.round(
                      log.caloriesBurned
                    )} kcal
                  </strong>

                  {log.source !== "gymlog" && (
                    <button className="delete-button" aria-label="Edit workout log" title="Fix minutes, calories, day or note" onClick={() => startEdit(log)}>✏️</button>
                  )}

                  <button
                    className="delete-button"
                    aria-label="Delete workout log"
                    onClick={() =>
                      handleDelete(
                        log._id
                      )
                    }
                  >
                    🗑️
                  </button>

                </div>

                {editLog && editLog.id === log._id && (
                  <div className="activity-edit" style={{ flexBasis: "100%", display: "grid", gap: 8, marginTop: 10 }}>
                    <label>Minutes <input type="number" min="1" max="1440" inputMode="numeric" value={editLog.minutes} onChange={(ev) => setEditLog({ ...editLog, minutes: ev.target.value })} /></label>
                    <label>Calories burned <input type="number" min="0" max="20000" inputMode="numeric" value={editLog.kcal} onChange={(ev) => setEditLog({ ...editLog, kcal: ev.target.value, kcalTouched: true })} />
                      <small>{editLog.kcalTouched ? "Your number is kept." : "Leave it and the calories follow the new minutes."}</small></label>
                    <label>Day <input type="date" max={today} value={editLog.date} onChange={(ev) => setEditLog({ ...editLog, date: ev.target.value })} /></label>
                    <label>Note <input value={editLog.notes} maxLength={300} onChange={(ev) => setEditLog({ ...editLog, notes: ev.target.value })} /></label>
                    <div style={{ display: "flex", gap: 8 }}><button type="button" className="primary-button" onClick={saveEdit}>Save changes</button><button type="button" className="secondary-button" onClick={() => setEditLog(null)}>Cancel</button></div>
                  </div>
                )}

              </div>

            ))}

          </div>

        )}

      </div>

      <div className="large-card">

        <div className="section-header history-header">
          <div>
            <h2>Exercise History</h2>
            <p>
              {Math.round(historyCalories).toLocaleString()} kcal burned in the last {historyDays} days.
            </p>
          </div>

          <div className="serving-chips">
            {[7, 14, 30].map((d) => (
              <button
                type="button"
                key={d}
                className={historyDays === d ? "chip active" : "chip"}
                onClick={() => setHistoryDays(d)}
              >
                {d}d
              </button>
            ))}
          </div>
        </div>

        {historyDates.length === 0 ? (
          <p>No workouts in this period.</p>
        ) : (
          <div className="activity-list">
            {historyDates.map((d) => {
              const items = byDay[d];
              const kcal = items.reduce((t, l) => t + Number(l.caloriesBurned || 0), 0);
              const mins = items.reduce((t, l) => t + Number(l.durationMinutes || 0), 0);
              return (
                <div className="history-day" key={d}>
                  <div className="history-day-head">
                    <strong>{d === today ? "Today" : new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</strong>
                    <span>{Math.round(kcal)} kcal · {mins} min</span>
                  </div>
                  {items.map((l) => (
                    <div className="history-item" key={l._id}>
                      <span>{l.activityName} — {l.source === "gymlog" && l.sets && l.sets.length ? `${l.sets.length} sets · ` : ""}{l.durationMinutes} min{l.source === "healthconnect" ? ` · from ${l.sourceApp || "Health Connect"}${l.avgHeartRate ? ` · avg ${l.avgHeartRate} bpm` : ""}` : ""}</span>
                      <span>{Math.round(l.caloriesBurned)} kcal</span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}

      </div>

    </div>
  );
}

export default ExercisePage;