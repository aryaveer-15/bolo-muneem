import { Customer, IntentType, NluResult } from '../types';
import {
  extractNumbers,
  ExtractedNumber,
  extractTimeAmountCandidates,
  extractTimeOrDateTokens,
  normalizeNumberWords,
  TimeOrDateToken,
} from '../utils/numberParser';

const YES_PATTERNS =
  /^(haan|ha|han|haan ji|hanji|yes|y|ok|okay|theek|thik|theek hai|sahi|sahi hai|bilkul|kar do|kardo|karo|pakka|jodo|jod do|हां|हाँ|हाँ जी|जी|ठीक|ठीक है|सही|सही है|कर दो|पक्का|जोड़ो|जोड़ दो)$/i;

const NO_PATTERNS =
  /^(nahi|nahin|na|no|n|mat karo|cancel|galat|galat hai|rehne do|rhne do|छोड़ो|नहीं|ना|मत करो|गलत|गलत है|रहने दो|कैंसिल)$/i;

const PENDING_REJECT_REGEX =
  /(?:^|\s)(?:galat|cancel|nahi|nahin|rehne\s*do|rhne\s*do|mat\s*karo|no|nope|गलत|कैंसिल|नहीं|रहने\s*दो|मत\s*करो|छोड़ो)(?=$|\s|[.,!?।])/i;

const PENDING_CONFIRM_REGEX =
  /(?:^|\s)(?:haan|ha|han|hanji|haan\s*ji|yes|sahi|theek|thik|pakka|kar\s*do|kardo|jodo|ok|okay|हाँ|हां|सही|ठीक|पक्का|कर\s*दो|जोड़ो)(?=$|\s|[.,!?।])/i;

const UNDO_KEYWORDS = [
  'galat tha',
  'cancel karo',
  'cancel kar',
  'undo',
  'hatao',
  'hata do',
  'hata dein',
  'hata de',
  'aakhri entry',
  'akhri entry',
  'last entry',
  'mitao',
  'mita do',
  'wapas lo',
  'गलत था',
  'कैंसिल करो',
  'कैंसिल कर',
  'हटाओ',
  'हटा दो',
  'हटा दें',
  'आखिरी एंट्री',
  'आखरी एंट्री',
  'मिटाओ',
  'मिटा दो',
];

const OVERDUE_KEYWORDS = [
  'overdue',
  'din se zyada',
  'din se jyada',
  'din se upar',
  'din ho gaye',
  'purane baaki',
  'purana baaki',
  'zyada din',
  'din se baaki',
  'दिन से ज्यादा',
  'दिन से ज़्यादा',
  'दिन से ऊपर',
  'पुराने बाकी',
  'ज़्यादा दिन',
  'ज्यादा दिन',
];

const DUES_KEYWORDS = [
  'sabka hisaab',
  'sabka hisab',
  'sabka baaki',
  'sabka baki',
  'kaun kaun ka baaki',
  'kaun kaun baaki',
  'kaun kaun',
  'kon kon',
  'kaun-kaun',
  'kis kis',
  'kiska kitna baaki',
  'kiska baaki',
  'dues list',
  'all dues',
  'सबका हिसाब',
  'सबका बाकी',
  'कौन कौन का बाकी',
  'कौन-कौन का बाकी',
  'कौन कौन',
  'कौन-कौन',
  'किस किस',
  'किसका बाकी',
];

const LIMIT_KEYWORDS = ['limit', 'लिमिट', 'सीमा'];

const HISTORY_KEYWORDS = [
  'entries',
  'entry',
  'history',
  'pichhli',
  'pichhle',
  'pichli',
  'pichle',
  'purani entry',
  'एंट्री',
  'एंट्रीज',
  'पिछली',
  'पिछले',
];

const BALANCE_KEYWORDS = [
  'kitna hisaab baaki',
  'kitna hisab baaki',
  'kitna baaki',
  'kitne baaki',
  'kitna baki',
  'kitne baki',
  'kitna udhaar',
  'kitna udhar',
  'kitna udhaari',
  'kitne paise',
  'kitna paisa',
  'balance',
  'baaki hai',
  'baki hai',
  'baaki',
  'baki',
  'bakaya',
  'hisaab',
  'hisab',
  'udhaar',
  'udhar',
  'udhaari',
  'udhaari',
  'kitna dena',
  'kitna lena',
  'dena hai',
  'कितना हिसाब बाकी',
  'हिसाब बाकी',
  'कितना बाकी',
  'कितने बाकी',
  'कितना उधार',
  'कितना उधर',
  'कितना उधारी',
  'कितना देना',
  'कितना लेना',
  'कितने पैसे',
  'बैलेंस',
  'बाकी है',
  'बाकी',
  'बकाया',
  'हिसाब',
  'उधार',
  'उधर',
  'उधारी',
  'देना है',
  'देना',
];

