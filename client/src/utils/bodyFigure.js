// Muscle-contour map for the shared shaded male anatomy illustration.
// Coordinates use the 960x1000 source artwork directly. Each path follows a visible
// muscle compartment; no radial blobs or oversized translucent marker ellipses.
const bilateral = (d, center) => [
  { d },
  { d, transform: `translate(${center * 2} 0) scale(-1 1)` },
];
const front = (d) => bilateral(d, 240);
const back = (d) => bilateral(d, 720);
const region = (id, shapes) => ({ id, shapes: shapes.flatMap(([view, d]) => view === "front" ? front(d) : back(d)) });

export const FIGURE = {
  viewBox: "0 0 960 1072", width: 960, height: 1072, sourceHeight: 1000, topInset: 72,
  regions: [
    region("traps-upper", [["back", "M720 145 C706 156 690 169 674 185 C688 203 704 218 720 232 Z"]]),
    region("delt-front", [["front", "M148 184 C126 183 105 197 98 220 C93 244 108 263 132 273 C150 262 165 239 165 214 C162 199 156 189 148 184 Z"]]),
    region("delt-side", [["front", "M111 190 C94 198 84 217 86 238 C90 253 101 261 115 258 C124 241 128 218 121 200 Z"], ["back", "M614 188 C598 197 591 215 596 235 C601 248 611 254 623 246 C631 229 627 206 619 194 Z"]]),
    region("chest-upper", [["front", "M240 183 C213 177 174 180 147 191 C169 211 205 220 240 222 Z"]]),
    region("chest-mid", [["front", "M240 222 C204 220 169 210 147 191 C126 207 111 220 106 232 C126 251 181 267 240 267 Z"]]),
    region("chest-lower", [["front", "M240 267 C204 264 156 251 106 232 C114 254 143 272 182 281 C205 286 227 284 240 281 Z"]]),
    region("abs-upper", [["front", "M240 282 C225 280 210 284 201 296 C195 313 197 338 204 355 C216 361 229 360 240 356 Z"]]),
    region("abs-lower", [["front", "M240 356 C228 354 213 354 204 355 C200 377 205 406 216 425 C225 434 235 432 240 427 Z"]]),
    region("obliques", [["front", "M199 286 C181 294 168 311 162 335 C155 358 151 383 159 401 C170 414 187 418 202 410 C195 385 193 359 195 333 C196 313 200 298 205 289 Z"]]),
    region("biceps", [["front", "M107 263 C124 263 138 281 142 304 C145 328 134 353 119 370 C103 360 91 342 88 319 C85 296 91 275 107 263 Z"]]),
    region("forearms", [["front", "M88 357 C103 361 108 379 102 407 C96 440 84 475 70 497 C60 497 53 486 51 474 C59 438 66 389 88 357 Z"], ["back", "M615 350 C631 355 638 373 633 401 C627 437 615 472 600 496 C589 493 584 482 584 470 C590 433 594 386 615 350 Z"]]),
    region("adductors", [["front", "M211 466 C227 470 237 487 239 510 L239 584 C228 574 218 555 212 532 C207 507 205 481 211 466 Z"]]),
    region("quad-outer", [["front", "M174 468 C148 471 126 493 120 528 C117 568 130 613 153 645 C167 635 175 608 181 578 C188 535 187 495 174 468 Z"]]),
    region("quad-mid", [["front", "M178 469 C199 474 216 492 221 521 C226 554 212 600 196 632 C183 615 177 587 174 555 C170 520 169 489 178 469 Z"]]),
    region("quad-inner", [["front", "M197 565 C213 568 226 583 230 602 C226 625 215 646 199 655 C188 637 186 612 190 589 Z"]]),
    region("calves", [["front", "M154 666 C170 674 180 703 176 742 C172 780 162 818 150 844 C138 828 136 800 140 766 C144 728 145 689 154 666 Z"], ["back", "M655 665 C674 676 683 705 678 744 C673 784 660 819 645 844 C632 825 629 793 634 757 C638 718 644 686 655 665 Z"]]),
    region("traps-mid", [["back", "M720 232 C702 244 681 259 664 278 C680 301 701 316 720 327 Z"]]),
    region("delt-rear", [["back", "M635 190 C617 197 606 215 609 237 C615 253 630 261 646 249 C656 231 651 207 640 195 Z"]]),
    region("lats", [["back", "M666 258 C646 269 633 290 630 319 C627 348 641 377 660 394 C679 376 694 345 695 315 C692 289 682 268 666 258 Z"]]),
    region("lower-back", [["back", "M720 287 C706 315 701 345 704 383 C708 400 714 413 720 423 Z"]]),
    region("triceps", [["back", "M612 254 C598 268 588 291 587 319 C586 344 593 366 605 381 C618 359 626 333 629 308 C631 285 625 266 612 254 Z"]]),
    region("glute-med", [["back", "M690 403 C670 397 648 403 628 419 C643 440 663 453 692 456 C703 438 704 418 690 403 Z"]]),
    region("glute-max", [["back", "M692 448 C665 438 640 452 625 475 C628 500 651 520 683 529 C701 512 711 488 708 466 C704 455 699 450 692 448 Z"]]),
    region("hamstrings", [["back", "M660 512 C639 521 621 545 618 575 C615 607 626 638 645 662 C661 642 672 611 677 580 C681 550 675 528 660 512 Z"]]),
  ],
  labels: [{ text: "FRONT", x: 240, y: 982 }, { text: "BACK", x: 720, y: 982 }],
};

// Preserve every region ID used by exercise-to-muscle mapping.
export const FIGURE_REGION_IDS = [
  "chest-upper","chest-mid","chest-lower",
  "delt-front","delt-side","delt-rear",
  "traps-upper","traps-mid","lats","lower-back",
  "biceps","triceps","forearms",
  "abs-upper","abs-lower","obliques",
  "quad-outer","quad-mid","quad-inner","adductors","hamstrings","calves",
  "glute-max","glute-med",
];

export const FIGURE_COLORS = {
  // High-contrast fills stay vivid on the grayscale artwork while retaining its texture.
  primary: "#F20D4F", primaryStroke: "#FFC0D0",
  secondary: "#FFA000", secondaryStroke: "#FFE2A3",
  label: "#aab1bf", idle: "#818b9a",
};

export function figureFills(levels) {
  const out = {};
  for (const r of FIGURE.regions) {
    const value = levels?.[r.id];
    if (!value?.level) {
      out[r.id] = { worked: false, fill: "none", fillOpacity: 0, stroke: "none", strokeOpacity: 0, level: null };
      continue;
    }
    const primary = value.level === "primary";
    out[r.id] = {
      worked: true,
      level: primary ? "primary" : "secondary",
      fill: primary ? FIGURE_COLORS.primary : FIGURE_COLORS.secondary,
      // Secondary muscles are intentionally almost as visible as primary muscles:
      // the hue identifies their role, not a barely-visible intensity difference.
      fillOpacity: primary ? 0.48 : 0.42,
      // Avoid bright path borders: adjacent compartments share edges and strokes can create stripes.
      stroke: "none",
      strokeOpacity: 0,
      strokeWidth: 0,
    };
  }
  return out;
}
