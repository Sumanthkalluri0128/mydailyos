// Review item 17: the companions are original now. People's SAVED data that still names the old characters is moved over without losing anything.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const dbHelper = require('./helpers/mongo');
const skip = dbHelper.skipReason();
const C = require('../lib/companions');
const CATALOG = require('../data/stickerCatalog.json');

test('every old id maps to one of the nine companions, and unknown or current ids pass through', () => {
  for (const [old, now] of Object.entries(C.LEGACY_WHO)) { assert.ok(C.COMPANIONS.includes(now), `${old} -> ${now}`); assert.equal(C.canonWho(old), now); assert.equal(C.canonWho(old.toUpperCase()), now); }
  assert.equal(C.canonWho('sunny'), 'sunny'); assert.equal(C.canonWho(''), ''); assert.equal(C.canonWho(undefined), '');
  assert.equal(C.canonWho('someone-new'), 'someone-new');
});

test('the catalogue is the nine original companions and every old sticker id maps onto a sticker that exists', () => {
  assert.deepEqual(Object.keys(CATALOG).sort(), [...C.COMPANIONS].sort());
  const oldCats = ['hype', 'laugh', 'noodles', 'drink', 'thumbs', 'read', 'think', 'sleep', 'lift', 'game', 'party', 'cool', 'angry', 'smug', 'boba', 'rice', 'power', 'bath', 'cry', 'sport', 'burger', 'pizza', 'laptop', 'weird-category'];
  for (const old of Object.keys(C.LEGACY_WHO)) for (const cat of oldCats) for (const n of [0, 1, 2, 5]) {
    const out = C.canonStickerId(`${old}/${cat}-${n}`, CATALOG); const [w, name] = out.split('/');
    assert.ok(CATALOG[w] && Object.values(CATALOG[w]).flat().includes(name), `${old}/${cat}-${n} -> ${out}`);
  }
  assert.equal(C.canonStickerId('sunny/hype-1', CATALOG), 'sunny/hype-1');
  assert.deepEqual(C.canonStickerList(['naruto/hype-0', 'sunny/hype-0', 'goku/lift-1'], CATALOG), ['sunny/hype-0', 'blaze/lift-1']);
});

test('no source, data or voice table on the server names a third-party character', () => {
  const BANNED = /\b(naruto|goku|luffy|gojo|tanjiro|zoro|kakashi|killua|vegeta|asta|jin-?woo|bakugo|zenitsu|inosuke|anime|dattebayo|shishishi)\b/i;
  const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === 'node_modules') continue; const p = path.join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
  const hits = walk(path.join(__dirname, '..')).filter((f) => /\.(js|json)$/.test(f) && !/companions\.(unit|integration)\.test|package-lock/.test(f) && !f.endsWith(`${path.sep}companions.js`) && !f.endsWith('migrateCompanions.js')).filter((f) => BANNED.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(hits.map((f) => path.relative(path.join(__dirname, '..'), f)), []);
});

test('the voice tables cover exactly the nine companions', () => {
  const sensei = require('../lib/senseiLines'); const tone = require('../lib/toneLines');
  const nine = [...C.COMPANIONS].sort();
  assert.deepEqual(Object.keys(sensei.COACH).sort(), nine);
  assert.deepEqual(Object.keys(tone.VOICE.gentle).sort(), nine);
  assert.deepEqual(Object.keys(tone.VOICE.strict).sort(), nine);
  for (const who of nine) for (const t of ['gentle', 'strict']) assert.ok(tone.VOICE[t][who].length >= 2 && tone.VOICE[t][who].every((l) => typeof l === 'string' && l.length > 5), `${who}/${t}`);
});

let mongoose;
test.before(async () => { if (skip) return; mongoose = require('mongoose'); await mongoose.connect(await dbHelper.start()); await mongoose.connection.dropDatabase(); });
test.after(async () => { if (skip) return; await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await dbHelper.stop(); });

test('the boot migration moves saved collections and coach choices, loses nothing, and is safe to run twice', { skip }, async () => {
  const Collection = require('../models/Collection'); const FoodPreference = require('../models/FoodPreference');
  const { migrateCompanions } = require('../lib/migrateCompanions');
  const u1 = new mongoose.Types.ObjectId(), u2 = new mongoose.Types.ObjectId(), u3 = new mongoose.Types.ObjectId();
  await Collection.create({ userId: u1, owned: ['naruto/hype-0', 'goku/lift-1', 'sunny/hype-0', 'luffy/eat-0'], packsOpened: 4, recent: [{ id: 'naruto/hype-0', at: new Date() }] });
  await Collection.create({ userId: u2, owned: ['sunny/hype-0'], packsOpened: 1 });                       // already current: untouched
  await FoodPreference.create({ userId: u1, coach: { who: 'goku', tone: 'cheer' } });
  await FoodPreference.create({ userId: u2, coach: { who: 'nova', tone: 'calm' } });
  await FoodPreference.create({ userId: u3, coach: { who: 'vegeta', tone: 'strict' } });
  const first = await migrateCompanions();
  assert.deepEqual(first, { collections: 1, coaches: 2 });
  const c1 = await Collection.findOne({ userId: u1 }).lean();
  assert.deepEqual([...c1.owned].sort(), ['blaze/lift-1', 'chomp/eat-0', 'sunny/hype-0'], 'mapped, and the duplicate of an id they already had is merged');
  assert.equal(c1.packsOpened, 4); assert.equal(c1.recent[0].id, 'sunny/hype-0');
  assert.equal((await FoodPreference.findOne({ userId: u1 }).lean()).coach.who, 'blaze');
  assert.equal((await FoodPreference.findOne({ userId: u1 }).lean()).coach.tone, 'cheer', 'the tone is kept');
  assert.equal((await FoodPreference.findOne({ userId: u3 }).lean()).coach.who, 'chomp');
  assert.deepEqual((await Collection.findOne({ userId: u2 }).lean()).owned, ['sunny/hype-0']);
  assert.deepEqual(await migrateCompanions(), { collections: 0, coaches: 0 }, 'a second run changes nothing');
});
