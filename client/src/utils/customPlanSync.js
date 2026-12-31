// Keeps the person's own workout plans (and which one is in use) the same on every device: the web and the phone both read and write /api/custom-plans.
// Pure (no network, no React): the page asks reconcile() what to do, so the rules can be tested.
//
// What this device last agreed with the server is remembered as `sync` = { base, source, plansAt, sourceAt }:
//   base   the plans exactly as last agreed (JSON). If the plans on screen still equal it, nothing was edited HERE, so whatever the server has is newer and is adopted.
//   source the plan-in-use as last agreed. Same idea: unchanged here means a change on another device (the phone) is adopted.
// If something WAS edited here it is kept and sent. Plans only on the other side are added, never lost; plans deleted elsewhere stay deleted (`removed`).

export const plansKey = (plans) => JSON.stringify(Array.isArray(plans) ? plans : []);
export const emptySync = () => ({ base: null, source: null, plansAt: 0, sourceAt: 0 });

/**
 * local:  { plans, source, sync }        remote: the server's answer to GET /api/custom-plans, or null when it was not asked this time.
 * returns { plans, source, pushPlans, pushSource } - what the screen should hold, and what has to be sent.
 */
export function reconcile(local, remote) {
  const sync = { ...(local.sync || emptySync()) };
  if (sync.source === "smart") sync.source = "auto";
  const mine = Array.isArray(local.plans) ? local.plans : [];
  const mySource = !local.source || local.source === "smart" ? "auto" : local.source;   // "smart" was saved by an older build: the server calls it "auto"
  const plansEdited = sync.base === null ? mine.length > 0 : plansKey(mine) !== sync.base;
  const sourceEdited = sync.source === null ? mySource !== "auto" : mySource !== sync.source;

  let plans = mine, source = mySource, pushPlans = false, pushSource = false;
  if (remote) {
    const theirs = Array.isArray(remote.plans) ? remote.plans : [];
    if (plansEdited) {
      const gone = new Set(remote.removed || []), have = new Set(mine.map((p) => p.id));
      // plan by plan: one that was not edited HERE takes the other device's version (the phone can edit plans too)
      const agreedBefore = new Map((sync.base === null ? [] : JSON.parse(sync.base)).map((p) => [p.id, JSON.stringify(p)]));
      const other = new Map(theirs.map((p) => [p.id, p]));
      plans = [...mine.map((p) => (other.has(p.id) && agreedBefore.get(p.id) === JSON.stringify(p) ? other.get(p.id) : p)), ...theirs.filter((p) => !have.has(p.id) && !agreedBefore.has(p.id))].filter((p) => !gone.has(p.id));
      pushPlans = plansKey(plans) !== plansKey(theirs);
    } else plans = theirs;
    if (sourceEdited) pushSource = mySource !== (remote.source || "auto");
    else if (remote.sourceAt) source = remote.source || "auto";
  } else { pushPlans = plansEdited; pushSource = sourceEdited; }

  // the plan in use must exist: otherwise back to the automatic choice (Smart, or Classic when Smart is not ready)
  if (source.startsWith("custom:") && !plans.some((p) => `custom:${p.id}` === source)) {
    source = "auto";
    if (sourceEdited || pushSource || (remote && remote.source === mySource)) pushSource = true; // the server must say the same as the screen
  }
  // the plan in use HERE was deleted (here or on another device): the page tells the person
  const id = mySource.startsWith("custom:") ? mySource.slice(7) : "";
  const gone = id && source === "auto" && (!plans.some((p) => p.id === id) || ((remote && remote.removed) || []).includes(id));
  return { plans, source, pushPlans, pushSource, ...(gone ? { lost: { id, name: (mine.find((p) => p.id === id) || {}).name || "" } } : {}) };
}

/** The new `sync` after the screen and the server agree on `plans` and `source`; `meta` is the server answer that carries plansAt/sourceAt. */
export const agreed = (plans, source, meta) => ({ base: plansKey(plans), source, plansAt: (meta && meta.plansAt) || 0, sourceAt: (meta && meta.sourceAt) || 0 });
