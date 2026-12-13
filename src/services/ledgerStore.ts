import { Customer, LedgerEntry, OverdueItem } from '../types';
import { buildCustomerWhatsAppUrl } from '../utils/whatsappShare';

const CUSTOMERS_KEY = 'bolo_muneem_customers_v1';
const ENTRIES_KEY = 'bolo_muneem_entries_v1';

function daysAgoIso(days: number, hoursOffset = 10): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hoursOffset, 15, 0, 0);
  return d.toISOString();
}

export function createSeedData(): { customers: Customer[]; entries: LedgerEntry[] } {
  const customers: Customer[] = [
    {
      id: 'cust-sharma',
      name: 'Sharma ji',
      nameHi: 'शर्मा जी',
      balance: 800,
      lastEntryDate: daysAgoIso(2, 18),
      createdAt: daysAgoIso(60),
    },
    {
      id: 'cust-verma',
      name: 'Verma ji',
      nameHi: 'वर्मा जी',
      balance: 1450,
      lastEntryDate: daysAgoIso(38, 11),
      createdAt: daysAgoIso(90),
    },
    {
      id: 'cust-ramesh',
      name: 'Ramesh ji',
      nameHi: 'रमेश जी',
      balance: 620,
      lastEntryDate: daysAgoIso(44, 16),
      createdAt: daysAgoIso(75),
    },
    {
      id: 'cust-sunita',
      name: 'Sunita Devi',
      nameHi: 'सुनीता देवी',
      balance: 350,
      lastEntryDate: daysAgoIso(4, 9),
      createdAt: daysAgoIso(40),
    },
    {
      id: 'cust-pandey',
      name: 'Pandey ji',
      nameHi: 'पांडे जी',
      balance: 2100,
      lastEntryDate: daysAgoIso(33, 19),
      createdAt: daysAgoIso(80),
    },
  ];

  const entries: LedgerEntry[] = [
    // Sharma ji: 5 entries summing to 800
    {
      id: 'ent-sharma-5',
      customerId: 'cust-sharma',
      customerName: 'Sharma ji',
      type: 'mixed',
      goodsAmount: 250,
      paidAmount: 100,
      netChange: 150,
      timestamp: daysAgoIso(2, 18),
      note: 'आटा, तेल और दाल',
    },
    {
      id: 'ent-sharma-4',
      customerId: 'cust-sharma',
      customerName: 'Sharma ji',
      type: 'payment',
      goodsAmount: 0,
      paidAmount: 200,
      netChange: -200,
      timestamp: daysAgoIso(7, 17),
      note: 'नकद जमा',
    },
    {
      id: 'ent-sharma-3',
      customerId: 'cust-sharma',
      customerName: 'Sharma ji',
      type: 'credit',
      goodsAmount: 350,
      paidAmount: 0,
      netChange: 350,
      timestamp: daysAgoIso(12, 11),
      note: 'चावल और चीनी',
    },
    {
      id: 'ent-sharma-2',
      customerId: 'cust-sharma',
      customerName: 'Sharma ji',
      type: 'mixed',
      goodsAmount: 400,
      paidAmount: 150,
      netChange: 250,
      timestamp: daysAgoIso(19, 20),
      note: 'घर का राशन',
    },
    {
      id: 'ent-sharma-1',
      customerId: 'cust-sharma',
      customerName: 'Sharma ji',
      type: 'credit',
      goodsAmount: 250,
      paidAmount: 0,
      netChange: 250,
      timestamp: daysAgoIso(28, 10),
      note: 'चाय पत्ती और बिस्कुट',
    },
    // Verma ji: 1450 (38 days ago)
    {
      id: 'ent-verma-2',
      customerId: 'cust-verma',
      customerName: 'Verma ji',
      type: 'credit',
      goodsAmount: 950,
      paidAmount: 0,
      netChange: 950,
      timestamp: daysAgoIso(38, 11),
      note: 'तेल टिन और मसाले',
    },
    {
      id: 'ent-verma-1',
      customerId: 'cust-verma',
      customerName: 'Verma ji',
      type: 'credit',
      goodsAmount: 500,
      paidAmount: 0,
      netChange: 500,
      timestamp: daysAgoIso(52, 14),
      note: 'दाल-चावल',
    },
    // Ramesh ji: 620 (44 days ago)
    {
      id: 'ent-ramesh-1',
      customerId: 'cust-ramesh',
      customerName: 'Ramesh ji',
      type: 'mixed',
      goodsAmount: 820,
      paidAmount: 200,
      netChange: 620,
      timestamp: daysAgoIso(44, 16),
      note: 'किराना सामान',
    },
    // Sunita Devi: 350 (4 days ago)
    {
      id: 'ent-sunita-1',
      customerId: 'cust-sunita',
      customerName: 'Sunita Devi',
      type: 'credit',
      goodsAmount: 350,
      paidAmount: 0,
      netChange: 350,
      timestamp: daysAgoIso(4, 9),
      note: 'दूध, ब्रेड और घी',
    },
    // Pandey ji: 2100 (33 days ago)
    {
      id: 'ent-pandey-2',
      customerId: 'cust-pandey',
      customerName: 'Pandey ji',
      type: 'credit',
      goodsAmount: 1300,
      paidAmount: 0,
      netChange: 1300,
      timestamp: daysAgoIso(33, 19),
      note: 'महीने का राशन',
    },
    {
      id: 'ent-pandey-1',
      customerId: 'cust-pandey',
      customerName: 'Pandey ji',
      type: 'credit',
      goodsAmount: 800,
      paidAmount: 0,
      netChange: 800,
      timestamp: daysAgoIso(48, 12),
      note: 'आटा और घी',
    },
  ];

  return { customers, entries };
}

