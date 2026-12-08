// The companions are ORIGINAL characters (see tools/art). Earlier versions used other names; people's saved data (their chosen coach, their
// collected stickers, saved plans) can still hold those ids, so every old id maps to the companion that took its place.
// (Four old ids were merged into the nine, which is why several point at the same new one.)
const LEGACY_WHO = {
  naruto: 'sunny', zoro: 'moss', luffy: 'chomp', goku: 'blaze', tanjiro: 'wave', gojo: 'frost', asta: 'spark', jinwoo: 'nova', kakashi: 'sage',
  zenitsu: 'frost', killua: 'spark', bakugo: 'blaze', vegeta: 'chomp', inosuke: 'moss',
};
const COMPANIONS = ['sunny', 'moss', 'chomp', 'blaze', 'wave', 'frost', 'spark', 'nova', 'sage'];

/** The current id for a companion id, old or new. Unknown values are returned unchanged. */
const canonWho = (w) => { const s = String(w || '').toLowerCase(); return LEGACY_WHO[s] || (typeof w === 'string' ? w : ''); };

/** 'naruto/hype-1' -> 'sunny/hype-1' (or the closest sticker the companion has: same category, variant 0, else hype-0). Already-current ids pass through. */
function canonStickerId(id, catalog) {
  const [who, name = ''] = String(id || '').split('/');
  const nw = LEGACY_WHO[who];
  if (!nw) return String(id);
  const cat = name.replace(/-\d+$/, '');
  const have = catalog && catalog[nw] && catalog[nw][cat];
  if (!catalog) return `${nw}/${name}`;
  if (have && have.includes(name)) return `${nw}/${name}`;
  if (have && have.length) return `${nw}/${have[0]}`;
  return `${nw}/hype-0`;
}

/** A list of sticker ids with every legacy id mapped, duplicates removed, order kept. */
const canonStickerList = (ids, catalog) => [...new Set((ids || []).map((x) => canonStickerId(x, catalog)))];

module.exports = { LEGACY_WHO, COMPANIONS, canonWho, canonStickerId, canonStickerList };
