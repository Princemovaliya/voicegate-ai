const express = require('express');
const router = express.Router();
const Session = require('../models/Session');

// GET /api/sessions — list all sessions (paginated)
router.get('/', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const status = req.query.status;

    const query = status ? { status } : {};
    const total = await Session.countDocuments(query);
    const sessions = await Session.find(query)
      .select('-transcript')  // exclude full transcript from list
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    res.json({
      success: true,
      data: sessions,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/sessions/stats — aggregate dashboard stats
router.get('/stats', async (req, res) => {
  try {
    const [totals, qualified, avgLatency, recentLeads] = await Promise.all([
      Session.countDocuments(),
      Session.countDocuments({ 'leadData.budget': { $ne: '' } }),
      Session.aggregate([
        { $match: { 'metrics.avgLatencyMs': { $gt: 0 } } },
        { $group: { _id: null, avg: { $avg: '$metrics.avgLatencyMs' } } },
      ]),
      Session.find({ status: 'completed' })
        .select('leadData createdAt durationMs metrics.avgLatencyMs')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
    ]);

    res.json({
      success: true,
      stats: {
        totalSessions: totals,
        qualifiedLeads: qualified,
        conversionRate: totals > 0 ? ((qualified / totals) * 100).toFixed(1) : 0,
        avgLatencyMs: Math.round(avgLatency[0]?.avg || 0),
        recentLeads,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/sessions/:sessionId — full session detail
router.get('/:sessionId', async (req, res) => {
  try {
    const session = await Session.findOne({ sessionId: req.params.sessionId }).lean();
    if (!session) {
      return res.status(404).json({ success: false, error: 'Session not found' });
    }
    res.json({ success: true, data: session });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PATCH /api/sessions/:sessionId/lead — manually update lead data
router.patch('/:sessionId/lead', async (req, res) => {
  try {
    const updates = {};
    const allowed = ['name', 'company', 'email', 'phone', 'budget', 'timeline', 'useCase', 'teamSize', 'notes', 'qualificationScore'];
    allowed.forEach(field => {
      if (req.body[field] !== undefined) {
        updates[`leadData.${field}`] = req.body[field];
      }
    });

    const session = await Session.findOneAndUpdate(
      { sessionId: req.params.sessionId },
      { $set: updates },
      { new: true }
    );

    if (!session) return res.status(404).json({ success: false, error: 'Session not found' });
    res.json({ success: true, data: session.leadData });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/sessions/:sessionId
router.delete('/:sessionId', async (req, res) => {
  try {
    await Session.findOneAndDelete({ sessionId: req.params.sessionId });
    res.json({ success: true, message: 'Session deleted' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
