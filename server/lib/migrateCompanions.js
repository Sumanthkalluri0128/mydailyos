// One-time (and safe to repeat) move of people's SAVED data from the old companion ids to the current ones:
//   - collected stickers (Collection.owned: 'naruto/hype-0' -> 'sunny/hype-0', duplicates removed, nothing lost)
//   - the chosen coach (FoodPreference.coach.who: 'goku' -> 'blaze')
// Run at server start. When nothing is old it costs two quick queries and changes nothing.
const { LEGACY_WHO, canonStickerList, canonWho } = require('./companions');

const OLD = Object.keys(LEGACY_WHO);
const oldIdRx = new RegExp(`^(${OLD.join('|')})/`);

async function migrateCompanions({ Collection = require('../models/Collection'), FoodPreference = require('../models/FoodPreference'), catalog = require('../data/stickerCatalog.json') } = {}) {
  let collections = 0, coaches = 0;
  const cursor = Collection.find({ owned: { $regex: oldIdRx } }).select('owned recent').cursor();
  for await (const doc of cursor) {
    const owned = canonStickerList(doc.owned, catalog);
    const recent = (doc.recent || []).map((r) => ({ ...(r.toObject ? r.toObject() : r), id: canonStickerList([r.id], catalog)[0] }));
    await Collection.updateOne({ _id: doc._id }, { $set: { owned, recent } });
    collections += 1;
  }
  for (const old of OLD) {
    const r = await FoodPreference.updateMany({ 'coach.who': old }, { $set: { 'coach.who': canonWho(old) } });
    coaches += r.modifiedCount || 0;
  }
  return { collections, coaches };
}

module.exports = { migrateCompanions };
