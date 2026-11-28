import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createHindiRecognition,
  isSpeechRecognitionSupported,
  SpeechRecognitionEventLike,
  SpeechRecognitionLike,
  stopSpeaking,
} from '../services/speechService';

export interface VoiceResultPayload {
  transcript: string;
  confidence: number;
  heavyNoise: boolean;
}

interface UseVoiceInputOptions {
  onResult: (payload: VoiceResultPayload) => void;
  onNoiseWarning: () => void;
  onError: (msgHi: string, msgRoman: string) => void;
}

const SILENCE_AUTO_STOP_MS = 2000;
const INITIAL_NO_SPEECH_STOP_MS = 5000;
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
  const activeRef = useRef(false);

  const finalTranscriptRef = useRef('');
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

  const finalizeAndEmit = useCallback(() => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    activeRef.current = false;
    setIsListening(false);

    const combined = `${finalTranscriptRef.current} ${interimTranscriptRef.current}`.trim();
    const conf = confidenceRef.current > 0 ? confidenceRef.current : 0.9;
    const heavyNoise = heavyNoiseTriggeredRef.current;

    setInterimText('');
    cleanupAudio();

    if (combined) {
      onResult({
        transcript: combined,
        confidence: conf,
        heavyNoise,
      });
    } else if (heavyNoise) {
      onNoiseWarning();
    } else {
      onError(
        'आवाज़ सुनाई नहीं दी। माइक दबाकर फिर बोलें या नीचे लिखें।',
        'Awaaz sunai nahi di. Mic dabakar phir bolein ya neeche likhein.',
      );
    }
  }, [cleanupAudio, onError, onNoiseWarning, onResult]);

  const stopListening = useCallback(() => {
    if (!activeRef.current) return;
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    // Give recognition a tiny window to flush final event, then force finalize
    window.setTimeout(() => {
      if (!submittedRef.current) {
        finalizeAndEmit();
      }
    }, 250);
  }, [finalizeAndEmit]);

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
    stopSpeaking();

    if (!supported) {
      onError(
        'इस ब्राउज़र में बोलने की सुविधा नहीं है। नीचे लिखकर भेजें।',
        'Is browser mein bolne ki suvidha nahi hai. Neeche likhkar bhejein.',
      );
      return;
    }

    const recognition = createHindiRecognition();
    if (!recognition) return;

    recognitionRef.current = recognition;
    finalTranscriptRef.current = '';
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
      let finals = '';
      let interims = '';
      let bestConf = 0;

      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const alt = res[0];
        if (!alt) continue;
        if (res.isFinal) {
          finals += `${alt.transcript} `;
          if (alt.confidence > bestConf) bestConf = alt.confidence;
        } else {
          interims += `${alt.transcript} `;
        }
      }

      finalTranscriptRef.current = finals.trim();
      interimTranscriptRef.current = interims.trim();
      if (bestConf > 0) confidenceRef.current = bestConf;

      const combined = `${finalTranscriptRef.current} ${interimTranscriptRef.current}`.trim();
      if (combined) {
        hasSpokenRef.current = true;
        lastActivityAtRef.current = Date.now();
        setInterimText(combined);
      }
    };

    recognition.onerror = (event: { error: string }) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        activeRef.current = false;
        submittedRef.current = true;
        setIsListening(false);
        cleanupAudio();
        onError(
          'माइक की अनुमति नहीं मिली। कृपया अनुमति दें या नीचे लिखें।',
          'Mic ki anumati nahi mili. Kripya allow karein ya neeche likhein.',
        );
      } else if (event.error === 'no-speech') {
        if (heavyNoiseTriggeredRef.current) {
          activeRef.current = false;
          submittedRef.current = true;
          setIsListening(false);
          cleanupAudio();
          onNoiseWarning();
        }
      }
    };

    recognition.onend = () => {
      if (activeRef.current && !submittedRef.current) {
        finalizeAndEmit();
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

    try {
      recognition.start();
      void startAudioMonitor();
    } catch {
      activeRef.current = false;
      setIsListening(false);
      cleanupAudio();
      onError(
        'माइक शुरू नहीं हो सका। फिर से दबाएँ।',
        'Mic shuru nahi ho saka. Phir se dabayein.',
      );
    }
  }, [
    cleanupAudio,
    finalizeAndEmit,
    onError,
    onNoiseWarning,
    startAudioMonitor,
    stopListening,
    supported,
  ]);

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  useEffect(() => {
    return () => {
      activeRef.current = false;
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
      cleanupAudio();
    };
  }, [cleanupAudio]);

  return {
    supported,
    isListening,
    interimText,
    audioLevel,
    toggleListening,
    stopListening,
  };
}
