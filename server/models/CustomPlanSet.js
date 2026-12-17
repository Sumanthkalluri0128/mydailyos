// The workout plans a person built themselves (web: "My plans") and which plan is in use, kept on the server so the web and the phone run the SAME plan.
// One row per person. `plans` is cleaned by lib/customPlans.js before it is saved, so what is stored always has the shape both apps expect.
//   source: 'auto' (the Smart program, or Classic when Smart is not ready) | 'classic' | 'custom:<plan id>'. sourceAt/plansAt: when each last changed (server clock),
//   so a device can tell "somebody else changed this" from "I changed this". removed: ids of plans deleted here, so a device that still has one does not bring it back.
// Private to the person: part of the export, restore and account deletion.
const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  plans: { type: [mongoose.Schema.Types.Mixed], default: [] },
  removed: { type: [String], default: [] },
  source: { type: String, default: 'auto', maxlength: 60 },
  plansAt: { type: Number, default: 0 },
  sourceAt: { type: Number, default: 0 },
  dismissed: { type: [String], default: [] },   // "<planSource>|<date>" of generated planner items the person deleted or changed: not made again
}, { timestamps: true });

module.exports = mongoose.model('CustomPlanSet', schema);