const GOODS_KEYWORDS = [
  'saaman',
  'saman',
  'liya',
  'liye',
  'lee',
  'lekar',
  'kharida',
  'khareeda',
  'udhaar',
  'udhar',
  'likh',
  'likho',
  'likh lo',
  'chadha',
  'daal',
  'maal',
  'rashan',
  'ration',
  'took',
  'bought',
  'goods',
  'credit',
  'सामान',
  'समान',
  'लिया',
  'लिए',
  'लेकर',
  'खरीदा',
  'उधार',
  'उधर',
  'उधारी',
  'लिख',
  'लिखो',
  'चढ़ा',
  'माल',
  'राशन',
];

const PAYMENT_KEYWORDS = [
  'diye',
  'diya',
  'dekar',
  'de kar',
  'de diya',
  'de diye',
  'de gaye',
  'de gaya',
  'de gayi',
  'de ke gaye',
  'dekar gaye',
  'wapas',
  'vapas',
  'jama',
  'paid',
  'gave',
  'give',
  'received',
  'mila',
  'mile',
  'vasool',
  'payment',
  'दिए',
  'दिया',
  'देकर',
  'दे कर',
  'दे दिए',
  'दे दिया',
  'दे गए',
  'दे गया',
  'दे गई',
  'दे के गए',
  'देके गए',
  'देकर गए',
  'वापस',
  'जमा',
  'मिले',
  'मिला',
  'पेमेंट',
];

const MISHEARD_PAYMENT_PHRASES = [
  'देखे गए',
  'देखे गये',
  'दिखे गए',
  'दिखेगा',
  'देखेंगे',
  'dekhe gaye',
  'dekhe gye',
  'dikhe gaye',
  'dikhega',
  'dekhenge',
];

function isSettlementUtterance(lower: string): boolean {
  if (
    /(?:chukta|चुकता|chuka\s+di(?:ya|ye)|चुका\s+दि(?:या|ये)|full\s+payment|फुल\s+पेमेंट)/i.test(
      lower,
    )
  ) {
    return true;
  }
  if (
    /(?:hisaab|hisab|हिसाब)\s*(?:barabar|saaf|saf|clear|बराबर|साफ़|साफ|क्लियर)/i.test(lower)
  ) {
    return true;
  }
  return /(?:poora|pura|poore|pure|sara|saara|saare|sare|sab|पूरा|पूरे|सारा|सारे|सब)\s+(?:hisaab|hisab|paisa|paise|udhaar|udhar|baaki|baki|हिसाब|पैसा|पैसे|उधार|बाकी)?\s*(?:de\s*di(?:ya|ye)|di(?:ya|ye)|de\s*gaye|kar\s*di(?:ya|ye)|kiya|chuka|chukta|दे\s*दि(?:या|ये)|दि(?:या|ये)|दे\s*गए|कर\s*दि(?:या|ये)|किया)/i.test(
    lower,
  );
}

const LEADING_FILLERS = new Set([
  'aaj',
  'abhi',
  'kal',
  'bhai',
  'arey',
  'sunno',
  'suno',
  'dekho',
  'batao',
  'bataiye',
  'likho',
  'please',
  'bolo',
  'muneem',
  'आज',
  'अभी',
  'कल',
  'भाई',
  'सुनो',
  'देखो',
  'बताओ',
  'लिखो',
  'बोलो',
  'मुनीम',
]);