export interface LedgerSnapshot {
  customers: Customer[];
  entries: LedgerEntry[];
}

const ledgerListeners = new Set<() => void>();
let cachedSnapshot: LedgerSnapshot | null = null;
let lastStorageRef: Storage | null | undefined = undefined;
let storageListenerAttached = false;

function getCurrentStorageRef(): Storage | null {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null;
  } catch {
    return null;
  }
}

function hasLocalStorage(): boolean {
  return getCurrentStorageRef() !== null;
}

function writeLedgerToStorage(customers: Customer[], entries: LedgerEntry[]): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(CUSTOMERS_KEY, JSON.stringify(customers));
    window.localStorage.setItem(ENTRIES_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors in restricted mode
  }
}

function notifyLedgerListeners(): void {
  for (const listener of ledgerListeners) {
    listener();
  }
}

function handleWindowStorageEvent(event: StorageEvent): void {
  if (
    event.key === null ||
    event.key === CUSTOMERS_KEY ||
    event.key === ENTRIES_KEY
  ) {
    refreshLedgerFromStorage();
  }
}

function syncStorageEventSubscription(): void {
  if (typeof window === 'undefined') return;
  if (
    ledgerListeners.size > 0 &&
    !storageListenerAttached &&
    typeof window.addEventListener === 'function'
  ) {
    window.addEventListener('storage', handleWindowStorageEvent);
    storageListenerAttached = true;
  } else if (
    ledgerListeners.size === 0 &&
    storageListenerAttached &&
    typeof window.removeEventListener === 'function'
  ) {
    window.removeEventListener('storage', handleWindowStorageEvent);
    storageListenerAttached = false;
  }
}

export function loadLedger(): LedgerSnapshot {
  const currentStorage = getCurrentStorageRef();
  lastStorageRef = currentStorage;

  if (!currentStorage) {
    const seed = createSeedData();
    cachedSnapshot = seed;
    return seed;
  }
  try {
    const rawCust = currentStorage.getItem(CUSTOMERS_KEY);
    const rawEnt = currentStorage.getItem(ENTRIES_KEY);
    if (rawCust === null || rawEnt === null) {
      const seed = createSeedData();
      writeLedgerToStorage(seed.customers, seed.entries);
      cachedSnapshot = seed;
      return seed;
    }
    const customers = JSON.parse(rawCust) as Customer[];
    const entries = JSON.parse(rawEnt) as LedgerEntry[];
    if (!Array.isArray(customers) || !Array.isArray(entries)) {
      const seed = createSeedData();
      writeLedgerToStorage(seed.customers, seed.entries);
      cachedSnapshot = seed;
      return seed;
    }
    const loaded: LedgerSnapshot = { customers, entries };
    cachedSnapshot = loaded;
    return loaded;
  } catch {
    const seed = createSeedData();
    writeLedgerToStorage(seed.customers, seed.entries);
    cachedSnapshot = seed;
    return seed;
  }
}

