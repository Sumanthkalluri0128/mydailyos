// Muscle pictures for any list of exercises (shared muscleMap.picturesFor): the planned day on a plan screen, the exercises actually done on a summary.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const load = () => import(pathToFileURL(path.join(__dirname, '../../client/src/utils/muscleMap.js')).href);
const PUB = path.join(__dirname, '../../client/public/muscles');
const ex = (name, cat, sets = 3) => ({ name, cat, sets });

test('a normal strength day gets muscle pictures, and every picture file exists', async () => {
  const M = await load();
  const day = [ex('Barbell Bench Press', 'Chest'), ex('Lat Pulldown', 'Back'), ex('Lateral Raise', 'Shoulders'), ex('Biceps Curl', 'Arms'), ex('Cable Crunch', 'Core')];
  const r = M.picturesFor(day, 4);
  assert.ok(r.pics.length >= 1 && r.pics.length <= 4);
  assert.equal(r.empty, false); assert.equal(r.fallback, false);
  for (const p of r.pics) assert.ok(fs.existsSync(path.join(PUB, `${p.file}.webp`)), p.file);
  assert.equal(M.picturesFor(day, 1).pics.length, 1);              // a card asks for one
});

test('the whole library is on disk: 63 pictures, and every MUSCLE_PICS entry points at one', async () => {
  const M = await load();
  assert.equal(fs.readdirSync(PUB).filter((f) => f.endsWith('.webp')).length, 63);
  for (const p of M.MUSCLE_PICS) assert.ok(fs.existsSync(path.join(PUB, `${p.file}.webp`)), p.file);
});

test('a custom exercise gets real muscles from its NAME, not just its category', async () => {
  const M = await load();
  const t = M.tallyOf([ex('Cable Fly Zz', 'Chest')]);
  assert.ok(t['chest-mid'] || t['chest-upper'] || t['chest-lower']);
  const walk = M.picturesFor([ex('Incline Walk', 'Cardio', 1)], 2);
  assert.equal(walk.empty, false);
  const sq = M.picturesFor([ex('Goblet Squat', 'Legs')], 2).pics[0];
  assert.ok(/quads|legs|glutes/.test(sq.key));
});

test('no card is ever empty: an exercise no rule knows falls back to the category, then to the Full body picture', async () => {
  const M = await load();
  const byCat = M.picturesFor([ex('Zzyzx Thing', 'Chest')], 2);
  assert.equal(byCat.empty, false); assert.equal(byCat.fallback, false);   // the category group still lights the chest
  const full = M.picturesFor([ex('Zzyzx Thing', 'Other')], 2);
  assert.equal(full.empty, false); assert.equal(full.fallback, true);
  assert.equal(full.pics[0].key, 'full-body');
  assert.ok(fs.existsSync(path.join(PUB, `${full.pics[0].file}.webp`)));
});

test('a rest day, no exercises, or only stretches gives a clean "no muscle work" state', async () => {
  const M = await load();
  for (const list of [[], null, undefined, [ex('Child pose stretch', 'Mobility', 1), ex('Cat-Cow', 'Mobility', 1)]]) {
    const r = M.picturesFor(list, 4);
    assert.equal(r.empty, true); assert.deepEqual(r.pics, []);
  }
});

test('summaries use what was actually DONE: the same exercises with fewer sets / fewer exercises show less', async () => {
  const M = await load();
  const planned = [ex('Barbell Bench Press', 'Chest'), ex('Lat Pulldown', 'Back'), ex('Barbell Squat', 'Legs')];
  const done = [ex('Barbell Bench Press', 'Chest', 2)];
  const a = M.picturesFor(planned, 4), b = M.picturesFor(done, 4);
  assert.ok(Object.keys(a.tally).length > Object.keys(b.tally).length);
  assert.ok(!b.tally['lats']);
  assert.equal(M.MUSCLE_LEGEND.map((x) => x[1]).join('|'), 'Main muscle|Secondary muscle');
});

test('legend: the shared source holds the v9 colours (blue main, red secondary), and the web / phone copies are generated from it', async () => {
  const fs = require('node:fs'); const path = require('node:path');
  const M = await load();
  assert.deepEqual(M.MUSCLE_LEGEND, [['primary', 'Main muscle', '#1EA7FF'], ['secondary', 'Secondary muscle', '#FF1E4D']]);
  const shared = path.join(__dirname, '..', '..', 'repo-root-packages', 'shared', 'src', 'muscleMap.js');
  if (fs.existsSync(shared)) assert.match(fs.readFileSync(shared, 'utf8'), /\['primary', 'Main muscle', '#1EA7FF'\], \['secondary', 'Secondary muscle', '#FF1E4D'\]/, 'the shared source is the one that was out of date');
});

test('the baked red / orange muscle pictures are not drawn anywhere next to the legend (the week views use the live figure)', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const root = path.join(__dirname, '..', '..');
  const files = ['client/src/components/workout/MuscleMap.jsx', 'client/src/components/workout/MuscleStrip.jsx', 'client/src/components/workout/HistoryProgress.jsx'];
  for (const f of files) assert.doesNotMatch(fs.readFileSync(path.join(root, f), 'utf8'), /\/muscles\/|\.webp|<img/, `${f} draws the live BodyFigure, not a baked image`);
});
