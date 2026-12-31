import { notify } from "../utils/notify";
import Buddy from "../motion/Buddy";
import { apiFetch } from "../config/api";
import { useEffect, useRef, useState } from "react";
import { API_URL } from "../config";
import DataControls from "../components/DataControls";
import CharacterSettings from "../components/CharacterSettings";
import { CoachLearning, ToneSettings } from "../components/CoachCards";
import UiSettings from "../components/UiSettings";
import ShareLinkCard from "../components/ShareLinkCard";
import { TourSettings } from "../tour/TourHost";
import ReportControls from "../components/ReportControls";
import { expectedEnergy } from "../utils/energy";
import WeightReveal from "../components/WeightReveal";
import { PersonalInfoCard } from "../components/profile/PersonalInfoCard";
import { HealthCard } from "../components/HealthStep";
import { BodyProfileCard } from "../components/profile/BodyProfileCard";
import { DailyGoalsCard } from "../components/profile/DailyGoalsCard";
import { WeightGoalCard } from "../components/profile/WeightGoalCard";
import { postWeighIn } from "../utils/weighIn";
import { splitProfileSave, saveWithWeighIn } from "../utils/profileSave";

import { useFlag } from "../utils/flagStore";
import { GOALS_FLAG } from "../utils/goalsHub";

// The PATCH shape of a form. Used twice: for the form as loaded and as saved, so only real changes are sent.
function toBody(form) {
  const num = (x) => (x === "" || x === null || x === undefined ? null : Number(x));
  return {
    name: form.name,
    dateOfBirth: form.dateOfBirth || "",
    sex: form.sex,
    heightCm: num(form.heightCm),
    currentWeightKg: num(form.currentWeightKg),
    activityLevel: form.activityLevel,
    goals: {
      calorieMode: form.calorieMode,
      weeklyPaceKg: Number(form.weeklyPaceKg) || 0.5,
      ...(form.calorieMode === "manual" && Number(form.calorieTarget) >= 500 ? { calorieTarget: Number(form.calorieTarget) } : {}),
      proteinTarget: num(form.proteinTarget),
      waterTargetMl: Number(form.waterTargetMl),
      stepsTarget: Number(form.stepsTarget),
      targetWeightKg: num(form.targetWeightKg),
    },
  };
}

