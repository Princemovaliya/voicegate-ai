import React, { useState, useCallback, useRef } from 'react';
import AudioVisualizer from '../components/AudioVisualizer';
import PipelineIndicator from '../components/PipelineIndicator';
import LeadCapture from '../components/LeadCapture';
import Transcript from '../components/Transcript';
import { useVoiceSocket } from '../hooks/useVoiceSocket';
import { useMicrophone } from '../hooks/useMicrophone';
import { useAudioPlayer } from '../hooks/useAudioPlayer';
import './VoiceAgent.css';

const CALL_STATE = {
  IDLE: 'idle',
  CONNECTING: 'connecting',
  ACTIVE: 'active',
  ENDED: 'ended',
};

export default function VoiceAgent() {
  const [callState, setCallState] = useState(CALL_STATE.IDLE);
  const [sessionId, setSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [interimText, setInterimText] = useState('');
  const [agentTyping, setAgentTyping] = useState('');
  const [leadData, setLeadData] = useState({});
  const [pipelineStage, setPipelineStage] = useState('idle');
  const [latency, setLatency] = useState(null);
  const [error, setError] = useState(null);
  const [frequencyData, setFrequencyData] = useState(null);
  const [isMuted, setIsMuted] = useState(false);
  const isMutedRef = useRef(false);

  const { enqueueAudio, stopAudio } = useAudioPlayer();

  // ── WebSocket handlers ──────────────────────────────────────────────────────
  const wsHandlers = {
    onOpen: () => {
      console.log('WS open — starting session');
      sendJSON({
        type: 'start_session',
        metadata: { userAgent: navigator.userAgent },
      });
    },

    onSessionReady: ({ sessionId: sid, greeting, greetingAudio }) => {
      setSessionId(sid);
      setCallState(CALL_STATE.ACTIVE);
      setMessages([{ role: 'assistant', text: greeting }]);
      if (greetingAudio) enqueueAudio(greetingAudio);
    },

    onTranscriptInterim: (text) => {
      if (!isMutedRef.current) setInterimText(text);
    },

    onTranscriptFinal: (text) => {
      setInterimText('');
      setMessages(prev => [...prev, { role: 'user', text }]);
    },

    onAgentTextChunk: (text) => {
      setAgentTyping(prev => prev + text);
    },

    onAgentAudio: ({ audio, text, ttsMs }) => {
      enqueueAudio(audio);
    },

    onLeadUpdate: (patch, fullLeadData) => {
      setLeadData(fullLeadData || (prev => ({ ...prev, ...patch })));
    },

    onPipelineStage: (stage) => {
      setPipelineStage(stage);
      if (stage === 'idle') {
        // Finalize agent message
        setAgentTyping(prev => {
          if (prev) {
            setMessages(msgs => [...msgs, { role: 'assistant', text: prev }]);
          }
          return '';
        });
      }
    },

    onLatency: (data) => {
      setLatency(data);
    },

    onSessionEnded: ({ leadData: ld, metrics }) => {
      setLeadData(ld || {});
      setCallState(CALL_STATE.ENDED);
      setPipelineStage('idle');
      stopAudio();
    },

    onError: (msg) => {
      setError(msg);
      console.error('VoiceGate error:', msg);
    },

    onClose: () => {
      if (callState === CALL_STATE.ACTIVE) {
        setCallState(CALL_STATE.ENDED);
      }
    },
  };

  const { connect, disconnect, sendJSON, sendAudio } = useVoiceSocket(wsHandlers);

  // ── Microphone ──────────────────────────────────────────────────────────────
  const handleAudioChunk = useCallback((buffer) => {
    if (!isMutedRef.current) sendAudio(buffer);
  }, [sendAudio]);

  const handleLevelUpdate = useCallback((data) => {
    setFrequencyData(new Uint8Array(data));
  }, []);

  const { startRecording, stopRecording, permissionState } = useMicrophone(
    handleAudioChunk,
    handleLevelUpdate
  );

  // ── Call controls ───────────────────────────────────────────────────────────
  const startCall = async () => {
    setCallState(CALL_STATE.CONNECTING);
    setError(null);
    setMessages([]);
    setLeadData({});
    setInterimText('');
    setAgentTyping('');
    setLatency(null);
    setIsMuted(false);
    isMutedRef.current = false;

    try {
      await startRecording();
      connect();
    } catch (err) {
      setCallState(CALL_STATE.IDLE);
      setError(
        err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Please allow access and try again.'
          : 'Could not start recording: ' + err.message
      );
    }
  };

  const endCall = () => {
    sendJSON({ type: 'end_session' });
    stopRecording();
    stopAudio();
    setCallState(CALL_STATE.ENDED);
    setPipelineStage('idle');
    setInterimText('');
  };

  const resetCall = () => {
    disconnect();
    setCallState(CALL_STATE.IDLE);
    setSessionId(null);
    setMessages([]);
    setLeadData({});
    setInterimText('');
    setAgentTyping('');
    setLatency(null);
    setError(null);
    setFrequencyData(null);
  };

  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    isMutedRef.current = next;
  };

  const isActive = callState === CALL_STATE.ACTIVE;
  const isConnecting = callState === CALL_STATE.CONNECTING;
  const isEnded = callState === CALL_STATE.ENDED;

  return (
    <div className="va-page">
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <header className="va-header">
        <div className="va-logo">
          VOICE<span>GATE</span> <span className="va-logo-sub">AI</span>
        </div>
        <div className="va-header-right">
          <div className={`va-status-dot ${isActive ? 'va-status-dot--live' : ''}`} />
          <span className="va-status-text">
            {isConnecting ? 'CONNECTING…' : isActive ? 'LIVE' : isEnded ? 'COMPLETED' : 'READY'}
          </span>
        </div>
      </header>

      {/* ── Main grid ──────────────────────────────────────────────────────── */}
      <main className="va-main">
        {/* Left column — call UI */}
        <div className="va-left">

          {/* Visualizers */}
          <div className="va-viz-row">
            <div className="va-viz-card">
              <AudioVisualizer
                frequencyData={frequencyData}
                isActive={isActive && !isMuted}
                mode="input"
              />
            </div>
            <div className="va-viz-card">
              <AudioVisualizer
                frequencyData={null}
                isActive={pipelineStage === 'output' || pipelineStage === 'tts'}
                mode="output"
              />
            </div>
          </div>

          {/* Pipeline */}
          <div className="va-pipeline-card">
            <PipelineIndicator
              activeStage={isActive ? pipelineStage : 'idle'}
              latency={latency}
            />
          </div>

          {/* Transcript */}
          <div className="va-transcript-card">
            <Transcript
              messages={messages}
              interimText={isActive ? interimText : ''}
              agentTyping={agentTyping}
            />
          </div>

          {/* Error */}
          {error && (
            <div className="va-error">
              <span>⚠</span> {error}
            </div>
          )}

          {/* Controls */}
          <div className="va-controls">
            {callState === CALL_STATE.IDLE && (
              <button className="va-btn va-btn--start" onClick={startCall}>
                <span className="va-btn-icon">◉</span>
                Talk to Sales
              </button>
            )}

            {isConnecting && (
              <button className="va-btn va-btn--connecting" disabled>
                <span className="va-spinner" />
                Connecting…
              </button>
            )}

            {isActive && (
              <div className="va-active-controls">
                <button
                  className={`va-btn va-btn--mute ${isMuted ? 'va-btn--muted' : ''}`}
                  onClick={toggleMute}
                >
                  {isMuted ? '🔇 Unmute' : '🎙 Mute'}
                </button>
                <button className="va-btn va-btn--end" onClick={endCall}>
                  ✕ End Call
                </button>
              </div>
            )}

            {isEnded && (
              <div className="va-ended-controls">
                <div className="va-ended-badge">✓ Call Complete</div>
                <button className="va-btn va-btn--reset" onClick={resetCall}>
                  ↺ New Call
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right column — lead capture */}
        <div className="va-right">
          <LeadCapture leadData={leadData} sessionId={sessionId} />

          {/* Session info card */}
          {sessionId && (
            <div className="va-session-card">
              <div className="va-sc-label">SESSION</div>
              <div className="va-sc-id">{sessionId}</div>
              <a
                href={`/dashboard`}
                className="va-sc-link"
              >
                View all leads →
              </a>
            </div>
          )}

          {/* Latency meter */}
          {latency && (
            <div className="va-latency-card">
              <div className="va-sc-label">LAST TURN LATENCY</div>
              <div className="va-latency-bars">
                <div className="va-lb-row">
                  <span>STT</span>
                  <div className="va-lb-track">
                    <div className="va-lb-fill va-lb-fill--stt" style={{ width: `${Math.min((latency.sttMs || 0) / 1000 * 100, 100)}%` }} />
                  </div>
                  <span>{latency.sttMs || '—'}ms</span>
                </div>
                <div className="va-lb-row">
                  <span>LLM</span>
                  <div className="va-lb-track">
                    <div className="va-lb-fill va-lb-fill--llm" style={{ width: `${Math.min((latency.llmMs || 0) / 1000 * 100, 100)}%` }} />
                  </div>
                  <span>{latency.llmMs || '—'}ms</span>
                </div>
                <div className="va-lb-row">
                  <span>TTS</span>
                  <div className="va-lb-track">
                    <div className="va-lb-fill va-lb-fill--tts" style={{ width: `${Math.min((latency.ttsMs || 0) / 1000 * 100, 100)}%` }} />
                  </div>
                  <span>{latency.ttsMs || '—'}ms</span>
                </div>
                <div className="va-lb-row va-lb-row--total">
                  <span>TOTAL</span>
                  <div className="va-lb-track">
                    <div
                      className="va-lb-fill va-lb-fill--total"
                      style={{
                        width: `${Math.min((latency.totalMs || 0) / 1000 * 100, 100)}%`,
                        background: latency.totalMs < 700 ? '#10b981' : latency.totalMs < 1000 ? '#fbbf24' : '#ef4444',
                      }}
                    />
                  </div>
                  <span className={latency.totalMs < 1000 ? 'va-good' : 'va-bad'}>{latency.totalMs}ms</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
