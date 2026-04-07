import { useRef, useCallback } from 'react';

/**
 * useAudioPlayer — queues and plays base64-encoded WAV audio chunks
 * from TTS in order, using Web Audio API for low latency.
 */
export function useAudioPlayer() {
  const audioContextRef = useRef(null);
  const queueRef = useRef([]);
  const isPlayingRef = useRef(false);
  const nextStartTimeRef = useRef(0);

  const getContext = useCallback(() => {
    if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
      audioContextRef.current = new AudioContext({ sampleRate: 24000 });
    }
    if (audioContextRef.current.state === 'suspended') {
      audioContextRef.current.resume();
    }
    return audioContextRef.current;
  }, []);

  const playNext = useCallback(async () => {
    if (queueRef.current.length === 0) {
      isPlayingRef.current = false;
      return;
    }

    isPlayingRef.current = true;
    const base64Audio = queueRef.current.shift();

    try {
      const ctx = getContext();
      const arrayBuffer = base64ToArrayBuffer(base64Audio);
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);

      // Schedule seamlessly after previous chunk
      const startAt = Math.max(ctx.currentTime, nextStartTimeRef.current);
      source.start(startAt);
      nextStartTimeRef.current = startAt + audioBuffer.duration;

      source.onended = playNext;
    } catch (err) {
      console.error('Audio playback error:', err);
      playNext(); // skip bad chunk, play next
    }
  }, [getContext]);

  const enqueueAudio = useCallback((base64Audio) => {
    queueRef.current.push(base64Audio);
    if (!isPlayingRef.current) {
      playNext();
    }
  }, [playNext]);

  const stopAudio = useCallback(() => {
    queueRef.current = [];
    isPlayingRef.current = false;
    nextStartTimeRef.current = 0;
    try {
      audioContextRef.current?.close();
      audioContextRef.current = null;
    } catch {}
  }, []);

  const clearQueue = useCallback(() => {
    queueRef.current = [];
  }, []);

  return { enqueueAudio, stopAudio, clearQueue };
}

// ─── Utility ──────────────────────────────────────────────────────────────────
function base64ToArrayBuffer(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}