export function getLedgerSnapshot(): LedgerSnapshot {
  const currentStorage = getCurrentStorageRef();
  if (cachedSnapshot === null || lastStorageRef !== currentStorage) {
    return loadLedger();
  }
  return cachedSnapshot;
}

export function subscribeLedger(listener: () => void): () => void {
  ledgerListeners.add(listener);
  syncStorageEventSubscription();
  return () => {
    ledgerListeners.delete(listener);
    syncStorageEventSubscription();
  };
}

export function refreshLedgerFromStorage(): LedgerSnapshot {
  const loaded = loadLedger();
  notifyLedgerListeners();
  return loaded;
}

export function saveLedger(customers: Customer[], entries: LedgerEntry[]): void {
  cachedSnapshot = { customers, entries };
  lastStorageRef = getCurrentStorageRef();
  writeLedgerToStorage(customers, entries);
  notifyLedgerListeners();
}

export function loadSampleDataInStore(): LedgerSnapshot {
  const seed = createSeedData();
  saveLedger(seed.customers, seed.entries);
  return getLedgerSnapshot();
}

export function clearLedgerInStore(): LedgerSnapshot {
  saveLedger([], []);
  return getLedgerSnapshot();
}

export function getLedgerSummary(
  customers: Customer[],
  entries: LedgerEntry[],
  now = new Date(),
): { totalOutstanding: number; overdueCount: number } {
  const totalOutstanding = customers.reduce((sum, c) => sum + Math.max(0, c.balance), 0);
  const overdueCount = customers.filter(
    (c) => c.balance > 0 && getOverdueDaysForCustomer(c, entries, now) > 30,
  ).length;
  return { totalOutstanding, overdueCount };
}

export function createCustomerRecord(
  customers: Customer[],
  name: string,
  nameHi: string,
): { customers: Customer[]; customer: Customer } {
  const now = new Date().toISOString();
  const newCustomer: Customer = {
    id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    nameHi,
    balance: 0,
    lastEntryDate: now,
    createdAt: now,
  };
  return {
    customers: [newCustomer, ...customers],
    customer: newCustomer,
  };
}

