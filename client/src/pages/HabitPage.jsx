import { confirmAction } from "../utils/confirm";
import { undoGate } from "../utils/undo";
import Buddy, { BuddyEmpty } from "../motion/Buddy";
import StreakFlame from "../motion/StreakFlame";
import { notify } from "../utils/notify";
import { apiFetch } from "../config/api";
import { useEffect, useState } from "react";
import { getLocalDate } from "../utils/date";
import { API_URL } from "../config";
import { useT } from "../i18n";

function HabitPage({ onBack }) {
  const { t } = useT();
  const today = getLocalDate();

  const [habits, setHabits] = useState([]);
  const [habitLogs, setHabitLogs] = useState([]);
const [habitStats, setHabitStats] = useState({});
  const [form, setForm] = useState({
    name: "",
    description: "",
    category: "General",
    frequency: "daily",
    target: 1,
    unit: "times",
    notes: "",
    anchorText: "",
    anchorTime: "",
  });

  const [loading, setLoading] = useState(false);

  // ============================================================
  // LOAD HABITS
  // ============================================================

  const fetchHabitStats = async (habitList) => {
  try {
    const statsResults = await Promise.all(
      habitList.map(async (habit) => {
        const response = await apiFetch(
          `${API_URL}/api/habits/${habit._id}/stats`
        );

        const data = await response.json();

        return {
          habitId: habit._id,
          stats: data.success
            ? data.stats
            : {
                currentStreak: 0,
                totalCompleted: 0,
                totalLogged: 0,
                completionRate: 0,
              },
        };
      })
    );

    const statsMap = {};

    statsResults.forEach((item) => {
      statsMap[item.habitId] = item.stats;
    });

    setHabitStats(statsMap);
  } catch (error) {
    console.error(
      "Failed to fetch habit stats:",
      error
    );
  }
};


  const fetchHabits = async () => {
  try {
    const response = await apiFetch(
      `${API_URL}/api/habits`
    );

    const data = await response.json();

    if (data.success) {
      setHabits(data.habits);

      await fetchHabitStats(data.habits);
    }
  } catch (error) {
    console.error(
      "Failed to fetch habits:",
      error
    );
  }
};

  // ============================================================
  // LOAD TODAY'S LOGS
  // ============================================================

  const fetchHabitLogs = async () => {
    try {
      const response = await apiFetch(
        `${API_URL}/api/habits/logs?date=${today}`
      );

      const data = await response.json();

      if (data.success) {
        setHabitLogs(data.logs);
      }
    } catch (error) {
      console.error(
        "Failed to fetch habit logs:",
        error
      );
    }
  };
  
  useEffect(() => {
    fetchHabits();
    fetchHabitLogs();
  }, []);

  // ============================================================
  // FORM CHANGE
  // ============================================================

  const handleChange = (event) => {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  // ============================================================
  // CREATE HABIT
  // ============================================================

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!form.name.trim()) {
      notify("Please enter a habit name.", "error");
      return;
    }

    try {
      setLoading(true);

      const response = await apiFetch(
        `${API_URL}/api/habits`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ...form,
            target: Number(form.target),
            anchor: { text: form.anchorText, time: form.anchorTime },
          }),
        }
      );

      const data = await response.json();

      if (data.success) {
        setForm({
          name: "",
          description: "",
          category: "General",
          frequency: "daily",
          target: 1,
          unit: "times",
          notes: "",
          anchorText: "",
          anchorTime: "",
        });

        await fetchHabits();
      } else {
        notify(
          data.message ||
            "Failed to create habit."
        , "error");
      }
    } catch (error) {
      console.error(
        "Failed to create habit:",
        error
      );

      notify(
        "Could not connect to the backend."
      , "error");
    } finally {
      setLoading(false);
    }
  };

  // ============================================================
  // GET LOG FOR HABIT
  // ============================================================

  const getHabitLog = (habitId) => {
    return habitLogs.find(
      (log) => log.habitId === habitId
    );
  };

  // ============================================================
  // UPDATE HABIT PROGRESS
  // ============================================================

  const updateHabitProgress = async (
    habit,
    value
  ) => {
    try {
      const response = await apiFetch(
        `${API_URL}/api/habits/logs`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            habitId: habit._id,
            date: today,
            completedValue: Number(value),
          }),
        }
      );

      const data = await response.json();

      if (data.success) {
        await fetchHabitLogs();
  await fetchHabitStats(habits);
      } else {
        notify(
          data.message ||
            "Failed to update habit."
        , "error");
      }
    } catch (error) {
      console.error(
        "Failed to update habit:",
        error
      );
    }
  };

  // ============================================================
  // DELETE HABIT
  // ============================================================

  const deleteHabit = async (id) => {
    const go = await undoGate({ what: "Habit", hide: () => setHabits((cur) => cur.filter((x) => x._id !== id)), restore: () => fetchHabits() });
    if (!go) return;

    try {
      const response = await apiFetch(
        `${API_URL}/api/habits/${id}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (data.success) {
        await fetchHabits();
      }
    } catch (error) {
      console.error(
        "Failed to delete habit:",
        error
      );
    }
  };

  return (
    <div className="habit-page">

      {/* ====================================================== */}
      {/* HEADER */}
      {/* ====================================================== */}

      <div className="habit-header">

        <div>
          <button
            className="secondary-button"
            onClick={onBack}
          >
            {t("ui.habitpage.back")}
          </button>

          <div className="bd-head"><h1>{t("ui.habitpage.habits")}</h1><Buddy scene="habit" size={76} says="Keep the streak!" /></div>

          <p>
            {t("ui.habitpage.build-consistency-one-day-at")}
          </p>
        </div>

      </div>


      {/* ====================================================== */}
      {/* CONTENT */}
      {/* ====================================================== */}

      <div className="habit-layout">

        {/* ==================================================== */}
        {/* ADD HABIT */}
        {/* ==================================================== */}

        <div className="card">

          <h2>{t("ui.habitpage.add-habit")}</h2>

          <form onSubmit={handleSubmit}>

            <label>{t("ui.habitpage.habit-name")}</label>

            <input
              type="text"
              name="name"
              placeholder={t("ui.habitpage.example-drink-water")}
              value={form.name}
              onChange={handleChange}
            />


            <label>{t("ui.habitpage.description")}</label>

            <textarea
              name="description"
              placeholder={t("ui.habitpage.describe-your-habit")}
              value={form.description}
              onChange={handleChange}
            />


            <label>{t("ui.habitpage.anchor-optional")}</label>

            <input
              type="text"
              name="anchorText"
              maxLength={80}
              placeholder={t("ui.habitpage.after-e-g-brushing-my")}
              value={form.anchorText}
              onChange={handleChange}
            />
            <label>{t("ui.habitpage.remind-me-at-optional-the")}</label>
            <input type="time" name="anchorTime" value={form.anchorTime} onChange={handleChange} />

            <label>{t("ui.habitpage.category")}</label>

            <select
              name="category"
              value={form.category}
              onChange={handleChange}
            >
              <option value="General">
                {t("ui.habitpage.general")}
              </option>

              <option value="Health">
                {t("ui.habitpage.health")}
              </option>

              <option value="Fitness">
                {t("ui.habitpage.fitness")}
              </option>

              <option value="Learning">
                {t("ui.habitpage.learning")}
              </option>

              <option value="Work">
                {t("ui.habitpage.work")}
              </option>

              <option value="Personal">
                {t("ui.habitpage.personal")}
              </option>
            </select>


            <label>{t("ui.habitpage.frequency")}</label>

            <select
              name="frequency"
              value={form.frequency}
              onChange={handleChange}
            >
              <option value="daily">
                {t("ui.habitpage.daily")}
              </option>

              <option value="weekdays">
                {t("ui.habitpage.weekdays")}
              </option>

              <option value="weekly">
                {t("ui.habitpage.weekly")}
              </option>
            </select>


            <label>{t("ui.habitpage.target")}</label>

            <input
              type="number"
              name="target"
              min="1"
              step="any"
              value={form.target}
              onChange={handleChange}
            />


            <label>{t("ui.habitpage.unit")}</label>

            <input
              type="text"
              name="unit"
              placeholder={t("ui.habitpage.times-liters-minutes")}
              value={form.unit}
              onChange={handleChange}
            />


            <label>{t("ui.habitpage.notes")}</label>

            <textarea
              name="notes"
              placeholder={t("ui.habitpage.optional-notes")}
              value={form.notes}
              onChange={handleChange}
            />


            <button
              type="submit"
              className="primary-button"
              disabled={loading}
            >
              {loading
                ? "Adding..."
                : "+ Add Habit"}
            </button>

          </form>

        </div>


        {/* ==================================================== */}
        {/* TODAY'S HABITS */}
        {/* ==================================================== */}

        <div className="card">

          <div className="section-header">

            <div>
              <h2>{t("ui.habitpage.today-s-habits")}</h2>

              <p>
                {today}
              </p>
            </div>

          </div>


          {habits.length === 0 ? (

            <BuddyEmpty scene="sad" size={96} title={t("ui.habitpage.no-habits-yet")}>{t("ui.habitpage.create-one-above-and-i")}</BuddyEmpty>

          ) : (

            <div className="habit-list">

              {habits.map((habit) => {

                const log =
                  getHabitLog(habit._id);

                const currentValue =
                  log?.completedValue || 0;
                const stats =
  habitStats[habit._id] || {
    currentStreak: 0,
    totalCompleted: 0,
    totalLogged: 0,
    completionRate: 0,
  };
                const progress =
                  Math.min(
                    (currentValue /
                      habit.target) *
                      100,
                    100
                  );
                  

                return (
                  <div
                    className="habit-item"
                    key={habit._id}
                  >

                    <div className="habit-item-top">

                      <div>

                        <h3>
                          {habit.name}
                        </h3>

                        <small>
                          {habit.category}
                          {" • "}
                          {habit.frequency}
                        </small>
                        <div className="habit-stats">
  <span className="habit-streak"><StreakFlame streak={stats.currentStreak} compact /></span>

  <span>
    ✅ {stats.totalCompleted} completed
  </span>

  <span>
    📊 {stats.completionRate}%
  </span>
</div>

                      </div>

                      <button
                        className="delete-log-button"
                        aria-label={t("ui.habitpage.delete-habit")}
                        onClick={() =>
                          deleteHabit(
                            habit._id
                          )
                        }
                      >
                        🗑️
                      </button>

                    </div>


                    {habit.anchor?.text && (
                      <p>⚓ After {habit.anchor.text.replace(/^after\s+/i, "")}{habit.anchor.time ? ` · ${habit.anchor.time}` : ""}</p>
                    )}

                    {habit.description && (
                      <p>
                        {habit.description}
                      </p>
                    )}


                    <div className="habit-progress">

                      <div
                        className="progress-bar"
                      >
                        <div
                          className="progress-fill"
                          style={{
                            width: `${progress}%`,
                          }}
                        ></div>
                      </div>

                      <span>
                        {currentValue} /{" "}
                        {habit.target}{" "}
                        {habit.unit}
                      </span>

                    </div>


                    <div className="habit-actions">

                      <button
                        onClick={() =>
                          updateHabitProgress(
                            habit,
                            Math.max(
                              0,
                              currentValue - 1
                            )
                          )
                        }
                      >
                        −
                      </button>

                      <button
                        onClick={() =>
                          updateHabitProgress(
                            habit,
                            currentValue + 1
                          )
                        }
                      >
                        +1
                      </button>

                      <button
                        onClick={() =>
                          updateHabitProgress(
                            habit,
                            habit.target
                          )
                        }
                      >
                        {t("ui.habitpage.complete")}
                      </button>

                    </div>

                  </div>
                );
              })}

            </div>

          )}

        </div>

      </div>

    </div>
  );
}

export default HabitPage;