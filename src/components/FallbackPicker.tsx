import React, { useState } from 'react';
import { Delete, X } from 'lucide-react';
import { Customer } from '../types';

interface FallbackPickerProps {
  customers: Customer[];
  initialCustomerId?: string;
  initialMode?: 'credit' | 'payment' | 'limit';
  bannerHi?: string;
  bannerRoman?: string;
  onSubmit: (params: {
    customer: Customer;
    mode: 'credit' | 'payment' | 'limit';
    amount: number;
  }) => void;
  onClose: () => void;
}

export const FallbackPicker: React.FC<FallbackPickerProps> = ({
  customers,
  initialCustomerId,
  initialMode = 'credit',
  bannerHi,
  bannerRoman,
  onSubmit,
  onClose,
}) => {
  const [selectedId, setSelectedId] = useState<string>(
    initialCustomerId ?? customers[0]?.id ?? '',
  );
  const [mode, setMode] = useState<'credit' | 'payment' | 'limit'>(initialMode);
  const [digits, setDigits] = useState<string>('');

  const selectedCustomer = customers.find((c) => c.id === selectedId) ?? customers[0];
  const amount = parseInt(digits || '0', 10);

  const pressDigit = (d: string) => {
    setDigits((prev) => {
      if (prev.length >= 6) return prev;
      if (prev === '0') return d;
      return prev + d;
    });
  };

  const backspace = () => {
    setDigits((prev) => prev.slice(0, -1));
  };

  const clearAll = () => {
    setDigits('');
  };

  const handleConfirm = () => {
    if (!selectedCustomer || amount <= 0) return;
    onSubmit({ customer: selectedCustomer, mode, amount });
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="picker-sheet">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>ग्राहक और रकम चुनें</div>
            <div style={{ fontSize: 12, color: 'var(--wa-subtext)' }}>
              Grahak aur rakam chunein (Name & Number Pad)
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="बंद करें / Close"
            style={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              border: '1px solid #cbd5e1',
              background: '#f8fafc',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {bannerHi && (
          <div
            style={{
              backgroundColor: 'var(--amber-bg)',
              color: 'var(--amber)',
              border: '1px solid #fcd34d',
              borderRadius: 10,
              padding: '8px 12px',
            }}
          >
            <div style={{ fontSize: 15, fontWeight: 700 }}>{bannerHi}</div>
            {bannerRoman && <div style={{ fontSize: 12 }}>{bannerRoman}</div>}
          </div>
        )}

        <div>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
            1. ग्राहक चुनें • Grahak chunein
          </div>
          <div className="picker-chips">
            {customers.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`picker-chip ${selectedId === c.id ? 'selected' : ''}`}
                onClick={() => setSelectedId(c.id)}
              >
                <span style={{ fontSize: 16, fontWeight: 700 }}>{c.nameHi}</span>
                <span style={{ fontSize: 11.5, opacity: 0.85 }}>{c.name}</span>
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
          <button
            type="button"
            className={`action-btn ${mode === 'credit' ? 'choice' : ''}`}
            style={{
              border: mode === 'credit' ? '2px solid var(--wa-teal)' : '1.5px solid #cbd5e1',
              background: mode === 'credit' ? '#e7f8ef' : '#f8fafc',
              color: 'var(--wa-text)',
              padding: '8px 6px',
            }}
            onClick={() => setMode('credit')}
          >
            <span className="action-hi" style={{ fontSize: 14 }}>सामान उधार</span>
            <span className="action-roman">Udhaar</span>
          </button>
          <button
            type="button"
            className={`action-btn ${mode === 'payment' ? 'choice' : ''}`}
            style={{
              border: mode === 'payment' ? '2px solid var(--wa-teal)' : '1.5px solid #cbd5e1',
              background: mode === 'payment' ? '#e7f8ef' : '#f8fafc',
              color: 'var(--wa-text)',
              padding: '8px 6px',
            }}
            onClick={() => setMode('payment')}
          >
            <span className="action-hi" style={{ fontSize: 14 }}>पैसे जमा</span>
            <span className="action-roman">Paid</span>
          </button>
          <button
            type="button"
            className={`action-btn ${mode === 'limit' ? 'choice' : ''}`}
            style={{
              border: mode === 'limit' ? '2px solid var(--wa-teal)' : '1.5px solid #cbd5e1',
              background: mode === 'limit' ? '#e7f8ef' : '#f8fafc',
              color: 'var(--wa-text)',
              padding: '8px 6px',
            }}
            onClick={() => setMode('limit')}
          >
            <span className="action-hi" style={{ fontSize: 14 }}>लिमिट</span>
            <span className="action-roman">Limit</span>
          </button>
        </div>

        <div className="numpad-display">₹ {digits || '0'}</div>

        <div className="numpad-grid">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              className="numpad-key"
              onClick={() => pressDigit(d)}
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            className="numpad-key"
            style={{ fontSize: 16, color: '#b71c1c' }}
            onClick={clearAll}
          >
            साफ़ / C
          </button>
          <button type="button" className="numpad-key" onClick={() => pressDigit('0')}>
            0
          </button>
          <button
            type="button"
            className="numpad-key"
            onClick={backspace}
            aria-label="मिटाएँ / Backspace"
          >
            <Delete size={22} style={{ verticalAlign: 'middle' }} />
          </button>
        </div>

        <button
          type="button"
          className="action-btn confirm"
          disabled={!selectedCustomer || amount <= 0}
          onClick={handleConfirm}
          style={{ width: '100%', minHeight: 54 }}
        >
          <span className="action-hi">आगे बढ़ें (₹{amount})</span>
          <span className="action-roman">Aage Badhein (Confirm karein)</span>
        </button>
      </div>
    </div>
  );
};
