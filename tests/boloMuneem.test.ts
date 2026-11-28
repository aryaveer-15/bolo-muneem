import assert from 'node:assert/strict';
import test from 'node:test';
import { extractNumbers, normalizeNumberWords } from '../src/utils/numberParser.ts';
import { matchCustomer } from '../src/utils/fuzzyMatch.ts';
import { createSeedData } from '../src/services/ledgerStore.ts';
import { parseUtteranceLocal } from '../src/services/nluService.ts';
import { handleAction, processNluResult, EngineState } from '../src/services/chatEngine.ts';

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

test('Time-like transcript "3:45" asks "Kitne rupaye? 275 ya 345?" with buttons and number pad', () => {
  const state = freshState();
  const nlu = parseUtteranceLocal('Sharma ji ne 3:45 ka saaman liya');
  assert.equal(nlu.intent, 'record_entry');
  assert.equal(nlu.customer, 'Sharma ji');
  assert.equal(nlu.amount, null);
  assert.deepEqual(nlu.timeAmountCandidates, [275, 345]);

  const out = processNluResult(nlu, state);
  assert.ok(out.botMessages[0].textRoman.includes('Kitne rupaye? 275 ya 345?'));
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

test('Sanity checks before confirmation: amount < 10, paid > goods, or negative balance', () => {
  const state = freshState();

  // Amount under 10
  const lowGoods = processNluResult(
    parseUtteranceLocal('Sharma ji ne 5 rupaye ka saaman liya'),
    state,
  );
  assert.ok(lowGoods.botMessages[0].textRoman.includes('Yeh sahi nahi lag raha, dobara batayein'));
  assert.equal(lowGoods.openFallbackPicker, true);
  assert.equal(lowGoods.nextState.pending, null);

  // Paid above goods
  const paidAbove = processNluResult(
    parseUtteranceLocal('Sharma ji ne 100 ka saaman liya, 200 diye'),
    state,
  );
  assert.ok(paidAbove.botMessages[0].textRoman.includes('Yeh sahi nahi lag raha, dobara batayein'));
  assert.equal(paidAbove.openFallbackPicker, true);
  assert.equal(paidAbove.nextState.pending, null);

  // Negative balance (Sharma ji owes 800, payment 1000 -> -200)
  const negBal = processNluResult(
    parseUtteranceLocal('Sharma ji ne 1000 wapas diye'),
    state,
  );
  assert.ok(negBal.botMessages[0].textRoman.includes('Yeh sahi nahi lag raha, dobara batayein'));
  assert.equal(negBal.openFallbackPicker, true);
  assert.equal(negBal.nextState.pending, null);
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
