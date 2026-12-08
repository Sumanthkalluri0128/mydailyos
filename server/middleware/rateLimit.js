// Small dependency-free rate limiter (fixed window, per key) with two interchangeable stores.
//   memory (default): counts live in this process. Fast and synchronous, but with N server instances every limit is effectively N times higher.
//   mongo           : counts live in MongoDB (RATE_LIMIT_STORE=mongo), so all instances share one count. One atomic upsert per request,
//                     a TTL index removes finished windows. If the database call fails the request is counted in memory instead
//                     (fail open: a database blip must not lock everyone out of signing in).
const crypto = require('crypto');

function makeMemoryStore({ windowMs, now }) {
  const hits = new Map(); // key -> { count, resetAt }
  const sweep = setInterval(() => {
    const t = now();
    for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
  }, Math.max(windowMs, 30_000));
  if (sweep.unref) sweep.unref();
  return {
    sync: true,
    hit(key) {
      const t = now();
      let entry = hits.get(key);
      if (!entry || entry.resetAt <= t) { entry = { count: 0, resetAt: t + windowMs }; hits.set(key, entry); }
      entry.count += 1;
      return { count: entry.count, resetAt: entry.resetAt };
    },
    reset: () => hits.clear(),
    size: () => hits.size,
  };
}

/** A store backed by a MongoDB collection (anything with findOneAndUpdate/createIndex). `getCollection` is called lazily. */
function makeMongoStore({ getCollection, windowMs, now, onError = (e) => console.error('[rateLimit] mongo store failed, counting in memory:', e.message) }) {
  const fallback = makeMemoryStore({ windowMs, now });
  let indexed = null;
  const ensureIndex = (col) => (indexed ||= Promise.resolve(col.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 })).catch(() => { indexed = null; }));
  const id = (key) => { const k = `${windowMs}|${key}`; return k.length > 200 ? `${windowMs}|h:${crypto.createHash('sha256').update(key).digest('hex')}` : k; };

  async function hitOnce(col, _id, t) {
    const resetNew = new Date(t + windowMs), tNow = new Date(t);
    // One atomic step: inside a live window add 1, otherwise start a new window at 1.
    const doc = await col.findOneAndUpdate(
      { _id },
      [{ $set: {
        count: { $cond: [{ $gt: ['$resetAt', tNow] }, { $add: ['$count', 1] }, 1] },
        resetAt: { $cond: [{ $gt: ['$resetAt', tNow] }, '$resetAt', resetNew] },
      } }, { $set: { expireAt: { $add: ['$resetAt', 60_000] } } }],
      { upsert: true, returnDocument: 'after' },
    );
    const d = doc && Object.prototype.hasOwnProperty.call(doc, 'value') && !('count' in doc) ? doc.value : doc; // driver 5 returns the doc, 4 returns { value }
    return { count: d.count, resetAt: new Date(d.resetAt).getTime() };
  }

  return {
    sync: false,
    async hit(key) {
      try {
        const col = getCollection();
        ensureIndex(col);
        const _id = id(key), t = now();
        try { return await hitOnce(col, _id, t); }
        catch (e) { if (e && e.code === 11000) return await hitOnce(col, _id, t); throw e; } // two instances inserted the same new key at once
      } catch (e) { onError(e); return fallback.hit(key); }
    },
    reset: async () => { fallback.reset(); try { await getCollection().deleteMany({ _id: { $regex: `^${windowMs}\\|` } }); } catch { /* ignore */ } },
    size: () => fallback.size(),
  };
}

function defaultStore(opts) {
  if ((process.env.RATE_LIMIT_STORE || 'memory').toLowerCase() === 'mongo') {
    const mongoose = require('mongoose');
    return makeMongoStore({ ...opts, getCollection: () => mongoose.connection.collection('ratelimits') });
  }
  return makeMemoryStore(opts);
}

function rateLimit({ windowMs = 60_000, max = 100, keyFn, message = 'Too many requests, please slow down.', now = Date.now, store } = {}) {
  const st = store ? store({ windowMs, now }) : defaultStore({ windowMs, now });

  const respond = (hit, res, next) => {
    const t = now();
    const remaining = Math.max(0, max - hit.count);
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(Math.max(0, Math.ceil((hit.resetAt - t) / 1000))));
    if (hit.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((hit.resetAt - t) / 1000))));
      return res.status(429).json({ success: false, message });
    }
    next();
  };

  const middleware = (req, res, next) => {
    const key = (keyFn ? keyFn(req) : req.ip) || 'unknown';
    if (st.sync) return respond(st.hit(key), res, next);
    st.hit(key).then((hit) => respond(hit, res, next), next);
  };
  middleware.reset = () => st.reset();
  middleware.size = () => st.size();
  return middleware;
}

module.exports = { rateLimit, makeMemoryStore, makeMongoStore };
