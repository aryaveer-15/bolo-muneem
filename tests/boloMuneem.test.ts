import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractNumbers,
  extractTimeAmountCandidates,
  normalizeNumberWords,
} from '../src/utils/numberParser.ts';
import { matchCustomer } from '../src/utils/fuzzyMatch.ts';
import { createSeedData } from '../src/services/ledgerStore.ts';
import { parseUtteranceLocal } from '../src/services/nluService.ts';
import { handleAction, processNluResult, EngineState } from '../src/services/chatEngine.ts';
import {
  buildCustomerStatementMessage,
  buildWhatsAppStatementUrl,
} from '../src/utils/statementShare.ts';
import {
  applyRestoredBackup,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  buildLedgerCsv,
  createBackupPayload,
  getBackupFilename,
  MAX_BACKUP_FILE_BYTES,
  shouldShowBackupReminder,
  validateAndParseBackup,
} from '../src/utils/backupRestore.ts';
import {
  buildPayPageUrl,
  buildUpiUri,
  isValidUpiId,
} from '../src/utils/upiLink.ts';
import {
  clearShopDetails,
  loadShopDetails,
  saveShopDetails,
} from '../src/utils/shopDetails.ts';
import {
  buildCustomerWhatsAppMessage,
  buildCustomerWhatsAppUrl,
} from '../src/utils/whatsappShare.ts';
import {
  createHindiRecognition,
  isSpeechRecognitionSupported,
  mapSpeechErrorToMessage,
} from '../src/services/speechService.ts';
import { resolveBestVoiceAlternative } from '../src/utils/voiceAlternatives.ts';

function freshState(): EngineState {
  const seed = createSeedData();
  return {
    customers: seed.customers,
    entries: seed.entries,
    pending: null,
    failureCount: 0,
  };
}

test('Indian number words, normalization & time/date non-splitting', () => {
  assert.equal(normalizeNumberWords('पोने तीन सौ'), 'paune तीन सौ');
  assert.equal(normalizeNumberWords('pone teen sau'), 'paune teen sau');
  assert.deepEqual(
    extractNumbers('pone teen sau').map((n) => n.value),
    [275],
  );
  assert.deepEqual(
    extractNumbers('पोने तीन सौ').map((n) => n.value),
    [275],
  );
  assert.deepEqual(
    extractNumbers('dedh sau').map((n) => n.value),
    [150],
  );
  assert.deepEqual(
    extractNumbers('dhai sau').map((n) => n.value),
    [250],
  );
  assert.deepEqual(
    extractNumbers('sawa do sau').map((n) => n.value),
    [225],
  );
  assert.deepEqual(
    extractNumbers('paune teen sau').map((n) => n.value),
    [275],
  );
  assert.deepEqual(
    extractNumbers('saade teen sau').map((n) => n.value),
    [350],
  );
  assert.deepEqual(
    extractNumbers('do hazaar').map((n) => n.value),
    [2000],
  );
  assert.deepEqual(
    extractNumbers('Sharma ji ne dedh sau ka saaman liya, 50 diye.').map((n) => n.value),
    [150, 50],
  );
  assert.deepEqual(
    extractNumbers('Sharma ji ne fifty rupees diye').map((n) => n.value),
    [50],
  );
  assert.deepEqual(
    extractNumbers('शर्मा जी ने डेढ़ सौ का सामान लिया, ५० दिए').map((n) => n.value),
    [150, 50],
  );

  // Never split time-like or date-like patterns into two numbers
  assert.deepEqual(extractNumbers('3:45'), []);
  assert.deepEqual(extractNumbers('Sharma ji ne 3:45 ka saaman liya'), []);
  assert.deepEqual(extractNumbers('12/05/2026 ko'), []);
  assert.deepEqual(extractNumbers('28-11 ko 150 diye').map((n) => n.value), [150]);
});

test('Time-like transcript "3:45" asks "Kitne rupaye? 275 ya 375?" with buttons and number pad', () => {
  const state = freshState();
  const nlu = parseUtteranceLocal('Sharma ji ne 3:45 ka saaman liya');
  assert.equal(nlu.intent, 'record_entry');
  assert.equal(nlu.customer, 'Sharma ji');
  assert.equal(nlu.amount, null);
  assert.deepEqual(nlu.timeAmountCandidates, [275, 375]);

  const out = processNluResult(nlu, state);
  assert.ok(out.botMessages[0].textRoman.includes('Kitne rupaye? 275 ya 375?'));
  assert.equal(out.botMessages[0].showInlineNumpad, true);
  assert.equal(out.botMessages[0].actions?.length, 2);
  assert.equal(out.nextState.pending?.kind, 'pick_amount');

  const picked = handleAction({ type: 'pick_amount', value: '275' }, out.nextState);
  assert.ok(picked.botMessages[0].textRoman.includes('Sharma ji: 275 ka saaman'));
  assert.equal(picked.nextState.pending?.kind, 'confirm_entry');
});

test('Intent 1: Record entry requires confirmation before saving', () => {
  const state = freshState();
  const nlu = parseUtteranceLocal('Sharma ji ne dedh sau ka saaman liya, 50 diye.');
  assert.equal(nlu.intent, 'record_entry');
  assert.equal(nlu.customer, 'Sharma ji');
  assert.equal(nlu.amount, 150);
  assert.equal(nlu.paid, 50);
  assert.ok(nlu.confidence >= 0.6);

  const step1 = processNluResult(nlu, state);
  assert.equal(step1.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 800);
  assert.equal(step1.nextState.entries.length, state.entries.length);
  assert.ok(step1.botMessages[0].textRoman.includes('150 ka saaman, 50 diye. 100 baaki. Sahi hai?'));

  const yesNlu = parseUtteranceLocal('haan', { hasPendingConfirmation: true });
  assert.equal(yesNlu.intent, 'confirm_yes');
  const step2 = processNluResult(yesNlu, step1.nextState);
  assert.equal(step2.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 900);
  assert.equal(step2.nextState.entries.length, state.entries.length + 1);
});

test('Pending confirmation rejects on galat/cancel/nahi/rehne do without undoing saved entries', () => {
  const state = freshState();
  const step1 = processNluResult(
    parseUtteranceLocal('Sharma ji ne 200 ka saaman liya'),
    state,
  );
  assert.equal(step1.nextState.pending?.kind, 'confirm_entry');

  for (const phrase of ['galat', 'cancel', 'nahi', 'rehne do', 'galat tha, cancel karo']) {
    const rejectNlu = parseUtteranceLocal(phrase, { hasPendingConfirmation: true });
    assert.equal(rejectNlu.intent, 'confirm_no', `Expected confirm_no for "${phrase}"`);
    const rejected = processNluResult(rejectNlu, step1.nextState);
    assert.equal(rejected.nextState.pending, null);
    assert.equal(rejected.nextState.entries.length, state.entries.length);
    assert.equal(rejected.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 800);
  }

  // Only when NOTHING is pending does "galat tha, cancel karo" mean undo of last saved entry
  const idleUndo = parseUtteranceLocal('galat tha, cancel karo', {
    hasPendingConfirmation: false,
  });
  assert.equal(idleUndo.intent, 'undo');
  const askUndo = processNluResult(idleUndo, state);
  assert.equal(askUndo.nextState.pending?.kind, 'confirm_undo');
  assert.equal(askUndo.nextState.entries.length, state.entries.length);
});

test('Intent 2: Ask balance is text-only (never auto-spoken) with Sunein button', () => {
  const state = freshState();
  const nlu = parseUtteranceLocal('Sharma ji ka kitna baaki hai?');
  assert.equal(nlu.intent, 'ask_balance');
  const out = processNluResult(nlu, state);

  assert.equal(out.autoSpeakText, null);
  assert.equal(out.botMessages[0].isPrivateBalance, true);
  assert.ok(out.botMessages[0].textRoman.includes('800 rupaye baaki hai'));
  assert.ok(out.botMessages[0].speakText);
});

test('Intent 3: Overdue list (> 30 days)', () => {
  const state = freshState();
  const nlu = parseUtteranceLocal('Kaun kaun 30 din se zyada baaki hai?');
  assert.equal(nlu.intent, 'overdue_list');
  const out = processNluResult(nlu, state);
  const items = out.botMessages[0].overdueItems ?? [];
  assert.equal(items.length, 3);
  assert.ok(items.every((i) => i.daysPending > 30));
});

test('Intent 4: History (newest first, up to 5)', () => {
  const state = freshState();
  const nlu = parseUtteranceLocal('Sharma ji ki pichhli 5 entries.');
  assert.equal(nlu.intent, 'history');
  const out = processNluResult(nlu, state);
  const items = out.botMessages[0].historyItems ?? [];
  assert.equal(items.length, 5);
  for (let i = 1; i < items.length; i++) {
    assert.ok(
      new Date(items[i - 1].timestamp).getTime() >= new Date(items[i].timestamp).getTime(),
    );
  }
});

test('Intent 5: Payment received (English/Hinglish mixed) requires confirmation', () => {
  const state = freshState();
  const nlu = parseUtteranceLocal('Sharma ji ne fifty rupees diye');
  assert.equal(nlu.intent, 'payment_received');
  assert.equal(nlu.paid, 50);

  const step1 = processNluResult(nlu, state);
  assert.equal(step1.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 800);
  const step2 = handleAction({ type: 'confirm_pending' }, step1.nextState);
  assert.equal(step2.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 750);
});

test('Intent 6: Undo removes last entry only after confirmation', () => {
  let state = freshState();
  const rec = processNluResult(parseUtteranceLocal('Sharma ji ne dedh sau ka saaman liya'), state);
  state = handleAction({ type: 'confirm_pending' }, rec.nextState).nextState;
  assert.equal(state.customers.find((c) => c.id === 'cust-sharma')?.balance, 950);

  const undoNlu = parseUtteranceLocal('Galat tha, cancel karo');
  assert.equal(undoNlu.intent, 'undo');
  const step1 = processNluResult(undoNlu, state);
  assert.ok(step1.botMessages[0].textRoman.includes('aakhri entry (150) hata dein?'));
  assert.equal(step1.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 950);

  const step2 = handleAction({ type: 'confirm_pending' }, step1.nextState);
  assert.equal(step2.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 800);
});

test('Fuzzy customer matching: exact, ambiguous two-choice, and new names like Mama ji / Gupta ji', () => {
  const { customers } = freshState();

  const devMatch = matchCustomer('शर्मा जी', customers);
  assert.equal(devMatch.status, 'exact');
  if (devMatch.status === 'exact') assert.equal(devMatch.customer.name, 'Sharma ji');

  const ambig = matchCustomer('Marma ji', customers);
  assert.equal(ambig.status, 'ambiguous');
  if (ambig.status === 'ambiguous') {
    const names = ambig.candidates.map((c) => c.name).sort();
    assert.deepEqual(names, ['Sharma ji', 'Verma ji']);
  }

  for (const newName of ['Mama ji', 'Gupta ji', 'Chacha ji']) {
    const res = matchCustomer(newName, customers);
    assert.equal(res.status, 'none', `Expected 'none' for "${newName}"`);
    if (res.status === 'none') {
      assert.equal(res.proposedName, newName);
    }
  }
});

test('New customer flow adds customer and proceeds to entry confirmation', () => {
  const state = freshState();
  const nlu = parseUtteranceLocal('Mama ji ne 200 ka saaman liya');
  const step1 = processNluResult(nlu, state);
  assert.ok(step1.botMessages[0].textRoman.includes('Naya naam: Mama ji. Jodein?'));

  const step2 = handleAction({ type: 'confirm_new_customer' }, step1.nextState);
  assert.ok(step2.nextState.customers.some((c) => c.name === 'Mama ji'));
  assert.ok(step2.botMessages[0].textRoman.includes('Mama ji: 200 ka saaman'));

  const step3 = handleAction({ type: 'confirm_pending' }, step2.nextState);
  assert.equal(step3.nextState.customers.find((c) => c.name === 'Mama ji')?.balance, 200);
});

