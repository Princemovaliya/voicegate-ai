import React, { useEffect, useRef } from 'react';
import './Transcript.css';

export default function Transcript({ messages, interimText, agentTyping }) {
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, interimText, agentTyping]);

  return (
    <div className="tx-wrap">
      <div className="tx-label">CONVERSATION TRANSCRIPT</div>
      <div className="tx-feed">
        {messages.length === 0 && (
          <div className="tx-empty">
            <span className="tx-cursor">▋</span>
            waiting for conversation…
          </div>
        )}

        {messages.map((msg, i) => (
          <div key={i} className={`tx-msg tx-msg--${msg.role}`}>
            <div className="tx-speaker">
              {msg.role === 'user' ? '▶ USER' : '◈ VOICEGATE AI'}
            </div>
            <div className="tx-text">{msg.text}</div>
            {msg.latencyMs && (
              <div className="tx-latency">{msg.latencyMs}ms</div>
            )}
          </div>
        ))}

        {/* Live interim transcript (user speaking) */}
        {interimText && (
          <div className="tx-msg tx-msg--user tx-msg--interim">
            <div className="tx-speaker">▶ USER</div>
            <div className="tx-text">{interimText}<span className="tx-cursor">▋</span></div>
          </div>
        )}

        {/* Agent streaming response */}
        {agentTyping && (
          <div className="tx-msg tx-msg--assistant tx-msg--interim">
            <div className="tx-speaker">◈ VOICEGATE AI</div>
            <div className="tx-text">{agentTyping}<span className="tx-cursor">▋</span></div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
