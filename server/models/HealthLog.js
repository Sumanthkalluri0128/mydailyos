const mongoose = require('mongoose');

// One collection for every simple measurement: steps, sleep, heart rate, blood pressure, glucose, body measurements (cm) and body fat (%).
// `value` is the main number (steps, hours, 1 to 5 energy score, bpm, systolic, mg/dL, cm; 'oil' = teaspoons of added oil/ghee that day); `value2` is the second number (diastolic).
const TYPES = ['steps', 'sleep', 'heartRate', 'bloodPressure', 'glucose', 'waist', 'chest', 'hips', 'arm', 'thigh', 'neck', 'shoulders', 'forearm', 'armL', 'armR', 'thighL', 'thighR', 'calf', 'bodyFat', 'oil', 'energy'];   // the tape types + bodyFat are defined once in lib/bodyTape.js

const schema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    clientId: { type: String },
    type: { type: String, enum: TYPES, required: true },
    date: { type: String, required: true },
    time: { type: String, default: '' },
    value: { type: Number, required: true },
    value2: { type: Number, default: null },
    source: { type: String, enum: ['manual', 'device'], default: 'manual' },
    notes: { type: String, default: '', maxlength: 300 },
    measuredAt: { type: Date, default: null },   // when the reading was taken on the client (steps): an older reading never overwrites a newer one
  },
  { timestamps: true }
);
schema.index({ userId: 1, type: 1, date: -1 });
schema.index({ userId: 1, clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } });

module.exports = mongoose.model('HealthLog', schema);
module.exports.TYPES = TYPES;