test('Sanity checks before confirmation: amount < 10 warns once; paid > goods adjusts baaki or shows Advance', () => {
  const state = freshState();

  // Amount under 10 -> keeps customer and shows inline number pad ("Kitne ka saaman?")
  const lowGoods = processNluResult(
    parseUtteranceLocal('Sharma ji ne 5 rupaye ka saaman liya'),
    state,
  );
  assert.ok(lowGoods.botMessages[0].textRoman.includes('Yeh sahi nahi lag raha, dobara batayein'));
  assert.ok(lowGoods.botMessages[1].textRoman.includes('Kitne ka saaman?'));
  assert.equal(lowGoods.botMessages[1].showInlineNumpad, true);
  assert.equal(lowGoods.nextState.pending?.kind, 'pick_amount');

  // Paid above goods within balance (800): 100 goods, 200 paid -> Purana baaki 100 kam hoga
  const paidWithin = processNluResult(
    parseUtteranceLocal('Sharma ji ne 100 ka saaman liya, 200 diye'),
    state,
  );
  assert.ok(
    paidWithin.botMessages[0].textRoman.includes(
      'Sharma ji: 100 ka saaman, 200 diye. Purana baaki 100 kam hoga. Naya baaki: 700. Sahi hai?',
    ),
  );
  assert.equal(paidWithin.nextState.pending?.kind, 'confirm_entry');

  // Payment exceeding balance (800 -> 1000 paid) -> Advance ₹200 jama hoga (never negative balance)
  const advPay = processNluResult(
    parseUtteranceLocal('Sharma ji ne 1000 wapas diye'),
    state,
  );
  assert.ok(advPay.botMessages[0].textRoman.includes('Advance ₹200 jama hoga. Sahi hai?'));
  assert.ok(!advPay.botMessages[0].textRoman.includes('-200'));
  assert.equal(advPay.nextState.pending?.kind, 'confirm_payment');
});

test('Amounts >= 5000 require a second confirmation (Pakka 5000?)', () => {
  const state = freshState();
  const nlu = parseUtteranceLocal('Sharma ji ne 5000 ka saaman liya');
  const step1 = processNluResult(nlu, state);
  assert.ok(step1.botMessages[0].textRoman.includes('Sahi hai?'));

  const step2 = handleAction({ type: 'confirm_pending' }, step1.nextState);
  assert.ok(step2.botMessages[0].textRoman.includes('Pakka 5000?'));
  assert.equal(step2.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 800);

  const step3 = handleAction({ type: 'confirm_large_amount' }, step2.nextState);
  assert.equal(step3.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 5800);
});

test('Low confidence or missing customer triggers fallback picker after 2 failures', () => {
  let state = freshState();
  const fail1 = processNluResult(
    parseUtteranceLocal('kuch bola', { speechConfidence: 0.4 }),
    state,
  );
  assert.ok(fail1.botMessages[0].textRoman.includes('Awaaz saaf nahi aayi, dobara bolein.'));
  assert.equal(fail1.openFallbackPicker, false);

  state = fail1.nextState;
  const fail2 = processNluResult(parseUtteranceLocal('saaman liya'), state);
  assert.equal(fail2.openFallbackPicker, true);
});

test('Two things at once handles first and queues second after confirmation', () => {
  const state = freshState();
  const nlu = parseUtteranceLocal(
    'Sharma ji ne 200 ka saaman liya aur Verma ji ka kitna baaki hai?',
  );
  assert.equal(nlu.intent, 'record_entry');
  assert.equal(nlu.customer, 'Sharma ji');
  assert.equal(nlu.amount, 200);
  assert.equal(nlu.secondPart, 'Verma ji ka kitna baaki hai?');

  const step1 = processNluResult(nlu, state);
  const step2 = handleAction({ type: 'confirm_pending' }, step1.nextState);
  assert.equal(step2.botMessages.length, 2);
  assert.ok(step2.botMessages[1].textRoman.includes('Doosri baat'));

  const step3 = handleAction({ type: 'run_second_intent' }, step2.nextState);
  assert.equal(step3.queuedSecondPartToRun, 'Verma ji ka kitna baaki hai?');
});

test('Unrecognized request shows 3 example chips', () => {
  const state = freshState();
  const nlu = parseUtteranceLocal('aaj mausam bahut achha hai');
  const out = processNluResult(nlu, state);
  assert.ok(out.botMessages[0].textRoman.includes('Samajh nahi aaya. Aap bol sakte hain:'));
  assert.equal(out.botMessages[0].actions?.length, 3);
});

import {
  buildWhatsAppReminderUrl,
  clearLedgerInStore,
  deleteLedgerEntry,
  deleteStoreEntry,
  editLedgerEntry,
  getLedgerSnapshot,
  getLedgerSummary,
  getOverdueCustomers,
  getOverdueDaysForCustomer,
  loadLedger,
  loadSampleDataInStore,
  saveLedger,
  setCustomerLimit,
  subscribeLedger,
  validateEntryAmounts,
} from '../src/services/ledgerStore.ts';

test('Unknown customer on balance/history/limit says unknown and does not guess', () => {
  const state = freshState();
  const balOut = processNluResult(parseUtteranceLocal('Mama ji ka kitna baaki hai?'), state);
  assert.ok(balOut.botMessages[0].textRoman.includes('nahi mila: Mama ji'));
  assert.equal(balOut.nextState.pending, null);
  assert.equal(balOut.nextState.customers.length, state.customers.length);

  const limOut = processNluResult(parseUtteranceLocal('Mama ji ki limit 1000 rakho'), state);
  assert.ok(limOut.botMessages[0].textRoman.includes('nahi mila: Mama ji'));
  assert.equal(limOut.nextState.pending, null);
});

test('Dues list ("kaun kaun ka baaki hai" / "sabka hisaab") lists highest first with total', () => {
  const state = freshState();
  for (const phrase of ['kaun kaun ka baaki hai', 'sabka hisaab']) {
    const nlu = parseUtteranceLocal(phrase);
    assert.equal(nlu.intent, 'dues_list', `Expected dues_list for "${phrase}"`);
    const out = processNluResult(nlu, state);
    const items = out.botMessages[0].overdueItems ?? [];
    assert.equal(items.length, 5);
    assert.equal(items[0].name, 'Pandey ji');
    assert.equal(items[items.length - 1].name, 'Sunita Devi');
    for (let i = 1; i < items.length; i++) {
      assert.ok(items[i - 1].amount >= items[i].amount);
    }
    assert.ok(out.botMessages[0].textRoman.includes('5,320'));
  }
});

test('History supports "Sharma ji ke pichhle 5 entries"', () => {
  const state = freshState();
  const nlu = parseUtteranceLocal('Sharma ji ke pichhle 5 entries');
  assert.equal(nlu.intent, 'history');
  assert.equal(nlu.customer, 'Sharma ji');
  assert.equal(nlu.count, 5);
  const out = processNluResult(nlu, state);
  assert.equal(out.botMessages[0].historyItems?.length, 5);
});

test('Credit limit command, sanity check, and confirmation warning on breach', () => {
  let state = freshState();

  // Sanity check on limit < 10
  const badLimit = processNluResult(parseUtteranceLocal('Sharma ji ki limit 5 rakho'), state);
  assert.ok(badLimit.botMessages[0].textRoman.includes('Yeh sahi nahi lag raha, dobara batayein'));
  assert.equal(badLimit.botMessages[1].showInlineNumpad, true);
  assert.equal(badLimit.nextState.pending?.kind, 'pick_amount');

  // Set valid limit 1000
  const setLim = processNluResult(parseUtteranceLocal('Sharma ji ki limit 1000 rakho'), state);
  assert.ok(setLim.botMessages[0].textRoman.includes('Sharma ji ki limit 1000 rupaye'));
  state = setLim.nextState;
  assert.equal(state.customers.find((c) => c.id === 'cust-sharma')?.creditLimit, 1000);

  // New entry taking balance 800 -> 1200 shows warning in confirmation but still allows confirm
  const entryOut = processNluResult(
    parseUtteranceLocal('Sharma ji ne 400 ka saaman liya'),
    state,
  );
  assert.ok(entryOut.botMessages[0].textRoman.includes('Limit 1000 hai, ye 1200 ho jayega'));
  assert.equal(entryOut.nextState.pending?.kind, 'confirm_entry');

  const confirmed = handleAction({ type: 'confirm_pending' }, entryOut.nextState);
  assert.equal(confirmed.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 1200);
});

test('WhatsApp reminder URL formats polite Hindi message without default Dukaan when unsaved and with saved shop name', () => {
  const { customers } = freshState();
  const sharma = customers.find((c) => c.id === 'cust-sharma')!;
  const noShopUrl = buildWhatsAppReminderUrl(sharma, '');
  assert.ok(noShopUrl.startsWith('https://wa.me/?text='));
  const decodedNoShop = decodeURIComponent(noShopUrl.replace('https://wa.me/?text=', ''));
  assert.equal(
    decodedNoShop,
    'नमस्ते शर्मा जी,\nआपका ₹800 बाकी है। जब सुविधा हो, कृपया चुका दीजिए।\nधन्यवाद 🙏',
  );

  const savedShopUrl = buildWhatsAppReminderUrl(sharma, 'Gupta Kirana');
  const decodedSaved = decodeURIComponent(savedShopUrl.replace('https://wa.me/?text=', ''));
  assert.equal(
    decodedSaved,
    'नमस्ते शर्मा जी,\nGupta Kirana में आपका ₹800 बाकी है। जब सुविधा हो, कृपया चुका दीजिए।\nधन्यवाद 🙏',
  );
});

