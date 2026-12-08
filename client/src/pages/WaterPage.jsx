import { confirmAction } from "../utils/confirm";
import { undoGate } from "../utils/undo";
import Buddy, { BuddyEmpty } from "../motion/Buddy";
import { notify } from "../utils/notify";
import { apiFetch } from "../config/api";
import { useEffect, useState } from "react";
import { getLocalDate } from "../utils/date";
import { API_URL } from "../config";
import { resolveTargets } from "../utils/energy";
import { useWaterBoost } from "../utils/weatherStore";
import WeatherWaterCard from "../components/WeatherWaterCard";
import GoalBar from "../components/GoalBar";
import { useT } from "../i18n";

const DEFAULT_WATER_GOAL = 3000;

function WaterPage({ onBack }) {
  const { t } = useT();
  const today = getLocalDate();

  const [logs, setLogs] = useState([]);
  const [totalMl, setTotalMl] = useState(0);

  const [amount, setAmount] = useState(500);
  const [loading, setLoading] = useState(false);

  const [waterGoal, setWaterGoal] = useState(
    DEFAULT_WATER_GOAL
  );
  const [weightKg, setWeightKg] = useState(null);
  const boost = useWaterBoost(waterGoal);
  const goal = boost.goalMl; // the goal after the optional hot-day rule

  // ============================================================
  // LOAD TODAY'S WATER
  // ============================================================

  const fetchWater = async () => {
    try {
      const response = await apiFetch(
        `${API_URL}/api/water?date=${today}`
      );

      const data = await response.json();

      if (data.success) {
        setLogs(data.logs);
        setTotalMl(data.totalMl);
      }
    } catch (error) {
      console.error(
        "Failed to fetch water:",
        error
      );
    }
  };

  // ============================================================
  // LOAD PROFILE WATER GOAL
  // ============================================================

  const fetchProfile = async () => {
    try {
      const response = await apiFetch(
        `${API_URL}/api/profile`
      );

      const data = await response.json();

      if (data.success) {
        // Same water target as Home and the phone: the shared model (~35 ml per kg when the weight is known, else the saved goal).
        const T = resolveTargets(data.profile);
        if (Number(data.profile?.currentWeightKg) > 0) setWeightKg(Number(data.profile.currentWeightKg));
        if (T) setWaterGoal(T.waterMl);
      }
    } catch (error) {
      console.error(
        "Failed to fetch profile:",
        error
      );
    }
  };

  useEffect(() => {
    fetchWater();
    fetchProfile();
  }, []);

  // ============================================================
  // ADD WATER
  // ============================================================

  // The glass shows up the moment you tap (and the total moves), the server confirms in the background, and if it fails the glass
  // is taken back with a message. Nothing is disabled while it saves, so you can keep tapping.
  const addWater = async (amountMl) => {
    const amt = Number(amountMl);
    if (!amt || amt <= 0) {
      notify("Enter a valid amount.", "error");
      return;
    }

    const tempId = `tmp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    setLogs((cur) => [...cur, { _id: tempId, amountMl: amt, createdAt: new Date().toISOString(), pending: true }]);
    setTotalMl((t) => t + amt);
    const takeBack = () => { setLogs((cur) => cur.filter((x) => x._id !== tempId)); setTotalMl((t) => Math.max(0, t - amt)); };

    try {
      const response = await apiFetch(
        `${API_URL}/api/water`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ date: today, amountMl: amt }),
        }
      );
      const data = await response.json();

      if (data.success) {
        await fetchWater(); // swaps the pending glass for the saved one (also covers a change queued while offline)
      } else {
        takeBack();
        notify(data.message || "Failed to add water.", "error");
      }
    } catch (error) {
      console.error("Failed to add water:", error);
      takeBack();
      notify("Could not connect to the backend.", "error");
    }
  };

  // ============================================================
  // DELETE WATER
  // ============================================================

  const deleteWater = async (id) => {
    const go = await undoGate({ what: "Water entry", hide: () => setLogs((cur) => cur.filter((x) => x._id !== id)), restore: () => fetchWater() });
    if (!go) return;

    try {
      const response = await apiFetch(
        `${API_URL}/api/water/${id}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (data.success) {
        await fetchWater();
      }
    } catch (error) {
      console.error(
        "Failed to delete water:",
        error
      );
    }
  };

  return (
    <div className="water-page">

      {/* ====================================================== */}
      {/* HEADER */}
      {/* ====================================================== */}

      <div className="water-header">

        <div>

          <button
            className="secondary-button"
            onClick={onBack}
          >
            {t("ui.waterpage.back")}
          </button>

          <div className="bd-head"><h1>{t("ui.waterpage.water")}</h1><Buddy who="sunny" scene="drink" size={76} says="Sip time!" /></div>

          <p>
            {t("ui.waterpage.stay-hydrated-throughout-the-day")}
          </p>

        </div>

      </div>


      {/* ====================================================== */}
      {/* DAILY SUMMARY */}
      {/* ====================================================== */}

      <div className="card">

        <h2>{t("ui.waterpage.today-s-water")}</h2>

        <div className="water-total">

          <strong>
            {(totalMl / 1000).toFixed(2)} L
          </strong>

          <span>
            / {(goal / 1000).toFixed(1)} L
          </span>

        </div>

        <GoalBar value={totalMl} target={goal} unit="ml" color="#2587d9" />

        <p>
          {totalMl.toLocaleString()} ml consumed
        </p>

        <p className="water-target-note">
          <strong>Daily target: {goal.toLocaleString()} ml</strong>
          {weightKg
            ? " — based on your weight (35 ml per kg). It updates when you log a new weight."
            : " — add your weight in your profile and this target will be worked out for you (35 ml per kg)."}
        </p>
        {boost.reason && <p className="water-target-note" role="status">☀️ {boost.reason}</p>}

      </div>

      <WeatherWaterCard boost={boost} />

      {/* ====================================================== */}
      {/* QUICK ADD */}
      {/* ====================================================== */}

      <div className="card">

        <h2>{t("ui.waterpage.quick-add")}</h2>

        <div className="water-buttons">

          <button
            onClick={() =>
              addWater(250)
            }
            disabled={loading}
          >
            {t("ui.waterpage.250-ml")}
          </button>

          <button
            onClick={() =>
              addWater(500)
            }
            disabled={loading}
          >
            {t("ui.waterpage.500-ml")}
          </button>

          <button
            onClick={() =>
              addWater(750)
            }
            disabled={loading}
          >
            {t("ui.waterpage.750-ml")}
          </button>

          <button
            onClick={() =>
              addWater(1000)
            }
            disabled={loading}
          >
            +1 L
          </button>

        </div>

        <div className="water-custom">

          <input
            type="number"
            min="1"
            step="50"
            value={amount}
            onChange={(event) =>
              setAmount(
                event.target.value
              )
            }
          />

          <span>{t("ui.waterpage.ml")}</span>

          <button
            className="primary-button"
            onClick={() =>
              addWater(amount)
            }
            disabled={loading}
          >
            {t("ui.waterpage.add-water")}
          </button>

        </div>

      </div>


      {/* ====================================================== */}
      {/* TODAY'S LOG */}
      {/* ====================================================== */}

      <div className="card">

        <h2>{t("ui.waterpage.today-s-entries")}</h2>

        {logs.length === 0 ? (

          <BuddyEmpty scene="sad" size={96} title={t("ui.waterpage.no-water-yet")}>{t("ui.waterpage.grab-a-glass-and-log")}</BuddyEmpty>

        ) : (

          <div className="water-log-list">

            {logs.map((log) => (

              <div
                className="water-log"
                key={log._id}
                style={log.pending ? { opacity: 0.6 } : undefined}
                aria-busy={log.pending ? "true" : undefined}
              >

                <div>

                  <strong>
                    {log.amountMl} ml
                  </strong>

                  <small>
                    {new Date(
                      log.createdAt
                    ).toLocaleTimeString(
                      [],
                      {
                        hour: "2-digit",
                        minute: "2-digit",
                      }
                    )}
                  </small>

                </div>

                <button
                  className="delete-log-button"
                  aria-label={t("ui.waterpage.delete-water-entry")}
                  disabled={!!log.pending}
                  onClick={() =>
                    deleteWater(log._id)
                  }
                >
                  🗑️
                </button>

              </div>

            ))}

          </div>

        )}

      </div>

    </div>
  );
}

export default WaterPage;