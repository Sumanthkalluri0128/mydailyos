import { useEffect, useState } from "react";
import { apiFetch } from "../config/api";
import { API_URL } from "../config";
import { recordLine } from "../utils/toolsHelpers";

/** Personal records from logged sets (the same list the phone shows). Hidden until there is at least one. */
export default function RecordsCard() {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    apiFetch(`${API_URL}/api/activities/records`).then((r) => r.json()).then((d) => setRows(d.records || [])).catch(() => {});
  }, []);
  if (!rows.length) return null;
  return (
    <section className="large-card"><h3>🏅 Personal records</h3>
      {rows.slice(0, 8).map((r) => <div key={r.activityName}><strong>{r.activityName}</strong> · {recordLine(r)}{r.bestWeightDate ? ` · ${r.bestWeightDate}` : ""}</div>)}
    </section>
  );
}
