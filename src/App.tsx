import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, MessageSquare, Volume2, VolumeX } from 'lucide-react';
import {
  ChatActionButton,
  ChatMessage,
  Customer,
  LedgerEntry,
  NluResult,
  PendingFlow,
  ShopDetails,
} from './types';
import {
  clearLedgerInStore,
  deleteStoreEntry,
  editStoreEntry,
  getLedgerSnapshot,
  loadSampleDataInStore,
  saveLedger,
} from './services/ledgerStore';
import { useLedgerStore } from './hooks/useLedgerStore';
import { parseUtteranceWithLLM } from './services/nluService';
import {
  EngineState,
  EXAMPLE_CHIPS,
  handleAction,
  processNluResult,
} from './services/chatEngine';
import {
  isSpeechSynthesisSupported,
  speakHindi,
  stopSpeaking,
} from './services/speechService';
import { useVoiceInput, VoiceResultPayload } from './hooks/useVoiceInput';
import { ChatView } from './components/ChatView';
import { LedgerView } from './components/LedgerView';
import { applyRestoredBackup } from './utils/backupRestore';
import { FallbackPicker } from './components/FallbackPicker';
import { resolveBestVoiceAlternative } from './utils/voiceAlternatives';

function createInitialMessages(): ChatMessage[] {
  return [
    {
      id: 'welcome-1',
      sender: 'bot',
      textHi: 'नमस्ते! मैं बोलो मुनीम हूँ। नीचे हरा माइक दबाकर बोलें:',
      textRoman: 'Namaste! Main Bolo Muneem hoon. Neeche hara mic dabakar bolein:',
      timestamp: new Date().toISOString(),
      actions: EXAMPLE_CHIPS,
    },
  ];
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'chat' | 'ledger'>('chat');
  const { customers } = useLedgerStore();
  const [chatFlow, setChatFlow] = useState<{
    pending: PendingFlow | null;
    failureCount: number;
  }>({ pending: null, failureCount: 0 });
  const [messages, setMessages] = useState<ChatMessage[]>(createInitialMessages);
  const [noiseWarning, setNoiseWarning] = useState(false);
  const [speechOn, setSpeechOn] = useState<boolean>(() => isSpeechSynthesisSupported());
  const [fallbackConfig, setFallbackConfig] = useState<{
    open: boolean;
    customerId?: string;
    mode?: 'credit' | 'payment' | 'limit';
    bannerHi?: string;
    bannerRoman?: string;
  }>({ open: false });

  const chatFlowRef = useRef(chatFlow);
  chatFlowRef.current = chatFlow;
  const speechOnRef = useRef(speechOn);
  speechOnRef.current = speechOn;

  // Pre-warm speechSynthesis voice list on browsers that load voices asynchronously
  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
  }, []);

  const appendUserBubble = useCallback((text: string, isVoice: boolean) => {
    const msg: ChatMessage = {
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: 'user',
      textHi: text,
      textRoman: '',
      timestamp: new Date().toISOString(),
      isVoice,
    };
    setMessages((prev) => [...prev, msg]);
  }, []);

  const applyEngineOutput = useCallback(
    (
      output: ReturnType<typeof processNluResult>,
      consumeOldActions: false | 'consumed' | 'cancelled' = false,
      prevLedger?: { customers: Customer[]; entries: LedgerEntry[] },
    ) => {
      if (
        !prevLedger ||
        output.nextState.customers !== prevLedger.customers ||
        output.nextState.entries !== prevLedger.entries
      ) {
        saveLedger(output.nextState.customers, output.nextState.entries);
      }
      const nextFlow = {
        pending: output.nextState.pending,
        failureCount: output.nextState.failureCount,
      };
      chatFlowRef.current = nextFlow;
      setChatFlow(nextFlow);
      if (output.botMessages.length > 0 || consumeOldActions) {
        setMessages((prev) => {
          const updated = consumeOldActions
            ? prev.map((m) =>
                (m.actions || m.showInlineNumpad) && !m.actionsConsumed
                  ? {
                      ...m,
                      actionsConsumed: true,
                      actionsCancelled: consumeOldActions === 'cancelled',
                    }
                  : m,
              )
            : prev;
          return [...updated, ...output.botMessages];
        });
      }
      if (output.openFallbackPicker) {
        setFallbackConfig({
          open: true,
          customerId: output.fallbackCustomerId,
          mode: output.fallbackMode,
          bannerHi: output.fallbackBannerHi,
          bannerRoman: output.fallbackBannerRoman,
        });
      }
      if (speechOnRef.current) {
        const balanceSpeak = output.botMessages.find(
          (m) => m.isPrivateBalance && m.speakText,
        )?.speakText;
        const textToSpeak = output.autoSpeakText ?? balanceSpeak ?? null;
        if (textToSpeak) {
          speakHindi(textToSpeak);
        }
      }
    },
    [],
  );

  const processTranscript = useCallback(
    async (
      transcript: string,
      isVoice: boolean,
      speechConfidence = 0.92,
      alternatives?: string[],
    ) => {
      const trimmed = transcript.trim();
      if (!trimmed && (!alternatives || alternatives.length === 0)) return;

      const ledgerNow = getLedgerSnapshot();
      const flowNow = chatFlowRef.current;
      const engineInput: EngineState = {
        customers: ledgerNow.customers,
        entries: ledgerNow.entries,
        pending: flowNow.pending,
        failureCount: flowNow.failureCount,
      };

      const parseFn = (textCandidate: string) =>
        parseUtteranceWithLLM(textCandidate, engineInput.customers, {
          hasPendingConfirmation: Boolean(engineInput.pending),
          speechConfidence,
        });

      const resolved =
        alternatives && alternatives.length > 0
          ? await resolveBestVoiceAlternative(alternatives, trimmed, parseFn)
          : { transcript: trimmed, nlu: await parseFn(trimmed) };

      if (!resolved) return;

      appendUserBubble(resolved.transcript, isVoice);

      const nlu = resolved.nlu;
      const hadPending = Boolean(engineInput.pending);
      const isPendingResponse =
        hadPending &&
        (nlu.intent === 'confirm_yes' ||
          nlu.intent === 'confirm_no' ||
          engineInput.pending?.kind === 'pick_amount');

      const latestLedger = getLedgerSnapshot();
      const freshInput: EngineState = {
        customers: latestLedger.customers,
        entries: latestLedger.entries,
        pending: chatFlowRef.current.pending,
        failureCount: chatFlowRef.current.failureCount,
      };
      const output = processNluResult(nlu, freshInput);
      const consumeMode = hadPending
        ? isPendingResponse
          ? 'consumed'
          : 'cancelled'
        : false;
      applyEngineOutput(output, consumeMode, latestLedger);

      if (output.queuedSecondPartToRun) {
        await processTranscript(output.queuedSecondPartToRun, false, 0.95);
      }
    },
    [appendUserBubble, applyEngineOutput],
  );

  const handleVoiceResult = useCallback(
    (payload: VoiceResultPayload) => {
      if (payload.heavyNoise && payload.confidence < 0.6) {
        setNoiseWarning(true);
        speakHindi('शोर ज़्यादा है, फ़ोन पास लाएँ।');
        return;
      }
      setNoiseWarning(false);
      void processTranscript(
        payload.transcript,
        true,
        payload.confidence,
        payload.alternatives,
      );
    },
    [processTranscript],
  );

  const handleNoiseWarning = useCallback(() => {
    setNoiseWarning(true);
    speakHindi('शोर ज़्यादा है, फ़ोन पास लाएँ।');
  }, []);

  const handleVoiceError = useCallback(
    (msgHi: string, msgRoman: string, errorCode?: string) => {
      const botMsg: ChatMessage = {
        id: `err-${Date.now()}`,
        sender: 'bot',
        textHi: msgHi,
        textRoman: msgRoman,
        timestamp: new Date().toISOString(),
        speakText: msgHi,
        errorCode,
      };
      setMessages((prev) => [...prev, botMsg]);
      speakHindi(msgHi);
    },
    [],
  );

  const {
    supported: voiceSupported,
    isListening,
    interimText,
    audioLevel,
    toggleListening,
  } = useVoiceInput({
    onResult: handleVoiceResult,
    onNoiseWarning: handleNoiseWarning,
    onError: handleVoiceError,
  });

  const handleActionClick = useCallback(
    (messageId: string, action: ChatActionButton) => {
      stopSpeaking();
      if (action.payload.type === 'run_example' && action.payload.value) {
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, actionsConsumed: true } : m)),
        );
        void processTranscript(action.payload.value, false, 0.96);
        return;
      }

      // Echo user tap as a crisp confirmation bubble for clarity
      appendUserBubble(`${action.labelHi} (${action.labelRoman})`, false);

      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, actionsConsumed: true } : m)),
      );

      const latestLedger = getLedgerSnapshot();
      const output = handleAction(action.payload, {
        customers: latestLedger.customers,
        entries: latestLedger.entries,
        pending: chatFlowRef.current.pending,
        failureCount: chatFlowRef.current.failureCount,
      });
      applyEngineOutput(output, false, latestLedger);

      if (output.queuedSecondPartToRun) {
        void processTranscript(output.queuedSecondPartToRun, false, 0.96);
      }
    },
    [appendUserBubble, applyEngineOutput, processTranscript],
  );

  const handleFallbackSubmit = useCallback(
    ({
      customer,
      mode,
      amount,
    }: {
      customer: Customer;
      mode: 'credit' | 'payment' | 'limit';
      amount: number;
    }) => {
      setFallbackConfig({ open: false });
      const summary =
        mode === 'credit'
          ? `${customer.name} ने ${amount} का सामान लिया`
          : mode === 'limit'
            ? `${customer.name} की लिमिट ${amount} रखो`
            : `${customer.name} ने ${amount} रुपये दिए`;
      appendUserBubble(summary, false);

      const syntheticNlu: NluResult = {
        intent:
          mode === 'credit'
            ? 'record_entry'
            : mode === 'limit'
              ? 'set_limit'
              : 'payment_received',
        customer: customer.name,
        amount,
        paid: mode === 'payment' ? amount : 0,
        confidence: 0.99,
      };
      const latestLedger = getLedgerSnapshot();
      const output = processNluResult(syntheticNlu, {
        customers: latestLedger.customers,
        entries: latestLedger.entries,
        pending: chatFlowRef.current.pending,
        failureCount: chatFlowRef.current.failureCount,
      });
      applyEngineOutput(output, false, latestLedger);
    },
    [appendUserBubble, applyEngineOutput],
  );

  const handleLoadSampleData = useCallback(() => {
    loadSampleDataInStore();
    const resetFlow = { pending: null, failureCount: 0 };
    chatFlowRef.current = resetFlow;
    setChatFlow(resetFlow);
  }, []);

  const handleRestoreData = useCallback(
    (restoredCustomers: Customer[], restoredEntries: LedgerEntry[], restoredShop?: ShopDetails) => {
      applyRestoredBackup(restoredCustomers, restoredEntries, restoredShop);
      const resetFlow = { pending: null, failureCount: 0 };
      chatFlowRef.current = resetFlow;
      setChatFlow(resetFlow);
    },
    [],
  );

  const handleClearData = useCallback(() => {
    clearLedgerInStore();
    const resetFlow = { pending: null, failureCount: 0 };
    chatFlowRef.current = resetFlow;
    setChatFlow(resetFlow);
  }, []);

  const handleEditEntry = useCallback(
    (entryId: string, goodsAmount: number, paidAmount: number) => {
      const res = editStoreEntry(entryId, { goodsAmount, paidAmount });
      if (!res.ok) {
        return { ok: false, errorHi: res.errorHi, errorRoman: res.errorRoman };
      }
      return { ok: true };
    },
    [],
  );

  const handleDeleteEntry = useCallback((entryId: string) => {
    deleteStoreEntry(entryId);
  }, []);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-avatar" aria-hidden="true">
          मु
        </div>
        <div className="header-titles">
          <div className="header-title-hi">बोलो मुनीम • Bolo Muneem</div>
          <div className="header-subtitle">आवाज़ से उधार खाता • Awaaz se Udhaar Khata</div>
        </div>
        <button
          type="button"
          className="tts-toggle-btn"
          onClick={() => {
            if (speechOn) stopSpeaking();
            setSpeechOn((prev) => !prev);
          }}
          aria-label={speechOn ? 'आवाज़ बंद करें / Mute voice' : 'आवाज़ चालू करें / Unmute voice'}
        >
          {speechOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
          <span>{speechOn ? 'आवाज़ ON' : 'आवाज़ OFF'}</span>
        </button>
      </header>

      <nav className="tab-bar" aria-label="मुख्य टैब">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'chat' ? 'active' : ''}`}
          onClick={() => setActiveTab('chat')}
        >
          <span className="tab-label-hi">
            <MessageSquare size={17} /> बात करें
          </span>
          <span className="tab-label-roman">Chat (Bolkar Likhein)</span>
        </button>

        <button
          type="button"
          className={`tab-btn ${activeTab === 'ledger' ? 'active' : ''}`}
          onClick={() => {
            stopSpeaking();
            setActiveTab('ledger');
          }}
        >
          <span className="tab-label-hi">
            <BookOpen size={17} /> खाता
          </span>
          <span className="tab-label-roman">Ledger (Dekhein)</span>
        </button>
      </nav>

      {activeTab === 'chat' ? (
        <ChatView
          messages={messages}
          voiceSupported={voiceSupported}
          isListening={isListening}
          interimText={interimText}
          audioLevel={audioLevel}
          noiseWarning={noiseWarning}
          onToggleMic={() => {
            setNoiseWarning(false);
            toggleListening();
          }}
          onSendText={(text) => {
            setNoiseWarning(false);
            void processTranscript(text, false, 0.95);
          }}
          onActionClick={handleActionClick}
          onDismissNoise={() => setNoiseWarning(false)}
        />
      ) : (
        <LedgerView
          onLoadSampleData={handleLoadSampleData}
          onClearData={handleClearData}
          onEditEntry={handleEditEntry}
          onDeleteEntry={handleDeleteEntry}
          onRestoreData={handleRestoreData}
        />
      )}

      {fallbackConfig.open && (
        <FallbackPicker
          customers={customers}
          initialCustomerId={fallbackConfig.customerId}
          initialMode={fallbackConfig.mode}
          bannerHi={fallbackConfig.bannerHi}
          bannerRoman={fallbackConfig.bannerRoman}
          onSubmit={handleFallbackSubmit}
          onClose={() => setFallbackConfig({ open: false })}
        />
      )}
    </div>
  );
};

export default App;
