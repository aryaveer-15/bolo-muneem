import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createHindiRecognition,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSpeaking,
  mapSpeechErrorToMessage,
  SpeechRecognitionEventLike,
  SpeechRecognitionLike,
  stopSpeaking,
} from '../services/speechService';

export interface VoiceResultPayload {
  transcript: string;
  alternatives: string[];
  confidence: number;
  heavyNoise: boolean;
}

interface UseVoiceInputOptions {
  onResult: (payload: VoiceResultPayload) => void;
  onNoiseWarning: () => void;
  onError: (msgHi: string, msgRoman: string, errorCode?: string) => void;
}

const SILENCE_AUTO_STOP_MS = 2000;
const INITIAL_NO_SPEECH_STOP_MS = 6000;
const SPEECH_RMS_THRESHOLD = 0.035;
const HEAVY_NOISE_RMS_THRESHOLD = 0.28;
const HEAVY_NOISE_FRAMES_REQUIRED = 18; // ~1.2s of sustained high noise floor

export function useVoiceInput({ onResult, onNoiseWarning, onError }: UseVoiceInputOptions) {
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const supported = isSpeechRecognitionSupported();

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const stopTimeoutRef = useRef<number | null>(null);
  const startDelayTimerRef = useRef<number | null>(null);
  const activeRef = useRef(false);

  const finalAlternativesRef = useRef<string[]>([]);
  const interimTranscriptRef = useRef('');
  const confidenceRef = useRef(0);
  const hasSpokenRef = useRef(false);
  const lastActivityAtRef = useRef(0);
  const highNoiseFramesRef = useRef(0);
  const heavyNoiseTriggeredRef = useRef(false);
  const submittedRef = useRef(false);

  const cleanupAudio = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (silenceTimerRef.current !== null) {
      window.clearInterval(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (stopTimeoutRef.current !== null) {
      window.clearTimeout(stopTimeoutRef.current);
      stopTimeoutRef.current = null;
    }
    if (startDelayTimerRef.current !== null) {
      window.clearTimeout(startDelayTimerRef.current);
      startDelayTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const detachRecognitionHandlers = useCallback((rec: SpeechRecognitionLike | null) => {
    if (!rec) return;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
  }, []);

  const resetSessionState = useCallback(() => {
    activeRef.current = false;
    setIsListening(false);
    setInterimText('');
    cleanupAudio();
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    detachRecognitionHandlers(rec);
  }, [cleanupAudio, detachRecognitionHandlers]);

  const finalizeAndEmit = useCallback(() => {
    if (submittedRef.current) {
      resetSessionState();
      return;
    }
    submittedRef.current = true;

    const finalAlts = finalAlternativesRef.current
      .map((t) => t.trim())
      .filter(Boolean);
    const interimFallback = interimTranscriptRef.current.trim();
    const alternatives =
      finalAlts.length > 0 ? finalAlts : interimFallback ? [interimFallback] : [];
    const primaryTranscript = alternatives[0] ?? '';
    const conf = confidenceRef.current > 0 ? confidenceRef.current : 0.9;
    const heavyNoise = heavyNoiseTriggeredRef.current;

    resetSessionState();

    if (primaryTranscript) {
      onResult({
        transcript: primaryTranscript,
        alternatives,
        confidence: conf,
        heavyNoise,
      });
    } else if (heavyNoise) {
      onNoiseWarning();
    } else {
      const details = mapSpeechErrorToMessage('no-speech');
      onError(details.msgHi, details.msgRoman, details.code);
    }
  }, [onError, onNoiseWarning, onResult, resetSessionState]);

  const abortSilently = useCallback(() => {
    submittedRef.current = true;
    const rec = recognitionRef.current;
    resetSessionState();
    try {
      rec?.abort();
    } catch {
      // ignore
    }
  }, [resetSessionState]);

  const stopListening = useCallback(() => {
    if (!activeRef.current) {
      resetSessionState();
      return;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    if (stopTimeoutRef.current !== null) {
      window.clearTimeout(stopTimeoutRef.current);
    }
    // Give recognition a brief window to flush final event, then force finalize
    stopTimeoutRef.current = window.setTimeout(() => {
      if (!submittedRef.current) {
        finalizeAndEmit();
      }
    }, 300);
  }, [finalizeAndEmit, resetSessionState]);

  const startAudioMonitor = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!activeRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);

      const buffer = new Uint8Array(analyser.fftSize);
      let frameCounter = 0;

      const tick = () => {
        if (!activeRef.current) return;
        analyser.getByteTimeDomainData(buffer);
        let sumSq = 0;
        for (let i = 0; i < buffer.length; i++) {
          const centered = (buffer[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / buffer.length);
        setAudioLevel(Math.min(1, rms * 4));

        if (rms > SPEECH_RMS_THRESHOLD) {
          lastActivityAtRef.current = Date.now();
        }

        frameCounter++;
        if (frameCounter % 4 === 0) {
          if (rms > HEAVY_NOISE_RMS_THRESHOLD) {
            highNoiseFramesRef.current += 1;
            if (
              highNoiseFramesRef.current >= HEAVY_NOISE_FRAMES_REQUIRED &&
              !heavyNoiseTriggeredRef.current
            ) {
              heavyNoiseTriggeredRef.current = true;
              onNoiseWarning();
            }
          } else {
            highNoiseFramesRef.current = Math.max(0, highNoiseFramesRef.current - 1);
          }
        }

        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Mic permission or analyser unavailable; SpeechRecognition alone still handles silence via timer
    }
  }, [onNoiseWarning]);

  const startListening = useCallback(() => {
    // Guard against starting twice (InvalidStateError)
    if (activeRef.current || recognitionRef.current) {
      return;
    }

    const wasSpeaking = isSpeechSynthesisSpeaking();
    stopSpeaking();

    if (!supported) {
      const details = mapSpeechErrorToMessage('not-supported');
      onError(details.msgHi, details.msgRoman, details.code);
      return;
    }

    const recognition = createHindiRecognition();
    if (!recognition) {
      const details = mapSpeechErrorToMessage('not-supported');
      onError(details.msgHi, details.msgRoman, details.code);
      return;
    }

    recognitionRef.current = recognition;
    finalAlternativesRef.current = [];
    interimTranscriptRef.current = '';
    confidenceRef.current = 0;
    hasSpokenRef.current = false;
    lastActivityAtRef.current = Date.now();
    highNoiseFramesRef.current = 0;
    heavyNoiseTriggeredRef.current = false;
    submittedRef.current = false;
    activeRef.current = true;

    setInterimText('');
    setIsListening(true);

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      if (!activeRef.current) return;

      const maxAlts = Math.max(1, recognition.maxAlternatives || 3);
      const finalSegmentBuffers: string[] = Array.from({ length: maxAlts }, () => '');
      let interims = '';
      let bestConf = 0;

      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const primary = res[0];
        if (!primary) continue;

        if (res.isFinal) {
          if (primary.confidence > bestConf) bestConf = primary.confidence;
          const resAltsCount = Math.max(1, Math.min(maxAlts, res.length || 1));
          for (let altIdx = 0; altIdx < maxAlts; altIdx++) {
            const alt = res[altIdx < resAltsCount ? altIdx : 0];
            if (alt?.transcript) {
              finalSegmentBuffers[altIdx] += `${alt.transcript} `;
            }
          }
        } else {
          interims += `${primary.transcript} `;
        }
      }

      const uniqueFinalAlts: string[] = [];
      const seen = new Set<string>();
      for (const buf of finalSegmentBuffers) {
        const trimmed = buf.trim();
        if (trimmed && !seen.has(trimmed)) {
          seen.add(trimmed);
          uniqueFinalAlts.push(trimmed);
        }
      }

      finalAlternativesRef.current = uniqueFinalAlts;
      interimTranscriptRef.current = interims.trim();
      if (bestConf > 0) confidenceRef.current = bestConf;

      const combined = `${uniqueFinalAlts[0] ?? ''} ${interimTranscriptRef.current}`.trim();
      if (combined) {
        hasSpokenRef.current = true;
        lastActivityAtRef.current = Date.now();
        setInterimText(combined);
      }
    };

    recognition.onerror = (event: { error: string; message?: string }) => {
      submittedRef.current = true;
      const errCode = event?.error || 'unknown';
      const hadHeavyNoise = heavyNoiseTriggeredRef.current;
      resetSessionState();

      if (errCode === 'aborted') {
        return;
      }

      if (errCode === 'no-speech' && hadHeavyNoise) {
        onNoiseWarning();
        return;
      }

      const details = mapSpeechErrorToMessage(errCode);
      if (details.ignore) {
        return;
      }
      onError(details.msgHi, details.msgRoman, details.code);
    };

    recognition.onend = () => {
      if (activeRef.current && !submittedRef.current) {
        finalizeAndEmit();
      } else {
        resetSessionState();
      }
    };

    // 2-second silence auto-stop watcher
    silenceTimerRef.current = window.setInterval(() => {
      if (!activeRef.current) return;
      const elapsed = Date.now() - lastActivityAtRef.current;
      const limit = hasSpokenRef.current ? SILENCE_AUTO_STOP_MS : INITIAL_NO_SPEECH_STOP_MS;
      if (elapsed >= limit) {
        stopListening();
      }
    }, 200);

    const beginRecognition = () => {
      if (!activeRef.current || recognitionRef.current !== recognition) return;
      if (isSpeechSynthesisSpeaking()) {
        stopSpeaking();
      }
      try {
        recognition.start();
        void startAudioMonitor();
      } catch (err) {
        submittedRef.current = true;
        resetSessionState();
        const errName =
          err instanceof Error && err.name ? err.name : 'start-failed';
        const details = mapSpeechErrorToMessage(errName);
        onError(details.msgHi, details.msgRoman, errName);
      }
    };

    if (wasSpeaking) {
      // Allow Android AudioManager a short tick to release TTS output focus before starting mic
      startDelayTimerRef.current = window.setTimeout(beginRecognition, 90);
    } else {
      beginRecognition();
    }
  }, [
    finalizeAndEmit,
    onError,
    onNoiseWarning,
    resetSessionState,
    startAudioMonitor,
    stopListening,
    supported,
  ]);

  const toggleListening = useCallback(() => {
    if (isListening || activeRef.current) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  // Stop listening cleanly when the browser tab becomes hidden
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibilityChange = () => {
      if (document.hidden && (activeRef.current || recognitionRef.current)) {
        abortSilently();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [abortSilently]);

  useEffect(() => {
    return () => {
      abortSilently();
    };
  }, [abortSilently]);

  return {
    supported,
    isListening,
    interimText,
    audioLevel,
    toggleListening,
    stopListening,
  };
}