const STOP_NAME_TOKENS = new Set([
  'ka',
  'ki',
  'ke',
  'ne',
  'ko',
  'se',
  'mein',
  'me',
  'pe',
  'par',
  'aur',
  'or',
  'rupaye',
  'rupees',
  'rupee',
  'rs',
  'din',
  'days',
  'kitna',
  'kitne',
  'kya',
  'kaun',
  'kon',
  'baaki',
  'baki',
  'hai',
  'hain',
  'tha',
  'the',
  'pichhli',
  'pichhle',
  'pichli',
  'pichle',
  'entries',
  'entry',
  'history',
  'balance',
  'hisab',
  'hisaab',
  'limit',
  'rakho',
  'rakh',
  'set',
  'kar',
  'do',
  'sabka',
  'batao',
  'dikhao',
  'likho',
  'karo',
  'का',
  'की',
  'के',
  'ने',
  'को',
  'से',
  'में',
  'पर',
  'और',
  'रुपये',
  'रुपए',
  'दिन',
  'कितना',
  'कितने',
  'क्या',
  'कौन',
  'बाकी',
  'है',
  'हैं',
  'था',
  'पिछली',
  'पिछले',
  'एंट्री',
  'हिसाब',
  'लिमिट',
  'सीमा',
  'रखो',
  'रख',
  'कर',
  'दो',
  'सबका',
  'बताओ',
  'दिखाओ',
  'लिखो',
  'करो',
  'gaye',
  'gaya',
  'gayi',
  'de',
  'kiya',
  'deke',
  'dekhe',
  'dikhe',
  'dikhega',
  'dekhenge',
  'poora',
  'pura',
  'poore',
  'pure',
  'sara',
  'saara',
  'saare',
  'sare',
  'sab',
  'chukta',
  'chuka',
  'barabar',
  'saaf',
  'saf',
  'clear',
  'full',
  'paisa',
  'paise',
  'गए',
  'गये',
  'गया',
  'गयी',
  'दे',
  'किया',
  'देके',
  'देखे',
  'दिखे',
  'दिखेगा',
  'देखेंगे',
  'पूरा',
  'पूरे',
  'सारा',
  'सारे',
  'सब',
  'चुकता',
  'चुका',
  'बराबर',
  'साफ़',
  'साफ',
  'क्लियर',
  'फुल',
  'पैसा',
  'पैसे',
  ...GOODS_KEYWORDS,
  ...PAYMENT_KEYWORDS,
]);

function includesAny(textLower: string, keywords: string[]): boolean {
  return keywords.some((kw) => textLower.includes(kw));
}

function splitCompoundUtterance(text: string): { first: string; second: string | null } {
  // Split on " aur ", " और ", " and ", " saath hi ", "; "
  const splitRegex = /\s+(?:aur|और|and|saath\s+hi|साथ\s+ही)\s+|;\s*/i;
  const match = splitRegex.exec(text);
  if (!match || match.index === undefined) {
    return { first: text, second: null };
  }

  const first = text.slice(0, match.index).trim();
  const second = text.slice(match.index + match[0].length).trim();

  if (!first || !second) {
    return { first: text, second: null };
  }

  const secondLower = second.toLowerCase();
  const secondHasPostpositionName =
    /^[\p{L}\p{M}\s]{2,28}\s+(?:ne|ka|ki|ke|ko|ने|का|की|के|को)\b/u.test(second);
  const secondIsDistinctQuery =
    includesAny(secondLower, BALANCE_KEYWORDS) ||
    includesAny(secondLower, OVERDUE_KEYWORDS) ||
    includesAny(secondLower, DUES_KEYWORDS) ||
    includesAny(secondLower, LIMIT_KEYWORDS) ||
    includesAny(secondLower, HISTORY_KEYWORDS) ||
    includesAny(secondLower, UNDO_KEYWORDS) ||
    isSettlementUtterance(secondLower);

  // e.g. "Sharma ji ne 150 ka saaman liya aur 50 diye" -> NOT compound (no new customer, not distinct query)
  if (!secondHasPostpositionName && !secondIsDistinctQuery) {
    return { first: text, second: null };
  }

  return { first, second };
}

