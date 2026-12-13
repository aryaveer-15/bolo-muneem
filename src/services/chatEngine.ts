import {
  ChatActionButton,
  ChatMessage,
  Customer,
  LedgerEntry,
  NluResult,
  PendingFlow,
} from '../types';
import {
  applyEntry,
  createCustomerRecord,
  getCustomerHistory,
  getDuesList,
  getLatestEntry,
  getOverdueCustomers,
  setCustomerLimit,
  undoEntry,
} from './ledgerStore';
import { matchCustomer } from '../utils/fuzzyMatch';

export interface EngineState {
  customers: Customer[];
  entries: LedgerEntry[];
  pending: PendingFlow | null;
  failureCount: number;
}

export interface EngineOutput {
  nextState: EngineState;
  botMessages: ChatMessage[];
  autoSpeakText: string | null;
  openFallbackPicker: boolean;
  fallbackCustomerId?: string;
  fallbackMode?: 'credit' | 'payment' | 'limit';
  fallbackBannerHi?: string;
  fallbackBannerRoman?: string;
  queuedSecondPartToRun?: string | null;
}

function makeMsgId(): string {
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function nowTimeIso(): string {
  return new Date().toISOString();
}

export function formatRupees(n: number): string {
  return Math.round(n).toLocaleString('en-IN');
}

export const EXAMPLE_CHIPS: ChatActionButton[] = [
  {
    id: 'ex-1',
    labelHi: 'शर्मा जी ने डेढ़ सौ का सामान लिया, 50 दिए',
    labelRoman: 'Sharma ji ne dedh sau ka saaman liya, 50 diye',
    variant: 'chip',
    payload: {
      type: 'run_example',
      value: 'Sharma ji ne dedh sau ka saaman liya, 50 diye',
    },
  },
  {
    id: 'ex-2',
    labelHi: 'शर्मा जी का कितना बाकी है?',
    labelRoman: 'Sharma ji ka kitna baaki hai?',
    variant: 'chip',
    payload: {
      type: 'run_example',
      value: 'Sharma ji ka kitna baaki hai?',
    },
  },
  {
    id: 'ex-3',
    labelHi: 'कौन-कौन 30 दिन से ज्यादा बाकी है?',
    labelRoman: 'Kaun kaun 30 din se zyada baaki hai?',
    variant: 'chip',
    payload: {
      type: 'run_example',
      value: 'Kaun kaun 30 din se zyada baaki hai?',
    },
  },
];

function buildYesNoActions(
  confirmType: ChatActionButton['payload']['type'],
  confirmHi = 'हाँ',
  confirmRoman = 'Haan',
): ChatActionButton[] {
  return [
    {
      id: `yes-${Date.now()}`,
      labelHi: confirmHi,
      labelRoman: confirmRoman,
      variant: 'confirm',
      payload: { type: confirmType },
    },
    {
      id: `no-${Date.now()}`,
      labelHi: 'नहीं',
      labelRoman: 'Nahi',
      variant: 'cancel',
      payload: { type: 'cancel_pending' },
    },
  ];
}

function maybePromptSecondPart(
  secondPart: string | null | undefined,
): { pending: PendingFlow | null; msg: ChatMessage | null; speak: string | null } {
  if (!secondPart || !secondPart.trim()) {
    return { pending: null, msg: null, speak: null };
  }
  const clean = secondPart.trim();
  const msg: ChatMessage = {
    id: makeMsgId(),
    sender: 'bot',
    textHi: `दूसरी बात: "${clean}" — इसे भी करें?`,
    textRoman: `Doosri baat: "${clean}" — ise bhi karein?`,
    timestamp: nowTimeIso(),
    speakText: `दूसरी बात: ${clean}, इसे भी करें?`,
    actions: buildYesNoActions('run_second_intent', 'हाँ, करें', 'Haan, karein'),
  };
  return {
    pending: { kind: 'confirm_second_intent', secondTranscript: clean },
    msg,
    speak: msg.speakText ?? null,
  };
}

function formatSavedBalanceReply(
  customerName: string,
  customerNameHi: string,
  newBalance: number,
  isPaymentOnly: boolean,
): { textHi: string; textRoman: string; speakText: string } {
  const prefixHi = isPaymentOnly ? 'जमा लिख लिया!' : 'लिख लिया!';
  const prefixRoman = isPaymentOnly ? 'Jama likh liya!' : 'Likh liya!';
  if (newBalance < 0) {
    const adv = Math.abs(newBalance);
    return {
      textHi: `${prefixHi} ${customerNameHi} का एडवांस ₹${formatRupees(adv)} जमा है।`,
      textRoman: `${prefixRoman} ${customerName} ka Advance ₹${adv} jama hai.`,
      speakText: `${prefixHi} ${customerNameHi} का एडवांस ${formatRupees(adv)} रुपये जमा है।`,
    };
  }
  return {
    textHi: `${prefixHi} ${customerNameHi} का नया बाकी: ${formatRupees(newBalance)} रुपये।`,
    textRoman: `${prefixRoman} ${customerName} ka naya baaki: ${newBalance} rupaye.`,
    speakText: `${prefixHi} ${customerNameHi} का नया बाकी ${formatRupees(newBalance)} रुपये है।`,
  };
}

function buildPickAmountPrompt(
  customer: Customer,
  mode: 'credit' | 'sanity_goods' | 'credit_paid' | 'payment' | 'limit',
  candidates: number[] | null | undefined,
  secondPart: string | null,
  state: EngineState,
  preservedPaid = 0,
  preservedGoods = 0,
  sanityWarned = false,
): EngineOutput {
  const list = Array.from(new Set(candidates ?? []))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);

  const askGoodsPrompt = mode === 'sanity_goods' || (mode === 'credit' && preservedPaid > 0);
  const askPaidPrompt = mode === 'credit_paid' || mode === 'payment';

  const prefixHi = askGoodsPrompt
    ? 'कितने का सामान?'
    : askPaidPrompt
      ? 'कितने दिए?'
      : 'कितने रुपये?';
  const prefixRoman = askGoodsPrompt
    ? 'Kitne ka saaman?'
    : askPaidPrompt
      ? 'Kitne diye?'
      : 'Kitne rupaye?';

  const suffixHi =
    list.length >= 2
      ? ` ${list.slice(0, -1).join(', ')} या ${list[list.length - 1]}?`
      : list.length === 1
        ? ` ${list[0]}?`
        : '';
  const suffixRoman =
    list.length >= 2
      ? ` ${list.slice(0, -1).join(', ')} ya ${list[list.length - 1]}?`
      : list.length === 1
        ? ` ${list[0]}?`
        : '';

  const textHi = `${prefixHi}${suffixHi}`;
  const textRoman = `${prefixRoman}${suffixRoman}`;

  const actions: ChatActionButton[] = list.map((val) => ({
    id: `amt-${val}-${Date.now()}`,
    labelHi: `₹${formatRupees(val)}`,
    labelRoman: `${val} rupaye`,
    variant: 'choice',
    payload: { type: 'pick_amount', value: String(val) },
  }));

  if (mode === 'credit_paid') {
    actions.push({
      id: `amt-0-${Date.now()}`,
      labelHi: '₹0 (कुछ नहीं दिया)',
      labelRoman: '0 diye',
      variant: 'choice',
      payload: { type: 'pick_amount', value: '0' },
    });
  }

  const msg: ChatMessage = {
    id: makeMsgId(),
    sender: 'bot',
    textHi,
    textRoman,
    timestamp: nowTimeIso(),
    showInlineNumpad: true,
    allowZeroNumpad: mode === 'credit_paid',
    actions: actions.length > 0 ? actions : undefined,
  };
  msg.speakText = textHi;
  return {
    nextState: {
      ...state,
      failureCount: 0,
      pending: {
        kind: 'pick_amount',
        customerId: customer.id,
        customerName: customer.name,
        customerNameHi: customer.nameHi,
        mode,
        preservedPaid,
        preservedGoods,
        sanityWarned,
        secondPart,
      },
    },
    botMessages: [msg],
    autoSpeakText: msg.speakText,
    openFallbackPicker: false,
  };
}

