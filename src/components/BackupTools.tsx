import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Download, FileSpreadsheet, Upload } from 'lucide-react';
import type { Customer, LedgerEntry, ShopDetails } from '../types';
import { loadShopDetails } from '../utils/shopDetails';
import {
  BackupPreview,
  MAX_BACKUP_FILE_BYTES,
  buildLedgerCsv,
  createBackupPayload,
  getBackupFilename,
  getCsvFilename,
  getLastBackupAt,
  setLastBackupAt,
  shouldShowBackupReminder,
  subscribeLastBackup,
  validateAndParseBackup,
} from '../utils/backupRestore';

function downloadBlobFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function triggerJsonBackupDownload(
  customers: Customer[],
  entries: LedgerEntry[],
): void {
  const now = new Date();
  const shop = loadShopDetails();
  const payload = createBackupPayload(customers, entries, now, shop);
  downloadBlobFile(
    getBackupFilename(now),
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8',
  );
  setLastBackupAt(payload.exportedAt);
}

function formatBackupTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

interface BackupReminderBannerProps {
  customers: Customer[];
  entries: LedgerEntry[];
}

export const BackupReminderBanner: React.FC<BackupReminderBannerProps> = ({
  customers,
  entries,
}) => {
  const [lastBackupAt, setLastBackupState] = useState<string | null>(() => getLastBackupAt());

  useEffect(() => {
    return subscribeLastBackup((iso) => {
      setLastBackupState(iso);
    });
  }, []);

  if (!shouldShowBackupReminder(entries, lastBackupAt)) {
    return null;
  }

  return (
    <div className="backup-reminder-banner" role="status">
      <div className="backup-reminder-text">
        <strong>बैकअप लें — डेटा सिर्फ़ इस फ़ोन में है</strong>
        <span>Take a backup, data is only on this phone</span>
      </div>
      <button
        type="button"
        className="backup-reminder-btn"
        style={{ minHeight: 48, minWidth: 0 }}
        onClick={() => triggerJsonBackupDownload(customers, entries)}
      >
        <Download size={18} style={{ flexShrink: 0 }} />
        <div style={{ minWidth: 0, textAlign: 'left' }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.25 }}>
            बैकअप डाउनलोड करें
          </div>
          <div style={{ fontSize: 11, fontWeight: 500, opacity: 0.85, lineHeight: 1.25 }}>
            Download backup
          </div>
        </div>
      </button>
    </div>
  );
};

interface BackupToolsSectionProps {
  customers: Customer[];
  entries: LedgerEntry[];
  onRestoreData: (customers: Customer[], entries: LedgerEntry[], shop?: ShopDetails) => void;
}