function ProfilePage({ onBack }) {
  const hub = useFlag(GOALS_FLAG, false); // goals are edited on the Goals screen only
  const [form, setForm] = useState({
    name: "",
    age: "",
    dateOfBirth: "",
    sex: "",
    heightCm: "",
    currentWeightKg: "",
    activityLevel: "moderate",

    calorieTarget: 1800,
    calorieMode: "auto",
    weeklyPaceKg: 0.5,
    proteinTarget: "",
    waterTargetMl: 3000,
    stepsTarget: 10000,
    targetWeightKg: "",
  });
  const loaded = useRef(null);          // the form as it was loaded (PATCH shape)
  if (loaded.current === null) loaded.current = toBody(form);

  // The saved profile as the server holds it: activity mode, the 7-day activity reading, measured maintenance, your calorie floor.
  // The preview below must use them, or it shows a number the app is not actually using.
  const [live, setLive] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingProfile, setLoadingProfile] =
    useState(true);

  // ============================================================
  // BMR
  // ============================================================

  // The same plan the dashboard and the mobile app use (Mifflin-St Jeor, activity, goal weight, pace, or your own number).
  const plan = expectedEnergy({
    age: form.age,
    dateOfBirth: form.dateOfBirth,
    sex: form.sex,
    heightCm: form.heightCm,
    currentWeightKg: form.currentWeightKg,
    activityLevel: form.activityLevel,
    activityMode: live ? live.activityMode : undefined,
    autoActivity: live ? live.autoActivity : undefined,
    measuredTdee: live ? live.measuredTdee : undefined,
    ageSetAt: live ? live.ageSetAt : undefined,
    goals: {
      calorieFloor: live ? live.calorieFloor : undefined,
      targetWeightKg: form.targetWeightKg === "" ? null : Number(form.targetWeightKg),
      weeklyPaceKg: form.weeklyPaceKg,
      calorieMode: form.calorieMode,
      calorieTarget: Number(form.calorieTarget),
      // Build mode has no goal weight; typing one here ends it, as saving would.
      buildMode: live ? live.buildMode : undefined,
    },
  });
  const bmr = plan ? plan.bmr : null;
  const tdee = plan ? plan.tdee : null;

  // ============================================================
  // WEIGHT GOAL CALCULATIONS
  // ============================================================

  const currentWeight =
    Number(form.currentWeightKg) || null;

  const targetWeight =
    Number(form.targetWeightKg) || null;

  const weightDifference =
    currentWeight !== null &&
    targetWeight !== null
      ? Math.abs(currentWeight - targetWeight)
      : null;

  const weightDirection =
    currentWeight !== null &&
    targetWeight !== null
      ? targetWeight < currentWeight
        ? "Lose"
        : targetWeight > currentWeight
        ? "Gain"
        : "Maintain"
      : null;

  // ============================================================
  // LOAD PROFILE
  // ============================================================

  const fetchProfile = async () => {
    try {
      const response = await apiFetch(
        `${API_URL}/api/profile`
      );

      const data = await response.json();

      if (data.success) {
        const profile = data.profile;
        setLive({ activityMode: profile.activityMode, autoActivity: profile.autoActivity, measuredTdee: profile.measuredTdee, ageSetAt: profile.ageSetAt, calorieFloor: profile.goals?.calorieFloor, buildMode: profile.goals?.buildMode });

        const next = {
          name: profile.name || "",

          dateOfBirth: profile.dateOfBirth || "",

          age:
            profile.age !== null &&
            profile.age !== undefined
              ? profile.age
              : "",

          sex: profile.sex || "",

          heightCm:
            profile.heightCm !== null &&
            profile.heightCm !== undefined
              ? profile.heightCm
              : "",

          currentWeightKg:
            profile.currentWeightKg !== null &&
            profile.currentWeightKg !== undefined
              ? profile.currentWeightKg
              : "",

          activityLevel:
            profile.activityLevel || "moderate",

          calorieTarget:
            profile.goals?.calorieTarget ??
            1800,

          calorieMode:
            profile.goals?.calorieMode === "manual" ? "manual" : "auto",

          weeklyPaceKg:
            profile.goals?.weeklyPaceKg ?? 0.5,

          proteinTarget:
            profile.goals?.proteinTarget ?? "", // blank = automatic (follows weight + body goal, same as My Plan)

          waterTargetMl:
            profile.goals?.waterTargetMl ??
            3000,

          stepsTarget:
            profile.goals?.stepsTarget ??
            10000,

          targetWeightKg:
            profile.goals?.targetWeightKg !== null &&
            profile.goals?.targetWeightKg !== undefined
              ? profile.goals.targetWeightKg
              : "",

          // Read-only here (chosen on the Body plan page); only used for the link's wording. The save below never sends it.
          bodyType: profile.goals?.bodyType || "",
        };
        loaded.current = toBody(next);
        setForm(next);
      }
    } catch (error) {
      console.error(
        "Failed to fetch profile:",
        error
      );
    } finally {
      setLoadingProfile(false);
    }
  };

  useEffect(() => {
    fetchProfile();
  }, []);

  // ============================================================
  // FORM CHANGE
  // ============================================================

  const handleChange = (event) => {
    const {
      name,
      value,
    } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  // ============================================================
  // SAVE PROFILE
  // ============================================================

  const handleSubmit = async (event) => {
    event.preventDefault();

    try {
      setLoading(true);

      // Only what was changed on this screen is sent; a changed weight is saved as today's weigh-in.
      const after = toBody(form);
      const { weightKg, patch } = splitProfileSave(loaded.current, after);
      if (hub) delete patch.goals;

      await saveWithWeighIn({
        weightKg,
        patch,
        postWeight: postWeighIn,
        patchProfile: async (body) => {
          const response = await apiFetch(`${API_URL}/api/profile`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
          const data = await response.json();
          if (!data.success) throw new Error(data.message || "Failed to save profile.");
          return data;
        },
      });
      loaded.current = after;

      notify("Profile saved successfully.", "success");

      // Return to Dashboard so the
      // Dashboard reloads the latest Profile.
      onBack();
    } catch (error) {
      console.error("Failed to save profile:", error);
      notify(error.message || "Could not connect to the backend.", "error");
    } finally {
      setLoading(false);
    }
  };

  // ============================================================
  // LOADING SCREEN
  // ============================================================

  if (loadingProfile) {
    return (
      <div className="card">
        <p>Loading profile...</p>
      </div>
    );
  }

  // ============================================================
  // PAGE
  // ============================================================

  return (
    <div className="profile-page">

      {/* ====================================================== */}
      {/* HEADER */}
      {/* ====================================================== */}

      <div className="profile-page-header">

        <div>

          <button
            className="secondary-button"
            onClick={onBack}
          >
            ← Back
          </button>

          <div className="bd-head"><h1>Profile & Goals</h1><Buddy scene="wave" size={76} says="Hi there!" /></div>

          <p>
            Manage your body information
            and daily targets.
          </p>

        </div>

      </div>

      <form
        className="profile-form"
        onSubmit={handleSubmit}
      >

        {/* ==================================================== */}
        {/* PERSONAL INFORMATION */}
        {/* ==================================================== */}

        <PersonalInfoCard form={form} handleChange={handleChange} />

        {/* ==================================================== */}
        {/* BODY PROFILE */}
        {/* ==================================================== */}

        <BodyProfileCard form={form} handleChange={handleChange} />

        <HealthCard />

        {/* ==================================================== */}
        {/* DAILY GOALS */}
        {/* ==================================================== */}

        {hub ? (
          <div className="card">
            <h2>Goals and daily targets</h2>
            <button type="button" className="bp-cta" style={{ marginBottom: 12 }} onClick={() => window.dispatchEvent(new CustomEvent("ff:goto", { detail: { page: "goals" } }))}><span aria-hidden="true">🎯</span><span><b>Edit in Goals</b><small>Goal weight, pace, body type and daily targets are all on the Goals screen.</small></span></button>
          </div>
        ) : <DailyGoalsCard form={form} handleChange={handleChange} plan={plan} setForm={setForm} />}

        {/* ==================================================== */}
        {/* ENERGY NEEDS */}
        {/* ==================================================== */}

        <div className="profile-section">

          <h2>Energy Needs</h2>

          <p className="section-description">
            Estimated daily energy requirements
            based on your body profile.
          </p>

          <div className="energy-grid">

            <div className="energy-card">

              <span>BMR</span>

              <strong>
                {bmr !== null
                  ? Math.round(bmr).toLocaleString()
                  : "--"}
              </strong>

              <small>
                kcal/day
              </small>

            </div>

            <div className="energy-card">

              <span>TDEE</span>

              <strong>
                {tdee !== null
                  ? Math.round(tdee).toLocaleString()
                  : "--"}
              </strong>

              <small>
                kcal/day
              </small>

            </div>

            <div className="energy-card">

              <span>Current Target</span>

              <strong>
                {(plan ? plan.calorieTarget : Number(form.calorieTarget || 0)).toLocaleString()}
              </strong>

              <small>
                kcal/day
              </small>

            </div>

          </div>

        </div>

        {/* ==================================================== */}
        {/* WEIGHT GOAL */}
        {/* ==================================================== */}

        {!hub && <WeightGoalCard currentWeight={currentWeight} form={form} handleChange={handleChange} targetWeight={targetWeight} weightDifference={weightDifference} weightDirection={weightDirection} />}

        {/* ==================================================== */}
        {/* SAVE */}
        {/* ==================================================== */}

        <button
          type="submit"
          className="primary-button"
          disabled={loading}
        >
          {loading
            ? "Saving..."
            : hub ? "Save profile" : "Save Profile & Goals"}
        </button>

      </form>

      {/* Export your data, change password, log out, delete account */}
      <CharacterSettings />
      <UiSettings />
      <ToneSettings />
      <CoachLearning />
      <TourSettings />
      <ShareLinkCard />
      <ReportControls />
      <DataControls />

    </div>
  );
}

export default ProfilePage;