const mongoose = require('mongoose');

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    passwordHash: { type: String, required: true },
    passwordChangedAt: { type: Date, default: null },
    // True while passwordHash is a random value nobody knows (an account made with Google, or taken over from an unverified sign-up).
    // The person can choose a real password in the app ("Set a password", confirmed by an emailed code). Older Google accounts made
    // before this flag existed cannot be told apart from password accounts that linked Google, so the app offers the same path to them.
    passwordIsPlaceholder: { type: Boolean, default: false },
    resetCodeHash: { type: String, default: null, select: false },
    resetExpires: { type: Date, default: null, select: false },
    resetAttempts: { type: Number, default: 0, select: false },
    // Set when the person signs in with Google (their stable Google account id). Nothing else from Google is stored.
    googleId: { type: String },
    // Proof the person controls this mailbox: set by a typed emailed code, by a completed password reset (the code went to that mailbox),
    // or by Google sign-in (Google verified it). Weekly and backup emails go only to verified addresses, Google never links to an
    // unverified account, and admin rights need it. Accounts made before this field existed count as NOT verified until proven.
    emailVerified: { type: Boolean, default: false },
    verifyCodeHash: { type: String, default: null, select: false },
    verifyExpires: { type: Date, default: null, select: false },
    verifyAttempts: { type: Number, default: 0, select: false },
    // The sign-up age gate: when the person confirmed they are 18 or older (the app is for adults; see the privacy policy).
    adultConfirmedAt: { type: Date, default: null },
    // Tokens signed out on purpose (one sign-out kills exactly that token, not the person's other devices). Pruned as they expire.
    revokedTokens: { type: [{ _id: false, jti: String, exp: Date }], default: [], select: false },
  },
  { timestamps: true }
);

schema.index({ googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $type: 'string' } } });

module.exports = mongoose.model('User', schema);
