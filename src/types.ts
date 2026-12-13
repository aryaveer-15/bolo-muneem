export type IntentType =
  | 'record_entry'
  | 'ask_balance'
  | 'dues_list'
  | 'overdue_list'
  | 'history'
  | 'payment_received'
  | 'settle_balance'
  | 'set_limit'
  | 'undo'
  | 'confirm_yes'
  | 'confirm_no'
  | 'unknown';

export interface NluResult {
  intent: IntentType;
  customer: string | null;
  amount: number | null;
  paid: number | null;
  confidence: number;
  count?: number;
  days?: number;
  secondPart?: string | null;
  timeAmountCandidates?: number[] | null;
  skipSanityCheck?: boolean;
}

export interface Customer {
  id: string;
  name: string;
  nameHi: string;
  balance: number;
  creditLimit?: number;
  lastEntryDate: string;
  createdAt: string;
}

export interface ShopDetails {
  shopName: string;
  upiId: string;
}

export interface LedgerEntry {
  id: string;
  customerId: string;
  customerName: string;
  type: 'credit' | 'payment' | 'mixed';
  goodsAmount: number;
  paidAmount: number;
  netChange: number;
  timestamp: string;
  note?: string;
  edited?: boolean;
}

export interface ChatActionButton {
  id: string;
  labelHi: string;
  labelRoman: string;
  variant: 'confirm' | 'cancel' | 'choice' | 'chip';
  payload: {
    type:
      | 'confirm_pending'
      | 'cancel_pending'
      | 'pick_customer'
      | 'pick_amount'
      | 'bare_customer_action'
      | 'confirm_new_customer'
      | 'confirm_large_amount'
      | 'run_second_intent'
      | 'run_example';
    value?: string;
  };
}

export interface OverdueItem {
  customerId: string;
  name: string;
  nameHi: string;
  amount: number;
  daysPending: number;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'bot';
  textHi: string;
  textRoman: string;
  timestamp: string;
  isVoice?: boolean;
  isPrivateBalance?: boolean;
  speakText?: string;
  errorCode?: string;
  actions?: ChatActionButton[];
  overdueItems?: OverdueItem[];
  historyItems?: LedgerEntry[];
  showInlineNumpad?: boolean;
  allowZeroNumpad?: boolean;
  actionsConsumed?: boolean;
  actionsCancelled?: boolean;
}

export type PendingFlow =
  | {
      kind: 'confirm_entry';
      customerId: string;
      customerName: string;
      customerNameHi: string;
      goodsAmount: number;
      paidAmount: number;
      largeAmountConfirmed?: boolean;
      secondPart?: string | null;
    }
  | {
      kind: 'confirm_payment';
      customerId: string;
      customerName: string;
      customerNameHi: string;
      paidAmount: number;
      largeAmountConfirmed?: boolean;
      secondPart?: string | null;
    }
  | {
      kind: 'pick_amount';
      customerId: string;
      customerName: string;
      customerNameHi: string;
      mode: 'credit' | 'sanity_goods' | 'credit_paid' | 'payment' | 'limit';
      preservedPaid?: number;
      preservedGoods?: number;
      sanityWarned?: boolean;
      secondPart?: string | null;
    }
  | {
      kind: 'confirm_large_amount';
      inner:
        | {
            kind: 'confirm_entry';
            customerId: string;
            customerName: string;
            customerNameHi: string;
            goodsAmount: number;
            paidAmount: number;
          }
        | {
            kind: 'confirm_payment';
            customerId: string;
            customerName: string;
            customerNameHi: string;
            paidAmount: number;
          };
      flaggedAmount: number;
      secondPart?: string | null;
    }
  | {
      kind: 'confirm_undo';
      entryId: string;
      customerId: string;
      customerName: string;
      customerNameHi: string;
      displayAmount: number;
      secondPart?: string | null;
    }
  | {
      kind: 'disambiguate_customer';
      candidates: Customer[];
      originalNlu: NluResult;
    }
  | {
      kind: 'confirm_new_customer';
      proposedName: string;
      proposedNameHi: string;
      originalNlu: NluResult;
    }
  | {
      kind: 'confirm_second_intent';
      secondTranscript: string;
    };
