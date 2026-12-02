import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../config/api";
import { API_URL } from "../config";
import { getLocalDate } from "../utils/date";
import { notify } from "../utils/notify";
import { cleanBarcode, fastProgress, groupUpcoming, mealKcal } from "../utils/toolsHelpers";

async function call(path, options) {
  const r = await apiFetch(`${API_URL}${path}`, options);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.message || `Request failed (${r.status})`);
  return data;
}
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const MEALS = ["breakfast", "lunch", "dinner", "snacks"];
const fail = (e) => notify(e.message, "error");

function SavedMeals() {
  const [meals, setMeals] = useState([]); const [foods, setFoods] = useState(null);
  const [meal, setMeal] = useState("lunch"); const [name, setName] = useState(""); const [picked, setPicked] = useState({});
  const load = useCallback(() => call("/api/saved-meals").then((d) => setMeals(d.meals || [])).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const openCreator = () => call("/api/foods?mine=true&limit=200").then((d) => setFoods(d.foods || [])).catch(fail);
  const log = async (m) => { try { const d = await call(`/api/saved-meals/${m._id}/log`, json("POST", { date: getLocalDate(), mealType: meal, clientId: `sm-${m._id}-${Date.now()}` })); notify(`Added ${m.name} to ${meal}.`, "success"); window.dispatchEvent(new Event("ff:refresh")); return d; } catch (e) { fail(e); } };
  const remove = async (m) => { try { await call(`/api/saved-meals/${m._id}`, { method: "DELETE" }); load(); } catch (e) { fail(e); } };
  const save = async () => {
    const items = Object.values(picked).map((p) => ({ foodId: p.food._id, quantity: Number(p.quantity) || p.food.servingSize || 1 }));
    try { await call("/api/saved-meals", json("POST", { name: name.trim(), items })); setName(""); setPicked({}); setFoods(null); load(); notify("Meal saved.", "success"); } catch (e) { fail(e); }
  };
  return (
    <section className="large-card"><h3>🍱 Saved meals</h3>
      <label>Log to <select value={meal} onChange={(e) => setMeal(e.target.value)}>{MEALS.map((m) => <option key={m}>{m}</option>)}</select></label>
      {!meals.length && <p>No saved meals yet. Save a combination you eat often and log it in one tap.</p>}
      {meals.map((m) => <div key={m._id} className="repeat-row"><span><strong>{m.name}</strong> · {mealKcal(m)} kcal · {m.items.length} item{m.items.length === 1 ? "" : "s"}</span><button className="primary-button" onClick={() => log(m)}>Log it</button><button className="secondary-button" onClick={() => remove(m)} aria-label={`Delete ${m.name}`}>✕</button></div>)}
      {!foods ? <button className="secondary-button" onClick={openCreator}>Save a new meal</button> : (
        <div><input placeholder="Meal name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          <div style={{ maxHeight: 220, overflow: "auto" }}>{foods.map((f) => <label key={f._id} style={{ display: "block" }}><input type="checkbox" checked={!!picked[f._id]} onChange={() => setPicked((p) => { const n = { ...p }; if (n[f._id]) delete n[f._id]; else n[f._id] = { food: f, quantity: String(f.servingSize || 1) }; return n; })} /> {f.name} ({f.servingSize} {f.servingUnit})</label>)}{!foods.length && <p>Add foods under My Foods first.</p>}</div>
          <div className="repeat-row"><button className="primary-button" disabled={!name.trim() || !Object.keys(picked).length} onClick={save}>Save meal</button><button className="secondary-button" onClick={() => setFoods(null)}>Cancel</button></div></div>)}
    </section>
  );
}

function Fasting() {
  const [d, setD] = useState({ current: null, history: [] }); const [target, setTarget] = useState(16); const [, tick] = useState(0);
  const load = useCallback(() => call("/api/fasting").then(setD).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(t); }, [load]);
  const start = async () => { try { await call("/api/fasting/start", json("POST", { targetHours: Number(target) })); load(); } catch (e) { fail(e); } };
  const end = async () => { try { const r = await call("/api/fasting/end", json("POST", {})); notify(r.reachedGoal ? `Fast done: ${r.hours} h. Goal reached.` : `Fast ended at ${r.hours} h.`, "success"); load(); } catch (e) { fail(e); } };
  const p = fastProgress(d.current);
  return (
    <section className="large-card"><h3>⏳ Fasting</h3>
      {p ? <><p><strong>{p.hours} h</strong> of {p.target} h · {p.reached ? "goal reached" : `${p.left} h to go`}</p><div className="health-bars" style={{ height: 10 }} role="progressbar" aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100}><div className="health-bar" style={{ width: `${p.pct}%`, height: "100%" }} /></div><button className="primary-button" onClick={end}>End fast</button></>
        : <div className="repeat-row"><label>Target hours <input type="number" min="1" max="72" value={target} onChange={(e) => setTarget(e.target.value)} /></label><button className="primary-button" onClick={start}>Start fast</button></div>}
      {d.history.slice(0, 5).map((f) => <small key={f._id} style={{ display: "block" }}>{new Date(f.startedAt).toLocaleDateString()} · {f.hours} h of {f.targetHours} h</small>)}
    </section>
  );
}

