/**
 * VoiceGate AI — WebSocket Handler
 *
 * Message protocol (client → server):
 *   { type: 'start_session', metadata: { userAgent, ipAddress } }
 *   { type: 'audio_chunk', data: <ArrayBuffer> }       — raw PCM audio
 *   { type: 'end_session' }
 *   { type: 'ping' }
 *
 * Message protocol (server → client):
 *   { type: 'session_ready', sessionId, greeting, greetingAudio }
 *   { type: 'transcript_interim', text }               — live STT partial
 *   { type: 'transcript_final', text }                 — finalized user speech
 *   { type: 'agent_text_chunk', text }                 — streaming LLM token
 *   { type: 'agent_audio', audio: <base64 wav> }       — TTS audio chunk
 *   { type: 'lead_update', patch }                     — JSON field update
 *   { type: 'pipeline_stage', stage }                  — stt|llm|tts|idle
 *   { type: 'latency', sttMs, llmMs, ttsMs, totalMs }
 *   { type: 'session_ended', sessionId, leadData, metrics }
 *   { type: 'error', message }
 *   { type: 'pong' }
 */

const { v4: uuidv4 } = require('uuid');
const Session = require('../models/Session');
const {
  createSTTConnection,
  streamLLMResponse,
  synthesizeSpeech,
  generateGreeting,
} = require('../controllers/agentController');

// Active sessions map: sessionId → { ws, sttConnection, conversationHistory, leadData, sessionDoc, timing }
const activeSessions = new Map();