export const BackupToolsSection: React.FC<BackupToolsSectionProps> = ({
  customers,
  entries,
  onRestoreData,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [restoreError, setRestoreError] = useState<{ hi: string; roman: string } | null>(null);
  const [pendingRestore, setPendingRestore] = useState<{
    preview: BackupPreview;
    customers: Customer[];
    entries: LedgerEntry[];
    shop?: ShopDetails;
  } | null>(null);

  const handleDownloadBackup = () => {
    setRestoreError(null);
    triggerJsonBackupDownload(customers, entries);
  };

  const handleExportCsv = () => {
    const csv = buildLedgerCsv(customers, entries);
    downloadBlobFile(getCsvFilename(), csv, 'text/csv;charset=utf-8');
  };

  const handleOpenFilePicker = () => {
    setRestoreError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) {
      return;
    }

    setRestoreError(null);
    setPendingRestore(null);

    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setRestoreError({
        hi: 'फ़ाइल 5 MB से बड़ी है। कृपया सही बैकअप फ़ाइल चुनें।',
        roman: 'File 5 MB se badi hai. Kripya sahi backup file chunein.',
      });
      return;
    }

    try {
      const rawText = await file.text();
      const parsed = validateAndParseBackup(rawText, file.size);
      if (!parsed.ok) {
        setRestoreError({ hi: parsed.errorHi, roman: parsed.errorRoman });
        return;
      }
      setPendingRestore({
        preview: parsed.preview,
        customers: parsed.customers,
        entries: parsed.entries,
        shop: parsed.shop,
      });
    } catch {
      setRestoreError({
        hi: 'फ़ाइल पढ़ी नहीं जा सकी। कृपया दूसरी फ़ाइल चुनें।',
        roman: 'File padhi nahi ja saki. Kripya doosri file chunein.',
      });
    }
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore) return;
    onRestoreData(pendingRestore.customers, pendingRestore.entries, pendingRestore.shop);
    setPendingRestore(null);
    setRestoreError(null);
  };

  const handleCancelRestore = () => {
    setPendingRestore(null);
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />

      <div className="ledger-tools-row">
        <button
          type="button"
          className="ledger-tool-btn backup"
          style={{ minHeight: 48, minWidth: 0 }}
          onClick={handleDownloadBackup}
        >
          <Download size={18} style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0, textAlign: 'left' }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.25 }}>
              बैकअप डाउनलोड करें
            </div>
            <div style={{ fontSize: 11, fontWeight: 500, opacity: 0.85, lineHeight: 1.25 }}>
              Download backup
            </div>
          </div>
        </button>

        <button
          type="button"
          className="ledger-tool-btn restore"
          style={{ minHeight: 48, minWidth: 0 }}
          onClick={handleOpenFilePicker}
        >
          <Upload size={18} style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0, textAlign: 'left' }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.25 }}>
              बैकअप से वापस लाएँ
            </div>
            <div style={{ fontSize: 11, fontWeight: 500, opacity: 0.85, lineHeight: 1.25 }}>
              Restore from backup
            </div>
          </div>
        </button>

        <button
          type="button"
          className="ledger-tool-btn csv"
          style={{ minHeight: 48, minWidth: 0 }}
          onClick={handleExportCsv}
        >
          <FileSpreadsheet size={18} style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0, textAlign: 'left' }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.25 }}>
              हिसाब CSV
            </div>
            <div style={{ fontSize: 11, fontWeight: 500, opacity: 0.85, lineHeight: 1.25 }}>
              Export CSV
            </div>
          </div>
        </button>
      </div>

      {restoreError && (
        <div className="backup-error-box" role="alert">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
            <AlertTriangle size={18} />
            <span>{restoreError.hi}</span>
          </div>
          <div style={{ fontSize: 12.5 }}>{restoreError.roman}</div>
          <button
            type="button"
            className="action-btn secondary"
            style={{ minHeight: 48 }}
            onClick={() => setRestoreError(null)}
          >
            <div className="btn-bilingual">
              <strong>ठीक है</strong>
              <span>OK</span>
            </div>
          </button>
        </div>
      )}

      {pendingRestore && (
        <div className="backup-preview-box">
          <div className="backup-preview-meta">
            <div>
              <strong>ग्राहक / Customers:</strong> {pendingRestore.preview.customerCount}
            </div>
            <div>
              <strong>एंट्री / Entries:</strong> {pendingRestore.preview.entryCount}
            </div>
            <div>
              <strong>बैकअप तारीख़ / Backup date:</strong>{' '}
              {formatBackupTimestamp(pendingRestore.preview.exportedAt)}
            </div>
          </div>

          <div style={{ fontWeight: 700, fontSize: 14 }}>
            मौजूदा डेटा बदल जाएगा। जारी रखें?
            <div style={{ fontSize: 12.5, fontWeight: 500 }}>
              Current data will be replaced. Continue?
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="action-btn confirm"
              style={{ flex: 1, minHeight: 48 }}
              onClick={handleConfirmRestore}
            >
              <div className="btn-bilingual">
                <strong>बदलें</strong>
                <span>Replace</span>
              </div>
            </button>
            <button
              type="button"
              className="action-btn secondary"
              style={{ flex: 1, minHeight: 48 }}
              onClick={handleCancelRestore}
            >
              <div className="btn-bilingual">
                <strong>रद्द करें</strong>
                <span>Cancel</span>
              </div>
            </button>
          </div>
        </div>
      )}
    </>
  );
};
