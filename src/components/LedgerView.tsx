import React, { useEffect, useState } from 'react';
import { BackupReminderBanner, BackupToolsSection } from './BackupTools';
import { ShopDetailsCard } from './ShopDetailsCard';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Database,
  Delete,
  FileText,
  MessageCircle,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { Customer, LedgerEntry, ShopDetails } from '../types';
import {
  getCustomerHistory,
  getLedgerSummary,
  getOverdueDaysForCustomer,
  validateEntryAmounts,
} from '../services/ledgerStore';
import { useLedgerStore } from '../hooks/useLedgerStore';
import { formatEntryDate } from '../utils/dateFormat';
import { subscribeShopDetails } from '../utils/shopDetails';
import { buildCustomerWhatsAppUrl, WhatsAppShareKind } from '../utils/whatsappShare';

function formatRupees(n: number): string {
  return Math.round(n).toLocaleString('en-IN');
}

interface LedgerViewProps {
  onLoadSampleData: () => void;
  onClearData: () => void;
  onEditEntry: (
    entryId: string,
    goodsAmount: number,
    paidAmount: number,
  ) => { ok: boolean; errorHi?: string; errorRoman?: string };
  onDeleteEntry: (entryId: string) => void;
  onRestoreData: (customers: Customer[], entries: LedgerEntry[], shop?: ShopDetails) => void;
}

type SheetStep = 'overview' | 'edit' | 'delete_confirm';

