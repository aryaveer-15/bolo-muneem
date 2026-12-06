import type { Customer, LedgerEntry, ShopDetails } from '../types';
import {
  recalculateCustomerFromEntries,
  saveLedger,
  validateEntryAmounts,
} from '../services/ledgerStore';
import { saveShopDetails, validateShopDetails } from './shopDetails';

export const BACKUP_FORMAT = 'bolo-muneem-backup';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_FILE_BYTES = 5 * 1024 * 1024;
export const LAST_BACKUP_KEY = 'bolo_muneem_last_backup_v1';
export const BACKUP_REMINDER_DAYS = 7;

export interface BackupPayload {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  customers: Customer[];
  entries: LedgerEntry[];
  shop?: ShopDetails;
}

export interface BackupPreview {
  customerCount: number;
  entryCount: number;
  exportedAt: string;
}

export type ParseBackupResult =
  | {
      ok: true;
      preview: BackupPreview;
      customers: Customer[];
      entries: LedgerEntry[];
      shop?: ShopDetails;
    }
  | {
      ok: false;
      errorHi: string;
      errorRoman: string;
    };

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidIsoDate(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && !Number.isNaN(Date.parse(value));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function formatDateYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getBackupFilename(now: Date = new Date()): string {
  return `bolo-muneem-backup-${formatDateYmd(now)}.json`;
}

export function getCsvFilename(now: Date = new Date()): string {
  return `bolo-muneem-ledger-${formatDateYmd(now)}.csv`;
}

export function createBackupPayload(
  customers: Customer[],
  entries: LedgerEntry[],
  now: Date = new Date(),
  shop?: ShopDetails,
): BackupPayload {
  const payload: BackupPayload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    customers: customers.map((c) => ({ ...c })),
    entries: entries.map((e) => ({ ...e })),
  };
  if (shop !== undefined) {
    payload.shop = {
      shopName: shop.shopName,
      upiId: shop.upiId,
    };
  }
  return payload;
}

export function getLastBackupAt(): string | null {
  if (!hasLocalStorage()) return null;
  try {
    return window.localStorage.getItem(LAST_BACKUP_KEY);
  } catch {
    return null;
  }
}

const backupListeners = new Set<(iso: string | null) => void>();

export function subscribeLastBackup(listener: (iso: string | null) => void): () => void {
  backupListeners.add(listener);
  return () => {
    backupListeners.delete(listener);
  };
}

export function setLastBackupAt(iso: string): void {
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(LAST_BACKUP_KEY, iso);
    } catch {
      // Ignore storage quota errors in restricted mode
    }
  }
  for (const listener of backupListeners) {
    listener(iso);
  }
}

export function shouldShowBackupReminder(
  entries: LedgerEntry[],
  lastBackupAt: string | null,
  now: Date = new Date(),
): boolean {
  if (entries.length === 0) return false;
  if (!lastBackupAt) return true;
  const parsed = Date.parse(lastBackupAt);
  if (Number.isNaN(parsed)) return true;
  const ageMs = now.getTime() - parsed;
  const thresholdMs = BACKUP_REMINDER_DAYS * 24 * 60 * 60 * 1000;
  return ageMs > thresholdMs;
}

