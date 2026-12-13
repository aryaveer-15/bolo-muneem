import React, { useEffect, useRef, useState } from 'react';
import { CheckCheck, Delete, Mic, Send, Square, Volume2, AlertTriangle } from 'lucide-react';
import { ChatActionButton, ChatMessage } from '../types';
import { formatChatTime, formatEntryDate } from '../utils/dateFormat';
import { formatRupees } from '../services/chatEngine';
import { speakHindi } from '../services/speechService';

const InlineAmountNumpad: React.FC<{
  allowZero?: boolean;
  onSubmitAmount: (amount: number) => void;
}> = ({ allowZero = false, onSubmitAmount }) => {
  const [digits, setDigits] = useState('');
  const val = parseInt(digits || '0', 10);

  return (
    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid #e2e8f0' }}>
      <div className="numpad-display" style={{ fontSize: 22, padding: '6px 10px', marginBottom: 8 }}>
        ₹ {digits || '0'}
      </div>
      <div className="numpad-grid" style={{ gap: 6 }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button
            key={d}
            type="button"
            className="numpad-key"
            style={{ minHeight: 44, fontSize: 19 }}
            onClick={() => setDigits((p) => (p.length >= 6 ? p : p === '0' ? d : p + d))}
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          className="numpad-key"
          style={{ minHeight: 44, fontSize: 13, color: '#b71c1c' }}
          onClick={() => setDigits('')}
        >
          साफ़ / C
        </button>
        <button
          type="button"
          className="numpad-key"
          style={{ minHeight: 44, fontSize: 19 }}
          onClick={() => setDigits((p) => (p.length >= 6 ? p : p === '0' ? '0' : p + '0'))}
        >
          0
        </button>
        <button
          type="button"
          className="numpad-key"
          style={{ minHeight: 44 }}
          aria-label="मिटाएँ / Backspace"
          onClick={() => setDigits((p) => p.slice(0, -1))}
        >
          <Delete size={18} style={{ verticalAlign: 'middle' }} />
        </button>
      </div>
      <button
        type="button"
        className="action-btn confirm"
        disabled={allowZero ? val < 0 : val <= 0}
        onClick={() => (allowZero ? val >= 0 : val > 0) && onSubmitAmount(val)}
        style={{ width: '100%', minHeight: 46, marginTop: 8 }}
      >
        <span className="action-hi">रकम चुनें (₹{val})</span>
        <span className="action-roman">Rakam chunein</span>
      </button>
    </div>
  );
};

interface ChatViewProps {
  messages: ChatMessage[];
  voiceSupported: boolean;
  isListening: boolean;
  interimText: string;
  audioLevel: number;
  noiseWarning: boolean;
  onToggleMic: () => void;
  onSendText: (text: string) => void;
  onActionClick: (messageId: string, action: ChatActionButton) => void;
  onDismissNoise: () => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  voiceSupported,
  isListening,
  interimText,
  audioLevel,
  noiseWarning,
  onToggleMic,
  onSendText,
  onActionClick,
  onDismissNoise,
}) => {
  const [typedText, setTypedText] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, interimText, isListening]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = typedText.trim();
    if (!trimmed) return;
    setTypedText('');
    onSendText(trimmed);
  };

  return (
    <>
      <div className="chat-body" role="log" aria-live="polite">
        {messages.map((msg) => (
          <div key={msg.id} className={`bubble-row ${msg.sender}`}>
            <div className={`bubble ${msg.sender}`}>
              <div className="bubble-hi">{msg.textHi}</div>
              {msg.textRoman && msg.textRoman !== msg.textHi && (
                <div className="bubble-roman">{msg.textRoman}</div>
              )}

              {msg.errorCode && (
                <div className="bubble-error-code">कोड: {msg.errorCode}</div>
              )}

              {msg.isPrivateBalance && msg.speakText && (
                <button
                  type="button"
                  className="sunein-btn"
                  onClick={() => speakHindi(msg.speakText!)}
                >
                  <Volume2 size={20} />
                  <span className="sunein-btn-text">
                    <span className="sunein-hi">सुनें</span>
                    <span className="sunein-roman">Sunein (Tap to hear)</span>
                  </span>
                </button>
              )}

              {msg.overdueItems && msg.overdueItems.length > 0 && (
                <div className="list-cards">
                  {msg.overdueItems.map((item) => (
                    <div key={item.customerId} className="list-card">
                      <div className="list-card-left">
                        <span className="list-card-title">{item.nameHi}</span>
                        <span className="list-card-sub">{item.name}</span>
                      </div>
                      <div className="list-card-right">
                        <span className="amount-badge">₹{formatRupees(item.amount)}</span>
                        <span className="days-pill">
                          {item.daysPending} दिन / {item.daysPending} days
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {msg.historyItems && msg.historyItems.length > 0 && (
                <div className="list-cards">
                  {msg.historyItems.map((entry) => {
                    const dt = formatEntryDate(entry.timestamp);
                    const isPaymentOnly = entry.type === 'payment';
                    return (
                      <div key={entry.id} className="list-card">
                        <div className="list-card-left">
                          <span className="list-card-title">{dt.hi}</span>
                          <span className="list-card-sub">
                            {dt.roman}
                            {entry.goodsAmount > 0 && entry.paidAmount > 0
                              ? ` • सामान ₹${formatRupees(entry.goodsAmount)}, दिए ₹${formatRupees(
                                  entry.paidAmount,
                                )}`
                              : entry.goodsAmount > 0
                                ? ' • सामान उधार (Saaman)'
                                : ' • पैसे जमा (Jama)'}
                          </span>
                        </div>
                        <div className="list-card-right">
                          <span className={`amount-badge ${isPaymentOnly ? 'payment' : ''}`}>
                            {entry.netChange >= 0 ? '+' : '-'}₹
                            {formatRupees(Math.abs(entry.netChange))}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {msg.actions && msg.actions.length > 0 && (
                <div className="actions-wrap">
                  {msg.actions.map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      disabled={Boolean(msg.actionsConsumed)}
                      className={`action-btn ${act.variant}`}
                      onClick={() => onActionClick(msg.id, act)}
                    >
                      <span className="action-hi">{act.labelHi}</span>
                      <span className="action-roman">{act.labelRoman}</span>
                    </button>
                  ))}
                </div>
              )}

              {msg.actionsCancelled && (
                <div style={{ marginTop: 6, fontSize: 12, fontWeight: 600, color: '#991b1b' }}>
                  रद्द किया गया • Cancelled
                </div>
              )}

              {msg.showInlineNumpad && !msg.actionsConsumed && (
                <InlineAmountNumpad
                  allowZero={Boolean(msg.allowZeroNumpad)}
                  onSubmitAmount={(amt) =>
                    onActionClick(msg.id, {
                      id: `numpad-${amt}`,
                      labelHi: `₹${formatRupees(amt)}`,
                      labelRoman: `${amt} rupaye`,
                      variant: 'choice',
                      payload: { type: 'pick_amount', value: String(amt) },
                    })
                  }
                />
              )}

              <div className="bubble-meta">
                {msg.isVoice && <Mic size={12} />}
                <span>{formatChatTime(msg.timestamp)}</span>
                {msg.sender === 'user' && <CheckCheck size={14} color="#53bdeb" />}
              </div>
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {noiseWarning && (
        <div className="noise-banner" role="alert" onClick={onDismissNoise}>
          <AlertTriangle size={22} />
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>शोर ज़्यादा है, फ़ोन पास लाएँ।</div>
            <div style={{ fontSize: 12 }}>Shor zyada hai, phone paas laayein.</div>
          </div>
        </div>
      )}

      {isListening && (
        <div className="listening-banner">
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 14, color: '#075e54' }}>
              सुन रहे हैं... (बोलें) • Sun rahe hain...
            </div>
            <div style={{ fontSize: 15, color: '#111b21', marginTop: 2 }}>
              {interimText || 'माइक में साफ़ बोलें...'}
            </div>
          </div>
        </div>
      )}

      <footer className="chat-footer">
        <form className="type-row" onSubmit={handleSubmit}>
          <input
            type="text"
            className="type-input"
            value={typedText}
            onChange={(e) => setTypedText(e.target.value)}
            placeholder="लिखकर भेजें... / Type instead"
            aria-label="लिखकर भेजें / Type instead"
          />
          <button
            type="submit"
            className="send-btn"
            disabled={!typedText.trim()}
            aria-label="भेजें / Send"
          >
            <Send size={20} />
          </button>
        </form>

        <div className="mic-area">
          {!voiceSupported ? (
            <div className="voice-unsupported-notice" role="status">
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                इस ब्राउज़र में बोलने की सुविधा नहीं है। ऊपर लिखकर भेजें।
              </div>
              <div style={{ fontSize: 11.5, opacity: 0.9 }}>
                Voice not supported in this browser — type above to use all features.
              </div>
            </div>
          ) : (
            <>
              <div className="mic-wrapper">
                {isListening && (
                  <div
                    className="mic-pulse-ring"
                    style={{
                      transform: `scale(${1 + Math.min(0.65, audioLevel * 0.7)})`,
                    }}
                  />
                )}
                <button
                  type="button"
                  className={`mic-btn ${isListening ? 'listening' : ''}`}
                  onClick={onToggleMic}
                  aria-label={isListening ? 'रोकें / Stop' : 'बोलें / Speak'}
                >
                  {isListening ? <Square size={30} fill="#ffffff" /> : <Mic size={34} />}
                </button>
              </div>
              <div className="mic-caption">
                <div className="mic-caption-hi">
                  {isListening ? 'रोकने के लिए दबाएँ' : 'बोलने के लिए दबाएँ'}
                </div>
                <div className="mic-caption-roman">
                  {isListening
                    ? 'Tap to stop (auto-stops on 2s silence)'
                    : 'Tap to speak (Hinglish / Hindi)'}
                </div>
              </div>
            </>
          )}
        </div>
      </footer>
    </>
  );
};