export const LedgerView: React.FC<LedgerViewProps> = ({
  onLoadSampleData,
  onClearData,
  onEditEntry,
  onDeleteEntry,
  onRestoreData,
}) => {
  const { customers, entries } = useLedgerStore();
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [, setShopRevision] = useState(0);

  useEffect(() => {
    return subscribeShopDetails(() => {
      setShopRevision((rev) => rev + 1);
    });
  }, []);

  const refreshShareHrefOnPress = (
    e: React.MouseEvent<HTMLAnchorElement>,
    kind: WhatsAppShareKind,
    customer: Customer,
  ) => {
    e.currentTarget.href = buildCustomerWhatsAppUrl(kind, customer, entries);
  };

  // Entry edit / delete bottom sheet state
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);
  const [sheetStep, setSheetStep] = useState<SheetStep>('overview');
  const [goodsInput, setGoodsInput] = useState<string>('0');
  const [paidInput, setPaidInput] = useState<string>('0');
  const [activeField, setActiveField] = useState<'goods' | 'paid'>('goods');
  const [editError, setEditError] = useState<{ hi: string; roman: string } | null>(null);
  const [editSuccessVisible, setEditSuccessVisible] = useState(false);

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId) ?? null;
  const activeEntry = activeEntryId ? entries.find((e) => e.id === activeEntryId) ?? null : null;
  const { totalOutstanding, overdueCount } = getLedgerSummary(customers, entries);

  useEffect(() => {
    if (selectedCustomerId !== null && !selectedCustomer) {
      setSelectedCustomerId(null);
      setActiveEntryId(null);
      setSheetStep('overview');
      setEditError(null);
      setEditSuccessVisible(false);
    }
  }, [selectedCustomerId, selectedCustomer]);

  useEffect(() => {
    if (activeEntryId !== null && !activeEntry) {
      setActiveEntryId(null);
      setSheetStep('overview');
      setEditError(null);
    }
  }, [activeEntryId, activeEntry]);

  const openEntrySheet = (entry: LedgerEntry) => {
    setActiveEntryId(entry.id);
    setSheetStep('overview');
    setGoodsInput(String(entry.goodsAmount));
    setPaidInput(String(entry.paidAmount));
    setActiveField('goods');
    setEditError(null);
  };

  const closeEntrySheet = () => {
    setActiveEntryId(null);
    setSheetStep('overview');
    setEditError(null);
  };

  const handlePadDigit = (d: string) => {
    setEditError(null);
    const updater = (prev: string) => {
      if (prev.length >= 6) return prev;
      if (prev === '0') return d;
      return prev + d;
    };
    if (activeField === 'goods') setGoodsInput(updater);
    else setPaidInput(updater);
  };

  const handlePadBackspace = () => {
    setEditError(null);
    const updater = (prev: string) => (prev.length <= 1 ? '0' : prev.slice(0, -1));
    if (activeField === 'goods') setGoodsInput(updater);
    else setPaidInput(updater);
  };

  const handlePadClear = () => {
    setEditError(null);
    if (activeField === 'goods') setGoodsInput('0');
    else setPaidInput('0');
  };

  const handleSaveEdit = () => {
    if (!activeEntry) return;
    const gTrim = goodsInput.trim();
    const pTrim = paidInput.trim();
    const gNum = gTrim === '' ? 0 : Number(gTrim);
    const pNum = pTrim === '' ? 0 : Number(pTrim);

    const check = validateEntryAmounts(gNum, pNum);
    if (!check.valid) {
      setEditError({
        hi: check.errorHi ?? 'यह सही नहीं लग रहा',
        roman: check.errorRoman ?? 'Yeh sahi nahi lag raha',
      });
      return;
    }

    const res = onEditEntry(activeEntry.id, gNum, pNum);
    if (!res.ok) {
      setEditError({
        hi: res.errorHi ?? 'यह सही नहीं लग रहा',
        roman: res.errorRoman ?? 'Yeh sahi nahi lag raha',
      });
      return;
    }

    closeEntrySheet();
    setEditSuccessVisible(true);
    window.setTimeout(() => setEditSuccessVisible(false), 3500);
  };

  const handleConfirmDelete = () => {
    if (!activeEntry) return;
    onDeleteEntry(activeEntry.id);
    closeEntrySheet();
  };

  if (selectedCustomer) {
    const history = getCustomerHistory(entries, selectedCustomer.id, 100);
    const custOverdueDays = getOverdueDaysForCustomer(selectedCustomer, entries);
    const isCustOverdue = selectedCustomer.balance > 0 && custOverdueDays > 30;
    const overLimit =
      typeof selectedCustomer.creditLimit === 'number' &&
      selectedCustomer.creditLimit > 0 &&
      selectedCustomer.balance > selectedCustomer.creditLimit;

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
            style={{ minHeight: 48 }}
            onClick={() => {
              setEditSuccessVisible(false);
              setSelectedCustomerId(null);
            }}
          >
            <ArrowLeft size={20} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>सभी ग्राहक</div>
              <div style={{ fontSize: 11 }}>Sabhi Grahak (Back)</div>
            </div>
          </button>

          <span className="readonly-pill">
            दबाकर सुधारें • Tap entry to edit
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
                  {overLimit ? ' • पार / Exceeded' : ''}
                </div>
              )}
            {isCustOverdue && (
              <div style={{ fontSize: 12, marginTop: 3, color: '#fef08a', fontWeight: 600 }}>
                {custOverdueDays} दिन बाकी / {custOverdueDays}d overdue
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

        <div className="customer-share-actions">
          {selectedCustomer.balance > 0 && (
            <a
              href={buildCustomerWhatsAppUrl('reminder', selectedCustomer, entries)}
              onClick={(e) => refreshShareHrefOnPress(e, 'reminder', selectedCustomer)}
              target="_blank"
              rel="noopener noreferrer"
              className="remind-btn customer-share-btn"
            >
              <MessageCircle size={18} />
              <span className="customer-share-label">
                <strong>याद दिलाएँ</strong>
                <span>Yaad dilayein</span>
              </span>
            </a>
          )}
          <a
            href={buildCustomerWhatsAppUrl('statement', selectedCustomer, entries)}
            onClick={(e) => refreshShareHrefOnPress(e, 'statement', selectedCustomer)}
            target="_blank"
            rel="noopener noreferrer"
            className="statement-btn customer-share-btn"
          >
            <FileText size={18} />
            <span className="customer-share-label">
              <strong>हिसाब भेजें</strong>
              <span>Hisaab bhejein</span>
            </span>
          </a>
        </div>

        {editSuccessVisible && (
          <div className="edit-success-banner" role="status">
            <Check size={18} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>सुधार दिया</div>
              <div style={{ fontSize: 12 }}>Sudhaar diya</div>
            </div>
          </div>
        )}

        <div style={{ padding: '4px 2px' }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>लेन-देन का इतिहास</div>
          <div style={{ fontSize: 12, color: 'var(--wa-subtext)' }}>
            Entry History (Tap any entry to edit or delete)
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
          <div className="ledger-history-list">
            {history.map((entry) => {
              const dt = formatEntryDate(entry.timestamp);
              const isPaymentOnly = entry.type === 'payment';
              return (
                <button
                  key={entry.id}
                  type="button"
                  className="ledger-card ledger-entry-btn"
                  onClick={() => openEntrySheet(entry)}
                >
                  <div className="ledger-entry-content">
                    <div className="ledger-entry-date-row">
                      <span style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.3 }}>{dt.hi}</span>
                      {entry.edited && (
                        <span className="edited-tag">सुधारा गया / Edited</span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--wa-subtext)', lineHeight: 1.3 }}>
                      {dt.roman}
                    </div>
                    <div style={{ fontSize: 14, marginTop: 2, lineHeight: 1.35 }}>
                      {entry.goodsAmount > 0 && (
                        <span>सामान: ₹{formatRupees(entry.goodsAmount)} </span>
                      )}
                      {entry.paidAmount > 0 && (
                        <span>
                          {entry.goodsAmount > 0 ? '• ' : ''}दिए: ₹{formatRupees(entry.paidAmount)}
                        </span>
                      )}
                    </div>
                    {entry.note && (
                      <div className="ledger-entry-note">{entry.note}</div>
                    )}
                  </div>
                  <div className="ledger-entry-right">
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
                    <ChevronRight size={18} color="#64748b" />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {activeEntry && (
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            onClick={closeEntrySheet}
          >
            <div className="picker-sheet" onClick={(e) => e.stopPropagation()}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <div>
                  <div style={{ fontSize: 18, fontWeight: 700 }}>
                    {sheetStep === 'edit'
                      ? 'एंट्री सुधारें'
                      : sheetStep === 'delete_confirm'
                        ? 'एंट्री हटाएँ'
                        : 'एंट्री विवरण'}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--wa-subtext)' }}>
                    {sheetStep === 'edit'
                      ? 'Entry Sudharein (Edit)'
                      : sheetStep === 'delete_confirm'
                        ? 'Entry Hatayein (Delete)'
                        : 'Entry Details'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeEntrySheet}
                  aria-label="बंद करें / Close"
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: '50%',
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <X size={22} />
                </button>
              </div>

              {sheetStep === 'overview' && (
                <>
                  <div className="entry-detail-box">
                    <div style={{ fontSize: 15, fontWeight: 700 }}>
                      {formatEntryDate(activeEntry.timestamp).hi}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--wa-subtext)' }}>
                      {formatEntryDate(activeEntry.timestamp).roman}
                    </div>
                    <div className="entry-detail-grid">
                      <div>
                        <div style={{ fontSize: 12, color: 'var(--wa-subtext)' }}>
                          सामान / Goods
                        </div>
                        <div style={{ fontSize: 18, fontWeight: 700 }}>
                          ₹{formatRupees(activeEntry.goodsAmount)}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: 12, color: 'var(--wa-subtext)' }}>
                          दिए / Paid
                        </div>
                        <div style={{ fontSize: 18, fontWeight: 700, color: '#1b5e20' }}>
                          ₹{formatRupees(activeEntry.paidAmount)}
                        </div>
                      </div>
                    </div>
                    {activeEntry.note && (
                      <div style={{ fontSize: 13, marginTop: 8, color: 'var(--wa-subtext)' }}>
                        नोट / Note: {activeEntry.note}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <button
                      type="button"
                      className="action-btn choice"
                      style={{ minHeight: 56 }}
                      onClick={() => {
                        setEditError(null);
                        setSheetStep('edit');
                      }}
                    >
                      <span className="action-hi" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Pencil size={17} /> सुधारें
                      </span>
                      <span className="action-roman">Sudharein (Edit)</span>
                    </button>

                    <button
                      type="button"
                      className="action-btn cancel"
                      style={{ minHeight: 56 }}
                      onClick={() => setSheetStep('delete_confirm')}
                    >
                      <span className="action-hi" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Trash2 size={17} /> हटाएँ
                      </span>
                      <span className="action-roman">Hatayein (Delete)</span>
                    </button>
                  </div>
                </>
              )}

              {sheetStep === 'delete_confirm' && (
                <>
                  <div className="clear-confirm-box" role="alert">
                    <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--danger)' }}>
                      इस एंट्री को हटा दें?
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--wa-subtext)', marginTop: 2 }}>
                      Is entry ko hata dein?
                    </div>
                    <div style={{ fontSize: 14, marginTop: 8 }}>
                      {formatEntryDate(activeEntry.timestamp).hi} • सामान ₹
                      {formatRupees(activeEntry.goodsAmount)}, दिए ₹
                      {formatRupees(activeEntry.paidAmount)}
                    </div>
                    {activeEntry.note && (
                      <div style={{ fontSize: 12, color: 'var(--wa-subtext)', marginTop: 2 }}>
                        {activeEntry.note}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <button
                      type="button"
                      className="action-btn cancel"
                      style={{ minHeight: 54 }}
                      onClick={handleConfirmDelete}
                    >
                      <span className="action-hi">हाँ</span>
                      <span className="action-roman">Haan</span>
                    </button>
                    <button
                      type="button"
                      className="action-btn choice"
                      style={{ minHeight: 54 }}
                      onClick={() => setSheetStep('overview')}
                    >
                      <span className="action-hi">नहीं</span>
                      <span className="action-roman">Nahi</span>
                    </button>
                  </div>
                </>
              )}

              {sheetStep === 'edit' && (
                <>
                  <div style={{ fontSize: 12, color: 'var(--wa-subtext)' }}>
                    {formatEntryDate(activeEntry.timestamp).hi}
                    {activeEntry.note ? ` • ${activeEntry.note}` : ''}
                    {' — '}तारीख और नोट नहीं बदलेंगे / Date & note stay same
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <label
                      className={`edit-field-box ${activeField === 'goods' ? 'active' : ''}`}
                      onClick={() => setActiveField('goods')}
                    >
                      <span className="edit-field-label">
                        <strong>सामान (₹)</strong> • Goods
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={100000}
                        step={1}
                        value={goodsInput}
                        onFocus={() => setActiveField('goods')}
                        onChange={(e) => {
                          setEditError(null);
                          setGoodsInput(e.target.value);
                        }}
                        className="edit-number-input"
                        aria-label="सामान / Goods"
                      />
                    </label>

                    <label
                      className={`edit-field-box ${activeField === 'paid' ? 'active' : ''}`}
                      onClick={() => setActiveField('paid')}
                    >
                      <span className="edit-field-label">
                        <strong>दिए (₹)</strong> • Paid
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={100000}
                        step={1}
                        value={paidInput}
                        onFocus={() => setActiveField('paid')}
                        onChange={(e) => {
                          setEditError(null);
                          setPaidInput(e.target.value);
                        }}
                        className="edit-number-input"
                        aria-label="दिए / Paid"
                      />
                    </label>
                  </div>

                  {editError && (
                    <div className="clear-confirm-box" role="alert" style={{ padding: '8px 12px' }}>
                      <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--danger)' }}>
                        {editError.hi}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--danger)' }}>
                        {editError.roman}
                      </div>
                    </div>
                  )}

                  <div className="numpad-grid">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                      <button
                        key={d}
                        type="button"
                        className="numpad-key"
                        style={{ minHeight: 48 }}
                        onClick={() => handlePadDigit(d)}
                      >
                        {d}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="numpad-key"
                      style={{ minHeight: 48, fontSize: 15, color: '#b71c1c' }}
                      onClick={handlePadClear}
                    >
                      साफ़ / C
                    </button>
                    <button
                      type="button"
                      className="numpad-key"
                      style={{ minHeight: 48 }}
                      onClick={() => handlePadDigit('0')}
                    >
                      0
                    </button>
                    <button
                      type="button"
                      className="numpad-key"
                      style={{ minHeight: 48 }}
                      onClick={handlePadBackspace}
                      aria-label="मिटाएँ / Backspace"
                    >
                      <Delete size={20} style={{ verticalAlign: 'middle' }} />
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <button
                      type="button"
                      className="action-btn cancel"
                      style={{ minHeight: 54 }}
                      onClick={() => setSheetStep('overview')}
                    >
                      <span className="action-hi">वापस</span>
                      <span className="action-roman">Wapas (Back)</span>
                    </button>
                    <button
                      type="button"
                      className="action-btn confirm"
                      style={{ minHeight: 54 }}
                      onClick={handleSaveEdit}
                    >
                      <span className="action-hi">सहेजें</span>
                      <span className="action-roman">Save</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  const sortedCustomers = [...customers].sort((a, b) => b.balance - a.balance);

  return (
    <div className="ledger-body">
      <BackupReminderBanner customers={customers} entries={entries} />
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

      <BackupToolsSection
        customers={customers}
        entries={entries}
        onRestoreData={(restoredCustomers, restoredEntries, restoredShop) => {
          setConfirmClear(false);
          setSelectedCustomerId(null);
          setActiveEntryId(null);
          onRestoreData(restoredCustomers, restoredEntries, restoredShop);
        }}
      />

      <div className="ledger-tools-row">
        <button
          type="button"
          className="ledger-tool-btn sample"
          style={{ minHeight: 48 }}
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
          style={{ minHeight: 48 }}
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
              style={{ minHeight: 48 }}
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
              style={{ minHeight: 48 }}
              onClick={() => setConfirmClear(false)}
            >
              <span className="action-hi">नहीं</span>
              <span className="action-roman">Nahi</span>
            </button>
          </div>
        </div>
      )}

      <ShopDetailsCard />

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
            Customers (Tap for entry history)
          </div>
        </div>
      </div>

      {sortedCustomers.length === 0 ? (
        <div
          key="empty-ledger"
          className="ledger-card"
          style={{ cursor: 'default', flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}
        >
          <div style={{ fontSize: 16, fontWeight: 700 }}>खाता खाली है।</div>
          <div style={{ fontSize: 12.5, color: 'var(--wa-subtext)' }}>
            Khata khaali hai. Upar "Sample data" dabayein ya Chat mein bolkar naya naam jodein.
          </div>
        </div>
      ) : (
        <div
          key="customer-list"
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          {sortedCustomers.map((cust) => {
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
                onClick={() => {
                  setEditSuccessVisible(false);
                  setSelectedCustomerId(cust.id);
                }}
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
                    href={buildCustomerWhatsAppUrl('reminder', cust, entries)}
                    onClick={(e) => refreshShareHrefOnPress(e, 'reminder', cust)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="remind-btn"
                    style={{ minHeight: 48 }}
                  >
                    <MessageCircle size={16} />
                    <span>याद दिलाएँ / Yaad dilayein • Remind</span>
                  </a>
                </div>
              )}
            </div>
          );
        })}
        </div>
      )}
    </div>
  );
};