function buildSanityFailureOutput(
  customer: Customer,
  mode: 'credit' | 'payment' | 'limit',
  state: EngineState,
  secondPart: string | null = null,
): EngineOutput {
  const warnMsg: ChatMessage = {
    id: makeMsgId(),
    sender: 'bot',
    textHi: 'यह सही नहीं लग रहा, दोबारा बताएँ।',
    textRoman: 'Yeh sahi nahi lag raha, dobara batayein.',
    timestamp: nowTimeIso(),
    speakText: 'यह सही नहीं लग रहा, दोबारा बताएँ।',
  };
  const nextMode = mode === 'credit' ? 'sanity_goods' : mode;
  const promptOut = buildPickAmountPrompt(customer, nextMode, [], secondPart, state, 0, 0, true);
  return {
    nextState: promptOut.nextState,
    botMessages: [warnMsg, ...promptOut.botMessages],
    autoSpeakText: warnMsg.speakText ?? null,
    openFallbackPicker: false,
  };
}

function buildConfirmationForCustomer(
  customer: Customer,
  nlu: NluResult,
  state: EngineState,
): EngineOutput {
  const secondPart = nlu.secondPart ?? null;

  if (nlu.intent === 'record_entry') {
    if (nlu.amount === null || nlu.amount <= 0) {
      return buildPickAmountPrompt(
        customer,
        'credit',
        nlu.timeAmountCandidates,
        secondPart,
        state,
        nlu.paid ?? 0,
        0,
      );
    }

    if (nlu.paid === null || (nlu.timeAmountCandidates !== null && nlu.timeAmountCandidates !== undefined)) {
      return buildPickAmountPrompt(
        customer,
        'credit_paid',
        nlu.timeAmountCandidates,
        secondPart,
        state,
        0,
        nlu.amount,
      );
    }

    const goods = nlu.amount;
    const paid = nlu.paid ?? 0;
    const projectedBalance = customer.balance + goods - paid;

    // Sanity check: only amount < 10, and at most once per entry
    if (!nlu.skipSanityCheck && goods < 10) {
      return buildSanityFailureOutput(customer, 'credit', state, secondPart);
    }

    const net = goods - paid;
    const exceedsLimit =
      typeof customer.creditLimit === 'number' &&
      customer.creditLimit > 0 &&
      projectedBalance > customer.creditLimit;

    const limitWarnHi = exceedsLimit
      ? ` लिमिट ${formatRupees(customer.creditLimit!)} है, ये ${formatRupees(
          projectedBalance,
        )} हो जाएगा।`
      : '';
    const limitWarnRoman = exceedsLimit
      ? ` Limit ${customer.creditLimit} hai, ye ${projectedBalance} ho jayega.`
      : '';

    let effectHi = `${formatRupees(net)} बाकी।`;
    let effectRoman = `${net} baaki.`;
    if (paid > goods) {
      const excess = paid - goods;
      if (projectedBalance >= 0) {
        effectHi = `पुराना बाकी ${formatRupees(excess)} कम होगा। नया बाकी: ${formatRupees(
          projectedBalance,
        )}।`;
        effectRoman = `Purana baaki ${excess} kam hoga. Naya baaki: ${projectedBalance}.`;
      } else {
        const advance = Math.abs(projectedBalance);
        effectHi = `एडवांस ₹${formatRupees(advance)} जमा होगा।`;
        effectRoman = `Advance ₹${advance} jama hoga.`;
      }
    }

    const msg: ChatMessage = {
      id: makeMsgId(),
      sender: 'bot',
      textHi: `${customer.nameHi}: ${formatRupees(goods)} का सामान, ${formatRupees(
        paid,
      )} दिए। ${effectHi}${limitWarnHi} सही है?`,
      textRoman: `${customer.name}: ${goods} ka saaman, ${paid} diye. ${effectRoman}${limitWarnRoman} Sahi hai?`,
      timestamp: nowTimeIso(),
      actions: buildYesNoActions('confirm_pending'),
    };
    msg.speakText = msg.textHi;

    return {
      nextState: {
        ...state,
        failureCount: 0,
        pending: {
          kind: 'confirm_entry',
          customerId: customer.id,
          customerName: customer.name,
          customerNameHi: customer.nameHi,
          goodsAmount: goods,
          paidAmount: paid,
          secondPart,
        },
      },
      botMessages: [msg],
      autoSpeakText: msg.textHi,
      openFallbackPicker: false,
    };
  }

  if (nlu.intent === 'payment_received') {
    const paid = nlu.paid ?? nlu.amount ?? 0;
    if (paid <= 0 || (nlu.timeAmountCandidates !== null && nlu.timeAmountCandidates !== undefined)) {
      return buildPickAmountPrompt(
        customer,
        'payment',
        nlu.timeAmountCandidates,
        secondPart,
        state,
      );
    }

    const projected = customer.balance - paid;

    // Sanity check: only amount < 10, and at most once per entry
    if (!nlu.skipSanityCheck && paid < 10) {
      return buildSanityFailureOutput(customer, 'payment', state, secondPart);
    }

    const payEffectHi =
      projected < 0
        ? `एडवांस ₹${formatRupees(Math.abs(projected))} जमा होगा।`
        : `नया बाकी: ${formatRupees(projected)} रुपये।`;
    const payEffectRoman =
      projected < 0
        ? `Advance ₹${Math.abs(projected)} jama hoga.`
        : `Naya baaki: ${projected}.`;

    const msg: ChatMessage = {
      id: makeMsgId(),
      sender: 'bot',
      textHi: `${customer.nameHi} ने ${formatRupees(paid)} रुपये वापस दिए। ${payEffectHi} सही है?`,
      textRoman: `${customer.name} ne ${paid} rupaye wapas diye. ${payEffectRoman} Sahi hai?`,
      timestamp: nowTimeIso(),
      actions: buildYesNoActions('confirm_pending'),
    };
    msg.speakText = msg.textHi;

    return {
      nextState: {
        ...state,
        failureCount: 0,
        pending: {
          kind: 'confirm_payment',
          customerId: customer.id,
          customerName: customer.name,
          customerNameHi: customer.nameHi,
          paidAmount: paid,
          secondPart,
        },
      },
      botMessages: [msg],
      autoSpeakText: msg.textHi,
      openFallbackPicker: false,
    };
  }

  if (nlu.intent === 'settle_balance') {
    if (customer.balance === 0) {
      const zeroMsg: ChatMessage = {
        id: makeMsgId(),
        sender: 'bot',
        textHi: `${customer.nameHi} का कोई हिसाब बाकी नहीं है (0 रुपये)।`,
        textRoman: `${customer.name} ka koi hisaab baaki nahi hai (0 rupaye).`,
        timestamp: nowTimeIso(),
        speakText: `${customer.nameHi} का कोई हिसाब बाकी नहीं है।`,
      };
      return {
        nextState: { ...state, failureCount: 0, pending: null },
        botMessages: [zeroMsg],
        autoSpeakText: zeroMsg.speakText ?? null,
        openFallbackPicker: false,
      };
    }

    if (customer.balance < 0) {
      const adv = Math.abs(customer.balance);
      const advMsg: ChatMessage = {
        id: makeMsgId(),
        sender: 'bot',
        textHi: `${customer.nameHi} के पहले से ₹${formatRupees(adv)} एडवांस जमा हैं।`,
        textRoman: `${customer.name} ke pehle se ₹${adv} advance jama hain.`,
        timestamp: nowTimeIso(),
        speakText: `${customer.nameHi} के पहले से ${formatRupees(adv)} रुपये एडवांस जमा हैं।`,
      };
      return {
        nextState: { ...state, failureCount: 0, pending: null },
        botMessages: [advMsg],
        autoSpeakText: advMsg.speakText ?? null,
        openFallbackPicker: false,
      };
    }

    const fullAmount = customer.balance;
    const settleMsg: ChatMessage = {
      id: makeMsgId(),
      sender: 'bot',
      textHi: `${customer.nameHi} ने पूरा हिसाब चुकता किया: ₹${formatRupees(
        fullAmount,
      )} दिए, 0 बाकी। सही है?`,
      textRoman: `${customer.name} ne poora hisaab chukta kiya: ₹${fullAmount} diye, 0 baaki. Sahi hai?`,
      timestamp: nowTimeIso(),
      actions: buildYesNoActions('confirm_pending'),
    };
    settleMsg.speakText = settleMsg.textHi;

    return {
      nextState: {
        ...state,
        failureCount: 0,
        pending: {
          kind: 'confirm_payment',
          customerId: customer.id,
          customerName: customer.name,
          customerNameHi: customer.nameHi,
          paidAmount: fullAmount,
          secondPart,
        },
      },
      botMessages: [settleMsg],
      autoSpeakText: settleMsg.textHi,
      openFallbackPicker: false,
    };
  }

  if (nlu.intent === 'set_limit') {
    if (nlu.amount === null || nlu.amount <= 0 || (nlu.timeAmountCandidates !== null && nlu.timeAmountCandidates !== undefined)) {
      return buildPickAmountPrompt(
        customer,
        'limit',
        nlu.timeAmountCandidates,
        secondPart,
        state,
      );
    }

    if (!nlu.skipSanityCheck && nlu.amount < 10) {
      return buildSanityFailureOutput(customer, 'limit', state, secondPart);
    }

    const updatedCustomers = setCustomerLimit(state.customers, customer.id, nlu.amount);
    const limitMsg: ChatMessage = {
      id: makeMsgId(),
      sender: 'bot',
      textHi: `${customer.nameHi} की उधार लिमिट ₹${formatRupees(nlu.amount)} रख दी है।`,
      textRoman: `${customer.name} ki limit ${nlu.amount} rupaye rakh di hai.`,
      timestamp: nowTimeIso(),
      speakText: `${customer.nameHi} की उधार लिमिट ${formatRupees(nlu.amount)} रुपये रख दी है।`,
    };
    const second = maybePromptSecondPart(secondPart);
    const messages = second.msg ? [limitMsg, second.msg] : [limitMsg];
    return {
      nextState: {
        ...state,
        customers: updatedCustomers,
        failureCount: 0,
        pending: second.pending,
      },
      botMessages: messages,
      autoSpeakText: second.speak ?? limitMsg.speakText ?? null,
      openFallbackPicker: false,
    };
  }

  if (nlu.intent === 'ask_balance') {
    const bal = customer.balance;
    const balHi =
      bal > 0
        ? `${customer.nameHi} का ${formatRupees(bal)} रुपये बाकी है।`
        : bal === 0
          ? `${customer.nameHi} का कोई बाकी नहीं है (0 रुपये)।`
          : `${customer.nameHi} के ${formatRupees(Math.abs(bal))} रुपये जमा हैं।`;
    const balRoman =
      bal > 0
        ? `${customer.name} ka ${bal} rupaye baaki hai.`
        : bal === 0
          ? `${customer.name} ka koi baaki nahi hai (0 rupaye).`
          : `${customer.name} ke ${Math.abs(bal)} rupaye jama hain.`;

    const balMsg: ChatMessage = {
      id: makeMsgId(),
      sender: 'bot',
      textHi: balHi,
      textRoman: balRoman,
      timestamp: nowTimeIso(),
      isPrivateBalance: true,
      speakText: balHi,
    };

    const second = maybePromptSecondPart(secondPart);
    const messages = second.msg ? [balMsg, second.msg] : [balMsg];

    return {
      nextState: {
        ...state,
        failureCount: 0,
        pending: second.pending,
      },
      botMessages: messages,
      // Balance itself is NEVER auto-spoken (privacy at counter), only second prompt if any
      autoSpeakText: second.speak,
      openFallbackPicker: false,
    };
  }

  if (nlu.intent === 'history') {
    const limit = nlu.count ?? 5;
    const items = getCustomerHistory(state.entries, customer.id, limit);
    const histMsg: ChatMessage =
      items.length > 0
        ? {
            id: makeMsgId(),
            sender: 'bot',
            textHi: `${customer.nameHi} की पिछली ${items.length} एंट्री:`,
            textRoman: `${customer.name} ki pichhli ${items.length} entries:`,
            timestamp: nowTimeIso(),
            historyItems: items,
            speakText: `${customer.nameHi} की पिछली ${items.length} एंट्री दिखा दी हैं। अभी कुल बाकी ${formatRupees(
              customer.balance,
            )} रुपये है।`,
          }
        : {
            id: makeMsgId(),
            sender: 'bot',
            textHi: `${customer.nameHi} की अभी कोई एंट्री नहीं है।`,
            textRoman: `${customer.name} ki abhi koi entry nahi hai.`,
            timestamp: nowTimeIso(),
            speakText: `${customer.nameHi} की अभी कोई एंट्री नहीं है।`,
          };

    const second = maybePromptSecondPart(secondPart);
    const messages = second.msg ? [histMsg, second.msg] : [histMsg];
    return {
      nextState: {
        ...state,
        failureCount: 0,
        pending: second.pending,
      },
      botMessages: messages,
      autoSpeakText: second.speak ?? histMsg.speakText ?? null,
      openFallbackPicker: false,
    };
  }

  // Fallback
  const msg: ChatMessage = {
    id: makeMsgId(),
    sender: 'bot',
    textHi: 'समझ नहीं आया। आप बोल सकते हैं:',
    textRoman: 'Samajh nahi aaya. Aap bol sakte hain:',
    timestamp: nowTimeIso(),
    actions: EXAMPLE_CHIPS,
    speakText: 'समझ नहीं आया। आप नीचे दिए उदाहरण बोल सकते हैं।',
  };
  return {
    nextState: { ...state, pending: null },
    botMessages: [msg],
    autoSpeakText: msg.speakText ?? null,
    openFallbackPicker: false,
  };
}

