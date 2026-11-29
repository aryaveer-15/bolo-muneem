import React, { useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Database,
  Lock,
  MessageCircle,
  Trash2,
} from 'lucide-react';
import { Customer, LedgerEntry } from '../types';
import {
  buildWhatsAppReminderUrl,
  getCustomerHistory,
  getOverdueDaysForCustomer,
} from '../services/ledgerStore';
import { formatEntryDate } from '../utils/dateFormat';
import { formatRupees } from '../services/chatEngine';

interface LedgerViewProps {
  customers: Customer[];
  entries: LedgerEntry[];
  onLoadSampleData: () => void;
  onClearData: () => void;
}

export const LedgerView: React.FC<LedgerViewProps> = ({
  customers,
  entries,
  onLoadSampleData,
  onClearData,
}) => {
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId) ?? null;
  const totalOutstanding = customers.reduce((sum, c) => sum + Math.max(0, c.balance), 0);
  const overdueCount = customers.filter(
    (c) => c.balance > 0 && getOverdueDaysForCustomer(c, entries) > 30,
  ).length;

  if (selectedCustomer) {
    const history = getCustomerHistory(entries, selectedCustomer.id, 50);
    return (
      <div className="ledger-body">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <button
            type="button"
            className="ledger-back-btn"
            onClick={() => setSelectedCustomerId(null)}
          >
            <ArrowLeft size={20} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>सभी ग्राहक</div>
              <div style={{ fontSize: 11 }}>Sabhi Grahak (Back)</div>
            </div>
          </button>

          <span className="readonly-pill">
            <Lock size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />
            सिर्फ देखने के लिए • Read-Only
          </span>
        </div>

        <div className="ledger-summary">
          <div>
            <div style={{ fontSize: 21, fontWeight: 700 }}>{selectedCustomer.nameHi}</div>
            <div style={{ fontSize: 13, opacity: 0.9 }}>{selectedCustomer.name}</div>
            {typeof selectedCustomer.creditLimit === 'number' &&
              selectedCustomer.creditLimit > 0 && (
                <div style={{ fontSize: 12, marginTop: 4, opacity: 0.95 }}>
                  लिमिट / Limit: ₹{formatRupees(selectedCustomer.creditLimit)}
                </div>
              )}
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 12, opacity: 0.88 }}>
              {selectedCustomer.balance < 0 ? 'एडवांस जमा / Advance' : 'कुल बाकी / Kul Baaki'}
            </div>
            <div style={{ fontSize: 24, fontWeight: 700 }}>
              ₹{formatRupees(Math.abs(selectedCustomer.balance))}
            </div>
          </div>
        </div>

        {selectedCustomer.balance > 0 && (
          <a
            href={buildWhatsAppReminderUrl(selectedCustomer, 'Dukaan')}
            target="_blank"
            rel="noopener noreferrer"
            className="remind-btn"
            style={{ alignSelf: 'flex-start', padding: '10px 16px', fontSize: 15 }}
          >
            <MessageCircle size={18} />
            <span>
              <strong>याद दिलाएँ</strong> • Yaad dilayein / Remind
            </span>
          </a>
        )}

        <div style={{ padding: '4px 2px' }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>लेन-देन का इतिहास</div>
          <div style={{ fontSize: 12, color: 'var(--wa-subtext)' }}>
            Entry History (Newest first)
          </div>
        </div>

        {history.length === 0 ? (
          <div className="ledger-card" style={{ cursor: 'default' }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 600 }}>अभी कोई एंट्री नहीं है।</div>
              <div style={{ fontSize: 12, color: 'var(--wa-subtext)' }}>
                Abhi koi entry nahi hai.
              </div>
            </div>
          </div>
        ) : (
          history.map((entry) => {
            const dt = formatEntryDate(entry.timestamp);
            const isPaymentOnly = entry.type === 'payment';
            return (
              <div
                key={entry.id}
                className="ledger-card"
                style={{ cursor: 'default', alignItems: 'flex-start' }}
              >
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700 }}>{dt.hi}</div>
                  <div style={{ fontSize: 12, color: 'var(--wa-subtext)' }}>{dt.roman}</div>
                  <div style={{ fontSize: 14, marginTop: 4 }}>
                    {entry.goodsAmount > 0 && (
                      <span>सामान: ₹{formatRupees(entry.goodsAmount)} </span>
                    )}
                    {entry.paidAmount > 0 && (
                      <span>• दिए: ₹{formatRupees(entry.paidAmount)}</span>
                    )}
                  </div>
                  {entry.note && (
                    <div style={{ fontSize: 12, color: 'var(--wa-subtext)', marginTop: 2 }}>
                      {entry.note}
                    </div>
                  )}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div
                    className={`amount-badge ${isPaymentOnly ? 'payment' : ''}`}
                    style={{ fontSize: 18 }}
                  >
                    {entry.netChange >= 0 ? '+' : '-'}₹
                    {formatRupees(Math.abs(entry.netChange))}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--wa-subtext)' }}>
                    {isPaymentOnly ? 'जमा / Payment' : 'सामान / Saaman'}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    );
  }

  const sortedCustomers = [...customers].sort((a, b) => b.balance - a.balance);

  return (
    <div className="ledger-body">
      <div className="ledger-summary">
        <div>
          <div style={{ fontSize: 13, opacity: 0.9 }}>कुल उधार बाकी • Total Udhaar</div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 2 }}>
            ₹{formatRupees(totalOutstanding)}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 13, opacity: 0.9 }}>30+ दिन बाकी</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
            {overdueCount} ग्राहक
          </div>
          <div style={{ fontSize: 11, opacity: 0.85 }}>{overdueCount} overdue</div>
        </div>
      </div>

      <div className="ledger-tools-row">
        <button
          type="button"
          className="ledger-tool-btn sample"
          onClick={() => {
            setConfirmClear(false);
            setSelectedCustomerId(null);
            onLoadSampleData();
          }}
        >
          <Database size={16} />
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 700 }}>सैंपल डेटा</div>
            <div style={{ fontSize: 11 }}>Sample data</div>
          </div>
        </button>

        <button
          type="button"
          className="ledger-tool-btn clear"
          onClick={() => setConfirmClear(true)}
        >
          <Trash2 size={16} />
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 700 }}>डेटा साफ़ करें</div>
            <div style={{ fontSize: 11 }}>Clear data</div>
          </div>
        </button>
      </div>

      {confirmClear && (
        <div className="clear-confirm-box" role="alert">
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--danger)' }}>
            पक्का सारा डेटा हटा दें?
          </div>
          <div style={{ fontSize: 12, color: 'var(--wa-subtext)', marginTop: 2 }}>
            Pakka sara data saaf kar dein? (All customers & entries will be cleared)
          </div>
          <div className="actions-wrap" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="action-btn cancel"
              style={{ minHeight: 44 }}
              onClick={() => {
                setConfirmClear(false);
                setSelectedCustomerId(null);
                onClearData();
              }}
            >
              <span className="action-hi">हाँ, हटाएँ</span>
              <span className="action-roman">Haan, Clear</span>
            </button>
            <button
              type="button"
              className="action-btn choice"
              style={{ minHeight: 44 }}
              onClick={() => setConfirmClear(false)}
            >
              <span className="action-hi">नहीं</span>
              <span className="action-roman">Nahi</span>
            </button>
          </div>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '2px 2px',
        }}
      >
        <div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>ग्राहक सूची (इतिहास देखने के लिए दबाएँ)</div>
          <div style={{ fontSize: 12, color: 'var(--wa-subtext)' }}>
            Customers (Tap for entry history • Read-only)
          </div>
        </div>
      </div>

      {sortedCustomers.length === 0 ? (
        <div className="ledger-card" style={{ cursor: 'default', flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>खाता खाली है।</div>
          <div style={{ fontSize: 12.5, color: 'var(--wa-subtext)' }}>
            Khata khaali hai. Upar "Sample data" dabayein ya Chat mein bolkar naya naam jodein.
          </div>
        </div>
      ) : (
        sortedCustomers.map((cust) => {
          const dt = formatEntryDate(cust.lastEntryDate);
          const days = getOverdueDaysForCustomer(cust, entries);
          const isOverdue = cust.balance > 0 && days > 30;
          const overLimit =
            typeof cust.creditLimit === 'number' &&
            cust.creditLimit > 0 &&
            cust.balance > cust.creditLimit;

          return (
            <div key={cust.id} className="ledger-card-wrap">
              <button
                type="button"
                className="ledger-card-main"
                onClick={() => setSelectedCustomerId(cust.id)}
              >
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontSize: 18, fontWeight: 700 }}>{cust.nameHi}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--wa-subtext)' }}>{cust.name}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--wa-subtext)', marginTop: 4 }}>
                    आखिरी एंट्री: {dt.hi}
                  </div>
                  <div style={{ fontSize: 11, color: '#78909c' }}>Last entry: {dt.roman}</div>
                  {typeof cust.creditLimit === 'number' && cust.creditLimit > 0 && (
                    <div
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        marginTop: 3,
                        color: overLimit ? 'var(--danger)' : 'var(--wa-teal-dark)',
                      }}
                    >
                      लिमिट / Limit: ₹{formatRupees(cust.creditLimit)}
                      {overLimit ? ' (पार / Exceeded)' : ''}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ textAlign: 'right' }}>
                    <div
                      style={{
                        fontSize: 20,
                        fontWeight: 700,
                        color: cust.balance > 0 ? 'var(--danger)' : '#1b5e20',
                      }}
                    >
                      {cust.balance < 0
                        ? `एडवांस ₹${formatRupees(Math.abs(cust.balance))}`
                        : `₹${formatRupees(cust.balance)}`}
                    </div>
                    {isOverdue && (
                      <span className="days-pill" style={{ display: 'inline-block' }}>
                        {days} दिन / {days}d
                      </span>
                    )}
                  </div>
                  <ChevronRight size={20} color="#64748b" />
                </div>
              </button>

              {cust.balance > 0 && (
                <div className="ledger-card-footer">
                  <a
                    href={buildWhatsAppReminderUrl(cust, 'Dukaan')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="remind-btn"
                  >
                    <MessageCircle size={16} />
                    <span>याद दिलाएँ / Yaad dilayein • Remind</span>
                  </a>
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
};