function Barcode() {
  const [code, setCode] = useState(""); const [res, setRes] = useState(null);
  const supported = typeof window !== "undefined" && "BarcodeDetector" in window;
  const look = async (raw) => { const c = cleanBarcode(raw); if (!c) return notify("A barcode is 6 to 14 digits.", "error"); try { setRes(await call(`/api/foods/barcode/${c}`)); } catch (e) { fail(e); } };
  const scan = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      const v = document.createElement("video"); v.srcObject = stream; await v.play();
      const det = new window.BarcodeDetector(); let found = "";
      for (let i = 0; i < 60 && !found; i += 1) { const r = await det.detect(v).catch(() => []); if (r[0]) found = r[0].rawValue; else await new Promise((ok) => setTimeout(ok, 250)); }
      stream.getTracks().forEach((t) => t.stop());
      if (found) { setCode(found); look(found); } else notify("No barcode found. Type the number instead.", "error");
    } catch { notify("Camera not available. Type the number instead.", "error"); }
  };
  const f = res?.food;
  return (
    <section className="large-card"><h3>🔎 Barcode</h3>
      <div className="repeat-row"><input inputMode="numeric" placeholder="Barcode number" value={code} onChange={(e) => setCode(e.target.value)} /><button className="primary-button" onClick={() => look(code)}>Look up</button>{supported && <button className="secondary-button" onClick={scan}>Scan with camera</button>}</div>
      {res && !f && <p>Not found. You can add it under My Foods.</p>}
      {f && <p><strong>{f.name}</strong>{f.brand ? ` · ${f.brand}` : ""} · {Math.round(f.calories)} kcal per {f.servingSize} {f.servingUnit}{res.saved ? " (already in your foods)" : " (found online, add it in My Foods to log it)"}</p>}
    </section>
  );
}

function Upcoming() {
  const [tasks, setTasks] = useState([]);
  useEffect(() => { call(`/api/tasks/upcoming?from=${getLocalDate()}&days=7`).then((d) => setTasks(d.tasks || [])).catch(() => {}); }, []);
  const groups = groupUpcoming(tasks);
  return (
    <section className="large-card"><h3>🔔 Upcoming tasks (next 7 days)</h3>
      {!groups.length && <p>Nothing with a time set this week.</p>}
      {groups.map((g) => <div key={g.date}><strong>{new Date(`${g.date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</strong>{g.tasks.map((t) => <div key={t._id}>{t.time} · {t.title}</div>)}</div>)}
    </section>
  );
}

export default function ToolsPage({ onBack }) {
  return (
    <div className="page-stack">
      <button className="link-button" onClick={onBack}>← Back</button>
      <h2>Food tools &amp; fasting</h2>
      <SavedMeals /><Fasting /><Barcode /><Upcoming />
    </div>
  );
}
