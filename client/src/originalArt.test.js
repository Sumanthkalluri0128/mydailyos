// Review item 17 (web): no third-party characters ship, the nine companions are complete, and every file the app points at exists.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import MANIFEST from "./motion/stickerManifest.js";
import { HERO_SLIDES } from "./components/home/heroSlides.js";
import { CHARS, ALL, SCENE_CATS } from "./motion/chars.js";

const root = new URL("..", import.meta.url).pathname;
const BANNED = /\b(naruto|goku|luffy|gojo|tanjiro|zoro|kakashi|killua|vegeta|asta|jin-?woo|bakugo|zenitsu|inosuke|anime|dattebayo|shishishi)\b/i;
const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === "node_modules") continue; const p = path.join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };

test("no source file (outside the tests) and no public file name mentions a third-party character", () => {
  // motion/chars.js holds the table that maps OLD saved ids to the new companions (identifier strings only), so it is the one allowed mention.
  const src = walk(path.join(root, "src")).filter((f) => /\.(jsx?|json|css)$/.test(f) && !/\.test\.js$/.test(f) && !f.endsWith("motion/chars.js") && BANNED.test(fs.readFileSync(f, "utf8")));
  assert.deepEqual(src.map((f) => path.relative(root, f)), []);
  assert.deepEqual(walk(path.join(root, "public")).filter((f) => BANNED.test(path.relative(root, f))).map((f) => path.relative(root, f)), []);
  assert.equal(BANNED.test(fs.readFileSync(path.join(root, "public/manifest.webmanifest"), "utf8")), false);
});
test("nine original companions, each with art for every category a scene can ask for", () => {
  assert.deepEqual(Object.keys(CHARS).sort(), ["blaze", "chomp", "frost", "moss", "nova", "sage", "spark", "sunny", "wave"]);
  assert.deepEqual([...ALL].sort(), Object.keys(CHARS).sort());
  const wanted = new Set(Object.values(SCENE_CATS).flat());
  for (const w of ALL) for (const c of wanted) if (["lift", "sport", "cry", "burger", "pizza", "bath", "power", "laptop", "hype", "laugh", "thumbs", "peace", "smug", "think", "confused", "angry", "drink", "boba", "eat", "noodles", "rice", "game", "study", "read", "chill", "sleep", "party", "love", "cool", "shock"].includes(c)) assert.ok(MANIFEST[w][c], `${w} has no ${c}`);
});
test("every sticker file and every hero slide exists in public/", () => {
  for (const [w, cats] of Object.entries(MANIFEST)) for (const list of Object.values(cats)) for (const [name] of list) assert.ok(fs.existsSync(path.join(root, "public/stickers", w, `${name}.webp`)), `${w}/${name}`);
  assert.ok(HERO_SLIDES.length >= 8);
  for (const s of HERO_SLIDES) assert.ok(fs.existsSync(path.join(root, "public", s)), s);
});
test("an old saved companion id (a plan or template made before this version) still shows its replacement, not a random one", async () => {
  const { canonWho, hasCat } = await import("./motion/chars.js");
  assert.equal(canonWho("naruto"), "sunny"); assert.equal(canonWho("GOKU"), "blaze"); assert.equal(canonWho("sunny"), "sunny");
  assert.equal(hasCat("goku", "lift"), true, "an old id finds its replacement's art");
  assert.equal(hasCat("kakashi", "hype"), true);
});