export function validateAndParseBackup(
  rawText: string,
  byteSize?: number,
): ParseBackupResult {
  const actualBytes =
    byteSize !== undefined
      ? byteSize
      : typeof TextEncoder !== 'undefined'
        ? new TextEncoder().encode(rawText).length
        : rawText.length;

  if (actualBytes > MAX_BACKUP_FILE_BYTES) {
    return {
      ok: false,
      errorHi: 'फ़ाइल 5 MB से बड़ी है। कृपया सही बैकअप फ़ाइल चुनें।',
      errorRoman: 'File 5 MB se badi hai. Kripya sahi backup file chunein.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      errorHi: 'यह सही बैकअप JSON फ़ाइल नहीं है।',
      errorRoman: 'Yeh sahi backup JSON file nahi hai.',
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      errorHi: 'बैकअप फ़ाइल का फ़ॉर्मेट गलत है।',
      errorRoman: 'Backup file ka format galat hai.',
    };
  }

  if (parsed.format !== BACKUP_FORMAT) {
    return {
      ok: false,
      errorHi: 'यह बोलो मुनीम की बैकअप फ़ाइल नहीं है।',
      errorRoman: 'Yeh Bolo Muneem ki backup file nahi hai.',
    };
  }

  if (parsed.version !== BACKUP_VERSION) {
    return {
      ok: false,
      errorHi: 'इस बैकअप वर्ज़न को अभी सपोर्ट नहीं किया गया है।',
      errorRoman: 'Is backup version ko abhi support nahi kiya gaya hai.',
    };
  }

  if (!isValidIsoDate(parsed.exportedAt)) {
    return {
      ok: false,
      errorHi: 'बैकअप में तारीख़ गलत है।',
      errorRoman: 'Backup mein taarikh galat hai.',
    };
  }

  if (!Array.isArray(parsed.customers) || !Array.isArray(parsed.entries)) {
    return {
      ok: false,
      errorHi: 'बैकअप में ग्राहक या एंट्री सूची अधूरी है।',
      errorRoman: 'Backup mein customer ya entry list adhoori hai.',
    };
  }

  const cleanCustomers: Customer[] = [];
  const customerIds = new Set<string>();

  for (const item of parsed.customers) {
    if (!isPlainObject(item)) {
      return {
        ok: false,
        errorHi: 'बैकअप में ग्राहक की जानकारी गलत है।',
        errorRoman: 'Backup mein customer ki jaankari galat hai.',
      };
    }

    if (
      typeof item.id !== 'string' ||
      item.id.trim().length === 0 ||
      typeof item.name !== 'string' ||
      item.name.trim().length === 0 ||
      typeof item.nameHi !== 'string' ||
      item.nameHi.trim().length === 0 ||
      !isFiniteNumber(item.balance) ||
      !isValidIsoDate(item.lastEntryDate) ||
      !isValidIsoDate(item.createdAt)
    ) {
      return {
        ok: false,
        errorHi: 'बैकअप में ग्राहक के ज़रूरी फ़ील्ड अधूरे या गलत हैं।',
        errorRoman: 'Backup mein customer ke zaroori fields adhoore ya galat hain.',
      };
    }

    if (
      item.creditLimit !== undefined &&
      (!isFiniteNumber(item.creditLimit) || item.creditLimit < 0)
    ) {
      return {
        ok: false,
        errorHi: 'बैकअप में उधार सीमा की संख्या गलत है।',
        errorRoman: 'Backup mein udhaar limit ki sankhya galat hai.',
      };
    }

    if (customerIds.has(item.id)) {
      return {
        ok: false,
        errorHi: 'बैकअप में एक ही ग्राहक दो बार दर्ज है।',
        errorRoman: 'Backup mein ek hi customer do baar darj hai.',
      };
    }

    customerIds.add(item.id);
    const customer: Customer = {
      id: item.id,
      name: item.name,
      nameHi: item.nameHi,
      balance: item.balance,
      lastEntryDate: item.lastEntryDate,
      createdAt: item.createdAt,
    };
    if (item.creditLimit !== undefined) {
      customer.creditLimit = item.creditLimit;
    }
    cleanCustomers.push(customer);
  }

  const cleanEntries: LedgerEntry[] = [];
  const entryIds = new Set<string>();

  for (const item of parsed.entries) {
    if (!isPlainObject(item)) {
      return {
        ok: false,
        errorHi: 'बैकअप में एंट्री की जानकारी गलत है।',
        errorRoman: 'Backup mein entry ki jaankari galat hai.',
      };
    }

    if (
      typeof item.id !== 'string' ||
      item.id.trim().length === 0 ||
      typeof item.customerId !== 'string' ||
      item.customerId.trim().length === 0 ||
      typeof item.customerName !== 'string' ||
      item.customerName.trim().length === 0 ||
      (item.type !== 'credit' && item.type !== 'payment' && item.type !== 'mixed') ||
      !isFiniteNumber(item.goodsAmount) ||
      !isFiniteNumber(item.paidAmount) ||
      !isFiniteNumber(item.netChange) ||
      !isValidIsoDate(item.timestamp)
    ) {
      return {
        ok: false,
        errorHi: 'बैकअप में एंट्री के ज़रूरी फ़ील्ड अधूरे या गलत हैं।',
        errorRoman: 'Backup mein entry ke zaroori fields adhoore ya galat hain.',
      };
    }

    if (!customerIds.has(item.customerId)) {
      return {
        ok: false,
        errorHi: 'बैकअप की कुछ एंट्री किसी ग्राहक से जुड़ी नहीं हैं।',
        errorRoman: 'Backup ki kuch entries kisi customer se judi nahi hain.',
      };
    }

    if (entryIds.has(item.id)) {
      return {
        ok: false,
        errorHi: 'बैकअप में एक ही एंट्री दो बार दर्ज है।',
        errorRoman: 'Backup mein ek hi entry do baar darj hai.',
      };
    }

    const amountCheck = validateEntryAmounts(item.goodsAmount, item.paidAmount);
    if (!amountCheck.valid) {
      return {
        ok: false,
        errorHi: amountCheck.errorHi || 'बैकअप में एंट्री की रकम गलत है।',
        errorRoman: amountCheck.errorRoman || 'Backup mein entry ki rakam galat hai.',
      };
    }

    if (item.note !== undefined && typeof item.note !== 'string') {
      return {
        ok: false,
        errorHi: 'बैकअप में एंट्री का नोट गलत फ़ॉर्मेट में है।',
        errorRoman: 'Backup mein entry ka note galat format mein hai.',
      };
    }

    if (item.edited !== undefined && typeof item.edited !== 'boolean') {
      return {
        ok: false,
        errorHi: 'बैकअप में एंट्री की स्थिति गलत है।',
        errorRoman: 'Backup mein entry ki sthiti galat hai.',
      };
    }

    entryIds.add(item.id);
    const entry: LedgerEntry = {
      id: item.id,
      customerId: item.customerId,
      customerName: item.customerName,
      type: item.type,
      goodsAmount: item.goodsAmount,
      paidAmount: item.paidAmount,
      netChange: item.goodsAmount - item.paidAmount,
      timestamp: item.timestamp,
    };
    if (item.note !== undefined) {
      entry.note = item.note;
    }
    if (item.edited !== undefined) {
      entry.edited = item.edited;
    }
    cleanEntries.push(entry);
  }

  let restoredShop: ShopDetails | undefined;
  if (parsed.shop !== undefined) {
    const shopValidation = validateShopDetails(parsed.shop);
    if (!shopValidation.ok) {
      return {
        ok: false,
        errorHi: shopValidation.errorHi,
        errorRoman: shopValidation.errorRoman,
      };
    }
    restoredShop = shopValidation.shop;
  }

  const recalculatedCustomers = cleanCustomers.map((c) =>
    recalculateCustomerFromEntries(c, cleanEntries),
  );

  return {
    ok: true,
    preview: {
      customerCount: recalculatedCustomers.length,
      entryCount: cleanEntries.length,
      exportedAt: parsed.exportedAt,
    },
    customers: recalculatedCustomers,
    entries: cleanEntries,
    ...(restoredShop !== undefined ? { shop: restoredShop } : {}),
  };
}