function send(ws, payload) {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function setPipelineStage(ws, stage) {
  send(ws, { type: 'pipeline_stage', stage });
}

// ─── Handle a finalized user utterance through LLM → TTS ─────────────────────
async function processUtterance(sessionId, userText) {
  const session = activeSessions.get(sessionId);
  if (!session) return;

  const { ws, conversationHistory, leadData, sessionDoc } = session;

  // Record user turn
  conversationHistory.push({ role: 'user', content: userText });
  sessionDoc.transcript.push({ role: 'user', text: userText });

  const t0 = Date.now();

  try {
    // ── LLM streaming ──────────────────────────────────────────────────────
    setPipelineStage(ws, 'llm');
    const t1 = Date.now();

    let agentText = '';
    let llmDone = false;
    let llmMs = 0;
    let pendingTTSText = '';   // buffer sentences for TTS

    for await (const chunk of streamLLMResponse(conversationHistory)) {
      if (chunk.type === 'text') {
        agentText += chunk.content;
        send(ws, { type: 'agent_text_chunk', text: chunk.content });

        // Sentence-boundary streaming to TTS — send complete sentences early
        pendingTTSText += chunk.content;
        const sentenceMatch = pendingTTSText.match(/^(.*[.!?])\s+(.*)$/s);
        if (sentenceMatch) {
          const sentence = sentenceMatch[1].trim();
          pendingTTSText = sentenceMatch[2];

          if (sentence && !llmDone) {
            llmMs = llmMs || Date.now() - t1;
            setPipelineStage(ws, 'tts');
            const ttsStart = Date.now();
            const audioBuffer = await synthesizeSpeech(sentence);
            const ttsMs = Date.now() - ttsStart;

            if (audioBuffer) {
              send(ws, {
                type: 'agent_audio',
                audio: audioBuffer.toString('base64'),
                text: sentence,
                ttsMs,
              });
            }
            setPipelineStage(ws, 'llm');
          }
        }
      } else if (chunk.type === 'done') {
        llmDone = true;
        llmMs = llmMs || Date.now() - t1;

        // Update lead data with extracted patch
        if (chunk.patch && Object.keys(chunk.patch).length > 0) {
          Object.assign(leadData, chunk.patch);
          Object.assign(sessionDoc.leadData, chunk.patch);
          send(ws, { type: 'lead_update', patch: chunk.patch, leadData });
        }

        // Send any remaining text to TTS
        const remaining = (agentText || pendingTTSText).trim();
        if (remaining) {
          setPipelineStage(ws, 'tts');
          const ttsStart = Date.now();
          const audioBuffer = await synthesizeSpeech(remaining);
          const ttsMs = Date.now() - ttsStart;

          if (audioBuffer) {
            send(ws, {
              type: 'agent_audio',
              audio: audioBuffer.toString('base64'),
              text: remaining,
              ttsMs,
            });
          }
        }
      }
    }

    const totalMs = Date.now() - t0;

    // Record assistant turn
    conversationHistory.push({ role: 'assistant', content: agentText });
    sessionDoc.transcript.push({ role: 'assistant', text: agentText, latencyMs: totalMs });

    send(ws, {
      type: 'latency',
      llmMs,
      ttsMs: totalMs - llmMs,
      totalMs,
    });

    // Save session incrementally (non-blocking)
    sessionDoc.save().catch(err => console.error('Session save error:', err));

    setPipelineStage(ws, 'idle');
  } catch (err) {
    console.error(`❌ Pipeline error for session ${sessionId}:`, err.message);
    send(ws, { type: 'error', message: 'Pipeline error: ' + err.message });
    setPipelineStage(ws, 'idle');
  }
}

// ─── Main WebSocket connection handler ───────────────────────────────────────
function handleWebSocketConnection(ws, req) {
  let sessionId = null;
  let sttConnection = null;
  let utteranceBuffer = '';   // accumulate interim transcripts
  let processingLock = false; // prevent overlapping LLM calls

  console.log('🔌 New WebSocket connection');

  ws.on('message', async (rawMsg) => {
    let msg;
    try {
      // Check if it's binary audio data (ArrayBuffer) or JSON
      if (rawMsg instanceof Buffer && rawMsg.length > 0) {
        // Raw audio chunk — forward to Deepgram
        if (sttConnection && activeSessions.has(sessionId)) {
          sttConnection.send(rawMsg);
        }
        return;
      }

      msg = JSON.parse(rawMsg.toString());
    } catch {
      // Pure binary — treat as audio
      if (sttConnection && activeSessions.has(sessionId)) {
        sttConnection.send(rawMsg);
      }
      return;
    }

    switch (msg.type) {
      // ── Start a new session ────────────────────────────────────────────────
      case 'start_session': {
        sessionId = uuidv4();
        console.log(`🚀 Starting session: ${sessionId}`);

        // Create MongoDB session document
        const sessionDoc = await Session.create({
          sessionId,
          ipAddress: req.socket?.remoteAddress || '',
          userAgent: msg.metadata?.userAgent || '',
          leadData: {},
          transcript: [],
        });

        // Set up Deepgram STT streaming
        sttConnection = createSTTConnection(
          // onTranscript
          async ({ transcript, isFinal, speechFinal, utteranceEnd }) => {
            if (utteranceEnd || speechFinal) {
              // Fire LLM on final speech
              const finalText = utteranceBuffer.trim() || transcript?.trim();
              utteranceBuffer = '';

              if (finalText && !processingLock) {
                processingLock = true;
                setPipelineStage(ws, 'stt');
                send(ws, { type: 'transcript_final', text: finalText });
                await processUtterance(sessionId, finalText);
                processingLock = false;
              }
            } else if (transcript) {
              utteranceBuffer = transcript;
              send(ws, { type: 'transcript_interim', text: transcript });
            }
          },
          // onError
          (err) => {
            send(ws, { type: 'error', message: 'STT error: ' + err.message });
          }
        );

        // Store session state
        activeSessions.set(sessionId, {
          ws,
          sttConnection,
          conversationHistory: [],
          leadData: {},
          sessionDoc,
        });

        // Generate and send greeting
        try {
          const greetingText = await generateGreeting();
          const greetingAudio = await synthesizeSpeech(greetingText);

          // Add greeting to transcript
          sessionDoc.transcript.push({ role: 'assistant', text: greetingText });
          activeSessions.get(sessionId).conversationHistory.push({
            role: 'assistant',
            content: greetingText,
          });

          send(ws, {
            type: 'session_ready',
            sessionId,
            greeting: greetingText,
            greetingAudio: greetingAudio?.toString('base64') || null,
          });

          await sessionDoc.save();
        } catch (err) {
          console.error('Greeting error:', err.message);
          send(ws, {
            type: 'session_ready',
            sessionId,
            greeting: "Hi! I'm VoiceGate, your AI sales assistant. How can I help you today?",
            greetingAudio: null,
          });
        }

        break;
      }

      // ── Audio chunk (JSON-wrapped base64 fallback) ────────────────────────
      case 'audio_chunk': {
        if (!sessionId || !sttConnection) break;
        try {
          const buf = Buffer.from(msg.data, 'base64');
          sttConnection.send(buf);
        } catch (e) {
          console.error('Audio chunk error:', e.message);
        }
        break;
      }

      // ── End session ────────────────────────────────────────────────────────
      case 'end_session': {
        if (!sessionId) break;
        const session = activeSessions.get(sessionId);
        if (session) {
          // Close STT
          try {
            session.sttConnection?.finish();
          } catch {}

          // Finalize and save
          session.sessionDoc.finalizeMetrics();
          await session.sessionDoc.save();

          send(ws, {
            type: 'session_ended',
            sessionId,
            leadData: session.leadData,
            metrics: session.sessionDoc.metrics,
          });

          activeSessions.delete(sessionId);
          console.log(`✅ Session ${sessionId} ended`);
        }
        break;
      }

      case 'ping':
        send(ws, { type: 'pong' });
        break;
    }
  });

  ws.on('close', async () => {
    console.log(`🔌 WebSocket closed${sessionId ? ' — session: ' + sessionId : ''}`);
    if (sessionId && activeSessions.has(sessionId)) {
      const session = activeSessions.get(sessionId);
      try { session.sttConnection?.finish(); } catch {}
      session.sessionDoc.status = 'abandoned';
      session.sessionDoc.finalizeMetrics();
      await session.sessionDoc.save();
      activeSessions.delete(sessionId);
    }
  });

  ws.on('error', (err) => {
    console.error('WebSocket error:', err.message);
  });
}

module.exports = { handleWebSocketConnection, activeSessions };