export function processNluResult(nlu: NluResult, state: EngineState): EngineOutput {
  // Handle spoken "Haan" / "Nahi" when a confirmation is active
  if (state.pending && nlu.intent === 'confirm_yes') {
    return handleAction(
      state.pending.kind === 'confirm_large_amount'
        ? { type: 'confirm_large_amount' }
        : state.pending.kind === 'confirm_new_customer'
          ? { type: 'confirm_new_customer' }
          : state.pending.kind === 'confirm_second_intent'
            ? { type: 'run_second_intent' }
            : { type: 'confirm_pending' },
      state,
    );
  }
  if (state.pending && nlu.intent === 'confirm_no') {
    return handleAction({ type: 'cancel_pending' }, state);
  }

  // If waiting on "Kitne rupaye? 275 ya 345?" and user spoke/typed a number directly
  if (
    state.pending?.kind === 'pick_amount' &&
    nlu.confidence >= 0.4 &&
    nlu.amount !== null &&
    nlu.amount > 0 &&
    !nlu.customer
  ) {
    return handleAction({ type: 'pick_amount', value: String(nlu.amount) }, state);
  }

  // Low confidence check (< 0.6)
  if (nlu.confidence < 0.6) {
    const nextFailures = state.failureCount + 1;
    const openPicker = nextFailures >= 2;
    const msg: ChatMessage = {
      id: makeMsgId(),
      sender: 'bot',
      textHi: openPicker
        ? 'आवाज़ साफ़ नहीं आई। नीचे से नाम और रकम चुनें।'
        : 'आवाज़ साफ़ नहीं आई, दोबारा बोलें।',
      textRoman: openPicker
        ? 'Awaaz saaf nahi aayi. Neeche se naam aur rakam chunein.'
        : 'Awaaz saaf nahi aayi, dobara bolein.',
      timestamp: nowTimeIso(),
      speakText: 'आवाज़ साफ़ नहीं आई, दोबारा बोलें।',
    };
    return {
      nextState: { ...state, failureCount: nextFailures },
      botMessages: [msg],
      autoSpeakText: msg.speakText ?? null,
      openFallbackPicker: openPicker,
    };
  }

  if (nlu.intent === 'unknown') {
    if (nlu.customer) {
      const bareMatch = matchCustomer(nlu.customer, state.customers);
      if (bareMatch.status === 'exact') {
        const c = bareMatch.customer;
        const menuMsg: ChatMessage = {
          id: makeMsgId(),
          sender: 'bot',
          textHi: `${c.nameHi} के लिए क्या?`,
          textRoman: `${c.name} ke liye kya?`,
          timestamp: nowTimeIso(),
          actions: [
            {
              id: `bare-bal-${c.id}-${Date.now()}`,
              labelHi: 'बाकी',
              labelRoman: 'Balance',
              variant: 'choice',
              payload: { type: 'bare_customer_action', value: `${c.id}:balance` },
            },
            {
              id: `bare-hist-${c.id}-${Date.now()}`,
              labelHi: 'एंट्री',
              labelRoman: 'Entries',
              variant: 'choice',
              payload: { type: 'bare_customer_action', value: `${c.id}:history` },
            },
            {
              id: `bare-pay-${c.id}-${Date.now()}`,
              labelHi: 'पैसे जमा',
              labelRoman: 'Payment',
              variant: 'choice',
              payload: { type: 'bare_customer_action', value: `${c.id}:payment` },
            },
          ],
          speakText: `${c.nameHi} के लिए क्या करना है? बाकी, एंट्री, या पैसे जमा?`,
        };
        return {
          nextState: { ...state, failureCount: 0, pending: null },
          botMessages: [menuMsg],
          autoSpeakText: menuMsg.speakText ?? null,
          openFallbackPicker: false,
        };
      }
    }

    const msg: ChatMessage = {
      id: makeMsgId(),
      sender: 'bot',
      textHi: 'समझ नहीं आया। आप बोल सकते हैं:',
      textRoman: 'Samajh nahi aaya. Aap bol sakte hain:',
      timestamp: nowTimeIso(),
      actions: EXAMPLE_CHIPS,
      speakText: 'समझ नहीं आया। आप नीचे दिए उदाहरण बोल सकते हैं।',
    };
    return {
      nextState: { ...state, pending: null },
      botMessages: [msg],
      autoSpeakText: msg.speakText ?? null,
      openFallbackPicker: false,
    };
  }

  // Overdue list doesn't need a customer name
  if (nlu.intent === 'overdue_list') {
    const minDays = nlu.days ?? 30;
    const items = getOverdueCustomers(state.customers, state.entries, minDays);
    const overdueMsg: ChatMessage =
      items.length > 0
        ? {
            id: makeMsgId(),
            sender: 'bot',
            textHi: `${minDays} दिन से ज़्यादा बाकी वाले ग्राहक (${items.length}):`,
            textRoman: `${minDays} din se zyada baaki wale grahak (${items.length}):`,
            timestamp: nowTimeIso(),
            overdueItems: items,
            speakText: `${minDays} दिन से ज्यादा बाकी वाले ${items.length} ग्राहक हैं: ${items
              .map((i) => `${i.nameHi} के ${i.amount} रुपये`)
              .join(', ')}।`,
          }
        : {
            id: makeMsgId(),
            sender: 'bot',
            textHi: `${minDays} दिन से ज़्यादा कोई उधार बाकी नहीं है।`,
            textRoman: `${minDays} din se zyada koi udhaar baaki nahi hai.`,
            timestamp: nowTimeIso(),
            speakText: `${minDays} दिन से ज्यादा कोई उधार बाकी नहीं है।`,
          };

    const second = maybePromptSecondPart(nlu.secondPart);
    const messages = second.msg ? [overdueMsg, second.msg] : [overdueMsg];
    return {
      nextState: { ...state, failureCount: 0, pending: second.pending },
      botMessages: messages,
      autoSpeakText: second.speak ?? overdueMsg.speakText ?? null,
      openFallbackPicker: false,
    };
  }

  // Full dues list ("kaun kaun ka baaki hai", "sabka hisaab")
  if (nlu.intent === 'dues_list') {
    const { items, total } = getDuesList(state.customers);
    const duesMsg: ChatMessage =
      items.length > 0
        ? {
            id: makeMsgId(),
            sender: 'bot',
            textHi: `सबका बाकी हिसाब (${items.length} ग्राहक) — कुल बाकी: ₹${formatRupees(total)}`,
            textRoman: `Sabka baaki hisaab (${items.length} grahak) — Kul total: ₹${formatRupees(total)}`,
            timestamp: nowTimeIso(),
            overdueItems: items,
            speakText: `${items.length} ग्राहकों का कुल ${formatRupees(total)} रुपये बाकी है। सबसे ज्यादा ${
              items[0].nameHi
            } के ${formatRupees(items[0].amount)} रुपये हैं।`,
          }
        : {
            id: makeMsgId(),
            sender: 'bot',
            textHi: 'अभी किसी ग्राहक का उधार बाकी नहीं है।',
            textRoman: 'Abhi kisi grahak ka udhaar baaki nahi hai.',
            timestamp: nowTimeIso(),
            speakText: 'अभी किसी ग्राहक का उधार बाकी नहीं है।',
          };

    const second = maybePromptSecondPart(nlu.secondPart);
    const messages = second.msg ? [duesMsg, second.msg] : [duesMsg];
    return {
      nextState: { ...state, failureCount: 0, pending: second.pending },
      botMessages: messages,
      autoSpeakText: second.speak ?? duesMsg.speakText ?? null,
      openFallbackPicker: false,
    };
  }

  // Undo last entry
  if (nlu.intent === 'undo') {
    let targetEntry = getLatestEntry(state.entries);
    if (nlu.customer) {
      const m = matchCustomer(nlu.customer, state.customers);
      if (m.status === 'exact') {
        const custEntries = getCustomerHistory(state.entries, m.customer.id, 1);
        targetEntry = custEntries[0] ?? null;
      }
    }

    if (!targetEntry) {
      const msg: ChatMessage = {
        id: makeMsgId(),
        sender: 'bot',
        textHi: 'हटाने के लिए कोई पिछली एंट्री नहीं मिली।',
        textRoman: 'Hatane ke liye koi pichhli entry nahi mili.',
        timestamp: nowTimeIso(),
        speakText: 'हटाने के लिए कोई पिछली एंट्री नहीं मिली।',
      };
      return {
        nextState: { ...state, pending: null },
        botMessages: [msg],
        autoSpeakText: msg.speakText ?? null,
        openFallbackPicker: false,
      };
    }

    const cust = state.customers.find((c) => c.id === targetEntry.customerId);
    const custName = cust?.name ?? targetEntry.customerName;
    const custNameHi = cust?.nameHi ?? targetEntry.customerName;
    const dispAmt =
      targetEntry.goodsAmount > 0 ? targetEntry.goodsAmount : targetEntry.paidAmount;

    const msg: ChatMessage = {
      id: makeMsgId(),
      sender: 'bot',
      textHi: `${custNameHi} की आखिरी एंट्री (${formatRupees(dispAmt)}) हटा दें?`,
      textRoman: `${custName} ki aakhri entry (${dispAmt}) hata dein?`,
      timestamp: nowTimeIso(),
      actions: buildYesNoActions('confirm_pending'),
    };
    msg.speakText = msg.textHi;

    return {
      nextState: {
        ...state,
        failureCount: 0,
        pending: {
          kind: 'confirm_undo',
          entryId: targetEntry.id,
          customerId: targetEntry.customerId,
          customerName: custName,
          customerNameHi: custNameHi,
          displayAmount: dispAmt,
          secondPart: nlu.secondPart ?? null,
        },
      },
      botMessages: [msg],
      autoSpeakText: msg.textHi,
      openFallbackPicker: false,
    };
  }

  // Remaining intents require a customer (missing amount with known customer goes to "Kitne rupaye?" + number pad)
  if (!nlu.customer) {
    const nextFailures = state.failureCount + 1;
    const openPicker = nextFailures >= 2;
    const msg: ChatMessage = {
      id: makeMsgId(),
      sender: 'bot',
      textHi: openPicker
        ? 'आवाज़ साफ़ नहीं आई। नीचे से नाम और रकम चुनें।'
        : 'आवाज़ साफ़ नहीं आई, दोबारा बोलें।',
      textRoman: openPicker
        ? 'Awaaz saaf nahi aayi. Neeche se naam aur rakam chunein.'
        : 'Awaaz saaf nahi aayi, dobara bolein.',
      timestamp: nowTimeIso(),
      speakText: 'आवाज़ साफ़ नहीं आई, दोबारा बोलें।',
    };
    return {
      nextState: { ...state, failureCount: nextFailures },
      botMessages: [msg],
      autoSpeakText: msg.speakText ?? null,
      openFallbackPicker: openPicker,
    };
  }

  // Fuzzy match customer name
  const match = matchCustomer(nlu.customer, state.customers);
  if (match.status === 'exact') {
    return buildConfirmationForCustomer(match.customer, nlu, state);
  }

  if (match.status === 'ambiguous') {
    const [c1, c2] = match.candidates;
    const msg: ChatMessage = {
      id: makeMsgId(),
      sender: 'bot',
      textHi: `${c1.nameHi} या ${c2.nameHi}?`,
      textRoman: `${c1.name} ya ${c2.name}?`,
      timestamp: nowTimeIso(),
      actions: [
        {
          id: `pick-${c1.id}`,
          labelHi: c1.nameHi,
          labelRoman: c1.name,
          variant: 'choice',
          payload: { type: 'pick_customer', value: c1.id },
        },
        {
          id: `pick-${c2.id}`,
          labelHi: c2.nameHi,
          labelRoman: c2.name,
          variant: 'choice',
          payload: { type: 'pick_customer', value: c2.id },
        },
      ],
    };
    msg.speakText = msg.textHi;
    return {
      nextState: {
        ...state,
        failureCount: 0,
        pending: {
          kind: 'disambiguate_customer',
          candidates: [c1, c2],
          originalNlu: nlu,
        },
      },
      botMessages: [msg],
      autoSpeakText: msg.textHi,
      openFallbackPicker: false,
    };
  }

  // Unknown customer for read-only / limit queries: say so and do not guess
  if (
    nlu.intent === 'ask_balance' ||
    nlu.intent === 'history' ||
    nlu.intent === 'set_limit' ||
    nlu.intent === 'settle_balance'
  ) {
    const notFoundMsg: ChatMessage = {
      id: makeMsgId(),
      sender: 'bot',
      textHi: `यह नाम खाते में नहीं मिला: ${match.proposedNameHi}।`,
      textRoman: `Yeh naam khaate mein nahi mila: ${match.proposedName}.`,
      timestamp: nowTimeIso(),
      speakText: `${match.proposedNameHi} नाम खाते में नहीं मिला।`,
    };
    return {
      nextState: { ...state, failureCount: 0, pending: null },
      botMessages: [notFoundMsg],
      autoSpeakText: notFoundMsg.speakText ?? null,
      openFallbackPicker: false,
    };
  }

  // New customer for record_entry / payment_received
  const msg: ChatMessage = {
    id: makeMsgId(),
    sender: 'bot',
    textHi: `नया नाम: ${match.proposedNameHi}। जोड़ें?`,
    textRoman: `Naya naam: ${match.proposedName}. Jodein?`,
    timestamp: nowTimeIso(),
    actions: buildYesNoActions('confirm_new_customer', 'हाँ, जोड़ें', 'Haan, Jodein'),
  };
  msg.speakText = msg.textHi;
  return {
    nextState: {
      ...state,
      failureCount: 0,
      pending: {
        kind: 'confirm_new_customer',
        proposedName: match.proposedName,
        proposedNameHi: match.proposedNameHi,
        originalNlu: nlu,
      },
    },
    botMessages: [msg],
    autoSpeakText: msg.textHi,
    openFallbackPicker: false,
  };
}