export function applyEntry(
  customers: Customer[],
  entries: LedgerEntry[],
  params: {
    customerId: string;
    goodsAmount: number;
    paidAmount: number;
    note?: string;
  },
): { customers: Customer[]; entries: LedgerEntry[]; createdEntry: LedgerEntry; newBalance: number } {
  const { customerId, goodsAmount, paidAmount, note } = params;
  const target = customers.find((c) => c.id === customerId);
  if (!target) {
    throw new Error(`Customer not found: ${customerId}`);
  }

  const netChange = goodsAmount - paidAmount;
  const now = new Date().toISOString();
  const type: LedgerEntry['type'] =
    goodsAmount > 0 && paidAmount > 0
      ? 'mixed'
      : goodsAmount > 0
        ? 'credit'
        : 'payment';

  const createdEntry: LedgerEntry = {
    id: `ent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    customerId: target.id,
    customerName: target.name,
    type,
    goodsAmount,
    paidAmount,
    netChange,
    timestamp: now,
    note,
  };

  const newBalance = target.balance + netChange;
  const nextCustomers = customers.map((c) =>
    c.id === customerId ? { ...c, balance: newBalance, lastEntryDate: now } : c,
  );
  const nextEntries = [createdEntry, ...entries];

  return {
    customers: nextCustomers,
    entries: nextEntries,
    createdEntry,
    newBalance,
  };
}

export function undoEntry(
  customers: Customer[],
  entries: LedgerEntry[],
  entryId: string,
): { customers: Customer[]; entries: LedgerEntry[]; removed: LedgerEntry | null } {
  const targetEntry = entries.find((e) => e.id === entryId);
  if (!targetEntry) {
    return { customers, entries, removed: null };
  }

  const nextEntries = entries.filter((e) => e.id !== entryId);
  const remainingForCust = nextEntries
    .filter((e) => e.customerId === targetEntry.customerId)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const nextCustomers = customers.map((c) => {
    if (c.id !== targetEntry.customerId) return c;
    return {
      ...c,
      balance: c.balance - targetEntry.netChange,
      lastEntryDate: remainingForCust[0]?.timestamp ?? c.createdAt,
    };
  });

  return {
    customers: nextCustomers,
    entries: nextEntries,
    removed: targetEntry,
  };
}

export function getDaysPending(isoDate: string, now = new Date()): number {
  const then = new Date(isoDate).getTime();
  const diffMs = Math.max(0, now.getTime() - then);
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

export function getOverdueDaysForCustomer(
  customer: Customer,
  entries: LedgerEntry[],
  now = new Date(),
): number {
  if (customer.balance <= 0) return 0;

  const custEntries = entries
    .filter((e) => e.customerId === customer.id)
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  if (custEntries.length === 0) {
    return getDaysPending(customer.lastEntryDate, now);
  }

  // FIFO debt queue: oldest unpaid credits are cleared first by excess payments
  const debts: Array<{ date: string; net: number }> = [];
  for (const entry of custEntries) {
    const net = entry.goodsAmount - entry.paidAmount;
    if (net > 0) {
      debts.push({ date: entry.timestamp, net });
    } else if (net < 0) {
      let excess = -net;
      while (excess > 0 && debts.length > 0) {
        if (debts[0].net <= excess) {
          excess -= debts[0].net;
          debts.shift();
        } else {
          debts[0].net -= excess;
          excess = 0;
        }
      }
    }
  }

  if (debts.length === 0) {
    return 0;
  }

  return getDaysPending(debts[0].date, now);
}

export function getOverdueCustomers(
  customers: Customer[],
  entries: LedgerEntry[] = [],
  minDays = 30,
  now = new Date(),
): OverdueItem[] {
  return customers
    .filter((c) => c.balance > 0)
    .map((c) => ({
      customerId: c.id,
      name: c.name,
      nameHi: c.nameHi,
      amount: c.balance,
      daysPending: getOverdueDaysForCustomer(c, entries, now),
    }))
    .filter((item) => item.daysPending > minDays)
    .sort((a, b) => b.amount - a.amount);
}

export function getCustomerHistory(
  entries: LedgerEntry[],
  customerId: string,
  limit = 5,
): LedgerEntry[] {
  return entries
    .filter((e) => e.customerId === customerId)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, limit);
}

export function getLatestEntry(entries: LedgerEntry[]): LedgerEntry | null {
  if (entries.length === 0) return null;
  return [...entries].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  )[0];
}

export function setCustomerLimit(
  customers: Customer[],
  customerId: string,
  creditLimit: number,
): Customer[] {
  return customers.map((c) => (c.id === customerId ? { ...c, creditLimit } : c));
}

export function getDuesList(
  customers: Customer[],
  now = new Date(),
): { items: OverdueItem[]; total: number } {
  const items = customers
    .filter((c) => c.balance > 0)
    .map((c) => ({
      customerId: c.id,
      name: c.name,
      nameHi: c.nameHi,
      amount: c.balance,
      daysPending: getDaysPending(c.lastEntryDate, now),
    }))
    .sort((a, b) => b.amount - a.amount);

  const total = items.reduce((sum, item) => sum + item.amount, 0);
  return { items, total };
}

export function buildWhatsAppReminderUrl(
  customer: Customer,
  shopName?: string,
  upiId?: string,
): string {
  if (shopName === undefined && upiId === undefined) {
    return buildCustomerWhatsAppUrl('reminder', customer);
  }
  return buildCustomerWhatsAppUrl('reminder', customer, [], {
    shopName: shopName ?? '',
    upiId: upiId ?? '',
  });
}

export const MAX_ENTRY_AMOUNT = 100000;

export function validateEntryAmounts(
  goodsAmount: number,
  paidAmount: number,
): { valid: boolean; errorHi?: string; errorRoman?: string } {
  const validNums =
    Number.isFinite(goodsAmount) &&
    Number.isFinite(paidAmount) &&
    Number.isInteger(goodsAmount) &&
    Number.isInteger(paidAmount) &&
    goodsAmount >= 0 &&
    paidAmount >= 0 &&
    goodsAmount <= MAX_ENTRY_AMOUNT &&
    paidAmount <= MAX_ENTRY_AMOUNT &&
    !(goodsAmount === 0 && paidAmount === 0);

  if (!validNums) {
    return {
      valid: false,
      errorHi: 'यह सही नहीं लग रहा',
      errorRoman: 'Yeh sahi nahi lag raha',
    };
  }
  return { valid: true };
}

export function recalculateCustomerFromEntries(
  customer: Customer,
  entries: LedgerEntry[],
): Customer {
  const custEntries = entries
    .filter((e) => e.customerId === customer.id)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const balance = custEntries.reduce(
    (sum, entry) => sum + (entry.goodsAmount - entry.paidAmount),
    0,
  );
  const lastEntryDate = custEntries[0]?.timestamp ?? customer.createdAt;

  return {
    ...customer,
    balance,
    lastEntryDate,
  };
}

export function editLedgerEntry(
  customers: Customer[],
  entries: LedgerEntry[],
  entryId: string,
  amounts: { goodsAmount: number; paidAmount: number },
): {
  ok: boolean;
  customers: Customer[];
  entries: LedgerEntry[];
  updatedEntry: LedgerEntry | null;
  errorHi?: string;
  errorRoman?: string;
} {
  const validation = validateEntryAmounts(amounts.goodsAmount, amounts.paidAmount);
  if (!validation.valid) {
    return {
      ok: false,
      customers,
      entries,
      updatedEntry: null,
      errorHi: validation.errorHi,
      errorRoman: validation.errorRoman,
    };
  }

  const target = entries.find((e) => e.id === entryId);
  if (!target) {
    return { ok: false, customers, entries, updatedEntry: null };
  }

  const { goodsAmount, paidAmount } = amounts;
  const netChange = goodsAmount - paidAmount;
  const type: LedgerEntry['type'] =
    goodsAmount > 0 && paidAmount > 0
      ? 'mixed'
      : goodsAmount > 0
        ? 'credit'
        : 'payment';

  const updatedEntry: LedgerEntry = {
    ...target,
    goodsAmount,
    paidAmount,
    netChange,
    type,
    edited: true,
  };

  const nextEntries = entries.map((e) => (e.id === entryId ? updatedEntry : e));
  const nextCustomers = customers.map((c) =>
    c.id === target.customerId ? recalculateCustomerFromEntries(c, nextEntries) : c,
  );

  saveLedger(nextCustomers, nextEntries);
  return {
    ok: true,
    customers: nextCustomers,
    entries: nextEntries,
    updatedEntry,
  };
}

export function deleteLedgerEntry(
  customers: Customer[],
  entries: LedgerEntry[],
  entryId: string,
): {
  ok: boolean;
  customers: Customer[];
  entries: LedgerEntry[];
  removed: LedgerEntry | null;
} {
  const target = entries.find((e) => e.id === entryId);
  if (!target) {
    return { ok: false, customers, entries, removed: null };
  }

  const nextEntries = entries.filter((e) => e.id !== entryId);
  const nextCustomers = customers.map((c) =>
    c.id === target.customerId ? recalculateCustomerFromEntries(c, nextEntries) : c,
  );

  saveLedger(nextCustomers, nextEntries);
  return {
    ok: true,
    customers: nextCustomers,
    entries: nextEntries,
    removed: target,
  };
}


export function editStoreEntry(
  entryId: string,
  amounts: { goodsAmount: number; paidAmount: number },
) {
  const { customers, entries } = getLedgerSnapshot();
  return editLedgerEntry(customers, entries, entryId, amounts);
}

export function deleteStoreEntry(entryId: string) {
  const { customers, entries } = getLedgerSnapshot();
  return deleteLedgerEntry(customers, entries, entryId);
}
