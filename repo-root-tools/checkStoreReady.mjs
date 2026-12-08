// "Is this ready to submit to Google Play and Google OAuth verification?" Run:  node tools/checkStoreReady.mjs
// Exits 1 with a plain list of what still needs a person. Things only the app owner can supply are listed as TODO.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();   // run from the folder that holds mydailyos-web/ and flexfit-mobile/, like the other tools
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const problems = [];

const privacy = read('mydailyos-web/client/public/privacy.html');
if (/YOUR-CONTACT-EMAIL@example\.com/.test(privacy)) problems.push('TODO (owner): mydailyos-web/client/public/privacy.html still has the placeholder contact email. Google Play and Google OAuth verification need a real, monitored address.');

const app = JSON.parse(read('flexfit-mobile/app.json')).expo;
const perms = app.android.permissions || [];
if (perms.includes('android.permission.RECORD_AUDIO')) problems.push('Android: RECORD_AUDIO is requested but no feature uses it.');
if (app.android.allowBackup !== false) problems.push('Android: allowBackup must be false (local health caches would go to Google Drive backups).');
if (fs.existsSync(path.join(root, 'flexfit-mobile/android'))) problems.push('Android: a stale native android/ folder is present (debug-keystore signing). Delete it; EAS builds a fresh one.');
const eas = JSON.parse(read('flexfit-mobile/eas.json'));
if (eas.build.preview?.env?.EXPO_PUBLIC_API_URL) problems.push('EAS: the preview profile points at a server; test builds must not use the production database.');

// Third-party characters / art: the names must not appear in shipped copy or asset names.
const NAMES = /\b(naruto|goku|luffy|gojo|tanjiro|zoro|kakashi|killua|vegeta|asta|sasuke|itachi|saitama|deku|anime)\b/i;
const hits = [];
const walk = (d, depth = 0) => {
  if (depth > 6) return;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.git', '.expo'].includes(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, depth + 1);
    else if (/motion[\\/]chars\.(ts|js)$/.test(p)) continue;   // the table that maps OLD saved ids to the new companions (identifier strings only)
    else if (NAMES.test(e.name) || (/\.(json|tsx?|jsx?|md)$/.test(e.name) && !/test|__tests__|docs|\.md$|package-lock/.test(p) && NAMES.test(fs.readFileSync(p, 'utf8').slice(0, 400000)))) hits.push(path.relative(root, p));
  }
};
walk(path.join(root, 'flexfit-mobile/src')); walk(path.join(root, 'flexfit-mobile/assets'));
walk(path.join(root, 'mydailyos-web/client/src')); walk(path.join(root, 'mydailyos-web/client/public'));
if (NAMES.test(JSON.stringify(app))) hits.push('flexfit-mobile/app.json');
if (hits.length) problems.push(`Art: third-party character names or "anime" appear in ${hits.length} shipped file(s), e.g. ${hits.slice(0, 4).join(', ')}.`);

if (problems.length) { console.log('NOT READY for store submission:\n - ' + problems.join('\n - ')); process.exit(1); }
console.log('READY: privacy contact, Android permissions and backup, EAS profiles and art checks all pass.');
