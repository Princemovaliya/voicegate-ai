const mongoose = require('mongoose');

// ─── Individual turn in the conversation ───────────────────────────────────
const TurnSchema = new mongoose.Schema({
  role: {
    type: String,
    enum: ['user', 'assistant'],
    required: true,
  },
  text: {
    type: String,
    required: true,
  },
  timestamp: {
    type: Date,
    default: Date.now,
  },
  latencyMs: {
    type: Number, // pipeline latency for this turn (user → AI response)
    default: null,
  },
});

// ─── Extracted lead data — filled dynamically by LLM during conversation ───
const LeadDataSchema = new mongoose.Schema({
  name: { type: String, default: '' },
  company: { type: String, default: '' },
  email: { type: String, default: '' },
  phone: { type: String, default: '' },
  budget: { type: String, default: '' },
  timeline: { type: String, default: '' },
  useCase: { type: String, default: '' },
  teamSize: { type: String, default: '' },
  currentSolution: { type: String, default: '' },
  decisionMaker: { type: String, default: '' },
  qualificationScore: { type: Number, default: 0, min: 0, max: 10 },
  notes: { type: String, default: '' },
}, { _id: false });

// ─── Pipeline latency metrics ───────────────────────────────────────────────
const MetricsSchema = new mongoose.Schema({
  avgLatencyMs: { type: Number, default: 0 },
  minLatencyMs: { type: Number, default: 0 },
  maxLatencyMs: { type: Number, default: 0 },
  totalTurns: { type: Number, default: 0 },
  sttAvgMs: { type: Number, default: 0 },
  llmAvgMs: { type: Number, default: 0 },
  ttsAvgMs: { type: Number, default: 0 },
}, { _id: false });

// ─── Main session document ──────────────────────────────────────────────────
const SessionSchema = new mongoose.Schema({
  sessionId: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  status: {
    type: String,
    enum: ['active', 'completed', 'abandoned', 'error'],
    default: 'active',
  },
  transcript: [TurnSchema],
  leadData: {
    type: LeadDataSchema,
    default: () => ({}),
  },
  metrics: {
    type: MetricsSchema,
    default: () => ({}),
  },
  durationMs: {
    type: Number,
    default: 0,
  },
  startedAt: {
    type: Date,
    default: Date.now,
  },
  completedAt: {
    type: Date,
    default: null,
  },
  ipAddress: {
    type: String,
    default: '',
  },
  userAgent: {
    type: String,
    default: '',
  },
}, {
  timestamps: true,
});

// ─── Virtuals ───────────────────────────────────────────────────────────────
SessionSchema.virtual('isQualified').get(function () {
  const d = this.leadData;
  return !!(d.name && d.budget && d.timeline);
});

// ─── Instance method to compute & save final metrics ───────────────────────
SessionSchema.methods.finalizeMetrics = function () {
  const latencies = this.transcript
    .filter(t => t.latencyMs)
    .map(t => t.latencyMs);

  if (latencies.length) {
    this.metrics.totalTurns = latencies.length;
    this.metrics.avgLatencyMs = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length);
    this.metrics.minLatencyMs = Math.min(...latencies);
    this.metrics.maxLatencyMs = Math.max(...latencies);
  }

  if (this.startedAt) {
    this.durationMs = Date.now() - this.startedAt.getTime();
  }

  this.completedAt = new Date();
  this.status = 'completed';
};

module.exports = mongoose.model('Session', SessionSchema);
