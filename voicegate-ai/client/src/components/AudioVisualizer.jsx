import React, { useEffect, useRef } from 'react';
import './AudioVisualizer.css';

/**
 * AudioVisualizer — renders animated frequency bars.
 * Props:
 *   frequencyData: Uint8Array from analyser.getByteFrequencyData()
 *   isActive: boolean — show live bars vs idle pulse
 *   mode: 'input' | 'output'
 *   barCount: number (default 32)
 */
export default function AudioVisualizer({ frequencyData, isActive, mode = 'input', barCount = 32 }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;

    ctx.clearRect(0, 0, W, H);

    const barW = Math.floor(W / barCount) - 1;
    const accentColor = mode === 'output' ? '#ff4d6d' : '#00e5ff';
    const dimColor = mode === 'output' ? 'rgba(255,77,109,0.15)' : 'rgba(0,229,255,0.15)';

    for (let i = 0; i < barCount; i++) {
      let height;

      if (!isActive || !frequencyData) {
        // Idle — small random shimmer
        height = 4 + Math.random() * 4;
      } else {
        const dataIdx = Math.floor((i / barCount) * (frequencyData.length || barCount));
        const value = frequencyData[dataIdx] || 0;
        height = (value / 255) * H;
        height = Math.max(4, height);
      }

      const x = i * (barW + 1);
      const y = H - height;

      // Dim background bar
      ctx.fillStyle = dimColor;
      ctx.fillRect(x, 0, barW, H);

      // Active bar
      ctx.fillStyle = isActive ? accentColor : dimColor;
      ctx.fillRect(x, y, barW, height);
    }
  }, [frequencyData, isActive, mode, barCount]);

  return (
    <div className={`viz-wrap viz-${mode}`}>
      <canvas
        ref={canvasRef}
        width={280}
        height={64}
        className="viz-canvas"
      />
      <div className={`viz-label ${isActive ? 'viz-label--active' : ''}`}>
        {mode === 'input' ? (
          isActive ? '● LISTENING' : '○ IDLE'
        ) : (
          isActive ? '● SPEAKING' : '○ IDLE'
        )}
      </div>
    </div>
  );
}