export function applyRestoredBackup(
  customers: Customer[],
  entries: LedgerEntry[],
  shop?: ShopDetails,
): { customers: Customer[]; entries: LedgerEntry[]; shop?: ShopDetails } {
  const recalculatedCustomers = customers.map((c) =>
    recalculateCustomerFromEntries(c, entries),
  );
  saveLedger(recalculatedCustomers, entries);
  if (shop !== undefined) {
    saveShopDetails(shop);
  }
  return {
    customers: recalculatedCustomers,
    entries,
    ...(shop !== undefined ? { shop } : {}),
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[,"\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildLedgerCsv(customers: Customer[], entries: LedgerEntry[]): string {
  const customerById = new Map<string, Customer>();
  for (const c of customers) {
    customerById.set(c.id, c);
  }

  const sortedEntries = [...entries].sort(
    (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp),
  );

  const lines: string[] = ['customer,date,goods,paid,net,note'];
  for (const entry of sortedEntries) {
    const customer = customerById.get(entry.customerId);
    const customerName = customer?.nameHi || customer?.name || entry.customerName;
    const row = [
      escapeCsvCell(customerName),
      escapeCsvCell(entry.timestamp),
      escapeCsvCell(entry.goodsAmount),
      escapeCsvCell(entry.paidAmount),
      escapeCsvCell(entry.netChange),
      escapeCsvCell(entry.note ?? ''),
    ].join(',');
    lines.push(row);
  }

  return `\uFEFF${lines.join('\r\n')}`;
}
