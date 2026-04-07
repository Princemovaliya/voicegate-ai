# VoiceGate AI 🎙️

**Inbound Call Qualifier — Full-Stack MERN Voice Agent**

A production-grade AI voice agent that conducts natural, spoken sales qualification conversations in the browser. Target pipeline latency: **< 1 second**.

---

## Architecture

```
Browser Mic (16kHz PCM)
        │
        ▼ WebSocket (binary audio)
  Express + ws Server
        │
        ├─▶ Deepgram STT (nova-2 streaming) ─▶ ~200ms
        │           │ final transcript
        │           ▼
        ├─▶ Groq LLM (llama3-8b-8192 streaming) ─▶ ~150ms first token
        │           │ text chunks + JSON patch
        │           ▼
        ├─▶ Deepgram TTS (aura-asteria-en) ─▶ ~200ms first chunk
        │           │ WAV audio buffer
        │           ▼
        └─▶ Client (Web Audio API playback)
                    │
                    └─▶ MongoDB (session + leadData + transcript)
```

**Total latency target: < 650ms**

---

## Stack

| Layer       | Technology                          |
|-------------|-------------------------------------|
| Frontend    | React 18, Web Audio API, AudioWorklet |
| Backend     | Node.js, Express, ws (WebSocket)    |
| STT         | Deepgram nova-2 (streaming)         |
| LLM         | Groq llama3-8b-8192 (streaming)     |
| TTS         | Deepgram aura-asteria-en            |
| Database    | MongoDB + Mongoose                  |
| Routing     | React Router v6                     |

---

## Quick Start

### 1. Get API Keys

| Service  | URL                              | Free Tier |
|----------|----------------------------------|-----------|
| Deepgram | https://console.deepgram.com     | ✅ $200 credit |
| Groq     | https://console.groq.com         | ✅ Free       |
| MongoDB  | https://mongodb.com/atlas        | ✅ 512MB free  |

### 2. Install dependencies

```bash
npm run install:all
```

### 3. Configure environment

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
# Edit server/.env with your API keys
```

### 4. Start development

```bash
npm run dev
# Server: http://localhost:5000
# Client: http://localhost:3000
```

---

## Project Structure

```
voicegate-ai/
├── package.json                   # Root — runs both server + client
├── server/
│   ├── index.js                   # Express + WebSocket entry point
│   ├── config/db.js               # MongoDB connection
│   ├── models/Session.js          # Session schema (transcript, leadData, metrics)
│   ├── controllers/
│   │   ├── agentController.js     # STT + LLM + TTS pipeline
│   │   └── wsHandler.js           # WebSocket session lifecycle
│   └── routes/sessions.js         # REST API
└── client/src/
    ├── App.js                     # React Router
    ├── pages/
    │   ├── VoiceAgent.jsx         # Main call UI
    │   └── Dashboard.jsx          # Leads dashboard
    ├── components/
    │   ├── AudioVisualizer        # Canvas frequency bars
    │   ├── PipelineIndicator      # Live stage + latency
    │   ├── LeadCapture            # Live JSON extraction display
    │   └── Transcript             # Conversation feed
    └── hooks/
        ├── useVoiceSocket.js      # WebSocket lifecycle
        ├── useMicrophone.js       # AudioWorklet PCM capture
        └── useAudioPlayer.js      # Queued Web Audio TTS playback
```

---

## API Reference

### WebSocket — `ws://localhost:5000/ws`

**Client → Server:**
```json
{ "type": "start_session", "metadata": { "userAgent": "..." } }
{ "type": "end_session" }
{ "type": "ping" }
// or raw binary PCM audio buffers
```

**Server → Client:**
```json
{ "type": "session_ready", "sessionId": "...", "greeting": "...", "greetingAudio": "<base64>" }
{ "type": "transcript_interim", "text": "..." }
{ "type": "transcript_final", "text": "..." }
{ "type": "agent_text_chunk", "text": "..." }
{ "type": "agent_audio", "audio": "<base64 WAV>", "ttsMs": 180 }
{ "type": "lead_update", "patch": { "name": "Alex" }, "leadData": { ... } }
{ "type": "pipeline_stage", "stage": "stt|llm|tts|output|idle" }
{ "type": "latency", "sttMs": 220, "llmMs": 160, "ttsMs": 190, "totalMs": 570 }
{ "type": "session_ended", "sessionId": "...", "leadData": { ... }, "metrics": { ... } }
```

### REST API — `http://localhost:5000/api`

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET    | `/sessions` | List sessions (paginated) |
| GET    | `/sessions/stats` | Aggregate dashboard stats |
| GET    | `/sessions/:id` | Full session detail |
| PATCH  | `/sessions/:id/lead` | Update lead data |
| DELETE | `/sessions/:id` | Delete session |

---

## Lead Extraction JSON

The LLM is instructed to extract these fields during conversation:

```json
{
  "name": "",
  "company": "",
  "email": "",
  "phone": "",
  "budget": "",
  "timeline": "",
  "useCase": "",
  "teamSize": "",
  "currentSolution": "",
  "decisionMaker": "",
  "qualificationScore": 0,
  "notes": ""
}
```

Fields are populated in real-time as the user reveals them. A session is "qualified" when `name`, `budget`, and `timeline` are all filled.

---

## Latency Optimization Tips

1. **Use Groq's llama3-8b-8192** — fastest model, ~150ms first token
2. **Deepgram nova-2** — best STT accuracy/latency balance
3. **Sentence-boundary TTS** — TTS fires on first complete sentence, not after full LLM response
4. **AudioWorklet** — zero-copy PCM capture, no main-thread blocking
5. **Binary WebSocket** — send raw PCM buffers, not base64-encoded JSON
6. **Co-locate server** — deploy to same region as Deepgram/Groq endpoints

---

## Deployment

### Environment variables for production:
```bash
NODE_ENV=production
MONGO_URI=mongodb+srv://...
ALLOWED_ORIGINS=https://yourdomain.com
REACT_APP_WS_URL=wss://api.yourdomain.com/ws
REACT_APP_API_URL=https://api.yourdomain.com
```

### Build frontend:
```bash
npm run build
# Serve client/build/ as static files from Express
```

---

## License

MIT — InfoTact Solutions
