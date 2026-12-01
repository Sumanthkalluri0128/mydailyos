// One shared region map for the high-detail grayscale front/back anatomy asset. Each region is an independent SVG overlay,
// so one faceless male illustration can highlight any combination of muscles from workout data.
// Pure data (no React, no storage): web SVG and react-native-svg use these same paths and region ids.

const r1 = (n) => Math.round(n * 10) / 10;
/** A smooth curve through the points (Catmull-Rom turned into cubic Beziers). */
function smooth(pts) {
  const n = pts.length;
  const at = (i) => pts[((i % n) + n) % n];
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    d += `C${r1(p1[0] + (p2[0] - p0[0]) / 6)} ${r1(p1[1] + (p2[1] - p0[1]) / 6)} ${r1(p2[0] - (p3[0] - p1[0]) / 6)} ${r1(p2[1] - (p3[1] - p1[1]) / 6)} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return `${d}Z`;
}
const shift = (pts, ox) => pts.map(([x, y]) => [x + ox, y]);
const flip = (pts, ox) => pts.map(([x, y]) => [ox - x, y]);
/** A right-hand region and its mirror image around the body's centre line. */
const both = (pts, ox) => `${smooth(shift(pts, ox))}${smooth(flip(pts, ox))}`;
const FRONT_X = 120, BACK_X = 360, TOP = 14;
const up = (pts) => pts.map(([x, y]) => [x, y + TOP]);

const FRONT = {
  'traps-upper': [[10, 64], [30, 68], [52, 74], [66, 86], [54, 84], [34, 78], [18, 74]],
  'delt-front': [[35, 89], [47, 84], [60, 87], [67, 99], [65, 112], [58, 122], [47, 121], [39, 110]],
  'delt-side': [[57, 88], [69, 89], [75, 99], [73, 113], [67, 124], [59, 115], [58, 101]],
  'chest-upper': [[3, 90], [24, 85], [48, 87], [62, 97], [54, 108], [38, 101], [20, 100], [3, 103]],
  'chest-mid': [[3, 106], [20, 103], [38, 104], [54, 111], [56, 120], [38, 116], [20, 116], [3, 120]],
  'chest-lower': [[3, 122], [20, 118], [38, 118], [55, 122], [50, 132], [36, 137], [18, 139], [3, 138]],
  'abs-upper': [[3, 143], [17, 142], [18, 160], [17, 176], [3, 176]],
  'abs-lower': [[3, 180], [17, 179], [17, 196], [15, 214], [3, 216]],
  obliques: [[20, 143], [34, 142], [48, 139], [46, 160], [43, 185], [43, 204], [30, 210], [19, 214], [20, 196], [20, 176], [20, 158]],
  biceps: [[48, 116], [60, 108], [72, 113], [78, 128], [76, 149], [71, 173], [64, 187], [55, 184], [49, 164], [45, 140]],
  forearms: [[53, 188], [66, 185], [78, 191], [82, 208], [84, 228], [83, 240], [75, 246], [67, 240], [60, 221], [55, 205]],
  adductors: [[8, 242], [17, 250], [25, 269], [28, 294], [25, 319], [19, 329], [15, 307], [10, 278]],
  'quad-mid': [[21, 240], [34, 235], [46, 245], [49, 272], [46, 304], [41, 329], [31, 338], [25, 316], [22, 282]],
  'quad-outer': [[43, 242], [55, 236], [63, 250], [64, 278], [61, 307], [56, 331], [48, 340], [43, 319], [42, 285]],
  'quad-inner': [[18, 286], [28, 280], [36, 289], [38, 310], [34, 330], [26, 337], [20, 321]],
  calves: [[36, 352], [46, 354], [50, 366], [49, 388], [44, 410], [38, 412], [36, 390]],
};
const BACK = {
  'traps-upper': [[3, 64], [24, 68], [50, 74], [64, 86], [52, 95], [34, 100], [18, 100], [8, 88]],
  'delt-rear': [[35, 89], [48, 84], [61, 88], [69, 100], [67, 114], [59, 125], [47, 121], [39, 109]],
  'delt-side': [[57, 88], [69, 89], [75, 99], [73, 113], [67, 124], [59, 115], [58, 101]],
  'traps-mid': [[3, 104], [18, 103], [34, 100], [48, 98], [46, 112], [38, 126], [26, 136], [14, 144], [3, 148]],
  lats: [[47, 120], [62, 118], [70, 134], [66, 158], [60, 183], [57, 211], [43, 218], [28, 210], [25, 185], [27, 158], [32, 138]],
  'lower-back': [[3, 150], [12, 149], [20, 152], [21, 176], [21, 206], [12, 212], [3, 214]],
  triceps: [[46, 116], [59, 108], [72, 114], [79, 130], [77, 151], [72, 174], [64, 190], [55, 186], [48, 164], [44, 140]],
  forearms: [[53, 188], [66, 185], [78, 191], [82, 208], [84, 228], [83, 240], [75, 246], [67, 240], [60, 221], [55, 205]],
  'glute-med': [[22, 210], [36, 208], [50, 216], [52, 230], [40, 226], [22, 225]],
  'glute-max': [[3, 226], [22, 228], [40, 230], [52, 236], [52, 252], [44, 266], [30, 274], [14, 272], [3, 264]],
  hamstrings: [[8, 270], [24, 268], [42, 268], [57, 270], [62, 296], [58, 327], [48, 348], [32, 351], [22, 334], [13, 302]],
  calves: [[24, 348], [34, 345], [46, 348], [51, 360], [50, 382], [46, 402], [40, 418], [32, 418], [26, 398], [23, 372]],
};

const regionList = (set, view, ox) => Object.entries(set).map(([id, pts]) => ({ id, view, d: both(up(pts), ox) }));

export const FIGURE = {
  viewBox: '0 0 480 500',
  width: 480,
  height: 500,
  regions: [...regionList(FRONT, 'front', FRONT_X), ...regionList(BACK, 'back', BACK_X)],
  labels: [{ text: 'FRONT', x: FRONT_X, y: 494 }, { text: 'BACK', x: BACK_X, y: 494 }],
};

/** Every muscle region id the figure can light (the same ids as muscleMap.REGION_DEFS). */
export const FIGURE_REGION_IDS = [...new Set(FIGURE.regions.map((x) => x.id))];

export const FIGURE_COLORS = { bg: '#090c13', primary: '#E11D48', secondary: '#F59E0B', label: '#8b93a3', idle: '#818b9a' };

/**
 * How every region is coloured. levels = { [regionId]: { level: 'primary' | 'secondary', sets } }.
 * The component applies the translucent overlay so the anatomy underneath remains visible.
 */
export function figureFills(levels) {
  const entries = Object.entries(levels || {}).filter(([, x]) => x && x.level);
  const top = Math.max(1, ...entries.map(([, x]) => Number(x.sets) || 1));
  const out = {};
  for (const id of FIGURE_REGION_IDS) {
    const x = (levels || {})[id];
    if (!x || !x.level) { out[id] = { fill: 'none', opacity: 0, worked: false }; continue; }
    const share = (Number(x.sets) || 1) / top;
    out[id] = { fill: x.level === 'primary' ? 'url(#figurePrimary)' : 'url(#figureSecondary)', opacity: Math.round((0.55 + 0.45 * share) * 100) / 100, level: x.level, worked: true };
  }
  return out;
}