export function handleAction(
  payload: ChatActionButton['payload'],
  state: EngineState,
): EngineOutput {
  if (payload.type === 'cancel_pending') {
    const secondPart =
      state.pending && 'secondPart' in state.pending ? state.pending.secondPart : null;
    const cancelMsg: ChatMessage = {
      id: makeMsgId(),
      sender: 'bot',
      textHi: 'ठीक है, रद्द कर दिया।',
      textRoman: 'Theek hai, cancel kar diya.',
      timestamp: nowTimeIso(),
      speakText: 'ठीक है, रद्द कर दिया।',
    };
    const second = maybePromptSecondPart(secondPart);
    return {
      nextState: { ...state, pending: second.pending },
      botMessages: second.msg ? [cancelMsg, second.msg] : [cancelMsg],
      autoSpeakText: second.speak ?? cancelMsg.speakText ?? null,
      openFallbackPicker: false,
    };
  }

  if (payload.type === 'bare_customer_action' && payload.value) {
    const [custId, op] = payload.value.split(':');
    const target = state.customers.find((c) => c.id === custId);
    if (!target) {
      return {
        nextState: state,
        botMessages: [],
        autoSpeakText: null,
        openFallbackPicker: false,
      };
    }
    if (op === 'balance') {
      return buildConfirmationForCustomer(
        target,
        { intent: 'ask_balance', customer: target.name, amount: null, paid: null, confidence: 0.99 },
        { ...state, pending: null },
      );
    }
    if (op === 'history') {
      return buildConfirmationForCustomer(
        target,
        { intent: 'history', customer: target.name, amount: null, paid: null, count: 5, confidence: 0.99 },
        { ...state, pending: null },
      );
    }
    if (op === 'payment') {
      return buildPickAmountPrompt(target, 'payment', [], null, { ...state, pending: null });
    }
  }

  if (payload.type === 'pick_amount' && state.pending?.kind === 'pick_amount') {
    const pendingPick = state.pending;
    const chosenAmt = Number(payload.value ?? '0');
    const target = state.customers.find((c) => c.id === pendingPick.customerId);
    const mode = pendingPick.mode;
    const allowZero = mode === 'credit_paid';
    if (!target || !Number.isFinite(chosenAmt) || (allowZero ? chosenAmt < 0 : chosenAmt <= 0)) {
      return {
        nextState: state,
        botMessages: [],
        autoSpeakText: null,
        openFallbackPicker: false,
      };
    }

    if (mode === 'sanity_goods') {
      return buildPickAmountPrompt(
        target,
        'credit_paid',
        [],
        pendingPick.secondPart ?? null,
        { ...state, pending: null },
        0,
        chosenAmt,
        true,
      );
    }

    const preservedPaid = pendingPick.preservedPaid ?? 0;
    const preservedGoods = pendingPick.preservedGoods ?? 0;
    const secondPart = pendingPick.secondPart ?? null;
    const syntheticNlu: NluResult = {
      intent:
        mode === 'credit' || mode === 'credit_paid'
          ? 'record_entry'
          : mode === 'limit'
            ? 'set_limit'
            : 'payment_received',
      customer: target.name,
      amount: mode === 'credit_paid' ? preservedGoods : chosenAmt,
      paid:
        mode === 'payment' || mode === 'credit_paid'
          ? chosenAmt
          : mode === 'limit'
            ? 0
            : preservedPaid,
      confidence: 0.99,
      skipSanityCheck: Boolean(pendingPick.sanityWarned),
      secondPart,
    };
    return buildConfirmationForCustomer(target, syntheticNlu, {
      ...state,
      pending: null,
    });
  }

  if (payload.type === 'pick_customer' && state.pending?.kind === 'disambiguate_customer') {
    const chosen = state.customers.find((c) => c.id === payload.value);
    if (!chosen) {
      return {
        nextState: { ...state, pending: null },
        botMessages: [],
        autoSpeakText: null,
        openFallbackPicker: false,
      };
    }
    return buildConfirmationForCustomer(chosen, state.pending.originalNlu, {
      ...state,
      pending: null,
    });
  }

  if (payload.type === 'confirm_new_customer' && state.pending?.kind === 'confirm_new_customer') {
    const { proposedName, proposedNameHi, originalNlu } = state.pending;
    const { customers, customer } = createCustomerRecord(
      state.customers,
      proposedName,
      proposedNameHi,
    );
    const nextState: EngineState = {
      ...state,
      customers,
      pending: null,
    };
    return buildConfirmationForCustomer(customer, originalNlu, nextState);
  }

  if (payload.type === 'run_second_intent' && state.pending?.kind === 'confirm_second_intent') {
    const secondTranscript = state.pending.secondTranscript;
    return {
      nextState: { ...state, pending: null },
      botMessages: [],
      autoSpeakText: null,
      openFallbackPicker: false,
      queuedSecondPartToRun: secondTranscript,
    };
  }

  if (payload.type === 'confirm_pending' && state.pending) {
    if (state.pending.kind === 'confirm_entry') {
      const { customerId, customerName, customerNameHi, goodsAmount, paidAmount, secondPart } =
        state.pending;
      const maxAmt = Math.max(goodsAmount, paidAmount);
      if (maxAmt >= 5000) {
        const msg: ChatMessage = {
          id: makeMsgId(),
          sender: 'bot',
          textHi: `पक्का ${formatRupees(maxAmt)} रुपये?`,
          textRoman: `Pakka ${maxAmt}?`,
          timestamp: nowTimeIso(),
          actions: buildYesNoActions('confirm_large_amount', 'हाँ, पक्का', 'Pakka'),
        };
        msg.speakText = msg.textHi;
        return {
          nextState: {
            ...state,
            pending: {
              kind: 'confirm_large_amount',
              inner: {
                kind: 'confirm_entry',
                customerId,
                customerName,
                customerNameHi,
                goodsAmount,
                paidAmount,
              },
              flaggedAmount: maxAmt,
              secondPart,
            },
          },
          botMessages: [msg],
          autoSpeakText: msg.textHi,
          openFallbackPicker: false,
        };
      }

      const applied = applyEntry(state.customers, state.entries, {
        customerId,
        goodsAmount,
        paidAmount,
      });
      const savedCopy = formatSavedBalanceReply(customerName, customerNameHi, applied.newBalance, false);
      const savedMsg: ChatMessage = {
        id: makeMsgId(),
        sender: 'bot',
        textHi: savedCopy.textHi,
        textRoman: savedCopy.textRoman,
        timestamp: nowTimeIso(),
        speakText: savedCopy.speakText,
      };
      const second = maybePromptSecondPart(secondPart);
      return {
        nextState: {
          ...state,
          customers: applied.customers,
          entries: applied.entries,
          pending: second.pending,
        },
        botMessages: second.msg ? [savedMsg, second.msg] : [savedMsg],
        autoSpeakText: second.speak ?? savedMsg.speakText ?? null,
        openFallbackPicker: false,
      };
    }

    if (state.pending.kind === 'confirm_payment') {
      const { customerId, customerName, customerNameHi, paidAmount, secondPart } = state.pending;
      if (paidAmount >= 5000) {
        const msg: ChatMessage = {
          id: makeMsgId(),
          sender: 'bot',
          textHi: `पक्का ${formatRupees(paidAmount)} रुपये?`,
          textRoman: `Pakka ${paidAmount}?`,
          timestamp: nowTimeIso(),
          actions: buildYesNoActions('confirm_large_amount', 'हाँ, पक्का', 'Pakka'),
        };
        msg.speakText = msg.textHi;
        return {
          nextState: {
            ...state,
            pending: {
              kind: 'confirm_large_amount',
              inner: {
                kind: 'confirm_payment',
                customerId,
                customerName,
                customerNameHi,
                paidAmount,
              },
              flaggedAmount: paidAmount,
              secondPart,
            },
          },
          botMessages: [msg],
          autoSpeakText: msg.textHi,
          openFallbackPicker: false,
        };
      }

      const applied = applyEntry(state.customers, state.entries, {
        customerId,
        goodsAmount: 0,
        paidAmount,
      });
      const savedCopy = formatSavedBalanceReply(customerName, customerNameHi, applied.newBalance, true);
      const savedMsg: ChatMessage = {
        id: makeMsgId(),
        sender: 'bot',
        textHi: savedCopy.textHi,
        textRoman: savedCopy.textRoman,
        timestamp: nowTimeIso(),
        speakText: savedCopy.speakText,
      };
      const second = maybePromptSecondPart(secondPart);
      return {
        nextState: {
          ...state,
          customers: applied.customers,
          entries: applied.entries,
          pending: second.pending,
        },
        botMessages: second.msg ? [savedMsg, second.msg] : [savedMsg],
        autoSpeakText: second.speak ?? savedMsg.speakText ?? null,
        openFallbackPicker: false,
      };
    }

    if (state.pending.kind === 'confirm_undo') {
      const { entryId, customerName, customerNameHi, displayAmount, secondPart } = state.pending;
      const undone = undoEntry(state.customers, state.entries, entryId);
      const undoneMsg: ChatMessage = {
        id: makeMsgId(),
        sender: 'bot',
        textHi: `हटा दिया! ${customerNameHi} की ${formatRupees(displayAmount)} रुपये की एंट्री रद्द हो गई।`,
        textRoman: `Hata diya! ${customerName} ki ${displayAmount} rupaye ki entry cancel ho gayi.`,
        timestamp: nowTimeIso(),
        speakText: `हटा दिया। ${customerNameHi} की ${formatRupees(displayAmount)} रुपये की एंट्री रद्द हो गई।`,
      };
      const second = maybePromptSecondPart(secondPart);
      return {
        nextState: {
          ...state,
          customers: undone.customers,
          entries: undone.entries,
          pending: second.pending,
        },
        botMessages: second.msg ? [undoneMsg, second.msg] : [undoneMsg],
        autoSpeakText: second.speak ?? undoneMsg.speakText ?? null,
        openFallbackPicker: false,
      };
    }
  }

  if (payload.type === 'confirm_large_amount' && state.pending?.kind === 'confirm_large_amount') {
    const { inner, secondPart } = state.pending;
    if (inner.kind === 'confirm_entry') {
      const applied = applyEntry(state.customers, state.entries, {
        customerId: inner.customerId,
        goodsAmount: inner.goodsAmount,
        paidAmount: inner.paidAmount,
      });
      const savedCopy = formatSavedBalanceReply(inner.customerName, inner.customerNameHi, applied.newBalance, false);
      const savedMsg: ChatMessage = {
        id: makeMsgId(),
        sender: 'bot',
        textHi: savedCopy.textHi,
        textRoman: savedCopy.textRoman,
        timestamp: nowTimeIso(),
        speakText: savedCopy.speakText,
      };
      const second = maybePromptSecondPart(secondPart);
      return {
        nextState: {
          ...state,
          customers: applied.customers,
          entries: applied.entries,
          pending: second.pending,
        },
        botMessages: second.msg ? [savedMsg, second.msg] : [savedMsg],
        autoSpeakText: second.speak ?? savedMsg.speakText ?? null,
        openFallbackPicker: false,
      };
    } else {
      const applied = applyEntry(state.customers, state.entries, {
        customerId: inner.customerId,
        goodsAmount: 0,
        paidAmount: inner.paidAmount,
      });
      const savedCopy = formatSavedBalanceReply(inner.customerName, inner.customerNameHi, applied.newBalance, true);
      const savedMsg: ChatMessage = {
        id: makeMsgId(),
        sender: 'bot',
        textHi: savedCopy.textHi,
        textRoman: savedCopy.textRoman,
        timestamp: nowTimeIso(),
        speakText: savedCopy.speakText,
      };
      const second = maybePromptSecondPart(secondPart);
      return {
        nextState: {
          ...state,
          customers: applied.customers,
          entries: applied.entries,
          pending: second.pending,
        },
        botMessages: second.msg ? [savedMsg, second.msg] : [savedMsg],
        autoSpeakText: second.speak ?? savedMsg.speakText ?? null,
        openFallbackPicker: false,
      };
    }
  }

  return {
    nextState: state,
    botMessages: [],
    autoSpeakText: null,
    openFallbackPicker: false,
  };
}
