import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const read = (f) => JSON.parse(readFileSync(join(here, f), "utf8"));
const en = read("en.json"), ui = read("ui-en.json");
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(jsx?|mjs)$/.test(n) && !/\.test\./.test(n) ? [p] : []; });

test("ui-en.json (English screen text without translations yet) never shadows en.json and has no empty or placeholder-less surprises", () => {
  for (const [k, v] of Object.entries(ui)) {
    assert.ok(!(k in en), `${k} is in both files`);
    assert.ok(k.startsWith("ui."), `${k} must start with ui.`);
    assert.equal(typeof v, "string"); assert.ok(v.trim().length > 0, `${k} is empty`);
    assert.ok(!/[{}]/.test(v), `${k} has braces: use en.json with a placeholder instead`);
  }
});

test("every literal t(\"key\") in the source exists in en.json or ui-en.json (a missing key would show the key itself)", () => {
  const src = join(here, "..");
  const missing = [];
  for (const f of walk(src)) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(/(?<![\w.$])t\(\s*"([a-z][A-Za-z0-9_.-]*\.[A-Za-z0-9_.-]+)"/g)) if (!(m[1] in en) && !(m[1] in ui)) missing.push(`${f.replace(src, "src")}: ${m[1]}`);
  }
  assert.deepEqual(missing, []);
});

test("the extracted screens call useT() wherever they call t(): a screen that does not would not update when the language changes", () => {
  const dir = join(here, "..", "pages");
  for (const n of readdirSync(dir).filter((x) => x.endsWith(".jsx"))) {
    const text = readFileSync(join(dir, n), "utf8");
    if (/\bt\("ui\./.test(text)) assert.match(text, /useT\(\)/, `${n} uses t() but never calls useT()`);
  }
});
