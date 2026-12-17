// The ONE place body tape measurements and body fat are typed in the website: Health page, Body plan and the Gym log Body tab all use it.
// Rules (ranges, payloads, one reading per type per day) live in utils/bodyTape.js; saving goes through utils/tapeEntry.js to the one store (HealthLog).
import { useCallback, useEffect, useMemo, useState } from "react";
import { metaOf, tapeValuesOn } from "../utils/bodyTape.js";
import { useMainTape } from "../utils/mainTape";
import { refreshMainTape } from "../utils/tapeLoader";
import { saveTapeValues } from "../utils/tapeEntry";

/** State and saving for a set of tape fields on one date. types: tape types to show; withBodyFat adds the body-fat field.
 *  The form shows what is already saved for that date and sends only what was changed or added. */
export function useTapeEntry({ date, types, withBodyFat = false }) {
  const tape = useMainTape();
  const fields = useMemo(() => (withBodyFat ? [...types, "bodyFat"] : [...types]), [types.join("|"), withBodyFat]); // eslint-disable-line react-hooks/exhaustive-deps
  const saved = useMemo(() => tapeValuesOn(tape.view, date), [tape.view, date]);
  const [vals, setVals] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { refreshMainTape(); }, []);
  const savedKey = `${date}|${fields.join(",")}|${JSON.stringify(saved)}`;
  useEffect(() => { // load the day's saved values into the form when the date (or what is stored for it) changes
    setVals(Object.fromEntries(fields.map((t) => [t, saved[t] !== undefined ? String(saved[t]) : ""])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);
  const setVal = useCallback((type, text) => setVals((v) => ({ ...v, [type]: text })), []);
  const changed = useMemo(() => Object.fromEntries(fields.filter((t) => String(vals[t] ?? "").trim() && String(vals[t]).trim() !== String(saved[t] ?? "")).map((t) => [t, vals[t]])), [vals, saved, fields]);
  const hasChange = Object.keys(changed).length > 0;
  const placeholderOf = (t) => (tape.view.latest[t] ? String(tape.view.latest[t].value) : metaOf(t)?.unit || "cm");
  /** { ok: true } | { ok: false, message }. Saving with nothing changed is a no-op that says so. */
  const save = useCallback(async () => {
    if (!hasChange) return { ok: false, message: "Fill in at least one number." };
    setBusy(true);
    try { return await saveTapeValues(changed, date); } finally { setBusy(false); }
  }, [changed, date, hasChange]);
  return { vals, setVal, fields, saved, hasChange, busy, save, placeholderOf };
}

/** The inputs (only: show just these types). variant "gl" matches the Gym log cards; "plain" matches the Body plan page. hints: { type: "how to measure" } shown as the placeholder. */
export function TapeFields({ entry, variant = "plain", hints = {}, only, display }) {
  const gl = variant === "gl";
  return (
    <div className={gl ? "gl-grid2" : "bp-tape"} style={display ? { display } : undefined}>
      {entry.fields.filter((t) => !only || only.includes(t)).map((t) => {
        const m = metaOf(t); if (!m) return null;
        const label = `${m.label} (${m.unit})`;
        const props = { type: "text", inputMode: "decimal", value: entry.vals[t] || "", placeholder: hints[t] || entry.placeholderOf(t), onChange: (e) => entry.setVal(t, e.target.value), "aria-label": label };
        return gl
          ? <label key={t} className="gl-field"><span>{m.label}{m.unit === "%" ? " % (optional)" : ""}</span><input {...props} /></label>
          : <label key={t} className="bp-field"><span>{label}</span><input {...props} /></label>;
      })}
    </div>
  );
}

/** Fields plus a Save button. onResult({ ok, message, queued }) lets the screen show its own toast; without it a short message shows under the button. */
export default function TapeEntry({ date, types = [], withBodyFat = false, hints, variant = "plain", saveLabel = "Save", onResult, onSaved, className = "" }) {
  const entry = useTapeEntry({ date, types, withBodyFat });
  const [msg, setMsg] = useState("");
  const submit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const r = await entry.save();
    if (onResult) onResult(r); else setMsg(r.ok ? (r.queued ? "Saved on this device — it will sync when you are online." : "Saved ✓") : r.message);
    if (r.ok && onSaved) onSaved(r);
  };
  return (
    <form className={className} onSubmit={submit}>
      <TapeFields entry={entry} variant={variant} hints={hints} />
      <button type="submit" className={variant === "gl" ? "gl-btn gl-btn-primary" : "bp-btn ghost"} disabled={entry.busy || !entry.hasChange}>{entry.busy ? "Saving…" : saveLabel}</button>
      {msg && !onResult ? <span role="status"> {msg}</span> : null}
    </form>
  );
}
