// The body weight used for calorie numbers. There is NO default: 0 means "not known yet".
const Profile = require('../models/Profile');

const NEEDS_WEIGHT = 'Add your weight first (Weight page) so calories can be worked out.';
const bodyKgOf = (profile) => { const n = Number(profile && profile.currentWeightKg); return n > 0 ? n : 0; };
const bodyKg = async (userId) => bodyKgOf(await Profile.findOne({ userId }).select('currentWeightKg').lean());

module.exports = { NEEDS_WEIGHT, bodyKgOf, bodyKg };
