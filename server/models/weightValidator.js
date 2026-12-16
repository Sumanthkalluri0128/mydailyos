// Body weights are checked against the shared range WHEN THEY ARE WRITTEN. A value stored before the range existed is left alone,
// so it never blocks saving something else on the same record.
const { isValidWeightKg, WEIGHT_RANGE_TEXT } = require('../lib/weightRange');

const weightInRange = (path) => ({
  validator(value) {
    if (value === null || value === undefined) return true;
    if (this && typeof this.isModified === 'function' && !this.isModified(path)) return true;
    return isValidWeightKg(value);
  },
  message: WEIGHT_RANGE_TEXT,
});

module.exports = { weightInRange };
