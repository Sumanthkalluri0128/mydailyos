// A real MongoDB for tests, with nothing to install by hand.
//  - TEST_MONGO_URI set  -> use that server. Each test process gets its OWN database there, named flexfit_test_<pid> (see isolatedUri), because every
//                           test file calls dropDatabase() and `node --test` runs files in parallel. Whatever database name is in your URI is NOT used,
//                           so your real data is never touched; still, point it at a local or throw-away server.
//  - otherwise           -> start `mongodb-memory-server` (a devDependency; downloads mongod once and caches it).
//  - neither available   -> `available()` is false and the test skips with a clear message.
let memory = null;
const hasMemoryServer = () => { try { require.resolve('mongodb-memory-server'); return true; } catch { return false; } };
const available = () => !!process.env.TEST_MONGO_URI || hasMemoryServer();
const skipReason = () => (available() ? false : 'run `npm install` in mydailyos-web/server (mongodb-memory-server) or set TEST_MONGO_URI to run the database tests');

/** The URI with the database replaced by flexfit_test_<pid>. Credentials keep working: authSource is pinned to the database the URI named (or admin). */
function isolatedUri(uri, pid = process.pid) {
  const m = /^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/([^?]*))?(?:\?(.*))?$/.exec(String(uri || '').trim());
  if (!m) throw new Error('TEST_MONGO_URI must look like mongodb://host:27017/flexfit_test');
  const [, head, db, query] = m;
  const params = new URLSearchParams(query || '');
  if (head.includes('@') && !params.has('authSource')) params.set('authSource', db || 'admin');
  const q = params.toString();
  return `${head}/flexfit_test_${pid}${q ? `?${q}` : ''}`;
}

async function start() {
  if (process.env.TEST_MONGO_URI) return isolatedUri(process.env.TEST_MONGO_URI);
  const { MongoMemoryServer } = require('mongodb-memory-server');
  memory = await MongoMemoryServer.create();
  return memory.getUri('flexfit_test');
}
async function stop() { if (memory) { await memory.stop(); memory = null; } }

module.exports = { available, skipReason, start, stop, isolatedUri };
