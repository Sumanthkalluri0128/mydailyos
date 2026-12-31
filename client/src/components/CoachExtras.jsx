// The cards that left Home (flag "daily-message"), opened only when asked for. Nothing is fetched until then.
import { useState } from "react";
import { apiFetch } from "../config/api";
import { getLocalDate } from "../utils/date";
import { useT } from "../i18n";
import { useCoachTone } from "../utils/coachTone";
import DayGuideCard from "./DayGuideCard";
import OverDayCard from "./OverDayCard";
import { SideQuest, useCoachState } from "./CoachCards";

function Cards({ goTo }) {
  const { t } = useT();
  const [state, setState, reload] = useCoachState();
  const tone = useCoachTone();
  const [next, setNext] = useState("");
  const ask = () => apiFetch("/api/assistant/ask", { method: "POST", body: JSON.stringify({ question: "What should I do next?", today: getLocalDate(), hour: new Date().getHours() }) })
    .then((r) => r.json()).then((d) => { if (d?.success) setNext(d.top || d.text); }).catch(() => {});
  return (
    <>
      <div className="dg"><div className="dg-seg"><button type="button" onClick={ask}>{t("daily.ask")}</button></div>{next && <p className="dg-sub">{next}</p>}</div>
      {!tone.gentle && <DayGuideCard />}
      {!tone.gentle && <OverDayCard onPlan={() => goTo?.("planner")} />}
      <SideQuest state={state} setState={setState} reload={reload} />
    </>
  );
}

export default function CoachExtras({ goTo }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  return (
    <section aria-label={t("daily.more")}>
      <button type="button" className="chip" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{t("daily.more")} {open ? "▴" : "▾"}</button>
      {open && <Cards goTo={goTo} />}
    </section>
  );
}
