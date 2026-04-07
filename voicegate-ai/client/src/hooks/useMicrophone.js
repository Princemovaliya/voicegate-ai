import { useRef, useCallback, useState } from 'react';

/**
 * useMicrophone — handles microphone access, AudioWorklet processing,
 * and sends 16kHz PCM audio chunks over WebSocket.
 */
export function useMicrophone(onAudioChunk, onLevelUpdate) {
  const [permissionState, setPermissionState] = useState('idle'); // idle | granted | denied | error
  const audioContextRef = useRef(null);
  const sourceRef = useRef(null);
  const workletRef = useRef(null);
  const analyserRef = useRef(null);
  const animFrameRef = useRef(null);
  const streamRef = useRef(null);

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      streamRef.current = stream;
      setPermissionState('granted');

      const audioContext = new AudioContext({ sampleRate: 16000 });
      audioContextRef.current = audioContext;

      const source = audioContext.createMediaStreamSource(stream);
      sourceRef.current = source;

      // ── Analyser for visualizer ─────────────────────────────────────────
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.8;
      analyserRef.current = analyser;
      source.connect(analyser);

      // Level polling
      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const pollLevel = () => {
        analyser.getByteFrequencyData(dataArray);
        const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
        onLevelUpdate?.(dataArray);
        animFrameRef.current = requestAnimationFrame(pollLevel);
      };
      pollLevel();

      // ── AudioWorklet for PCM capture ────────────────────────────────────
      // Inline processor as a blob URL to avoid needing a separate file
      const processorCode = `
        class PCMProcessor extends AudioWorkletProcessor {
          process(inputs) {
            const input = inputs[0];
            if (input && input[0]) {
              const pcm = input[0];
              // Convert Float32 to Int16 PCM
              const int16 = new Int16Array(pcm.length);
              for (let i = 0; i < pcm.length; i++) {
                const s = Math.max(-1, Math.min(1, pcm[i]));
                int16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
              }
              this.port.postMessage(int16.buffer, [int16.buffer]);
            }
            return true;
          }
        }
        registerProcessor('pcm-processor', PCMProcessor);
      `;

      const blob = new Blob([processorCode], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);

      await audioContext.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);

      const worklet = new AudioWorkletNode(audioContext, 'pcm-processor');
      workletRef.current = worklet;

      worklet.port.onmessage = (event) => {
        onAudioChunk(event.data);
      };

      source.connect(worklet);
      // Don't connect worklet to destination — we don't want echo

      console.log('🎙️  Microphone recording started');
    } catch (err) {
      console.error('Microphone error:', err);
      setPermissionState(err.name === 'NotAllowedError' ? 'denied' : 'error');
      throw err;
    }
  }, [onAudioChunk, onLevelUpdate]);

  const stopRecording = useCallback(() => {
    cancelAnimationFrame(animFrameRef.current);
    workletRef.current?.port.close();
    workletRef.current?.disconnect();
    sourceRef.current?.disconnect();
    analyserRef.current?.disconnect();
    audioContextRef.current?.close();
    streamRef.current?.getTracks().forEach(t => t.stop());

    workletRef.current = null;
    sourceRef.current = null;
    analyserRef.current = null;
    audioContextRef.current = null;
    streamRef.current = null;

    console.log('🎙️  Microphone recording stopped');
  }, []);

  return { startRecording, stopRecording, permissionState };
}
