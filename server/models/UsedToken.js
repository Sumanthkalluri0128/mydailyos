const mongoose = require('mongoose');

// A one-time token's id, kept until the token itself would have expired. The unique index makes "first use wins" atomic,
// even with several server instances; the TTL index removes the row on its own.
const schema = new mongoose.Schema({
  jti: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
});

module.exports = mongoose.model('UsedToken', schema);
