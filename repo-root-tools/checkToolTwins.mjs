// Two folders hold the same tools on purpose:
//   tools/                    (repo layout: this file's folder, next to mydailyos-web/ and flexfit-mobile/)
//   mydailyos-web/tools/      (standalone layout: the web zip on its own)
// A tool that exists in BOTH must do the same thing. This check fails when one was edited and the other was not.
// The only allowed difference is a folder path that depends on the layout; each is listed below with the text it is normalised to.
// Tools that exist in one folder only (the art generators, checkStoreReady, a11y-check ...) are not compared.
// Run from the repo root:  node tools/checkToolTwins.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const A = path.join(root, 'tools'), B = path.join(root, 'mydailyos-web', 'tools');
if (!fs.existsSync(A) || !fs.existsSync(B)) { console.log('checkToolTwins: only one tools folder here, nothing to compare.'); process.exit(0); }

const NORMALISE = {
  // layout-dependent path to the web translations
  'i18n.js': (s) => s.replace('path.join(__dirname, "..", "mydailyos-web", "client", "src", "i18n")', 'path.join(__dirname, "..", "<WEB>", "client", "src", "i18n")')
    .replace('path.join(__dirname, "..", "client", "src", "i18n")', 'path.join(__dirname, "..", "<WEB>", "client", "src", "i18n")'),
};
const files = (d) => fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);
const both = files(A).filter((f) => files(B).includes(f));
let bad = 0;
for (const f of both) {
  const norm = NORMALISE[f] || ((s) => s);
  const a = norm(fs.readFileSync(path.join(A, f), 'utf8')), b = norm(fs.readFileSync(path.join(B, f), 'utf8'));
  if (a !== b) { bad++; console.error(`DIFFERENT: ${f} (tools/ and mydailyos-web/tools/ must do the same; edit both, or add a documented path rule here)`); }
}
console.log(bad ? `checkToolTwins: ${bad} of ${both.length} shared tools differ` : `checkToolTwins: ${both.length} shared tools are identical (apart from layout paths)`);
process.exit(bad ? 1 : 0);
