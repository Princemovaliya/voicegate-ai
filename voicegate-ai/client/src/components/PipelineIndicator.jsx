import React from 'react';
import './PipelineIndicator.css';

const STAGES = [
  { id: 'mic',    label: 'MIC',    desc: 'Audio capture' },
  { id: 'stt',    label: 'STT',    desc: 'Deepgram' },
  { id: 'llm',    label: 'LLM',    desc: 'Groq' },
  { id: 'tts',    label: 'TTS',    desc: 'Deepgram' },
  { id: 'output', label: 'OUTPUT', desc: 'Playback' },
];

const STAGE_ORDER = ['mic', 'stt', 'llm', 'tts', 'output'];

export default function PipelineIndicator({ activeStage, latency }) {
  const activeIdx = STAGE_ORDER.indexOf(activeStage);

  return (
    <div className="pipeline">
      <div className="pipeline-stages">
        {STAGES.map((stage, i) => {
          const isDone = activeIdx > i;
          const isActive = activeStage === stage.id;

          return (
            <React.Fragment key={stage.id}>
              <div className={`p-step ${isActive ? 'p-step--active' : ''} ${isDone ? 'p-step--done' : ''}`}>
                <div className="p-step-label">{stage.label}</div>
                <div className="p-step-desc">{stage.desc}</div>
                {isActive && <div className="p-pulse" />}
              </div>
              {i < STAGES.length - 1 && (
                <div className={`p-arrow ${isDone || isActive ? 'p-arrow--lit' : ''}`}>›</div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {latency && (
        <div className="pipeline-latency">
          <span className="pl-label">LLM</span>
          <span className="pl-val">{latency.llmMs}ms</span>
          <span className="pl-sep">·</span>
          <span className="pl-label">TTS</span>
          <span className="pl-val">{latency.ttsMs}ms</span>
          <span className="pl-sep">·</span>
          <span className={`pl-total ${latency.totalMs < 700 ? 'pl-total--good' : latency.totalMs < 1000 ? 'pl-total--warn' : 'pl-total--bad'}`}>
            TOTAL {latency.totalMs}ms
          </span>
        </div>
      )}
    </div>
  );
}