function extractCustomerCandidate(text: string, numbers: ExtractedNumber[]): string | null {
  // Strip out number spans and time/date patterns so we don't confuse them with customer names
  let cleaned = text;
  const sortedNums = [...numbers].sort((a, b) => b.start - a.start);
  for (const n of sortedNums) {
    cleaned = cleaned.slice(0, n.start) + ' ' + cleaned.slice(n.end);
  }
  cleaned = cleaned
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:am|pm))?\b/gi, ' ')
    .replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g, ' ')
    .replace(/[?,!.।]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Pattern 1: "<Name> ne/ka/ki/ke/ko ..."
  const postPosMatch = cleaned.match(
    /^([\p{L}\p{M}]+(?:\s+[\p{L}\p{M}]+){0,2})\s+(?:ne|ka|ki|ke|ko|ने|का|की|के|को)\b/iu,
  );
  if (postPosMatch) {
    const tokens = postPosMatch[1]
      .split(/\s+/)
      .filter((t) => t && !LEADING_FILLERS.has(t.toLowerCase()) && !STOP_NAME_TOKENS.has(t.toLowerCase()));
    if (tokens.length > 0) {
      return tokens.join(' ');
    }
  }

  // Pattern 2: "<Name> paid/took/bought/owes/balance/history"
  const engVerbMatch = cleaned.match(
    /^([\p{L}\p{M}]+(?:\s+[\p{L}\p{M}]+){0,2})\s+(?:paid|took|bought|gave|owes|balance|history)\b/iu,
  );
  if (engVerbMatch) {
    const tokens = engVerbMatch[1]
      .split(/\s+/)
      .filter((t) => t && !LEADING_FILLERS.has(t.toLowerCase()) && !STOP_NAME_TOKENS.has(t.toLowerCase()));
    if (tokens.length > 0) {
      return tokens.join(' ');
    }
  }

  // Pattern 3: Remove stop words & fillers and inspect remaining leading tokens
  const words = cleaned.split(/\s+/).filter(Boolean);
  const candidateTokens: string[] = [];
  for (const w of words) {
    const lw = w.toLowerCase();
    if (LEADING_FILLERS.has(lw) && candidateTokens.length === 0) continue;
    if (STOP_NAME_TOKENS.has(lw)) {
      if (candidateTokens.length > 0) break;
      continue;
    }
    candidateTokens.push(w);
    if (candidateTokens.length >= 2) break;
  }

  if (candidateTokens.length > 0) {
    return candidateTokens.join(' ');
  }

  return null;
}

function classifyNumberSlot(
  lower: string,
  start: number,
  end: number,
): 'goods' | 'paid' | 'unknown' {
  const after = lower.slice(end, Math.min(lower.length, end + 42));
  const before = lower.slice(Math.max(0, start - 24), start);

  const looksPaid =
    /(?:^|[\s,])(?:rupaye|rupees|rs|रुपये|रुपए)?\s*(?:diye|diya|dekar|de\s*kar|de\s*gaye|de\s*gaya|de\s*gayi|de\s*ke\s*gaye|dekar\s*gaye|wapas|vapas|jama|paid|gave|दिए|दिया|देकर|दे\s*कर|दे\s*गए|दे\s*गया|दे\s*गई|दे\s*के\s*गए|देके\s*गए|देकर\s*गए|वापस|जमा)(?=$|\s|[.,!?।])/i.test(
      after,
    ) || /(?:paid|jama|जमा)\s*$/i.test(before);

  const looksGoods =
    /(?:^|[\s,])(?:(?:sau|सौ|hazaar|हजार|हज़ार)\s+)?(?:rupaye|rupees|rs|रुपये|रुपए)?\s*(?:ka\s+saaman|ka\s+saman|saaman|saman|udhaar|udhar|का\s+सामान|का\s+समान|सामान|समान|उधार|goods)(?=$|\s|[.,!?।])/i.test(
      after,
    ) || /(?:goods|saaman|सामान|समान)\s*$/i.test(before);

  if (looksGoods && !looksPaid) return 'goods';
  if (looksPaid && !looksGoods) return 'paid';
  if (looksGoods) return 'goods';
  if (looksPaid) return 'paid';
  return 'unknown';
}

