import { useSyncExternalStore } from 'react';
import {
  getLedgerSnapshot,
  LedgerSnapshot,
  subscribeLedger,
} from '../services/ledgerStore';

export function useLedgerStore(): LedgerSnapshot {
  return useSyncExternalStore(subscribeLedger, getLedgerSnapshot, getLedgerSnapshot);
}
