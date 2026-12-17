// v91 housekeeping: where files live, one version, no dead links. Pure file checks: no database, no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');            // .../mydailyos-web
const rd = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));
const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === 'dist') continue;
    const p = path.join(dir, e.name);
    e.isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
};
const MOVED = /^(MUSCLE_VISUAL_FIX_V\d+|CHANGES_[A-Za-z0-9_]+)\.md$/;

test('the server folder holds no Python wheels, and no code or config refers to them', () => {
  const stray = fs.readdirSync(path.join(ROOT, 'server')).filter((f) => f.endsWith('.whl'));
  assert.deepEqual(stray, []);
  const code = walk(ROOT).filter((f) => /\.(js|mjs|cjs|json|ya?ml)$/.test(f) && !/package-lock\.json$/.test(f) && !/housekeeping\.unit\.test\.js$/.test(f));
  const hits = code.filter((f) => /\.whl\b/.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(hits.map((f) => path.relative(ROOT, f)), []);
});

test('MUSCLE_VISUAL_FIX_* and CHANGES_* live in docs/; only CHANGES.md stays at the top', () => {
  const top = fs.readdirSync(ROOT).filter((f) => MOVED.test(f));
  assert.deepEqual(top, []);
  assert.ok(exists('CHANGES.md'), 'CHANGES.md must stay at the top level');
  const inDocs = fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => MOVED.test(f));
  for (const must of ['MUSCLE_VISUAL_FIX_V4.md', 'MUSCLE_VISUAL_FIX_V9.md', 'CHANGES_v87e.md', 'CHANGES_v88b.md', 'CHANGES_v89c.md', 'CHANGES_body_store.md']) {
    assert.ok(inDocs.includes(must), `docs/${must} is missing`);
  }
});

test('every link to a moved file points at a file that exists, and every plain name matches a file in docs/', () => {
  const mds = walk(ROOT).filter((f) => f.endsWith('.md'));
  const bad = [];
  for (const f of mds) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/\]\(([^)#\s]+\.md)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(m[1]) || !MOVED.test(path.basename(m[1]))) continue;
      if (!fs.existsSync(path.resolve(path.dirname(f), m[1]))) bad.push(`${path.relative(ROOT, f)} -> ${m[1]}`);
    }
    for (const m of text.matchAll(/\b((?:MUSCLE_VISUAL_FIX_V\d+|CHANGES_[A-Za-z0-9_]+)\.md)\b/g)) {
      if (!exists(path.join('docs', m[1]))) bad.push(`${path.relative(ROOT, f)} names ${m[1]} but docs/${m[1]} does not exist`);
    }
  }
  assert.deepEqual(bad, []);
});

test('the server README points at the moved v88b file', () => {
  assert.match(rd('server/README.md'), /\]\(\.\.\/docs\/CHANGES_v88b\.md\)/);
});

test('the shared source and its generated copies are still in place (left alone on purpose)', () => {
  for (const f of ['energy.js', 'weightRange.js', 'bodyTape.js', 'workoutPlanView.js']) {
    assert.ok(exists(`repo-root-packages/shared/src/${f}`), `shared source ${f}`);
    assert.ok(exists(`client/src/utils/${f}`), `web copy ${f}`);
  }
  assert.ok(exists('server/lib/energy.js') && exists('server/lib/bodyTape.js') && exists('server/lib/weightRange.js'), 'server copies');
});

test('one version: version file, web, client, server and shared package all say the same x.y.z', () => {
  const v = JSON.parse(rd('repo-root-version.json')).version;
  assert.match(v, /^\d+\.\d+\.\d+$/);
  for (const p of ['package.json', 'client/package.json', 'server/package.json', 'repo-root-packages/shared/package.json']) {
    assert.equal(JSON.parse(rd(p)).version, v, `${p} version`);
  }
});

test('the newest CHANGES.md entry is for the current version', () => {
  const v = JSON.parse(rd('repo-root-version.json')).version;
  const first = rd('CHANGES.md').split('\n').find((l) => l.startsWith('# '));
  assert.ok(first.includes(`v${v}`) || first.includes(v), `first heading is "${first}", expected it to name ${v}`);
});
