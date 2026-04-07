import { useRef, useCallback, useEffect } from 'react';

const WS_URL = process.env.REACT_APP_WS_URL || `ws://${window.location.hostname}:5000/ws`;

/**
 * useVoiceSocket — manages the WebSocket connection to the VoiceGate server.
 * Handles:
 *   - Connection lifecycle
 *   - Sending audio chunks
 *   - Dispatching incoming messages to handlers
 */
export function useVoiceSocket(handlers) {
  const wsRef = useRef(null);
  const handlersRef = useRef(handlers);

  // Keep handlers ref current without re-creating the socket
  useEffect(() => {
    handlersRef.current = handlers;
  }, [handlers]);

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const ws = new WebSocket(WS_URL);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    ws.onopen = () => {
      handlersRef.current.onOpen?.();
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        const h = handlersRef.current;

        switch (msg.type) {
          case 'session_ready':       h.onSessionReady?.(msg); break;
          case 'transcript_interim':  h.onTranscriptInterim?.(msg.text); break;
          case 'transcript_final':    h.onTranscriptFinal?.(msg.text); break;
          case 'agent_text_chunk':    h.onAgentTextChunk?.(msg.text); break;
          case 'agent_audio':         h.onAgentAudio?.(msg); break;
          case 'lead_update':         h.onLeadUpdate?.(msg.patch, msg.leadData); break;
          case 'pipeline_stage':      h.onPipelineStage?.(msg.stage); break;
          case 'latency':             h.onLatency?.(msg); break;
          case 'session_ended':       h.onSessionEnded?.(msg); break;
          case 'error':               h.onError?.(msg.message); break;
          case 'pong':                break;
          default:
            console.warn('Unknown WS message type:', msg.type);
        }
      } catch (e) {
        console.error('WS parse error:', e);
      }
    };

    ws.onclose = (event) => {
      handlersRef.current.onClose?.(event);
    };

    ws.onerror = (err) => {
      handlersRef.current.onError?.('WebSocket connection error');
    };
  }, []);

  const disconnect = useCallback(() => {
    wsRef.current?.close();
    wsRef.current = null;
  }, []);

  const sendJSON = useCallback((payload) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  // Send raw PCM audio buffer
  const sendAudio = useCallback((buffer) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(buffer);
    }
  }, []);

  const isConnected = useCallback(() => {
    return wsRef.current?.readyState === WebSocket.OPEN;
  }, []);

  // Ping to keep alive
  useEffect(() => {
    const interval = setInterval(() => {
      sendJSON({ type: 'ping' });
    }, 30000);
    return () => clearInterval(interval);
  }, [sendJSON]);

  return { connect, disconnect, sendJSON, sendAudio, isConnected, wsRef };
}
