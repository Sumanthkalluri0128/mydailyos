// ONE body picture (front and back side by side) in which every muscle region of muscleMap.js is its own shape, so any set of muscles can be lit on the same
// figure at once. The library pictures (public/muscles) are separate renders and can only show one to three muscles each; this is what History uses to show
// everything you trained in a week / month / all time as a single image.
// Pure data (no React, no storage): the website draws the paths with <svg>, the phone with react-native-svg.
//
//   FIGURE.viewBox      '0 0 480 500'
//   FIGURE.silhouette   [path d]                              the grey body (head, neck, torso, arms, legs), front and back
//   FIGURE.regions      [{ id, view: 'front'|'back', d }]     id = a region id of muscleMap.REGION_DEFS; a region on both views has two entries
//   FIGURE.labels       [{ text, x, y }]                      "FRONT" / "BACK"
//   figureFills(levels) -> { [regionId]: { fill, opacity } }  colours for { [regionId]: { level: 'primary'|'secondary', sets } }

// ---------------------------------------------------------------------------------------------------------------- path helpers
const r1 = (n) => Math.round(n * 10) / 10;
/** A smooth curve through the points (Catmull-Rom turned into cubic Beziers). closed = the last point joins the first. */
function smooth(pts, closed = true) {
  const n = pts.length;
  const at = (i) => (closed ? pts[((i % n) + n) % n] : pts[Math.min(n - 1, Math.max(0, i))]);
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    d += `C${r1(p1[0] + (p2[0] - p0[0]) / 6)} ${r1(p1[1] + (p2[1] - p0[1]) / 6)} ${r1(p2[0] - (p3[0] - p1[0]) / 6)} ${r1(p2[1] - (p3[1] - p1[1]) / 6)} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return `${d}Z`;
}
const shift = (pts, ox) => pts.map(([x, y]) => [x + ox, y]);
const flip = (pts, ox) => pts.map(([x, y]) => [ox - x, y]);
/** A right-hand shape and its mirror image (x is measured from the body's centre line, `ox` is where that line is on the canvas). */
const both = (pts, ox, open = false) => `${smooth(shift(pts, ox), !open)}${smooth(flip(pts, ox), !open)}`;

const FRONT_X = 120, BACK_X = 360, TOP = 14;   // centre lines of the two bodies and the head's top edge on the canvas
const up = (pts) => pts.map(([x, y]) => [x, y + TOP]);

// ---------------------------------------------------------------------------------------------------------------- the body (right half; the left is its mirror)
const TORSO = [[0, 66], [24, 68], [52, 73], [68, 85], [66, 108], [61, 132], [54, 158], [46, 184], [44, 206], [50, 230], [52, 248], [26, 256], [0, 258]];
const ARM = [[62, 84], [80, 82], [92, 94], [95, 112], [96, 140], [99, 168], [104, 200], [108, 240], [111, 262], [100, 270], [90, 262], [88, 240], [82, 206], [78, 175], [73, 150], [68, 132], [64, 124]];
const LEG = [[4, 258], [30, 254], [52, 252], [60, 272], [58, 300], [52, 330], [50, 352], [50, 380], [45, 410], [42, 444], [46, 460], [32, 466], [18, 462], [22, 444], [23, 410], [24, 380], [23, 346], [21, 325], [12, 292]];
const NECK = [[0, 50], [10, 52], [11, 68], [0, 70]];

function silhouette(ox) {
  const head = `M${ox - 18} ${TOP + 26}a18 23 0 1 0 36 0a18 23 0 1 0 -36 0Z`;
  return [head, both(up(NECK), ox), both(up(TORSO), ox, true) , both(up(ARM), ox), both(up(LEG), ox)];
}

// ---------------------------------------------------------------------------------------------------------------- the muscles (right half). Drawn in this order: later ones sit on top.
const FRONT = {
  'traps-upper': [[10, 64], [30, 68], [52, 74], [66, 86], [54, 84], [34, 78], [18, 74]],
  'delt-front': [[62, 88], [74, 85], [82, 90], [84, 104], [82, 120], [76, 128], [68, 122], [64, 106]],
  'delt-side': [[85, 88], [92, 91], [95, 104], [94, 118], [89, 126], [86, 114], [86, 100]],
  'chest-upper': [[3, 90], [24, 85], [48, 87], [62, 97], [54, 108], [38, 101], [20, 100], [3, 103]],
  'chest-mid': [[3, 106], [20, 103], [38, 104], [54, 111], [56, 120], [38, 116], [20, 116], [3, 120]],
  'chest-lower': [[3, 122], [20, 118], [38, 118], [55, 122], [50, 132], [36, 137], [18, 139], [3, 138]],
  'abs-upper': [[3, 143], [17, 142], [18, 160], [17, 176], [3, 176]],
  'abs-lower': [[3, 180], [17, 179], [17, 196], [15, 214], [3, 216]],
  obliques: [[20, 143], [34, 142], [48, 139], [46, 160], [43, 185], [43, 204], [30, 210], [19, 214], [20, 196], [20, 176], [20, 158]],
  biceps: [[72, 114], [82, 110], [92, 116], [95, 132], [94, 150], [92, 162], [84, 166], [78, 160], [73, 140]],
  forearms: [[80, 174], [90, 171], [98, 176], [102, 196], [106, 220], [107, 240], [98, 244], [92, 240], [87, 216], [82, 196]],
  adductors: [[6, 266], [14, 270], [22, 284], [26, 302], [25, 322], [20, 328], [18, 310], [11, 290], [6, 278]],
  'quad-mid': [[25, 266], [33, 262], [41, 267], [43, 292], [40, 318], [34, 328], [28, 316], [26, 292]],
  'quad-outer': [[43, 268], [53, 262], [58, 278], [57, 302], [53, 326], [47, 330], [42, 318], [45, 294]],
  'quad-inner': [[24, 302], [30, 297], [36, 305], [38, 320], [34, 332], [26, 332], [22, 320]],
  calves: [[36, 352], [46, 354], [50, 366], [49, 388], [44, 410], [38, 412], [36, 390]],
};
const BACK = {
  'traps-upper': [[3, 64], [24, 68], [50, 74], [64, 86], [52, 95], [34, 100], [18, 100], [8, 88]],
  'delt-rear': [[62, 88], [74, 85], [82, 90], [84, 104], [82, 120], [76, 128], [68, 122], [64, 106]],
  'delt-side': [[85, 88], [92, 91], [95, 104], [94, 118], [89, 126], [86, 114], [86, 100]],
  'traps-mid': [[3, 104], [18, 103], [34, 100], [48, 98], [46, 112], [38, 126], [26, 136], [14, 144], [3, 148]],
  lats: [[60, 112], [58, 132], [53, 158], [46, 184], [43, 206], [38, 208], [21, 206], [21, 176], [21, 150], [22, 140], [26, 136], [38, 126], [46, 112], [50, 102]],
  'lower-back': [[3, 150], [12, 149], [20, 152], [21, 176], [21, 206], [12, 212], [3, 214]],
  triceps: [[72, 114], [82, 110], [92, 116], [95, 132], [94, 150], [92, 162], [84, 166], [78, 160], [73, 140]],
  forearms: [[80, 174], [90, 171], [98, 176], [102, 196], [106, 220], [107, 240], [98, 244], [92, 240], [87, 216], [82, 196]],
  'glute-med': [[22, 210], [36, 208], [50, 216], [52, 230], [40, 226], [22, 225]],
  'glute-max': [[3, 226], [22, 228], [40, 230], [52, 236], [52, 252], [44, 266], [30, 274], [14, 272], [3, 264]],
  hamstrings: [[6, 278], [22, 276], [40, 276], [54, 274], [57, 298], [53, 322], [44, 336], [30, 338], [24, 320], [14, 298]],
  calves: [[24, 348], [34, 345], [46, 348], [51, 360], [50, 382], [46, 402], [40, 418], [32, 418], [26, 398], [23, 372]],
};

const regionList = (set, view, ox) => Object.entries(set).map(([id, pts]) => ({ id, view, d: both(up(pts), ox) }));

export const FIGURE = {
  viewBox: '0 0 480 500',
  width: 480,
  height: 500,
  silhouette: [...silhouette(FRONT_X), ...silhouette(BACK_X)],
  regions: [...regionList(FRONT, 'front', FRONT_X), ...regionList(BACK, 'back', BACK_X)],
  labels: [{ text: 'FRONT', x: FRONT_X, y: 494 }, { text: 'BACK', x: BACK_X, y: 494 }],
};

/** Every muscle region id the figure can light (the same ids as muscleMap.REGION_DEFS). */
export const FIGURE_REGION_IDS = [...new Set(FIGURE.regions.map((x) => x.id))];

export const FIGURE_COLORS = { bg: '#0b0d14', body: '#2a2f3a', idle: '#59606e', primary: '#E11D48', secondary: '#F59E0B', line: '#0b0d14', label: '#8b93a3' };

/**
 * How every region is coloured. levels = { [regionId]: { level: 'primary' | 'secondary', sets } } (what muscleMap.tallyOf gives, or the period report).
 * Main muscles are red, helpers orange; the more sets a region got compared with the busiest one, the deeper the colour (0.55 to 1).
 */
export function figureFills(levels) {
  const entries = Object.entries(levels || {}).filter(([, x]) => x && x.level);
  const top = Math.max(1, ...entries.map(([, x]) => Number(x.sets) || 1));
  const out = {};
  for (const id of FIGURE_REGION_IDS) {
    const x = (levels || {})[id];
    if (!x || !x.level) { out[id] = { fill: FIGURE_COLORS.idle, opacity: 0.55, worked: false }; continue; }
    const share = (Number(x.sets) || 1) / top;
    out[id] = { fill: x.level === 'primary' ? FIGURE_COLORS.primary : FIGURE_COLORS.secondary, opacity: Math.round((0.55 + 0.45 * share) * 100) / 100, worked: true };
  }
  return out;
}