function assignAmounts(
  text: string,
  numbers: ExtractedNumber[],
  timeTokens: TimeOrDateToken[],
  intent: IntentType,
): {
  amount: number | null;
  paid: number | null;
  unresolvedTimeCandidates: number[] | null;
} {
  if (intent === 'payment_received') {
    if (timeTokens.length > 0) {
      return {
        amount: null,
        paid: null,
        unresolvedTimeCandidates: timeTokens[0].candidates ?? [],
      };
    }
    const val = numbers[0]?.value ?? null;
    return { amount: val, paid: val, unresolvedTimeCandidates: null };
  }

  if (intent !== 'record_entry') {
    return { amount: null, paid: null, unresolvedTimeCandidates: null };
  }

  const lower = text.toLowerCase();
  let goodsAmount: number | null = null;
  let paidAmount: number | null = null;
  const unassigned: ExtractedNumber[] = [];

  for (const n of numbers) {
    const slot = classifyNumberSlot(lower, n.start, n.end);
    if (slot === 'goods' && goodsAmount === null) {
      goodsAmount = n.value;
    } else if (slot === 'paid' && paidAmount === null) {
      paidAmount = n.value;
    } else {
      unassigned.push(n);
    }
  }

  // If a time-like or date-like token appeared, it occupies its slot (default: goods),
  // so NEVER move remaining/paid numbers into the goods slot and NEVER confirm blindly.
  if (timeTokens.length > 0) {
    const candidates = timeTokens[0].candidates ?? [];
    const timeSlot = classifyNumberSlot(lower, timeTokens[0].start, timeTokens[0].end);

    if (timeSlot === 'paid' && goodsAmount !== null) {
      return {
        amount: goodsAmount,
        paid: null,
        unresolvedTimeCandidates: candidates,
      };
    }

    // Time token occupies goods slot (or unknown slot when goodsAmount is unresolved)
    return {
      amount: goodsAmount,
      paid: paidAmount ?? 0,
      unresolvedTimeCandidates: candidates,
    };
  }

  if (numbers.length === 0) {
    return { amount: null, paid: null, unresolvedTimeCandidates: null };
  }

  if (numbers.length === 1) {
    if (paidAmount !== null && goodsAmount === null) {
      return { amount: null, paid: paidAmount, unresolvedTimeCandidates: null };
    }
    return {
      amount: goodsAmount ?? numbers[0].value,
      paid: 0,
      unresolvedTimeCandidates: null,
    };
  }

  if (goodsAmount === null) {
    goodsAmount = unassigned.shift()?.value ?? numbers[0].value;
  }
  if (paidAmount === null) {
    paidAmount =
      unassigned.shift()?.value ??
      numbers.find((n) => n.value !== goodsAmount)?.value ??
      numbers[1].value ??
      0;
  }

  return { amount: goodsAmount, paid: paidAmount, unresolvedTimeCandidates: null };
}

