// The workout planner's duplicate rules against a real MongoDB (same harness as workoutPlan.integration.test.js). The scenarios are shared with
// workoutPlanDuplicates.unit.test.js, which runs them without a database; this file is what proves the real queries and the unique clientId index agree.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbHelper = require('./helpers/mongo');
const { scenarios } = require('./helpers/workoutPlanDupScenarios');
const skip = dbHelper.skipReason();

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.AUTH_LIMITS_SCALE = '100';

let server, base, mongoose;
const tokens = {};
async function call(token, method, path, body) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json = {}; try { json = JSON.parse(text); } catch { json = { text }; }
  return { status: res.status, ...json };
}
const h = {
  get alice() { return tokens.alice; }, get bob() { return tokens.bob; }, get carol() { return tokens.carol; },
  call,
  plus(n) { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); },
  get today() { return this.plus(0); },
  async fill(token, n, date) {
    const WorkoutPlanItem = require('../models/WorkoutPlanItem');
    const userId = require('jsonwebtoken').decode(token).sub;
    await WorkoutPlanItem.insertMany(Array.from({ length: n }, (_, i) => ({ userId, date, kind: 'custom', title: `Filler ${i}` })));
  },
};

test.before(async () => {
  if (skip) return;
  mongoose = require('mongoose');
  await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase();
  await require('../models/WorkoutPlanItem').init();                      // the unique (userId, clientId) index must exist before the replay checks
  const { createApp } = require('../app');
  await new Promise((r) => { server = createApp({ allowedOrigins: [] }).listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  for (const who of ['alice', 'bob', 'carol']) {
    const r = await call(null, 'POST', '/api/auth/signup', { name: who, email: `${who}-dup@test.dev`, password: 'password123' });
    assert.ok(r.token, `${who} could not sign up`); tokens[who] = r.token;
  }
});
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await new Promise((r) => server.close(r)); await dbHelper.stop(); });

for (const [name, fn] of scenarios()) test(name, { skip }, () => fn(h));
