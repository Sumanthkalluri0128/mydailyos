// Estimated body-fat % from tape measurements (US Navy method). The ONE copy lives in lib/bodyTape.js (generated from packages/shared/src/bodyTape.js),
// which the website and the phone use too, so the same input gives the same number everywhere.
const { navyBodyFat } = require('./bodyTape');
module.exports = { navyBodyFat };
