export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function isSpeechSynthesisSpeaking(): boolean {
  if (!isSpeechSynthesisSupported()) return false;
  try {
    return Boolean(window.speechSynthesis.speaking || window.speechSynthesis.pending);
  } catch {
    return false;
  }
}

export function stopSpeaking(): void {
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export function speakHindi(text: string): void {
  if (!isSpeechSynthesisSupported() || !text.trim()) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'hi-IN';
    utterance.rate = 0.95;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const hindiVoice =
      voices.find((v) => v.lang.toLowerCase() === 'hi-in') ??
      voices.find((v) => v.lang.toLowerCase().startsWith('hi'));
    if (hindiVoice) {
      utterance.voice = hindiVoice;
    }

    window.speechSynthesis.speak(utterance);
  } catch {
    // ignore speech synthesis errors in restricted environments
  }
}

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [altIndex: number]: SpeechRecognitionAlternativeLike | undefined;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export interface VoiceErrorDetails {
  code: string;
  msgHi: string;
  msgRoman: string;
  ignore?: boolean;
}

export function mapSpeechErrorToMessage(errorCode: string): VoiceErrorDetails {
  const code = (errorCode || 'unknown').trim().toLowerCase();

  switch (code) {
    case 'aborted':
      return {
        code: 'aborted',
        msgHi: '',
        msgRoman: '',
        ignore: true,
      };
    case 'no-speech':
      return {
        code: 'no-speech',
        msgHi: 'सुनाई नहीं दिया, बटन दबाकर फिर बोलिए।',
        msgRoman: "Didn't hear anything, tap and speak again.",
      };
    case 'audio-capture':
      return {
        code: 'audio-capture',
        msgHi: 'माइक उपलब्ध नहीं है। दूसरे ऐप बंद करके फिर कोशिश करें या नीचे लिखें।',
        msgRoman: 'Microphone not available. Close other mic apps and retry, or type below.',
      };
    case 'not-allowed':
    case 'service-not-allowed':
      return {
        code,
        msgHi:
          'माइक की अनुमति बंद है। ब्राउज़र में लॉक आइकन दबाकर Microphone "Allow" करें।',
        msgRoman:
          'Microphone permission blocked. Tap the lock icon in browser settings to allow Mic, or type below.',
      };
    case 'network':
      return {
        code: 'network',
        msgHi: 'बोलने के लिए इंटरनेट ज़रूरी है। नीचे लिखकर भेजना अभी भी काम करता है।',
        msgRoman: 'Voice needs internet. Typing below still works.',
      };
    case 'language-not-supported':
      return {
        code: 'language-not-supported',
        msgHi: 'इस फ़ोन पर हिंदी आवाज़ सपोर्ट नहीं है। नीचे लिखकर भेजें।',
        msgRoman: 'Hindi voice recognition is not supported on this device. Please type below.',
      };
    case 'not-supported':
      return {
        code: 'not-supported',
        msgHi: 'इस ब्राउज़र में बोलने की सुविधा नहीं है। नीचे लिखकर भेजें।',
        msgRoman: 'Speech recognition is not supported in this browser. Typing works below.',
      };
    default:
      return {
        code: code || 'unknown',
        msgHi: 'आवाज़ पहचानने में दिक्कत आई। फिर दबाकर बोलें या नीचे लिखें।',
        msgRoman: 'Could not capture voice. Tap to speak again or type below.',
      };
  }
}

export function createHindiRecognition(): SpeechRecognitionLike | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) return null;

  const recognition = new Ctor();
  recognition.lang = 'hi-IN';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 3;
  return recognition;
}
