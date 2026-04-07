/**
 * VoiceGate AI — Core Pipeline Service
 *
 * Pipeline: Browser Mic → WebSocket → Deepgram STT → Groq LLM → Deepgram TTS → Browser Speaker
 *
 * Latency budget:
 *   STT (Deepgram nova-2 streaming):  ~200ms
 *   LLM first token (Groq llama3-8b): ~150ms
 *   TTS first chunk (Deepgram aura):  ~200ms
 *   Network overhead:                 ~100ms
 *   ─────────────────────────────────────────
 *   TOTAL TARGET:                    <650ms
 */

const { createClient, LiveTranscriptionEvents } = require('@deepgram/sdk');
const Groq = require('groq-sdk');

const deepgram = createClient(process.env.DEEPGRAM_API_KEY);
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// ─── System prompt — instructs the LLM to qualify leads AND extract JSON ────
const SYSTEM_PROMPT = `You are VoiceGate, a friendly and professional AI sales assistant for InfoTact Solutions, a software development company.

Your PRIMARY GOAL is to qualify inbound sales leads through a natural, conversational spoken interaction.

QUALIFICATION QUESTIONS (ask naturally, one at a time):
1. Their name and company
2. What they're trying to build / their use case
3. Their budget range
4. Their timeline / go-live date
5. Team size (if relevant)
6. Whether they are the decision maker

CONVERSATION RULES:
- Keep responses SHORT (1-2 sentences max). This is a voice conversation — no long paragraphs.
- Be warm, professional, and concise. Never robotic.
- Ask only ONE question at a time.
- When you have all key info (name, budget, timeline), wrap up politely.
- Never mention you are extracting data.

CRITICAL — JSON EXTRACTION:
After every single response, on a new line append a JSON patch with ONLY the fields you just learned.
Format EXACTLY like this (include the delimiters):
<<LEAD_JSON>>{"field": "value"}<<END_JSON>>

Available fields: name, company, email, phone, budget, timeline, useCase, teamSize, currentSolution, decisionMaker, qualificationScore (0-10), notes

Examples:
- User says "I'm Sarah from Acme" → <<LEAD_JSON>>{"name": "Sarah", "company": "Acme"}<<END_JSON>>
- User says "budget is about $10k/month" → <<LEAD_JSON>>{"budget": "$10,000/month"}<<END_JSON>>
- If nothing new was learned → <<LEAD_JSON>>{}<<END_JSON>>

Always include the <<LEAD_JSON>>...<<END_JSON>> block. Never skip it.`;

// ─── Extract and strip JSON patch from LLM response ─────────────────────────
function extractLeadPatch(rawText) {
  const match = rawText.match(/<<LEAD_JSON>>([\s\S]*?)<<END_JSON>>/);
  let patch = {};
  let cleanText = rawText.replace(/<<LEAD_JSON>>[\s\S]*?<<END_JSON>>/g, '').trim();

  if (match) {
    try {
      patch = JSON.parse(match[1].trim());
    } catch (e) {
      console.warn('⚠️  Failed to parse lead patch JSON:', match[1]);
    }
  }

  return { cleanText, patch };
}

// ─── Deepgram streaming STT ───────────────────────────────────────────────────
function createSTTConnection(onTranscript, onError) {
  const connection = deepgram.listen.live({
    model: process.env.DEEPGRAM_STT_MODEL || 'nova-2',
    language: 'en-US',
    smart_format: true,
    interim_results: true,
    utterance_end_ms: 1000,   // fire utterance end after 1s silence
    vad_events: true,
    endpointing: 300,         // ms of silence to consider end of speech
    encoding: 'linear16',
    sample_rate: 16000,
    channels: 1,
  });

  connection.on(LiveTranscriptionEvents.Open, () => {
    console.log('🎙️  Deepgram STT connection opened');
  });

  connection.on(LiveTranscriptionEvents.Transcript, (data) => {
    const transcript = data.channel?.alternatives?.[0]?.transcript;
    const isFinal = data.is_final;
    const speechFinal = data.speech_final;

    if (transcript && transcript.trim()) {
      onTranscript({ transcript, isFinal, speechFinal });
    }
  });

  connection.on(LiveTranscriptionEvents.UtteranceEnd, () => {
    onTranscript({ utteranceEnd: true });
  });

  connection.on(LiveTranscriptionEvents.Error, (err) => {
    console.error('❌ Deepgram STT error:', err);
    onError(err);
  });

  connection.on(LiveTranscriptionEvents.Close, () => {
    console.log('🎙️  Deepgram STT connection closed');
  });

  return connection;
}

// ─── Groq LLM — streaming chat completion ────────────────────────────────────
async function* streamLLMResponse(conversationHistory) {
  const stream = await groq.chat.completions.create({
    model: process.env.LLM_MODEL || 'llama3-8b-8192',
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      ...conversationHistory,
    ],
    stream: true,
    max_tokens: 200,      // keep responses short for voice
    temperature: 0.7,
    stop: ['<<END_JSON>>'],  // stop after JSON block
  });

  // We need to collect the full text to extract the JSON, but stream text chunks
  let fullText = '';
  let jsonStarted = false;

  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta?.content || '';
    fullText += delta;

    // Don't stream the JSON extraction part to TTS
    if (!jsonStarted && !delta.includes('<<LEAD_JSON>>')) {
      yield { type: 'text', content: delta };
    } else {
      jsonStarted = true;
    }
  }

  // Append the stop sequence back since Groq strips it
  if (fullText.includes('<<LEAD_JSON>>') && !fullText.includes('<<END_JSON>>')) {
    fullText += '<<END_JSON>>';
  }

  const { cleanText, patch } = extractLeadPatch(fullText);
  yield { type: 'done', fullText: cleanText, patch };
}

// ─── Deepgram TTS — streaming audio synthesis ────────────────────────────────
async function synthesizeSpeech(text) {
  if (!text || text.trim().length === 0) return null;

  try {
    const response = await deepgram.speak.request(
      { text },
      {
        model: process.env.DEEPGRAM_TTS_MODEL || 'aura-asteria-en',
        encoding: 'linear16',
        sample_rate: 24000,
        container: 'wav',
      }
    );

    const stream = await response.getStream();
    if (!stream) return null;

    // Collect all chunks into a single buffer
    const chunks = [];
    const reader = stream.getReader();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }

    return Buffer.concat(chunks.map(c => Buffer.from(c)));
  } catch (err) {
    console.error('❌ Deepgram TTS error:', err.message);
    return null;
  }
}

// ─── Opening greeting ─────────────────────────────────────────────────────────
async function generateGreeting() {
  const completion = await groq.chat.completions.create({
    model: process.env.LLM_MODEL || 'llama3-8b-8192',
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: '[SESSION_START] Generate a brief, warm opening greeting. Introduce yourself as VoiceGate and ask how you can help. Max 2 sentences.' },
    ],
    max_tokens: 80,
    temperature: 0.8,
  });

  const raw = completion.choices[0]?.message?.content || "Hi! I'm VoiceGate, InfoTact's AI sales assistant. What brings you here today?";
  const { cleanText } = extractLeadPatch(raw);
  return cleanText || raw;
}

module.exports = {
  createSTTConnection,
  streamLLMResponse,
  synthesizeSpeech,
  generateGreeting,
  extractLeadPatch,
};
