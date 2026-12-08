// Emailed one-time codes (password reset, setting a first password). 8 characters, no 0/O/1/I so they are hard to mistype.
const crypto = require('crypto');
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode = () => Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
const hashCode = (code) => crypto.createHash('sha256').update(`${code}|${process.env.JWT_SECRET}`).digest('hex');
module.exports = { ALPHABET, makeCode, hashCode };