test('localStorage persistence preserves limits and cleared empty state across reload', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
  };

  try {
    const initial = loadLedger();
    assert.equal(initial.customers.length, 5);

    const updatedCustomers = initial.customers.map((c) =>
      c.id === 'cust-sharma' ? { ...c, creditLimit: 1000 } : c,
    );
    saveLedger(updatedCustomers, initial.entries);
    const reloaded = loadLedger();
    assert.equal(reloaded.customers.find((c) => c.id === 'cust-sharma')?.creditLimit, 1000);

    // Cleared data must remain empty after reload
    saveLedger([], []);
    const afterClear = loadLedger();
    assert.equal(afterClear.customers.length, 0);
    assert.equal(afterClear.entries.length, 0);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('Limit command matrix (all Step 1 strings + speech 3:45 fallback)', () => {
  const exactCases: Array<{ input: string; expectedLimit: number }> = [
    { input: 'Sharma ji ki limit 1000 rakho', expectedLimit: 1000 },
    { input: 'Sharma ji ki limit paune teen sau rakho', expectedLimit: 275 },
    { input: 'sharma ji ki limit 1000 rakho', expectedLimit: 1000 },
    { input: 'Sharma ji ki limit 1000 kar do', expectedLimit: 1000 },
    { input: 'Sharma ji ki limit paune teen sau', expectedLimit: 275 },
    { input: 'शर्मा जी की लिमिट 1000 रखो', expectedLimit: 1000 },
    { input: 'शर्मा जी की लिमिट पौने तीन सौ रखो', expectedLimit: 275 },
  ];

  for (const tc of exactCases) {
    const state = freshState();
    const nlu = parseUtteranceLocal(tc.input);
    assert.equal(nlu.intent, 'set_limit', `Expected set_limit for "${tc.input}"`);
    assert.equal(nlu.amount, tc.expectedLimit, `Expected ${tc.expectedLimit} for "${tc.input}"`);
    const out = processNluResult(nlu, state);
    const sharma = out.nextState.customers.find((c) => c.id === 'cust-sharma');
    assert.equal(sharma?.creditLimit, tc.expectedLimit, `Expected saved limit for "${tc.input}"`);
    assert.ok(out.botMessages[0].textHi.includes('लिमिट'), `Expected Hindi reply for "${tc.input}"`);
    assert.ok(out.botMessages[0].textRoman.includes('limit'), `Expected Roman reply for "${tc.input}"`);
  }

  // Speech recognition "3:45" or "3:45 sau" on limit path asks "Kitne rupaye? 275 ya 345?" + number pad
  for (const asrInput of ['Sharma ji ki limit 3:45 rakho', 'Sharma ji ki limit 3:45 sau rakho']) {
    const state = freshState();
    const nlu = parseUtteranceLocal(asrInput);
    assert.equal(nlu.intent, 'set_limit');
    assert.equal(nlu.amount, null);
    assert.deepEqual(nlu.timeAmountCandidates, [275, 375]);

    const out = processNluResult(nlu, state);
    assert.ok(out.botMessages[0].textRoman.includes('Kitne rupaye? 275 ya 375?'));
    assert.equal(out.botMessages[0].showInlineNumpad, true);
    assert.equal(out.nextState.pending?.kind, 'pick_amount');

    const picked = handleAction({ type: 'pick_amount', value: '275' }, out.nextState);
    assert.equal(picked.nextState.customers.find((c) => c.id === 'cust-sharma')?.creditLimit, 275);
  }
});

test('Time-like goods token preserves paid amount and asks "Kitne ka saaman? 275 ya 375?"', () => {
  for (const input of [
    'शर्मा जी 3:45 का सामान लेकर गए हैं और ₹100 देकर गए हैं',
    'Sharma ji 3:45 ka saaman liya 100 diye',
    'Sharma ji 3.45 ka saaman liya 100 diye',
    'Sharma ji 3-45 ka saaman liya 100 diye',
  ]) {
    const state = freshState();
    const nlu = parseUtteranceLocal(input);
    assert.equal(nlu.intent, 'record_entry', `Expected record_entry for "${input}"`);
    assert.equal(nlu.amount, null, `Expected unresolved goods for "${input}"`);
    assert.equal(nlu.paid, 100, `Expected preserved paid=100 for "${input}"`);
    assert.deepEqual(nlu.timeAmountCandidates, [275, 375]);

    const out = processNluResult(nlu, state);
    assert.ok(
      out.botMessages[0].textRoman.includes('Kitne ka saaman? 275 ya 375?'),
      `Expected "Kitne ka saaman? 275 ya 375?" for "${input}"`,
    );
    assert.ok(!out.botMessages[0].textRoman.includes('Sahi hai?'));
    assert.equal(out.botMessages[0].showInlineNumpad, true);
    assert.equal(out.nextState.pending?.kind, 'pick_amount');

    const picked = handleAction({ type: 'pick_amount', value: '275' }, out.nextState);
    assert.ok(
      picked.botMessages[0].textRoman.includes('275 ka saaman, 100 diye. 175 baaki. Sahi hai?'),
      `Expected 275/100/175 confirmation after pick for "${input}"`,
    );
    const confirmed = handleAction({ type: 'confirm_pending' }, picked.nextState);
    assert.equal(confirmed.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 975);
  }

  // "3:45 sau" must NOT parse standalone "sau" as 100 or confirm prematurely
  const sauState = freshState();
  const sauNlu = parseUtteranceLocal('Sharma ji ne 3:45 sau ka saaman liya');
  assert.equal(sauNlu.intent, 'record_entry');
  assert.equal(sauNlu.amount, null);
  assert.deepEqual(sauNlu.timeAmountCandidates, [275, 375]);
  const sauOut = processNluResult(sauNlu, sauState);
  assert.ok(!sauOut.botMessages[0].textRoman.includes('Sahi hai?'));
  assert.equal(sauOut.botMessages[0].showInlineNumpad, true);

  // Normal dual-number entry remains intact
  const normalNlu = parseUtteranceLocal('Sharma ji ne 250 ka saaman liya, 100 diye');
  assert.equal(normalNlu.amount, 250);
  assert.equal(normalNlu.paid, 100);
  const normalOut = processNluResult(normalNlu, freshState());
  assert.ok(
    normalOut.botMessages[0].textRoman.includes('250 ka saaman, 100 diye. 150 baaki. Sahi hai?'),
  );
});

test('Time-like candidate rules: never offer literal h*100+mm, ordered ascending across all pick_amount paths', () => {
  assert.deepEqual(extractTimeAmountCandidates('4:45 सौ'), [375, 475]);
  assert.deepEqual(extractTimeAmountCandidates('3:45 सौ'), [275, 375]);
  assert.deepEqual(extractTimeAmountCandidates('12:45'), [1175, 1275]);
  assert.deepEqual(extractTimeAmountCandidates('2:30 सौ'), [250]);
  assert.deepEqual(extractTimeAmountCandidates('1:30 सौ'), [150]);
  assert.deepEqual(extractTimeAmountCandidates('4:15 सौ'), [425]);
  assert.deepEqual(extractTimeAmountCandidates('4:00 सौ'), [400]);

  // 1) record_entry with unresolved goods + preserved paid=100
  const goodsState = freshState();
  const goodsNlu = parseUtteranceLocal('Sharma ji 4:45 सौ ka saaman liya, 100 diye');
  assert.deepEqual(goodsNlu.timeAmountCandidates, [375, 475]);
  assert.equal(goodsNlu.paid, 100);
  const goodsPrompt = processNluResult(goodsNlu, goodsState);
  assert.ok(goodsPrompt.botMessages[0].textRoman.includes('Kitne ka saaman? 375 ya 475?'));
  assert.equal(goodsPrompt.botMessages[0].showInlineNumpad, true);
  assert.deepEqual(
    goodsPrompt.botMessages[0].actions?.map((a) => a.payload.value),
    ['375', '475'],
  );
  const goodsPicked = handleAction({ type: 'pick_amount', value: '475' }, goodsPrompt.nextState);
  assert.ok(
    goodsPicked.botMessages[0].textRoman.includes('475 ka saaman, 100 diye. 375 baaki. Sahi hai?'),
  );

  // 2) record_entry with preserved goods=600 + unresolved paid
  const paidSlotState = freshState();
  const paidSlotNlu = parseUtteranceLocal('Sharma ji ne 600 ka saaman liya aur 4:45 सौ diye');
  assert.equal(paidSlotNlu.amount, 600);
  assert.equal(paidSlotNlu.paid, null);
  assert.deepEqual(paidSlotNlu.timeAmountCandidates, [375, 475]);
  const paidSlotPrompt = processNluResult(paidSlotNlu, paidSlotState);
  assert.ok(paidSlotPrompt.botMessages[0].textRoman.includes('Kitne diye? 375 ya 475?'));
  assert.equal(paidSlotPrompt.botMessages[0].showInlineNumpad, true);
  const paidSlotPicked = handleAction(
    { type: 'pick_amount', value: '475' },
    paidSlotPrompt.nextState,
  );
  assert.ok(
    paidSlotPicked.botMessages[0].textRoman.includes('600 ka saaman, 475 diye. 125 baaki. Sahi hai?'),
  );

  // 3) payment_received path ("4:15 सौ" -> [425])
  const payState = freshState();
  const payNlu = parseUtteranceLocal('Sharma ji ne 4:15 सौ wapas diye');
  assert.equal(payNlu.intent, 'payment_received');
  assert.deepEqual(payNlu.timeAmountCandidates, [425]);
  const payPrompt = processNluResult(payNlu, payState);
  assert.ok(payPrompt.botMessages[0].textRoman.includes('Kitne diye? 425?'));
  assert.equal(payPrompt.botMessages[0].actions?.length, 1);
  assert.equal(payPrompt.botMessages[0].showInlineNumpad, true);
  const payPicked = handleAction({ type: 'pick_amount', value: '425' }, payPrompt.nextState);
  assert.ok(payPicked.botMessages[0].textRoman.includes('Sharma ji ne 425 rupaye wapas diye'));

  // 4) set_limit path ("2:30 सौ" -> [250] and "4:45 सौ" -> [375, 475])
  const limState = freshState();
  const limNlu = parseUtteranceLocal('Sharma ji ki limit 4:45 सौ rakho');
  assert.equal(limNlu.intent, 'set_limit');
  assert.deepEqual(limNlu.timeAmountCandidates, [375, 475]);
  const limPrompt = processNluResult(limNlu, limState);
  assert.ok(limPrompt.botMessages[0].textRoman.includes('Kitne rupaye? 375 ya 475?'));
  assert.equal(limPrompt.botMessages[0].showInlineNumpad, true);
  const limPicked = handleAction({ type: 'pick_amount', value: '475' }, limPrompt.nextState);
  assert.equal(limPicked.nextState.customers.find((c) => c.id === 'cust-sharma')?.creditLimit, 475);

  const lim230 = processNluResult(
    parseUtteranceLocal('Sharma ji ki limit 2:30 सौ rakho'),
    freshState(),
  );
  assert.ok(lim230.botMessages[0].textRoman.includes('Kitne rupaye? 250?'));
  assert.equal(lim230.botMessages[0].actions?.length, 1);
});

test('Bug 1: sawa/शव and Hindi number-word ASR variants parse accurately', () => {
  assert.deepEqual(extractNumbers('sawa do sau').map((n) => n.value), [225]);
  assert.deepEqual(extractNumbers('sawa sau').map((n) => n.value), [125]);
  assert.deepEqual(extractNumbers('शव 200').map((n) => n.value), [225]);
  assert.deepEqual(extractNumbers('सावा दो सौ').map((n) => n.value), [225]);
  assert.deepEqual(extractNumbers('सवां सौ').map((n) => n.value), [125]);
  assert.deepEqual(extractNumbers('shava do sau').map((n) => n.value), [225]);
  assert.deepEqual(extractNumbers('साड़े तीन सौ').map((n) => n.value), [350]);
  assert.deepEqual(extractNumbers('पुने तीन सौ').map((n) => n.value), [275]);
  assert.deepEqual(extractNumbers('देढ़ सौ').map((n) => n.value), [150]);
  assert.deepEqual(extractNumbers('ढ़ाई सौ').map((n) => n.value), [250]);

  const nlu = parseUtteranceLocal('रमेश जी ने शव 200 का सामान लिया');
  assert.equal(nlu.intent, 'record_entry');
  assert.equal(nlu.amount, 225);
  const out = processNluResult(nlu, freshState());
  assert.ok(out.botMessages[0].textRoman.includes('Ramesh ji: 225 ka saaman'));
});

test('Bug 2: "वर्मा जी का कितना हिसाब बाकी है" and balance variants map to ask_balance (not history)', () => {
  const state = freshState();
  // Bump Verma ji balance to 1,795 to verify exact formatting
  state.customers = state.customers.map((c) =>
    c.id === 'cust-verma' ? { ...c, balance: 1795 } : c,
  );

  for (const q of [
    'वर्मा जी का कितना हिसाब बाकी है',
    'Verma ji ka kitna hisaab baaki hai',
    'वर्मा जी का कितना बाकी है',
    'वर्मा जी का कितना देना है',
    'वर्मा जी का कितना उधार है',
  ]) {
    const nlu = parseUtteranceLocal(q);
    assert.equal(nlu.intent, 'ask_balance', `Expected ask_balance for "${q}"`);
    const out = processNluResult(nlu, state);
    assert.equal(out.botMessages[0].isPrivateBalance, true);
    assert.ok(out.botMessages[0].textHi.includes('वर्मा जी का 1,795 रुपये बाकी है।'));
    assert.ok(out.botMessages[0].textRoman.includes('Verma ji ka 1795 rupaye baaki hai.'));
    assert.ok(out.botMessages[0].speakText);
  }

  // History only triggers on explicit history keywords
  assert.equal(parseUtteranceLocal('वर्मा जी की पिछली 5 एंट्री').intent, 'history');
  assert.equal(parseUtteranceLocal('Verma ji entries').intent, 'history');
});

test('Bug 3: overdue uses last payment (or oldest entry if no payment), survives new credit today, sorted by amount', () => {
  let state = freshState();
  // Add a new credit entry for Verma ji TODAY (+345 -> balance 1,795, paid=0)
  const addNlu = parseUtteranceLocal('Verma ji ne 345 ka saaman liya');
  const confirmPrompt = processNluResult(addNlu, state);
  const saved = handleAction({ type: 'confirm_pending' }, confirmPrompt.nextState);
  state = saved.nextState;
  assert.equal(state.customers.find((c) => c.id === 'cust-verma')?.balance, 1795);

  // Overdue query must still include Verma ji (> 30 days since oldest entry) and sort by amount descending
  const overdueNlu = parseUtteranceLocal('कौन-कौन 30 दिन से ज्यादा बाकी है');
  assert.equal(overdueNlu.intent, 'overdue_list');
  const out = processNluResult(overdueNlu, state);
  const items = out.botMessages[0].overdueItems ?? [];
  assert.equal(items.length, 3);
  assert.equal(items[0].name, 'Pandey ji');
  assert.equal(items[0].amount, 2100);
  assert.equal(items[1].name, 'Verma ji');
  assert.equal(items[1].amount, 1795);
  assert.ok(items[1].daysPending > 30);
  assert.equal(items[2].name, 'Ramesh ji');
  assert.equal(items[2].amount, 620);
});

test('Bug 4: bare customer name offers Balance / Entries / Payment menu instead of unknown', () => {
  for (const bare of ['शर्मा जी', 'Sharma ji']) {
    const state = freshState();
    const nlu = parseUtteranceLocal(bare);
    const out = processNluResult(nlu, state);
    assert.ok(out.botMessages[0].textHi.includes('शर्मा जी के लिए क्या?'));
    assert.ok(out.botMessages[0].textRoman.includes('Sharma ji ke liye kya?'));
    assert.deepEqual(
      out.botMessages[0].actions?.map((a) => a.labelRoman),
      ['Balance', 'Entries', 'Payment'],
    );

    const payClick = handleAction(
      out.botMessages[0].actions![2].payload,
      out.nextState,
    );
    assert.ok(payClick.botMessages[0].textRoman.includes('Kitne diye?'));
    assert.equal(payClick.botMessages[0].showInlineNumpad, true);
    assert.equal(payClick.nextState.pending?.kind, 'pick_amount');
  }
});

test('Bug 5: unrelated sentences return unknown with chips while unknown balance names still say not found', () => {
  const state = freshState();
  const unrelated = parseUtteranceLocal('अभी क्या क्या टाइम पास में जाने का है');
  assert.equal(unrelated.intent, 'unknown');
  const unrelatedOut = processNluResult(unrelated, state);
  assert.ok(unrelatedOut.botMessages[0].textRoman.includes('Samajh nahi aaya. Aap bol sakte hain:'));
  assert.equal(unrelatedOut.botMessages[0].actions?.length, 3);

  const missingBal = parseUtteranceLocal('Mama ji ka kitna baaki hai');
  assert.equal(missingBal.intent, 'ask_balance');
  const missingOut = processNluResult(missingBal, state);
  assert.ok(missingOut.botMessages[0].textRoman.includes('nahi mila: Mama ji'));
});

test('Sanity check recovery: < 10 warns at most once and never loops back after number pad', () => {
  const state = freshState();
  const lowEntry = processNluResult(
    parseUtteranceLocal('वर्मा जी ने 5 का सामान लिया'),
    state,
  );
  assert.ok(lowEntry.botMessages[0].textRoman.includes('Yeh sahi nahi lag raha, dobara batayein'));
  assert.ok(lowEntry.botMessages[1].textRoman.includes('Kitne ka saaman?'));
  assert.equal(lowEntry.nextState.pending?.kind, 'pick_amount');

  // Even if user enters < 10 (e.g. 8) through number pad, never loop back to warning!
  const step2 = handleAction({ type: 'pick_amount', value: '8' }, lowEntry.nextState);
  assert.ok(step2.botMessages[0].textRoman.includes('Kitne diye?'));
  assert.ok(!step2.botMessages[0].textRoman.includes('Yeh sahi nahi lag raha'));

  const step3 = handleAction({ type: 'pick_amount', value: '0' }, step2.nextState);
  assert.ok(step3.botMessages[0].textRoman.includes('Verma ji: 8 ka saaman, 0 diye. 8 baaki. Sahi hai?'));
  assert.ok(!step3.botMessages[0].textRoman.includes('Yeh sahi nahi lag raha'));
  assert.equal(step3.nextState.pending?.kind, 'confirm_entry');
});

test('Fix 1: udhaar ASR variants (उधर/उधारी/udhar/udhaari) resolve balance while udhaar liya records entry', () => {
  const state = freshState();
  for (const q of [
    'वर्मा जी का कितना उधर है',
    'वर्मा जी का कितना उधारी है',
    'Verma ji ka kitna udhar hai',
    'Verma ji ka kitna udhaari hai',
  ]) {
    const nlu = parseUtteranceLocal(q);
    assert.equal(nlu.intent, 'ask_balance', `Expected ask_balance for "${q}"`);
    const out = processNluResult(nlu, state);
    assert.ok(out.botMessages[0].textRoman.includes('Verma ji ka 1450 rupaye baaki hai.'));
  }

  const entryNlu = parseUtteranceLocal('Sharma ji ne 200 ka udhaar liya');
  assert.equal(entryNlu.intent, 'record_entry');
  assert.equal(entryNlu.amount, 200);
});

test('Fix 2: FIFO overdue debt queue keeps old unpaid credits overdue after part-payment and clears when paid', () => {
  const daysAgo = (d: number) => {
    const dt = new Date();
    dt.setDate(dt.getDate() - d);
    dt.setHours(10, 0, 0, 0);
    return dt.toISOString();
  };

  // Customer A: unpaid credits 49 and 34 days old, buys 150 today and pays 50 (net +100) -> still overdue at 49 days
  const custA = {
    id: 'cust-a',
    name: 'Customer A',
    nameHi: 'ग्राहक ए',
    balance: 1100,
    lastEntryDate: daysAgo(0),
    createdAt: daysAgo(60),
  };
  const entriesA = [
    {
      id: 'a-1',
      customerId: 'cust-a',
      customerName: 'Customer A',
      type: 'credit' as const,
      goodsAmount: 600,
      paidAmount: 0,
      netChange: 600,
      timestamp: daysAgo(49),
    },
    {
      id: 'a-2',
      customerId: 'cust-a',
      customerName: 'Customer A',
      type: 'credit' as const,
      goodsAmount: 400,
      paidAmount: 0,
      netChange: 400,
      timestamp: daysAgo(34),
    },
    {
      id: 'a-3',
      customerId: 'cust-a',
      customerName: 'Customer A',
      type: 'mixed' as const,
      goodsAmount: 150,
      paidAmount: 50,
      netChange: 100,
      timestamp: daysAgo(0),
    },
  ];

  // Customer B: only old credit (40 days ago, 500) cleared by later payment (5 days ago, 500) -> NOT overdue
  const custB = {
    id: 'cust-b',
    name: 'Customer B',
    nameHi: 'ग्राहक बी',
    balance: 0,
    lastEntryDate: daysAgo(5),
    createdAt: daysAgo(60),
  };
  const entriesB = [
    {
      id: 'b-1',
      customerId: 'cust-b',
      customerName: 'Customer B',
      type: 'credit' as const,
      goodsAmount: 500,
      paidAmount: 0,
      netChange: 500,
      timestamp: daysAgo(40),
    },
    {
      id: 'b-2',
      customerId: 'cust-b',
      customerName: 'Customer B',
      type: 'payment' as const,
      goodsAmount: 0,
      paidAmount: 500,
      netChange: -500,
      timestamp: daysAgo(5),
    },
  ];

  // Customer C: old credit 40d (300) + recent credit 10d (400), paid 350 2d ago -> clears 40d (300) + 50 of 10d -> 10d remaining -> NOT overdue
  const custC = {
    id: 'cust-c',
    name: 'Customer C',
    nameHi: 'ग्राहक सी',
    balance: 350,
    lastEntryDate: daysAgo(2),
    createdAt: daysAgo(60),
  };
  const entriesC = [
    {
      id: 'c-1',
      customerId: 'cust-c',
      customerName: 'Customer C',
      type: 'credit' as const,
      goodsAmount: 300,
      paidAmount: 0,
      netChange: 300,
      timestamp: daysAgo(40),
    },
    {
      id: 'c-2',
      customerId: 'cust-c',
      customerName: 'Customer C',
      type: 'credit' as const,
      goodsAmount: 400,
      paidAmount: 0,
      netChange: 400,
      timestamp: daysAgo(10),
    },
    {
      id: 'c-3',
      customerId: 'cust-c',
      customerName: 'Customer C',
      type: 'payment' as const,
      goodsAmount: 0,
      paidAmount: 350,
      netChange: -350,
      timestamp: daysAgo(2),
    },
  ];

  const allCusts = [custA, custB, custC];
  const allEntries = [...entriesA, ...entriesB, ...entriesC];
  assert.equal(getOverdueDaysForCustomer(custA, allEntries), 49);
  assert.equal(getOverdueDaysForCustomer(custB, allEntries), 0);
  assert.equal(getOverdueDaysForCustomer(custC, allEntries), 10);

  const list = getOverdueCustomers(allCusts, allEntries, 30);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Customer A');
  assert.equal(list[0].amount, 1100);
  assert.equal(list[0].daysPending, 49);

  // Seeded Pandey ji (48d & 33d credits) buying 150 & paying 50 today stays in overdue list sorted by balance
  let seedState = freshState();
  const rec = processNluResult(
    parseUtteranceLocal('Pandey ji ne 150 ka saaman liya, 50 diye'),
    seedState,
  );
  seedState = handleAction({ type: 'confirm_pending' }, rec.nextState).nextState;
  const seedOverdue = getOverdueCustomers(seedState.customers, seedState.entries, 30);
  assert.equal(seedOverdue[0].name, 'Pandey ji');
  assert.equal(seedOverdue[0].amount, 2200);
  assert.ok(seedOverdue[0].daysPending >= 47);
});

test('Fix 3: paid > goods within balance vs excess > balance (Advance) without false sanity errors', () => {
  const state = freshState();

  // Case 1: Verma ji (balance 1450) buys 50 and pays 500 -> Purana baaki 450 kam hoga. Naya baaki: 1000.
  const case1 = processNluResult(
    parseUtteranceLocal('वर्मा जी ने 50 का सामान लिया और ₹500 दिए'),
    state,
  );
  assert.equal(case1.nextState.pending?.kind, 'confirm_entry');
  assert.ok(
    case1.botMessages[0].textRoman.includes(
      'Verma ji: 50 ka saaman, 500 diye. Purana baaki 450 kam hoga. Naya baaki: 1000. Sahi hai?',
    ),
  );
  const confirmed1 = handleAction({ type: 'confirm_pending' }, case1.nextState);
  assert.equal(confirmed1.nextState.customers.find((c) => c.id === 'cust-verma')?.balance, 1000);

  // Case 2: Sharma ji (balance 800) buys 100 and pays 1000 -> excess 900 > 800 -> Advance ₹100 jama hoga
  const case2 = processNluResult(
    parseUtteranceLocal('Sharma ji ne 100 ka saaman liya aur 1000 diye'),
    state,
  );
  assert.equal(case2.nextState.pending?.kind, 'confirm_entry');
  assert.ok(
    case2.botMessages[0].textRoman.includes(
      'Sharma ji: 100 ka saaman, 1000 diye. Advance ₹100 jama hoga. Sahi hai?',
    ),
  );
  assert.ok(!case2.botMessages[0].textRoman.includes('-100'));
  const confirmed2 = handleAction({ type: 'confirm_pending' }, case2.nextState);
  assert.ok(confirmed2.botMessages[0].textRoman.includes('Advance ₹100 jama hai'));
  assert.ok(!confirmed2.botMessages[0].textRoman.includes('-100'));
});

test('Ledger entry edit, delete, validation, recalculation, and localStorage reload', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
  };

  try {
    let { customers, entries } = loadLedger();
    // Set limit 1000 on Sharma ji (current balance 800)
    customers = setCustomerLimit(customers, 'cust-sharma', 1000);
    saveLedger(customers, entries);

    // 1. Validation checks: 0 & 0, negative, decimal, > 100000 rejected; valid accepted
    assert.equal(validateEntryAmounts(0, 0).valid, false);
    assert.equal(validateEntryAmounts(0, 0).errorRoman, 'Yeh sahi nahi lag raha');
    assert.equal(validateEntryAmounts(-10, 50).valid, false);
    assert.equal(validateEntryAmounts(12.5, 0).valid, false);
    assert.equal(validateEntryAmounts(100001, 0).valid, false);
    assert.equal(validateEntryAmounts(0, 200).valid, true);
    assert.equal(validateEntryAmounts(100000, 0).valid, true);

    const invalidRes = editLedgerEntry(customers, entries, 'ent-sharma-5', {
      goodsAmount: 0,
      paidAmount: 0,
    });
    assert.equal(invalidRes.ok, false);
    assert.equal(invalidRes.errorRoman, 'Yeh sahi nahi lag raha');

    // 2. Edit a credit/mixed entry on Sharma ji: ent-sharma-5 (250 goods, 100 paid, net +150) -> 600 goods, 50 paid (net +550 -> +400 delta -> balance 800 -> 1200, exceeds limit 1000)
    const orig = entries.find((e) => e.id === 'ent-sharma-5')!;
    const editRes = editLedgerEntry(customers, entries, 'ent-sharma-5', {
      goodsAmount: 600,
      paidAmount: 50,
    });
    assert.equal(editRes.ok, true);
    assert.equal(editRes.updatedEntry?.edited, true);
    assert.equal(editRes.updatedEntry?.timestamp, orig.timestamp);
    assert.equal(editRes.updatedEntry?.note, orig.note);
    customers = editRes.customers;
    entries = editRes.entries;
    const sharmaAfterEdit = customers.find((c) => c.id === 'cust-sharma')!;
    assert.equal(sharmaAfterEdit.balance, 1200);
    assert.ok(sharmaAfterEdit.balance > (sharmaAfterEdit.creditLimit ?? 0));

    // 3. Edit standalone payment (goods 0): ent-sharma-4 (0 goods, 200 paid -> 0 goods, 500 paid -> balance 1200 -> 900, within limit 1000)
    const editPayRes = editLedgerEntry(customers, entries, 'ent-sharma-4', {
      goodsAmount: 0,
      paidAmount: 500,
    });
    assert.equal(editPayRes.ok, true);
    assert.equal(editPayRes.updatedEntry?.type, 'payment');
    assert.equal(editPayRes.updatedEntry?.edited, true);
    customers = editPayRes.customers;
    entries = editPayRes.entries;
    const sharmaAfterPayEdit = customers.find((c) => c.id === 'cust-sharma')!;
    assert.equal(sharmaAfterPayEdit.balance, 900);
    assert.ok(sharmaAfterPayEdit.balance <= (sharmaAfterPayEdit.creditLimit ?? 0));

    // 4. Delete an overdue customer's entry (Ramesh ji has 1 entry ent-ramesh-1) -> customer kept with balance 0 and no longer overdue
    assert.ok(getOverdueCustomers(customers, entries, 30).some((i) => i.name === 'Ramesh ji'));
    const delRamesh = deleteLedgerEntry(customers, entries, 'ent-ramesh-1');
    assert.equal(delRamesh.ok, true);
    customers = delRamesh.customers;
    entries = delRamesh.entries;
    const rameshAfterDel = customers.find((c) => c.id === 'cust-ramesh')!;
    assert.ok(rameshAfterDel);
    assert.equal(rameshAfterDel.balance, 0);
    assert.equal(rameshAfterDel.lastEntryDate, rameshAfterDel.createdAt);
    assert.equal(getOverdueDaysForCustomer(rameshAfterDel, entries), 0);
    assert.equal(
      getOverdueCustomers(customers, entries, 30).some((i) => i.name === 'Ramesh ji'),
      false,
    );

    // 5. Delete Verma ji's oldest credit (ent-verma-1, 52d ago, 500) -> balance drops 1450 -> 950 and overdue days drops from 52d to 38d
    const delVermaOld = deleteLedgerEntry(customers, entries, 'ent-verma-1');
    customers = delVermaOld.customers;
    entries = delVermaOld.entries;
    const vermaAfterDel = customers.find((c) => c.id === 'cust-verma')!;
    assert.equal(vermaAfterDel.balance, 950);
    assert.ok(getOverdueDaysForCustomer(vermaAfterDel, entries) <= 38);

    // 6. Reload from localStorage and confirm all edits & deletes survived
    const reloaded = loadLedger();
    assert.equal(reloaded.customers.find((c) => c.id === 'cust-sharma')?.balance, 900);
    assert.equal(
      reloaded.entries.find((e) => e.id === 'ent-sharma-4')?.edited,
      true,
    );
    assert.equal(reloaded.customers.find((c) => c.id === 'cust-ramesh')?.balance, 0);
    assert.equal(reloaded.customers.find((c) => c.id === 'cust-verma')?.balance, 950);
    assert.equal(reloaded.entries.some((e) => e.id === 'ent-ramesh-1'), false);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('Statement message builder formats balance, newest 5 entries, notes, advance, and empty history', () => {
  const daysAgo = (d: number) => {
    const dt = new Date();
    dt.setDate(dt.getDate() - d);
    dt.setHours(10, 0, 0, 0);
    return dt.toISOString();
  };

  const sharma = {
    id: 'cust-sharma',
    name: 'Sharma ji',
    nameHi: 'शर्मा जी',
    balance: 800,
    lastEntryDate: daysAgo(1),
    createdAt: daysAgo(60),
  };

  // 6 entries: only newest 5 should appear, newest first; notes only when present
  const sixEntries = [
    {
      id: 'e1',
      customerId: 'cust-sharma',
      customerName: 'Sharma ji',
      type: 'credit' as const,
      goodsAmount: 100,
      paidAmount: 0,
      netChange: 100,
      timestamp: daysAgo(40),
      note: 'सबसे पुराना नोट (बाहर रहना चाहिए)',
    },
    {
      id: 'e2',
      customerId: 'cust-sharma',
      customerName: 'Sharma ji',
      type: 'credit' as const,
      goodsAmount: 250,
      paidAmount: 0,
      netChange: 250,
      timestamp: daysAgo(28),
      note: 'चाय पत्ती',
    },
    {
      id: 'e3',
      customerId: 'cust-sharma',
      customerName: 'Sharma ji',
      type: 'mixed' as const,
      goodsAmount: 400,
      paidAmount: 150,
      netChange: 250,
      timestamp: daysAgo(19),
    },
    {
      id: 'e4',
      customerId: 'cust-sharma',
      customerName: 'Sharma ji',
      type: 'credit' as const,
      goodsAmount: 350,
      paidAmount: 0,
      netChange: 350,
      timestamp: daysAgo(12),
      note: 'चावल और चीनी',
    },
    {
      id: 'e5',
      customerId: 'cust-sharma',
      customerName: 'Sharma ji',
      type: 'payment' as const,
      goodsAmount: 0,
      paidAmount: 200,
      netChange: -200,
      timestamp: daysAgo(7),
      note: 'नकद जमा',
    },
    {
      id: 'e6',
      customerId: 'cust-sharma',
      customerName: 'Sharma ji',
      type: 'mixed' as const,
      goodsAmount: 250,
      paidAmount: 100,
      netChange: 150,
      timestamp: daysAgo(1),
      note: 'आटा, तेल और दाल',
    },
  ];

  const msg = buildCustomerStatementMessage(sharma, sixEntries);
  assert.ok(msg.startsWith('नमस्ते शर्मा जी, आपका हिसाब:\nकुल बाकी: ₹800\nपिछली 5 एंट्री:\n'));
  assert.ok(msg.endsWith('\nधन्यवाद'));
  assert.ok(msg.includes('सामान ₹250, दिए ₹100 (आटा, तेल और दाल)'));
  assert.ok(msg.includes('सामान ₹400, दिए ₹150\n')); // no note -> no trailing ()
  assert.ok(!msg.includes('सबसे पुराना नोट'));

  // Order check: newest (e6: आटा, तेल और दाल) appears before older (e2: चाय पत्ती)
  assert.ok(msg.indexOf('आटा, तेल और दाल') < msg.indexOf('चाय पत्ती'));

  // URL uses https://wa.me/?text= with encodeURIComponent
  const url = buildWhatsAppStatementUrl(sharma, sixEntries);
  assert.ok(url.startsWith('https://wa.me/?text='));
  assert.equal(decodeURIComponent(url.replace('https://wa.me/?text=', '')), msg);

  // Advance balance (< 0) shows "एडवांस ₹X" instead of negative number
  const advCustomer = { ...sharma, balance: -250 };
  const advMsg = buildCustomerStatementMessage(advCustomer, sixEntries);
  assert.ok(advMsg.includes('एडवांस ₹250'));
  assert.ok(!advMsg.includes('-250'));

  // No entries: only balance line + धन्यवाद (no "पिछली 5 एंट्री:")
  const emptyMsg = buildCustomerStatementMessage({ ...sharma, balance: 0 }, []);
  assert.equal(emptyMsg, 'नमस्ते शर्मा जी, आपका हिसाब:\nकुल बाकी: ₹0\nधन्यवाद');
});


test('Backup & restore round-trip preserves customers, entries, creditLimit, recalculates balances, and supports empty backup', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
  };

  try {
    const fixedNow = new Date('2026-04-10T09:30:00.000Z');
    assert.equal(getBackupFilename(fixedNow), 'bolo-muneem-backup-2026-04-10.json');

    let { customers, entries } = loadLedger();
    customers = setCustomerLimit(customers, 'cust-sharma', 1500);
    saveLedger(customers, entries);

    const payload = createBackupPayload(customers, entries, fixedNow);
    assert.equal(payload.format, BACKUP_FORMAT);
    assert.equal(payload.version, BACKUP_VERSION);
    assert.equal(payload.exportedAt, '2026-04-10T09:30:00.000Z');

    // Simulate stale/tampered balance field in JSON to confirm recalculation on restore
    const jsonText = JSON.stringify({
      ...payload,
      customers: payload.customers.map((c) =>
        c.id === 'cust-sharma' ? { ...c, balance: 999999 } : c,
      ),
    });

    const parsed = validateAndParseBackup(jsonText);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;

    assert.equal(parsed.preview.customerCount, customers.length);
    assert.equal(parsed.preview.entryCount, entries.length);
    assert.equal(parsed.preview.exportedAt, '2026-04-10T09:30:00.000Z');

    // Wipe storage first, then apply restore
    saveLedger([], []);
    assert.equal(loadLedger().customers.length, 0);

    applyRestoredBackup(parsed.customers, parsed.entries);
    const reloaded = loadLedger();
    assert.equal(reloaded.customers.length, customers.length);
    assert.equal(reloaded.entries.length, entries.length);

    const restoredSharma = reloaded.customers.find((c) => c.id === 'cust-sharma')!;
    assert.equal(restoredSharma.creditLimit, 1500);
    assert.equal(restoredSharma.balance, 800);

    // Empty backup round-trip succeeds validation and restores empty arrays cleanly
    const emptyPayload = createBackupPayload([], [], fixedNow);
    const parsedEmpty = validateAndParseBackup(JSON.stringify(emptyPayload));
    assert.equal(parsedEmpty.ok, true);
    if (!parsedEmpty.ok) return;
    assert.equal(parsedEmpty.preview.customerCount, 0);
    assert.equal(parsedEmpty.preview.entryCount, 0);
    applyRestoredBackup(parsedEmpty.customers, parsedEmpty.entries);
    const reloadedEmpty = loadLedger();
    assert.equal(reloadedEmpty.customers.length, 0);
    assert.equal(reloadedEmpty.entries.length, 0);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('Backup validation rejects invalid JSON, bad format/version, invalid fields/amounts, and >5MB files without altering storage', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
  };

  try {
    const seed = createSeedData();
    saveLedger(seed.customers, seed.entries);
    const beforeSnapshot = new Map(store);

    const validPayload = createBackupPayload(seed.customers, seed.entries);

    const invalidCases: Array<{ raw: string; size?: number }> = [
      { raw: '{broken json' },
      { raw: '[]' },
      { raw: JSON.stringify({ ...validPayload, format: 'wrong-format' }) },
      { raw: JSON.stringify({ ...validPayload, version: 99 }) },
      { raw: JSON.stringify({ ...validPayload, exportedAt: 'not-a-date' }) },
      {
        raw: JSON.stringify({
          ...validPayload,
          customers: [{ ...seed.customers[0], nameHi: '' }],
        }),
      },
      {
        raw: JSON.stringify({
          ...validPayload,
          customers: [{ ...seed.customers[0], creditLimit: -100 }],
        }),
      },
      {
        raw: JSON.stringify({
          ...validPayload,
          entries: [{ ...seed.entries[0], goodsAmount: 0, paidAmount: 0, netChange: 0 }],
        }),
      },
      {
        raw: JSON.stringify({
          ...validPayload,
          entries: [{ ...seed.entries[0], goodsAmount: 100001 }],
        }),
      },
      {
        raw: JSON.stringify({
          ...validPayload,
          entries: [{ ...seed.entries[0], customerId: 'nonexistent-customer' }],
        }),
      },
      {
        raw: JSON.stringify(validPayload),
        size: MAX_BACKUP_FILE_BYTES + 1,
      },
    ];

    for (const testCase of invalidCases) {
      const res = validateAndParseBackup(testCase.raw, testCase.size);
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.ok(res.errorHi.length > 0);
        assert.ok(res.errorRoman.length > 0);
      }
    }

    assert.deepEqual([...store.entries()], [...beforeSnapshot.entries()]);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('CSV export prepends UTF-8 BOM, handles Hindi text, escapes commas/quotes/newlines, and orders newest first', () => {
  const customers = [
    {
      id: 'c1',
      name: 'Sharma',
      nameHi: 'शर्मा जी, "स्पेशल"',
      balance: 300,
      lastEntryDate: '2026-04-05T10:00:00.000Z',
      createdAt: '2026-04-01T10:00:00.000Z',
    },
  ];
  const entries = [
    {
      id: 'e-old',
      customerId: 'c1',
      customerName: 'Sharma',
      type: 'credit' as const,
      goodsAmount: 100,
      paidAmount: 0,
      netChange: 100,
      timestamp: '2026-04-02T09:00:00.000Z',
    },
    {
      id: 'e-new',
      customerId: 'c1',
      customerName: 'Sharma',
      type: 'mixed' as const,
      goodsAmount: 300,
      paidAmount: 100,
      netChange: 200,
      timestamp: '2026-04-05T10:00:00.000Z',
      note: 'आटा, दाल\n"5 किलो"',
    },
  ];

  const csv = buildLedgerCsv(customers, entries);
  assert.ok(csv.startsWith('\uFEFFcustomer,date,goods,paid,net,note\r\n'));

  const expectedRow1 =
    '"शर्मा जी, ""स्पेशल""",2026-04-05T10:00:00.000Z,300,100,200,"आटा, दाल\n""5 किलो"""';
  const expectedRow2 =
    '"शर्मा जी, ""स्पेशल""",2026-04-02T09:00:00.000Z,100,0,100,';

  assert.ok(csv.includes(expectedRow1));
  assert.ok(csv.includes(expectedRow2));
  assert.ok(csv.indexOf(expectedRow1) < csv.indexOf(expectedRow2));
});

test('Backup reminder banner triggers only when entries exist and last backup is missing or older than 7 days', () => {
  const now = new Date('2026-04-10T12:00:00.000Z');
  const sampleEntry = createSeedData().entries[0];

  assert.equal(shouldShowBackupReminder([], null, now), false);
  assert.equal(shouldShowBackupReminder([sampleEntry], null, now), true);
  assert.equal(
    shouldShowBackupReminder([sampleEntry], new Date(now.getTime() - 6 * 86400_000).toISOString(), now),
    false,
  );
  assert.equal(
    shouldShowBackupReminder([sampleEntry], new Date(now.getTime() - 7 * 86400_000).toISOString(), now),
    false,
  );
  assert.equal(
    shouldShowBackupReminder(
      [sampleEntry],
      new Date(now.getTime() - (7 * 86400_000 + 60_000)).toISOString(),
      now,
    ),
    true,
  );
});


test('UPI ID validation, buildUpiUri encoding, and buildPayPageUrl generation', () => {
  // Valid UPI IDs
  assert.equal(isValidUpiId('ramesh@upi'), true);
  assert.equal(isValidUpiId('sharma.kirana_01-shop@okicici'), true);
  assert.equal(isValidUpiId('9876543210@ybl'), true);

  // Invalid UPI IDs: missing @, spaces, symbols, digits/too-short/too-long after @, empty
  assert.equal(isValidUpiId(''), false);
  assert.equal(isValidUpiId('rameshupi'), false);
  assert.equal(isValidUpiId('ramesh @upi'), false);
  assert.equal(isValidUpiId(' ramesh@upi'), false);
  assert.equal(isValidUpiId('ramesh@upi '), false);
  assert.equal(isValidUpiId('ramesh$1@upi'), false);
  assert.equal(isValidUpiId('ramesh@upi1'), false);
  assert.equal(isValidUpiId('ramesh@u'), false);
  assert.equal(isValidUpiId(`ramesh@${'a'.repeat(65)}`), false);
  assert.equal(isValidUpiId('@upi'), false);
  assert.equal(isValidUpiId('ramesh@'), false);

  // buildUpiUri encodes Hindi shop name & special characters and formats 2 decimals
  const uri = buildUpiUri({
    upiId: 'gupta.store@okaxis',
    shopName: 'गुप्ता किराना & स्टोर्स',
    amount: 850,
  });
  assert.equal(
    uri,
    `upi://pay?pa=${encodeURIComponent('gupta.store@okaxis')}&pn=${encodeURIComponent('गुप्ता किराना & स्टोर्स')}&am=850.00&cu=INR&tn=Khata%20hisaab`,
  );

  // Empty shopName defaults to Dukaan
  const defaultUri = buildUpiUri({
    upiId: 'a@upi',
    shopName: '   ',
    amount: 100,
  });
  assert.ok(defaultUri?.includes('&pn=Dukaan&am=100.00&'));

  // Invalid ID or invalid amount returns null
  assert.equal(buildUpiUri({ upiId: 'bad', shopName: 'Dukaan', amount: 100 }), null);
  assert.equal(buildUpiUri({ upiId: 'a@upi', shopName: 'Dukaan', amount: 0 }), null);
  assert.equal(buildUpiUri({ upiId: 'a@upi', shopName: 'Dukaan', amount: -50 }), null);
  assert.equal(buildUpiUri({ upiId: 'a@upi', shopName: 'Dukaan', amount: 12.5 }), null);
  assert.equal(buildUpiUri({ upiId: 'a@upi', shopName: 'Dukaan', amount: 200001 }), null);

  // buildPayPageUrl uses default Vercel URL and supports custom baseUrl
  const payUrlDefault = buildPayPageUrl({
    upiId: 'gupta@upi',
    shopName: 'शर्मा स्टोर',
    amount: 800,
  });
  assert.equal(
    payUrlDefault,
    `https://bolo-muneem.vercel.app/pay.html?pa=${encodeURIComponent('gupta@upi')}&pn=${encodeURIComponent('शर्मा स्टोर')}&am=800.00`,
  );

  const payUrlCustom = buildPayPageUrl({
    baseUrl: 'https://shop.example.com/',
    upiId: 'gupta@upi',
    shopName: 'Gupta Kirana',
    amount: 450,
  });
  assert.equal(
    payUrlCustom,
    'https://shop.example.com/pay.html?pa=gupta%40upi&pn=Gupta%20Kirana&am=450.00',
  );
  assert.equal(buildPayPageUrl({ upiId: 'bad id', shopName: 'Dukaan', amount: 100 }), null);
});

test('WhatsApp reminder & statement include pay link only when UPI ID is valid and balance > 0', () => {
  const { customers, entries } = freshState();
  const sharma = customers.find((c) => c.id === 'cust-sharma')!; // balance 800

  // 1. With valid UPI ID & custom shopName and balance > 0 -> includes pay link
  const remUrlWithUpi = buildWhatsAppReminderUrl(sharma, 'Gupta Kirana', 'gupta@upi');
  const remMsgWithUpi = decodeURIComponent(remUrlWithUpi.replace('https://wa.me/?text=', ''));
  const expectedLink = buildPayPageUrl({
    upiId: 'gupta@upi',
    shopName: 'Gupta Kirana',
    amount: 800,
  })!;
  assert.equal(
    remMsgWithUpi,
    `नमस्ते शर्मा जी,\nGupta Kirana में आपका ₹800 बाकी है। जब सुविधा हो, कृपया चुका दीजिए।\nभुगतान के लिए: ${expectedLink}\nधन्यवाद 🙏`,
  );

  const stmtWithUpi = buildCustomerStatementMessage(sharma, entries, {
    shopName: 'Gupta Kirana',
    upiId: 'gupta@upi',
  });
  assert.ok(stmtWithUpi.endsWith(`धन्यवाद\nभुगतान के लिए: ${expectedLink}`));
  const stmtUrlWithUpi = buildWhatsAppStatementUrl(sharma, entries, {
    shopName: 'Gupta Kirana',
    upiId: 'gupta@upi',
  });
  assert.equal(decodeURIComponent(stmtUrlWithUpi.replace('https://wa.me/?text=', '')), stmtWithUpi);

  // 2. Without UPI ID -> no pay link and no "Dukaan" when shop name not saved
  const remWithoutUpi = decodeURIComponent(
    buildWhatsAppReminderUrl(sharma, '').replace('https://wa.me/?text=', ''),
  );
  assert.equal(
    remWithoutUpi,
    'नमस्ते शर्मा जी,\nआपका ₹800 बाकी है। जब सुविधा हो, कृपया चुका दीजिए।\nधन्यवाद 🙏',
  );
  const stmtWithoutUpi = buildCustomerStatementMessage(sharma, entries);
  assert.equal(
    buildCustomerStatementMessage(sharma, entries, { shopName: 'Gupta Kirana', upiId: '' }),
    stmtWithoutUpi,
  );
  assert.ok(!stmtWithoutUpi.includes('भुगतान के लिए:'));

  // 3. Balance 0 or advance (< 0) with UPI ID -> no pay link added
  const zeroCust = { ...sharma, balance: 0 };
  const advCust = { ...sharma, balance: -250 };
  assert.equal(
    buildCustomerStatementMessage(zeroCust, entries, { shopName: 'Gupta Kirana', upiId: 'gupta@upi' }),
    buildCustomerStatementMessage(zeroCust, entries),
  );
  assert.equal(
    buildCustomerStatementMessage(advCust, entries, { shopName: 'Gupta Kirana', upiId: 'gupta@upi' }),
    buildCustomerStatementMessage(advCust, entries),
  );
  const remZero = decodeURIComponent(
    buildWhatsAppReminderUrl(zeroCust, 'Gupta Kirana', 'gupta@upi').replace(
      'https://wa.me/?text=',
      '',
    ),
  );
  assert.ok(!remZero.includes('भुगतान के लिए:'));
});

test('Shop details persistence and backup/restore with and without optional shop field', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  };

  try {
    // Reject invalid UPI ID without overwriting saved shop
    const saved = saveShopDetails({ shopName: 'वर्मा जनरल स्टोर', upiId: 'verma@upi' });
    assert.equal(saved.ok, true);
    const badSave = saveShopDetails({ shopName: 'Other', upiId: 'bad id@123' });
    assert.equal(badSave.ok, false);
    assert.deepEqual(loadShopDetails(), { shopName: 'वर्मा जनरल स्टोर', upiId: 'verma@upi' });

    const { customers, entries } = createSeedData();

    // 1. Backup WITHOUT "shop" must still restore and leave existing shop details unchanged
    const payloadWithoutShop = createBackupPayload(customers, entries);
    assert.equal(payloadWithoutShop.shop, undefined);
    const parsedWithoutShop = validateAndParseBackup(JSON.stringify(payloadWithoutShop));
    assert.equal(parsedWithoutShop.ok, true);
    if (!parsedWithoutShop.ok) return;
    assert.equal(parsedWithoutShop.shop, undefined);

    applyRestoredBackup(
      parsedWithoutShop.customers,
      parsedWithoutShop.entries,
      parsedWithoutShop.shop,
    );
    assert.deepEqual(loadShopDetails(), { shopName: 'वर्मा जनरल स्टोर', upiId: 'verma@upi' });

    // 2. Backup WITH invalid "shop" is rejected
    const badShopBackup = JSON.stringify({
      ...payloadWithoutShop,
      shop: { shopName: 'Valid', upiId: 'invalid@123' },
    });
    assert.equal(validateAndParseBackup(badShopBackup).ok, false);

    // 3. Backup WITH valid "shop" restores the new shop details
    const payloadWithShop = createBackupPayload(customers, entries, new Date(), {
      shopName: 'Sharma Supermart',
      upiId: 'sharma@okaxis',
    });
    const parsedWithShop = validateAndParseBackup(JSON.stringify(payloadWithShop));
    assert.equal(parsedWithShop.ok, true);
    if (!parsedWithShop.ok) return;
    assert.deepEqual(parsedWithShop.shop, {
      shopName: 'Sharma Supermart',
      upiId: 'sharma@okaxis',
    });

    applyRestoredBackup(parsedWithShop.customers, parsedWithShop.entries, parsedWithShop.shop);
    assert.deepEqual(loadShopDetails(), {
      shopName: 'Sharma Supermart',
      upiId: 'sharma@okaxis',
    });

    // Clear removes shop details
    clearShopDetails();
    assert.deepEqual(loadShopDetails(), { shopName: '', upiId: '' });
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});


test('Shared button helper buildCustomerWhatsAppUrl reads fresh shop details without reload across all 8 statement/reminder cases', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  };

  try {
    const { customers, entries } = freshState();
    const sharma = customers.find((c) => c.id === 'cust-sharma')!; // balance 800
    const zeroCust = { ...sharma, balance: 0 };
    const advCust = { ...sharma, balance: -250 };

    const decode = (url: string) =>
      decodeURIComponent(url.replace('https://wa.me/?text=', ''));

    // Before saving Shop details: both statement and reminder have NO link and match legacy output
    const baseStmtNoUpi = buildCustomerStatementMessage(sharma, entries, {
      shopName: '',
      upiId: '',
    });
    assert.equal(
      decode(buildCustomerWhatsAppUrl('statement', sharma, entries)),
      baseStmtNoUpi,
    );
    assert.equal(
      decode(buildCustomerWhatsAppUrl('reminder', sharma, entries)),
      'नमस्ते शर्मा जी,\nआपका ₹800 बाकी है। जब सुविधा हो, कृपया चुका दीजिए।\nधन्यवाद 🙏',
    );

    // UPI ID saved WITHOUT shop name -> omits shop name from Line 2, uses pn=Dukaan in link
    const upiOnlyRes = saveShopDetails({ shopName: '', upiId: 'gupta@upi' });
    assert.equal(upiOnlyRes.ok, true);
    const defaultPnLink = buildPayPageUrl({
      upiId: 'gupta@upi',
      shopName: 'Dukaan',
      amount: 800,
    })!;
    assert.ok(defaultPnLink.includes('pn=Dukaan'));
    assert.equal(
      decode(buildCustomerWhatsAppUrl('reminder', sharma, entries)),
      `नमस्ते शर्मा जी,\nआपका ₹800 बाकी है। जब सुविधा हो, कृपया चुका दीजिए।\nभुगतान के लिए: ${defaultPnLink}\nधन्यवाद 🙏`,
    );

    // Save Shop details (shop name + UPI ID) in the same session (no reload)
    const saveRes = saveShopDetails({
      shopName: 'Gupta Kirana',
      upiId: 'gupta@upi',
    });
    assert.equal(saveRes.ok, true);

    const expectedLink = buildPayPageUrl({
      upiId: 'gupta@upi',
      shopName: 'Gupta Kirana',
      amount: 800,
    })!;
    assert.ok(expectedLink.includes('pn=Gupta%20Kirana'));
    assert.ok(!expectedLink.includes('Sharma'));

    // Customer name already ending in "ji" does not get extra "जी"
    const romanJiCust = { ...sharma, name: 'Om ji', nameHi: 'Om ji', balance: 2275 };
    const romanJiExpectedLink = buildPayPageUrl({
      upiId: 'gupta@upi',
      shopName: 'Gupta Kirana',
      amount: 2275,
    })!;
    assert.equal(
      decode(buildCustomerWhatsAppUrl('reminder', romanJiCust, entries)),
      `नमस्ते Om ji,\nGupta Kirana में आपका ₹2275 बाकी है। जब सुविधा हो, कृपया चुका दीजिए।\nभुगतान के लिए: ${romanJiExpectedLink}\nधन्यवाद 🙏`,
    );

    // Statement: balance > 0 ends with pay link
    const stmtWithUpiMsg = decode(buildCustomerWhatsAppUrl('statement', sharma, entries));
    assert.ok(stmtWithUpiMsg.endsWith(`\nभुगतान के लिए: ${expectedLink}`));
    assert.equal(stmtWithUpiMsg, buildCustomerWhatsAppMessage('statement', sharma, entries));

    // Statement: balance 0 -> no link, identical to message without UPI
    const stmtZeroMsg = decode(buildCustomerWhatsAppUrl('statement', zeroCust, entries));
    assert.ok(!stmtZeroMsg.includes('भुगतान के लिए:'));
    assert.equal(
      stmtZeroMsg,
      buildCustomerStatementMessage(zeroCust, entries, { shopName: '', upiId: '' }),
    );

    // Statement: advance (< 0) -> no link, identical to message without UPI
    const stmtAdvMsg = decode(buildCustomerWhatsAppUrl('statement', advCust, entries));
    assert.ok(!stmtAdvMsg.includes('भुगतान के लिए:'));
    assert.equal(
      stmtAdvMsg,
      buildCustomerStatementMessage(advCust, entries, { shopName: '', upiId: '' }),
    );

    // Reminder: balance > 0 puts pay link on Line 3 before धन्यवाद 🙏 and uses saved shop name
    const remWithUpiMsg = decode(buildCustomerWhatsAppUrl('reminder', sharma, entries));
    assert.equal(
      remWithUpiMsg,
      `नमस्ते शर्मा जी,\nGupta Kirana में आपका ₹800 बाकी है। जब सुविधा हो, कृपया चुका दीजिए।\nभुगतान के लिए: ${expectedLink}\nधन्यवाद 🙏`,
    );

    // Reminder: balance 0 -> no link
    const remZeroMsg = decode(buildCustomerWhatsAppUrl('reminder', zeroCust, entries));
    assert.ok(!remZeroMsg.includes('भुगतान के लिए:'));
    assert.equal(
      remZeroMsg,
      'नमस्ते शर्मा जी,\nGupta Kirana में आपका ₹0 बाकी है। जब सुविधा हो, कृपया चुका दीजिए।\nधन्यवाद 🙏',
    );

    // Reminder: advance (< 0) -> no link
    const remAdvMsg = decode(buildCustomerWhatsAppUrl('reminder', advCust, entries));
    assert.ok(!remAdvMsg.includes('भुगतान के लिए:'));
    assert.equal(
      remAdvMsg,
      'नमस्ते शर्मा जी,\nGupta Kirana में आपका ₹-250 बाकी है। जब सुविधा हो, कृपया चुका दीजिए।\nधन्यवाद 🙏',
    );

    // Clear Shop details -> button path reverts immediately without reload
    clearShopDetails();
    assert.equal(
      decode(buildCustomerWhatsAppUrl('statement', sharma, entries)),
      baseStmtNoUpi,
    );
    assert.equal(
      decode(buildCustomerWhatsAppUrl('reminder', sharma, entries)),
      'नमस्ते शर्मा जी,\nआपका ₹800 बाकी है। जब सुविधा हो, कृपया चुका दीजिए।\nधन्यवाद 🙏',
    );
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});


test('Single-source ledger store: delete entry, sample->clear->sample, delete last entry, restore->delete, and storage event keep header & list synced', () => {
  const store = new Map<string, string>();
  const storageListeners = new Map<string, Set<(ev: { key: string | null }) => void>>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
    addEventListener: (type: string, fn: (ev: { key: string | null }) => void) => {
      if (!storageListeners.has(type)) storageListeners.set(type, new Set());
      storageListeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (ev: { key: string | null }) => void) => {
      storageListeners.get(type)?.delete(fn);
    },
  };

  let unsubscribe = () => {};
  try {
    let notifyCount = 0;
    let latestSnap = getLedgerSnapshot();
    unsubscribe = subscribeLedger(() => {
      notifyCount += 1;
      latestSnap = getLedgerSnapshot();
    });

    const sumPositiveList = (customers: typeof latestSnap.customers) =>
      customers.reduce((acc, c) => acc + Math.max(0, c.balance), 0);

    // 1. Delete one entry and verify header total and customer list agree synchronously
    assert.equal(getLedgerSummary(latestSnap.customers, latestSnap.entries).totalOutstanding, 5320);
    const delRes = deleteStoreEntry('ent-verma-1'); // Verma ji -500 (1450 -> 950)
    assert.equal(delRes.ok, true);
    assert.equal(notifyCount, 1);
    const summaryAfterDel = getLedgerSummary(latestSnap.customers, latestSnap.entries);
    assert.equal(summaryAfterDel.totalOutstanding, 4820);
    assert.equal(sumPositiveList(latestSnap.customers), summaryAfterDel.totalOutstanding);
    assert.equal(latestSnap.customers.find((c) => c.id === 'cust-verma')?.balance, 950);

    // 2. Sample data -> Clear data -> Sample data again
    loadSampleDataInStore();
    assert.equal(latestSnap.customers.length, 5);
    assert.equal(latestSnap.entries.length, 11);
    assert.equal(getLedgerSummary(latestSnap.customers, latestSnap.entries).totalOutstanding, 5320);

    clearLedgerInStore();
    assert.equal(latestSnap.customers.length, 0);
    assert.equal(latestSnap.entries.length, 0);
    const clearedSummary = getLedgerSummary(latestSnap.customers, latestSnap.entries);
    assert.equal(clearedSummary.totalOutstanding, 0);
    assert.equal(clearedSummary.overdueCount, 0);
    assert.equal(sumPositiveList(latestSnap.customers), 0);

    loadSampleDataInStore();
    const reseededSummary = getLedgerSummary(latestSnap.customers, latestSnap.entries);
    assert.equal(latestSnap.customers.length, 5);
    assert.equal(latestSnap.entries.length, 11);
    assert.equal(reseededSummary.totalOutstanding, 5320);
    assert.equal(sumPositiveList(latestSnap.customers), 5320);

    // 3. Delete the last (only) entry of a customer (Sunita Devi: ent-sunita-1, 350)
    const delLastRes = deleteStoreEntry('ent-sunita-1');
    assert.equal(delLastRes.ok, true);
    const sunitaAfter = latestSnap.customers.find((c) => c.id === 'cust-sunita')!;
    assert.equal(sunitaAfter.balance, 0);
    assert.equal(
      latestSnap.entries.filter((e) => e.customerId === 'cust-sunita').length,
      0,
    );
    const afterSunitaSummary = getLedgerSummary(latestSnap.customers, latestSnap.entries);
    assert.equal(afterSunitaSummary.totalOutstanding, 5320 - 350);
    assert.equal(sumPositiveList(latestSnap.customers), afterSunitaSummary.totalOutstanding);

    // 4. Restore backup, then delete an entry right away
    const seed = createSeedData();
    const payload = createBackupPayload(seed.customers, seed.entries);
    const parsed = validateAndParseBackup(JSON.stringify(payload));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;

    applyRestoredBackup(parsed.customers, parsed.entries);
    assert.equal(getLedgerSummary(latestSnap.customers, latestSnap.entries).totalOutstanding, 5320);

    const delAfterRestore = deleteStoreEntry('ent-ramesh-1'); // Ramesh ji -620
    assert.equal(delAfterRestore.ok, true);
    const afterRestoreDelSummary = getLedgerSummary(latestSnap.customers, latestSnap.entries);
    assert.equal(afterRestoreDelSummary.totalOutstanding, 5320 - 620);
    assert.equal(sumPositiveList(latestSnap.customers), 5320 - 620);
    assert.equal(loadLedger().customers.find((c) => c.id === 'cust-ramesh')?.balance, 0);

    // 5. External storage event (another tab writes storage) updates subscribers synchronously
    const countBeforeStorage = notifyCount;
    store.set('bolo_muneem_customers_v1', '[]');
    store.set('bolo_muneem_entries_v1', '[]');
    for (const listener of storageListeners.get('storage') ?? []) {
      listener({ key: 'bolo_muneem_customers_v1' });
    }
    assert.equal(notifyCount, countBeforeStorage + 1);
    assert.equal(latestSnap.customers.length, 0);
    assert.equal(latestSnap.entries.length, 0);
    assert.equal(getLedgerSummary(latestSnap.customers, latestSnap.entries).totalOutstanding, 0);
  } finally {
    unsubscribe();
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});


test('Part 1: payment verb variants & mis-heard payment phrases (Devanagari & Roman) parse as payment only with customer + amount + no other verb', () => {
  const paymentPhrases = [
    'Sharma ji dhai sau rupaye de ke gaye',
    'Sharma ji 250 de gaye',
    'Sharma ji 250 de gaya',
    'Sharma ji 250 de gayi',
    'Sharma ji 250 de diye',
    'Sharma ji 250 dekar gaye',
    'शर्मा जी 250 दे गए',
    'शर्मा जी 250 दे दिए',
    'शर्मा जी 250 दे के गए',
    'शर्मा जी 250 देके गए',
    'शर्मा जी 250 देकर गए',
    'शर्मा जी ढाई सौ रुपए देखे गए',
    'शर्मा जी 250 देखे गये',
    'शर्मा जी 250 दिखे गए',
    'शर्मा जी ढाई सौ रुपए दिखेगा',
    'शर्मा जी ढाई सौ रुपए देखेंगे',
    'Sharma ji 250 dekhe gaye',
    'Sharma ji 250 dikhega',
    'Sharma ji 250 dekhenge',
  ];

  for (const phrase of paymentPhrases) {
    const nlu = parseUtteranceLocal(phrase);
    assert.equal(nlu.intent, 'payment_received', `Expected payment_received for: "${phrase}"`);
    assert.ok(nlu.customer, `Expected customer extracted for: "${phrase}"`);
    assert.equal(nlu.paid, 250, `Expected paid=250 for: "${phrase}"`);

    const out = processNluResult(nlu, freshState());
    assert.equal(out.nextState.pending?.kind, 'confirm_payment', `Expected confirm_payment for: "${phrase}"`);
    assert.ok(
      out.botMessages[0].textRoman.includes('Sharma ji ne 250 rupaye wapas diye'),
      `Expected readable payment confirmation for: "${phrase}", got: ${out.botMessages[0].textRoman}`,
    );
    const confirmed = handleAction({ type: 'confirm_pending' }, out.nextState);
    assert.equal(confirmed.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 550);
  }

  // Without amount: mis-heard phrases MUST NOT become payment_received
  const noAmountMisheard = [
    'शर्मा जी को कब देखेंगे',
    'kal dekhenge',
    'kab dikhega',
    'Sharma ji ko kab dikhega',
  ];
  for (const phrase of noAmountMisheard) {
    const nlu = parseUtteranceLocal(phrase);
    assert.notEqual(nlu.intent, 'payment_received', `Unexpected payment_received without amount: "${phrase}"`);
    assert.equal(nlu.paid, null);
  }

  // With another recognised verb (goods): keep record_entry (goods), do NOT override to payment_received
  const goodsWithMisheard = parseUtteranceLocal('Sharma ji ne 200 ka saaman liya dekhenge');
  assert.equal(goodsWithMisheard.intent, 'record_entry');
  assert.equal(goodsWithMisheard.amount, 200);
  assert.equal(goodsWithMisheard.paid, 0);

  // With amount + mis-heard phrase but NO customer name -> must NOT become confirm_payment / save anything
  const noCustMisheard = parseUtteranceLocal('250 dekhe gaye');
  assert.equal(noCustMisheard.customer, null);
  const noCustOut = processNluResult(noCustMisheard, freshState());
  assert.equal(noCustOut.nextState.pending, null);
  assert.equal(noCustOut.nextState.entries.length, freshState().entries.length);
});

test('Part 2: settle_balance full settlement across all Roman & Devanagari phrases, balances (>0, 0, advance), unknown/missing customer, and spoken partial amount', () => {
  const settleWithCustomer = [
    'Sharma ji ne poora hisaab chukta kar diya',
    'Sharma ji ne pura hisab chuka diya',
    'Sharma ji ne sara paisa de diya',
    'Sharma ji ne sab chuka diya',
    'Sharma ji ne poora paisa de diya',
    'Sharma ji ka hisaab barabar kar diya',
    'Sharma ji ka hisaab saaf kar diya',
    'Sharma ji ka hisaab clear kar diya',
    'Sharma ji ne full payment kar diya',
    'शर्मा जी ने सारा हिसाब चुकता कर दिया',
    'शर्मा जी ने पूरा पैसा दे दिया',
    'शर्मा जी ने पूरा चुका दिया',
    'शर्मा जी ने सब चुका दिया',
    'शर्मा जी का हिसाब बराबर कर दिया',
    'शर्मा जी का हिसाब साफ़ कर दिया',
    'शर्मा जी का हिसाब क्लियर कर दिया',
    'शर्मा जी ने फुल पेमेंट कर दिया',
  ];

  // Balance > 0 (Sharma ji = 800) -> drafts full ₹800 settlement with yes/no confirmation and saves payment on yes
  for (const phrase of settleWithCustomer) {
    const nlu = parseUtteranceLocal(phrase);
    assert.equal(nlu.intent, 'settle_balance', `Expected settle_balance for: "${phrase}"`);
    assert.ok(nlu.customer, `Expected customer for: "${phrase}"`);

    const step1 = processNluResult(nlu, freshState());
    assert.equal(step1.nextState.pending?.kind, 'confirm_payment', `Expected confirm_payment for: "${phrase}"`);
    assert.ok(
      step1.botMessages[0].textRoman.includes('Sharma ji ne poora hisaab chukta kiya: ₹800 diye, 0 baaki. Sahi hai?'),
      `Unexpected settle confirmation for: "${phrase}": ${step1.botMessages[0].textRoman}`,
    );

    const step2 = handleAction({ type: 'confirm_pending' }, step1.nextState);
    const sharmaAfter = step2.nextState.customers.find((c) => c.id === 'cust-sharma')!;
    assert.equal(sharmaAfter.balance, 0);
    assert.equal(step2.nextState.entries[0].type, 'payment');
    assert.equal(step2.nextState.entries[0].goodsAmount, 0);
    assert.equal(step2.nextState.entries[0].paidAmount, 800);
  }

  // Settlement phrases without customer name -> parsed as settle_balance with customer=null -> triggers retry/fallback flow
  const settleNoCustomer = [
    'pura hisab chuka diya',
    'sara paisa de diya',
    'sab chuka diya',
    'poora paisa de diya',
    'hisaab barabar kar diya',
    'hisaab saaf kar diya',
    'hisaab clear kar diya',
    'full payment kar diya',
    'सारा हिसाब चुकता कर दिया',
    'पूरा पैसा दे दिया',
    'पूरा चुका दिया',
    'सब चुका दिया',
  ];
  for (const phrase of settleNoCustomer) {
    const nlu = parseUtteranceLocal(phrase);
    assert.equal(nlu.intent, 'settle_balance', `Expected settle_balance for: "${phrase}"`);
    assert.equal(nlu.customer, null, `Expected customer=null for: "${phrase}"`);
    const out1 = processNluResult(nlu, freshState());
    assert.ok(out1.botMessages[0].textRoman.includes('Awaaz saaf nahi aayi'));
    const out2 = processNluResult(nlu, out1.nextState);
    assert.equal(out2.openFallbackPicker, true);
  }

  // Balance === 0 -> says nothing is pending, saves nothing
  const zeroState = freshState();
  zeroState.customers = zeroState.customers.map((c) =>
    c.id === 'cust-sharma' ? { ...c, balance: 0 } : c,
  );
  const zeroOut = processNluResult(
    parseUtteranceLocal('Sharma ji ne poora hisaab chukta kar diya'),
    zeroState,
  );
  assert.equal(zeroOut.nextState.pending, null);
  assert.equal(zeroOut.nextState.entries.length, zeroState.entries.length);
  assert.ok(zeroOut.botMessages[0].textRoman.includes('koi hisaab baaki nahi hai'));

  // Advance (negative balance) -> says already have advance, saves nothing
  const advState = freshState();
  advState.customers = advState.customers.map((c) =>
    c.id === 'cust-sharma' ? { ...c, balance: -300 } : c,
  );
  const advOut = processNluResult(
    parseUtteranceLocal('शर्मा जी ने पूरा चुका दिया'),
    advState,
  );
  assert.equal(advOut.nextState.pending, null);
  assert.equal(advOut.nextState.entries.length, advState.entries.length);
  assert.ok(advOut.botMessages[0].textRoman.includes('advance'));

  // Unknown customer -> uses customer-not-found flow and does not guess or add customer
  const unknownOut = processNluResult(
    parseUtteranceLocal('Mama ji ne poora hisaab chukta kar diya'),
    freshState(),
  );
  assert.equal(unknownOut.nextState.pending, null);
  assert.equal(unknownOut.nextState.customers.length, freshState().customers.length);
  assert.ok(unknownOut.botMessages[0].textRoman.includes('nahi mila: Mama ji'));

  // Spoken amount with settlement phrase -> uses normal payment flow with that amount
  const spokenAmountNlu = parseUtteranceLocal('Sharma ji ne 300 de kar hisaab clear kar diya');
  assert.equal(spokenAmountNlu.intent, 'payment_received');
  assert.equal(spokenAmountNlu.paid, 300);
  const spokenOut = processNluResult(spokenAmountNlu, freshState());
  assert.equal(spokenOut.nextState.pending?.kind, 'confirm_payment');
  assert.ok(spokenOut.botMessages[0].textRoman.includes('300 rupaye wapas diye'));
  const spokenConfirmed = handleAction({ type: 'confirm_pending' }, spokenOut.nextState);
  assert.equal(spokenConfirmed.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 500);

  // Partial payment still works unchanged
  const partialNlu = parseUtteranceLocal('Sharma ji ne 200 rupaye diye');
  assert.equal(partialNlu.intent, 'payment_received');
  assert.equal(partialNlu.paid, 200);
  const partialOut = handleAction(
    { type: 'confirm_pending' },
    processNluResult(partialNlu, freshState()).nextState,
  );
  assert.equal(partialOut.nextState.customers.find((c) => c.id === 'cust-sharma')?.balance, 600);
});


test('Speech recognition settings, error-code mapping, and maxAlternatives fallback resolution', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;

  // Unsupported environment check
  (globalThis as { window?: unknown }).window = {};
  assert.equal(isSpeechRecognitionSupported(), false);
  assert.equal(createHindiRecognition(), null);

  // Supported environment verifies lang, continuous=false, interimResults=true, maxAlternatives=3
  class FakeSpeechRecognition {
    lang = '';
    continuous = true;
    interimResults = false;
    maxAlternatives = 1;
    onresult = null;
    onerror = null;
    onend = null;
    start() {}
    stop() {}
    abort() {}
  }
  (globalThis as { window?: unknown }).window = {
    webkitSpeechRecognition: FakeSpeechRecognition,
  };
  try {
    assert.equal(isSpeechRecognitionSupported(), true);
    const rec = createHindiRecognition();
    assert.ok(rec);
    assert.equal(rec!.lang, 'hi-IN');
    assert.equal(rec!.continuous, false);
    assert.equal(rec!.interimResults, true);
    assert.equal(rec!.maxAlternatives, 3);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }

  // Distinct bilingual error mapping & silent ignore for aborted
  assert.equal(mapSpeechErrorToMessage('aborted').ignore, true);
  assert.equal(mapSpeechErrorToMessage('no-speech').msgHi, 'सुनाई नहीं दिया, बटन दबाकर फिर बोलिए।');
  assert.equal(mapSpeechErrorToMessage('no-speech').code, 'no-speech');
  assert.equal(mapSpeechErrorToMessage('audio-capture').code, 'audio-capture');
  assert.ok(mapSpeechErrorToMessage('not-allowed').msgRoman.toLowerCase().includes('permission'));
  assert.equal(mapSpeechErrorToMessage('service-not-allowed').code, 'service-not-allowed');
  assert.ok(mapSpeechErrorToMessage('network').msgRoman.toLowerCase().includes('typing'));
  assert.equal(mapSpeechErrorToMessage('language-not-supported').code, 'language-not-supported');
  assert.equal(mapSpeechErrorToMessage('custom-err').code, 'custom-err');

  // Voice alternatives: tries in order and picks first understood alternative
  const pickedSecond = await resolveBestVoiceAlternative(
    ['कुछ समझ नहीं', 'शर्मा जी ने ढाई सौ दिए', 'वर्मा जी ने सौ दिए'],
    'कुछ समझ नहीं',
    async (t) => parseUtteranceLocal(t),
  );
  assert.ok(pickedSecond);
  assert.equal(pickedSecond!.transcript, 'शर्मा जी ने ढाई सौ दिए');
  assert.equal(pickedSecond!.nlu.intent, 'payment_received');
  assert.equal(pickedSecond!.nlu.paid, 250);

  // None parse cleanly -> falls back to showing primary heard transcript
  const fallbackFirst = await resolveBestVoiceAlternative(
    ['अरे आज बहुत गर्मी है', 'कुछ और बेकार शब्द'],
    'अरे आज बहुत गर्मी है',
    async (t) => parseUtteranceLocal(t),
  );
  assert.ok(fallbackFirst);
  assert.equal(fallbackFirst!.transcript, 'अरे आज बहुत गर्मी है');
  assert.equal(fallbackFirst!.nlu.intent, 'unknown');
});
