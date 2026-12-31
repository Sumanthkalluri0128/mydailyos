// Home's one coach message for the day (flag "daily-message"). The server chooses it (GET /api/coach/today), so web and phone show the same one.
import { useCallback, useEffect, useState } from "react";
import "./dailycoach.css";
import { apiFetch } from "../config/api";
import { getLocalDate } from "../utils/date";
import { notify } from "../utils/notify";
import { useT } from "../i18n";
import { applyLabel, nextText, weeklyHeadline } from "../utils/coachText";

export default function DailyMessage({ goTo }) {
  const { t } = useT();
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { apiFetch(`/api/coach/today?today=${getLocalDate()}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.success) setD(j); }).catch(() => {}); }, []);
  useEffect(() => {
    load();
    const events = ["ff:refresh", "flexfit:synced", "focus"];
    events.forEach((e) => window.addEventListener(e, load));
    return () => events.forEach((e) => window.removeEventListener(e, load));
  }, [load]);
  const m = d?.message;
  if (!m) return null;
  const send = async (path, body) => {
    setBusy(true);
    try {
      const r = await apiFetch(path, { method: "POST", body: JSON.stringify({ today: getLocalDate(), ...body }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || "Could not do that.");
      window.dispatchEvent(new Event("ff:refresh"));
    } catch (e) { notify(e.message, "error"); } finally { setBusy(false); load(); }
  };
  let title, detail = "";
  if (m.kind === "plan") {
    if (d.gentle) title = t(m.mode === "made" ? "daily.made" : "daily.review");
    else if (m.mode === "made") { title = t("daily.made"); detail = m.change; }
    else title = weeklyHeadline(t, { action: m.action, headline: m.headline, apply: m.apply, metrics: {} });
  } else ({ title, detail } = nextText(t, m));
  const pending = m.kind === "plan" && m.mode === "pending" && !m.done;
  const btn = (label, onClick) => <button type="button" className="on" disabled={busy} onClick={onClick}>{label}</button>;
  return (
    <section className="dg dm" aria-label={t("daily.title")}>
      <span className="dg-sub">{t("daily.title")}</span>
      <b className="dg-title">{m.done ? "✓ " : ""}{title}</b>
      {m.done ? <span className="dg-sub">{t("daily.done")}: {t(`daily.${m.how}`)}</span> : detail ? <span className="dg-sub">{detail}</span> : null}
      {d.warning && <span className="dg-sub" role="alert">{d.warning.note}</span>}
      <div className="dg-seg">
        {pending && btn(d.gentle ? t("daily.more") : applyLabel(t, m.apply), () => (d.gentle ? goTo("coach") : send("/api/coach/weekly/apply", { decisionId: m.decisionId })))}
        {m.canUndo && btn(t("daily.undo"), () => send("/api/coach/weekly/undo"))}
        {m.kind === "plan" && m.mode === "made" && !m.done && btn(t("daily.gotIt"), () => send("/api/coach/today/seen"))}
        {!m.done && m.kind === "log" && btn(t("daily.log"), () => goTo("foodLogger"))}
        {!m.done && m.kind === "train" && btn(t("daily.workout"), () => goTo("workouts"))}
        <button type="button" onClick={() => goTo("coach")}>{t("daily.more")}</button>
      </div>
    </section>
  );
}
