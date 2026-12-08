// Safety and sign-in messages carry a stable machine-readable `code` (plus English `message`) so apps can translate them.
// The codes below are a contract with the apps: renaming one breaks translations, so changing this list is a deliberate act.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { HttpError, wrap } = require('../lib/http');
const v = require('../lib/validate');

const grab = (fn) => { try { fn(); } catch (e) { return e; } return null; };

test('wrap sends code and params with the English message; errors without a code keep the old shape', async () => {
  const send = async (err) => { let out; const res = { status(c) { out = { status: c }; return this; }, json(b) { out.body = b; return this; } }; await wrap(async () => { throw err; })({}, res, () => {}); return out; };
  assert.deepEqual(await send(new HttpError(400, 'x must be between 1 and 5', 'OUT_OF_RANGE', { field: 'x', min: 1, max: 5 })),
    { status: 400, body: { success: false, code: 'OUT_OF_RANGE', message: 'x must be between 1 and 5', params: { field: 'x', min: 1, max: 5 } } });
  assert.deepEqual(await send(new HttpError(404, 'nope')), { status: 404, body: { success: false, message: 'nope' } });
});

test('validators report a code and the values a translation needs', () => {
  assert.deepEqual([grab(() => v.number(500, 'age', { min: 18, max: 100 })).code, grab(() => v.number(500, 'age', { min: 18, max: 100 })).params], ['OUT_OF_RANGE', { field: 'age', min: 18, max: 100 }]);
  assert.equal(grab(() => v.number('abc', 'age', { min: 1, max: 5 })).code, 'MUST_BE_NUMBER');
  assert.equal(grab(() => v.string('x'.repeat(50), 'note', { max: 10 })).code, 'TOO_LONG');
  assert.equal(grab(() => v.string('', 'name', { required: true })).code, 'FIELD_REQUIRED');
  assert.equal(grab(() => v.date('13/13/2026', 'date')).code, 'INVALID_DATE');
});

test('the sign-up, sign-in and safety messages are tagged at the source', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const auth = src('routes/authRoutes.js'), coach = src('routes/coachRoutes.js');
  for (const code of ['AGE_CONFIRMATION_REQUIRED', 'EMAIL_TAKEN', 'INVALID_CREDENTIALS', 'PASSWORD_TOO_SHORT', 'CODE_INVALID', 'MAIL_NOT_SET_UP']) assert.match(auth, new RegExp(`'${code}'`), code);
  assert.equal((coach.match(/'BELOW_SAFE_MINIMUM'/g) || []).length, 2, 'both ways of setting a calorie target below the floor');
  // every HttpError in the files above that is a 4xx about the person's safety or credentials has a code: none of these lines may lack one
  for (const [name, text] of [['authRoutes', auth]]) {
    const bare = text.split('\n').filter((l) => /new HttpError\((400|401|403|409|503),\s*'[^']*'\)/.test(l) && !/'Account not found'/.test(l));
    assert.deepEqual(bare, [], `${name}: messages without a code`);
  }
});
