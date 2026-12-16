// test/helpers/mongo.js: TEST_MONGO_URI gives every test process its own throw-away database (no Mongo needed to run this file).
const test = require('node:test');
const assert = require('node:assert/strict');
const { isolatedUri } = require('./helpers/mongo');

test('the database in the URI is replaced by flexfit_test_<pid>, so parallel files never drop each other\'s data', () => {
  assert.equal(isolatedUri('mongodb://127.0.0.1:27017/flexfit_test', 11), 'mongodb://127.0.0.1:27017/flexfit_test_11');
  assert.equal(isolatedUri('mongodb://127.0.0.1:27017', 12), 'mongodb://127.0.0.1:27017/flexfit_test_12');
  assert.notEqual(isolatedUri('mongodb://h/x', 1), isolatedUri('mongodb://h/x', 2));
});
test('a real database name in the URI is never used (the tests call dropDatabase)', () => {
  assert.equal(isolatedUri('mongodb://h:27017/mydailyos', 5), 'mongodb://h:27017/flexfit_test_5');
});
test('credentials keep working: authSource is pinned to the original database (or admin); options are kept', () => {
  assert.equal(isolatedUri('mongodb://u:p@h:27017/appdb?retryWrites=true', 7), 'mongodb://u:p@h:27017/flexfit_test_7?retryWrites=true&authSource=appdb');
  assert.equal(isolatedUri('mongodb://u:p@h:27017', 8), 'mongodb://u:p@h:27017/flexfit_test_8?authSource=admin');
  assert.equal(isolatedUri('mongodb://u:p@h/db?authSource=admin', 9), 'mongodb://u:p@h/flexfit_test_9?authSource=admin');
  assert.equal(isolatedUri('mongodb+srv://u:p@c.example.net/db', 3), 'mongodb+srv://u:p@c.example.net/flexfit_test_3?authSource=db');
});
test('replica-set host lists work; junk is refused', () => {
  assert.equal(isolatedUri('mongodb://a:1,b:2/x?replicaSet=rs0', 4), 'mongodb://a:1,b:2/flexfit_test_4?replicaSet=rs0');
  assert.throws(() => isolatedUri('http://nope'), /TEST_MONGO_URI/);
  assert.throws(() => isolatedUri(''), /TEST_MONGO_URI/);
});
