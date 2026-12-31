import { useEffect, useState } from "react";
import { apiFetch } from "../config/api";
import { safetyNotice } from "../utils/energy";

/** The kind "see a doctor or dietitian" card. Uses the profile it is given, else reads it (and re-reads after "ff:refresh"). */
export default function SafetyNote({ profile, fallback = null }) {
  const [own, setOwn] = useState(null);
  const given = !!profile;
  useEffect(() => {
    if (given) return undefined;
    let alive = true;
    const load = () => apiFetch("/api/profile").then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive && j?.profile) setOwn(j.profile); }).catch(() => {});
    load();
    window.addEventListener("ff:refresh", load);
    return () => { alive = false; window.removeEventListener("ff:refresh", load); };
  }, [given]);
  const note = safetyNotice(profile || own);
  if (!note) return fallback;
  return <div className="large-card" role="note" data-safety={note.code}><b>🩺 {note.title}</b><p className="card-description">{note.text}</p></div>;
}
