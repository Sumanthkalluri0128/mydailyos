const mongoose = require('mongoose');

// The "Day complete" tick of the food log: one row per person and day. complete:false = ticked and then un-ticked.
const schema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: String, required: true },
    complete: { type: Boolean, required: true },
  },
  { timestamps: true }
);
schema.index({ userId: 1, date: 1 }, { unique: true });

module.exports = mongoose.model('DayMark', schema);
