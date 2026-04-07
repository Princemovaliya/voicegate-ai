require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const { WebSocketServer } = require('ws');
const connectDB = require('./config/db');
const sessionRoutes = require('./routes/sessions');
const { handleWebSocketConnection } = require('./controllers/wsHandler');

const app = express();
const server = http.createServer(app);

// ─── WebSocket Server (attached to same HTTP server) ─────────────────────────
const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 1024 * 1024, // 1MB max message
});

wss.on('connection', handleWebSocketConnection);

// ─── Middleware ───────────────────────────────────────────────────────────────
const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000').split(',');

app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ─── Request logger (dev only) ────────────────────────────────────────────────
if (process.env.NODE_ENV === 'development') {
  app.use((req, _res, next) => {
    console.log(`${req.method} ${req.path}`);
    next();
  });
}

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api/sessions', sessionRoutes);

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'VoiceGate AI',
    version: '1.0.0',
    uptime: process.uptime(),
    activeConnections: require('./controllers/wsHandler').activeSessions.size,
  });
});

// 404 handler
app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

// Error handler
app.use((err, _req, res, _next) => {
  console.error(err.stack);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

// ─── Start ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;

connectDB().then(() => {
  server.listen(PORT, () => {
    console.log(`
╔══════════════════════════════════════════╗
║       VoiceGate AI — Server Ready        ║
╠══════════════════════════════════════════╣
║  HTTP  →  http://localhost:${PORT}           ║
║  WS    →  ws://localhost:${PORT}/ws          ║
║  Mode  →  ${process.env.NODE_ENV || 'development'}                  ║
╚══════════════════════════════════════════╝
    `);
  });
});