export function parseUtteranceLocal(
  rawTranscript: string,
  options?: {
    hasPendingConfirmation?: boolean;
    speechConfidence?: number;
  },
): NluResult {
  const transcript = rawTranscript.trim();
  const speechConf =
    options?.speechConfidence && options.speechConfidence > 0
      ? options.speechConfidence
      : 0.92;

  if (!transcript) {
    return {
      intent: 'unknown',
      customer: null,
      amount: null,
      paid: null,
      confidence: 0,
    };
  }

  const cleanedConfirm = transcript.replace(/[.,!?।]+$/g, '').trim();
  if (options?.hasPendingConfirmation) {
    if (NO_PATTERNS.test(cleanedConfirm) || PENDING_REJECT_REGEX.test(cleanedConfirm)) {
      return {
        intent: 'confirm_no',
        customer: null,
        amount: null,
        paid: null,
        confidence: Math.min(0.98, speechConf),
      };
    }
    if (YES_PATTERNS.test(cleanedConfirm) || PENDING_CONFIRM_REGEX.test(cleanedConfirm)) {
      return {
        intent: 'confirm_yes',
        customer: null,
        amount: null,
        paid: null,
        confidence: Math.min(0.98, speechConf),
      };
    }
  }

  const normalizedTranscript = normalizeNumberWords(transcript);
  const { first, second } = splitCompoundUtterance(normalizedTranscript);
  const lower = first.toLowerCase();
  const numbers = extractNumbers(first);
  const timeTokens = extractTimeOrDateTokens(first);
  const timeCandidates = timeTokens[0]?.candidates ?? extractTimeAmountCandidates(first);

  let intent: IntentType = 'unknown';

  const hasUndo = includesAny(lower, UNDO_KEYWORDS);
  const hasOverdue = includesAny(lower, OVERDUE_KEYWORDS);
  const hasDues = includesAny(lower, DUES_KEYWORDS);
  const hasLimit = includesAny(lower, LIMIT_KEYWORDS);
  const hasHistory = includesAny(lower, HISTORY_KEYWORDS);
  const hasSettle = isSettlementUtterance(lower);
  const hasBalance = includesAny(lower, BALANCE_KEYWORDS);
  const hasGoods = includesAny(lower, GOODS_KEYWORDS);
  const hasPayment = includesAny(lower, PAYMENT_KEYWORDS);
  const hasMisheardPayment = includesAny(lower, MISHEARD_PAYMENT_PHRASES);
  const hasOtherRecognizedVerb =
    hasUndo ||
    hasOverdue ||
    hasDues ||
    hasLimit ||
    hasHistory ||
    hasSettle ||
    hasBalance ||
    hasGoods ||
    hasPayment;

  if (hasUndo) {
    intent = 'undo';
  } else if (hasOverdue) {
    intent = 'overdue_list';
  } else if (hasDues) {
    intent = 'dues_list';
  } else if (hasLimit) {
    intent = 'set_limit';
  } else if (hasHistory) {
    intent = 'history';
  } else if (hasSettle) {
    intent = numbers.length > 0 || timeTokens.length > 0 ? 'payment_received' : 'settle_balance';
  } else if (hasBalance && numbers.length === 0 && !hasPayment && !includesAny(lower, ['saaman', 'saman', 'liya', 'liye', 'lekar', 'kharida', 'likh', 'सामान', 'समान', 'लिया', 'लिए', 'लेकर', 'खरीदा', 'लिख', 'goods', 'took', 'bought'])) {
    intent = 'ask_balance';
  } else if (hasGoods) {
    intent = 'record_entry';
  } else if (hasPayment) {
    intent = 'payment_received';
  } else if (hasBalance) {
    intent = 'ask_balance';
  } else if (numbers.length > 0) {
    // e.g. "Sharma ji 200" or "Sharma ji ke 200"
    intent = 'record_entry';
  }

  let customer: string | null = null;
  if (intent !== 'overdue_list' && intent !== 'dues_list') {
    if (intent === 'unknown') {
      // Only allow short bare customer-name phrases (1-3 words, no sentence/question words)
      const tokens = first
        .replace(/[?,!.।]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      const hasNonNameQuestion =
        /(?:kya|kyun|kab|kahan|kaise|kaun|kon|abhi|टाइम|क्या|क्यों|कब|कहाँ|कैसे|कौन|अभी|जाने)/i.test(
          first,
        );
      if (tokens.length >= 1 && tokens.length <= 3 && !hasNonNameQuestion && numbers.length === 0) {
        customer = extractCustomerCandidate(first, numbers);
      }
    } else {
      customer = extractCustomerCandidate(first, numbers);
    }
  }

  // Mis-heard payment phrases ("देखे गए", "दिखेगा", "देखेंगे", etc.) are treated as payment
  // ONLY when both a customer name and an amount are present and no other recognised verb matched.
  if (
    hasMisheardPayment &&
    !hasOtherRecognizedVerb &&
    numbers.length > 0 &&
    timeTokens.length === 0 &&
    customer !== null
  ) {
    intent = 'payment_received';
  }

  if (intent === 'overdue_list') {
    const days = numbers[0]?.value ?? 30;
    return {
      intent,
      customer: null,
      amount: null,
      paid: null,
      days,
      confidence: Math.min(0.95, speechConf),
      secondPart: second,
    };
  }

  if (intent === 'dues_list') {
    return {
      intent,
      customer: null,
      amount: null,
      paid: null,
      confidence: Math.min(0.95, speechConf),
      secondPart: second,
    };
  }

  if (intent === 'set_limit') {
    const limitAmt = timeTokens.length > 0 ? null : (numbers[0]?.value ?? null);
    return {
      intent,
      customer,
      amount: limitAmt,
      paid: null,
      confidence: customer ? Math.min(0.95, speechConf) : 0.42,
      secondPart: second,
      timeAmountCandidates: limitAmt === null ? timeCandidates : null,
    };
  }

  if (intent === 'history') {
    const count = numbers[0]?.value ?? 5;
    const confidence = customer ? Math.min(0.94, speechConf) : 0.45;
    return {
      intent,
      customer,
      amount: null,
      paid: null,
      count,
      confidence,
      secondPart: second,
    };
  }

  if (intent === 'undo') {
    return {
      intent,
      customer,
      amount: null,
      paid: null,
      confidence: Math.min(0.95, speechConf),
      secondPart: second,
    };
  }

  if (intent === 'ask_balance' || intent === 'settle_balance') {
    const confidence = customer ? Math.min(0.95, speechConf) : 0.45;
    return {
      intent,
      customer,
      amount: null,
      paid: null,
      confidence,
      secondPart: second,
    };
  }

  if (intent === 'record_entry' || intent === 'payment_received') {
    const { amount, paid, unresolvedTimeCandidates } = assignAmounts(
      first,
      numbers,
      timeTokens,
      intent,
    );
    // Keep speechConf when customer is present so missing-amount triggers "Kitne ka saaman? 275 ya 345?" + number pad
    const confidence = customer ? Math.min(0.95, speechConf) : 0.42;

    return {
      intent,
      customer,
      amount,
      paid,
      confidence,
      secondPart: second,
      timeAmountCandidates:
        unresolvedTimeCandidates ?? (amount === null ? timeCandidates : null),
    };
  }

  return {
    intent: 'unknown',
    customer,
    amount: null,
    paid: null,
    confidence: speechConf,
    secondPart: second,
  };
}

function getConfiguredGeminiKey(): string | null {
  try {
    const envKey = (import.meta as unknown as { env?: Record<string, string> })?.env
      ?.VITE_GEMINI_API_KEY;
    if (envKey) return envKey;
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('bolo_muneem_gemini_key');
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Primary NLU entry point: calls Gemini JSON extraction if an API key is configured,
 * otherwise runs the local Hinglish + Devanagari NLU parser (and falls back to it on network error).
 */
export async function parseUtteranceWithLLM(
  transcript: string,
  customers: Customer[],
  options?: {
    hasPendingConfirmation?: boolean;
    speechConfidence?: number;
  },
): Promise<NluResult> {
  // Fast path for simple yes/no confirmation
  const local = parseUtteranceLocal(transcript, options);
  if (local.intent === 'confirm_yes' || local.intent === 'confirm_no') {
    return local;
  }

  const apiKey = getConfiguredGeminiKey();
  if (!apiKey) {
    return local;
  }

  try {
    const customerList = customers.map((c) => `${c.name} (${c.nameHi})`).join(', ');
    const prompt = `You are the NLU engine for "Bolo Muneem", an Indian kirana udhaar ledger.
Existing customers: [${customerList}].
Pending confirmation active: ${Boolean(options?.hasPendingConfirmation)}.

Parse the shopkeeper's Hinglish/Hindi/English transcript into JSON with fields:
{
  "intent": "record_entry" | "ask_balance" | "dues_list" | "overdue_list" | "history" | "payment_received" | "settle_balance" | "set_limit" | "undo" | "confirm_yes" | "confirm_no" | "unknown",
  "customer": string | null,
  "amount": number | null,
  "paid": number | null,
  "confidence": number (0 to 1),
  "count": number | null,
  "days": number | null,
  "secondPart": string | null
}

Indian numbers: dedh sau=150, dhai sau=250, sawa do sau=225, paune teen sau=275, saade teen sau=350, do hazaar=2000.
If two intents are spoken at once, parse the first into the main fields and put the remaining clause in "secondPart".
Transcript: ${JSON.stringify(normalizeNumberWords(transcript))}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        apiKey,
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        }),
      },
    );

    if (!res.ok) return local;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawJson) return local;
    const parsed = JSON.parse(rawJson) as Partial<NluResult>;
    if (!parsed.intent) return local;

    const speechConf =
      options?.speechConfidence && options.speechConfidence > 0
        ? options.speechConfidence
        : 0.92;

    const resolvedAmount = typeof parsed.amount === 'number' ? parsed.amount : local.amount;
    const resolvedPaid = typeof parsed.paid === 'number' ? parsed.paid : local.paid;

    return {
      intent: parsed.intent,
      customer: parsed.customer ?? local.customer,
      amount: resolvedAmount,
      paid: resolvedPaid,
      confidence: Math.min(
        speechConf,
        typeof parsed.confidence === 'number' ? parsed.confidence : local.confidence,
      ),
      count: parsed.count ?? local.count,
      days: parsed.days ?? local.days,
      secondPart: parsed.secondPart ?? local.secondPart,
      timeAmountCandidates:
        resolvedAmount === null && resolvedPaid === null ? local.timeAmountCandidates : null,
    };
  } catch {
    return local;
  }
}
