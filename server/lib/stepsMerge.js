// One saved step total per person per day, written by the phone (device), the website or the phone's typed correction (manual).
// Plain last-write-wins lost data both ways (a stale phone reading erased a number typed on the website; a queued old reading arrived after a newer one).
// Rules, for an incoming reading against the day's saved row (existing may be null):
//   1. an incoming reading older than the saved one (by measuredAt) is ignored          -> a queued old reading cannot undo a newer one
//   2. a device reading over a MANUAL row only counts if it is higher: the phone adopts the typed number as its base and adds the steps it counts on top,
//      so a genuine device total is >= the typed one; a stale lower reading never overwrites what was typed
//   3. a device reading over a device row keeps the larger number (steps within a day only grow; a lower one is a counter reset or a stale read)
//   4. a manual reading replaces anything newer-or-equal (a typed correction can go down)
function decideSteps(existing, incoming) {
  const inAt = incoming.measuredAt instanceof Date ? incoming.measuredAt.getTime() : Number(incoming.measuredAt) || 0;
  if (!existing) return { write: true, value: incoming.value, source: incoming.source, measuredAt: inAt };
  const exAt = existing.measuredAt ? new Date(existing.measuredAt).getTime() : 0;   // rows from before v84 have no stamp: they never block by time
  if (exAt && inAt && inAt < exAt) return { write: false, reason: 'older' };
  if (incoming.source === 'device') {
    if (existing.source === 'manual') {
      if (!(incoming.value > existing.value)) return { write: false, reason: 'manual' };
      return { write: true, value: incoming.value, source: 'device', measuredAt: inAt };
    }
    return { write: true, value: Math.max(existing.value, incoming.value), source: 'device', measuredAt: inAt || exAt };
  }
  return { write: true, value: incoming.value, source: 'manual', measuredAt: inAt };
}

/** measuredAt from the client: a valid ISO time, never in the future (clock skew), else now. */
function cleanMeasuredAt(raw, now = Date.now()) {
  const t = raw ? new Date(raw).getTime() : NaN;
  if (!Number.isFinite(t) || t <= 0) return now;
  return Math.min(t, now);
}

module.exports = { decideSteps, cleanMeasuredAt };
