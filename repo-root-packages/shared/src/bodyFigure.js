// Data-driven muscle focus markers for the shaded front/back anatomy illustration.
// Small radial highlights communicate focus without painting broad, inaccurate polygons.
// IDs match muscleMap.REGION_DEFS and are shared by web + mobile.
const pair = (x, y, rx, ry, center = 120) => [{ x, y, rx, ry }, { x: 2 * center - x, y, rx, ry }];
const region = (id, view, markers) => ({ id, view, markers: markers.map((m) => ({ ...m, y: m.y * 1.024 })) });

export const FIGURE = {
  viewBox: '0 0 480 512', width: 480, height: 512,
  regions: [
    // Front view (figure centre x=120)
    region('traps-upper', 'front+back', [...pair(106, 94, 13, 10), ...pair(346, 96, 12, 20, 360)]),
    region('delt-front', 'front', pair(77, 111, 14, 17)),
    region('delt-side', 'front+back', [...pair(84, 123, 11, 16), ...pair(316, 126, 10, 15, 360)]),
    region('chest-upper', 'front', pair(98, 107, 17, 10)),
    region('chest-mid', 'front', pair(98, 120, 18, 11)),
    region('chest-lower', 'front', pair(100, 132, 16, 9)),
    region('abs-upper', 'front', pair(113, 160, 8, 15)),
    region('abs-lower', 'front', pair(113, 203, 8, 16)),
    region('obliques', 'front', pair(96, 183, 9, 24)),
    region('biceps', 'front', pair(77, 157, 9, 22)),
    region('forearms', 'front+back', [...pair(78, 220, 8, 22), ...pair(318, 220, 8, 22, 360)]),
    region('adductors', 'front', pair(111, 292, 7, 19)),
    region('quad-mid', 'front', pair(102, 286, 11, 30)),
    region('quad-outer', 'front', pair(91, 289, 10, 29)),
    region('quad-inner', 'front', pair(109, 305, 7, 18)),
    region('calves', 'front+back', [...pair(101, 385, 9, 29), ...pair(345, 385, 10, 29, 360)]),

    // Back view (figure centre x=360)
    region('traps-mid', 'back', pair(348, 140, 11, 22, 360)),
    region('delt-rear', 'back', pair(318, 115, 14, 16, 360)),
    region('lats', 'back', pair(337, 173, 17, 29, 360)),
    region('lower-back', 'back', pair(354, 195, 7, 23, 360)),
    region('triceps', 'back', pair(318, 160, 9, 22, 360)),
    region('glute-med', 'back', pair(342, 224, 13, 11, 360)),
    region('glute-max', 'back', pair(342, 243, 15, 16, 360)),
    region('hamstrings', 'back', pair(342, 300, 12, 34, 360)),
  ],
  labels: [{ text: 'FRONT', x: 120, y: 506 }, { text: 'BACK', x: 360, y: 506 }],
};

// Preserve the original muscle IDs used by workout mapping, even where two ids
// point to the same anatomical area on the illustration.
export const FIGURE_REGION_IDS = [
  'chest-upper','chest-mid','chest-lower',
  'delt-front','delt-side','delt-rear',
  'traps-upper','traps-mid','lats','lower-back',
  'biceps','triceps','forearms',
  'abs-upper','abs-lower','obliques',
  'quad-outer','quad-mid','quad-inner','adductors','hamstrings','calves',
  'glute-max','glute-med',
];

export const FIGURE_COLORS = { bg: '#090c13', primary: '#E34B68', secondary: '#E8A64A', label: '#8b93a3', idle: '#818b9a' };

export function figureFills(levels) {
  const out = {};
  for (const r of FIGURE.regions) {
    const x = levels?.[r.id];
    if (!x?.level) { out[r.id] = { worked: false, fill: 'none', opacity: 0, level: null }; continue; }
    const primary = x.level === 'primary';
    out[r.id] = {
      worked: true,
      level: primary ? 'primary' : 'secondary',
      fill: primary ? 'url(#figurePrimaryGlow)' : 'url(#figureSecondaryGlow)',
      opacity: primary ? 1 : 0.78,
    };
  }
  return out;
}
