export interface ExtractedNumber {
  value: number;
  raw: string;
  start: number;
  end: number;
}

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

export function normalizeDevanagariDigits(input: string): string {
  return input.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] ?? d);
}

const PHRASE_NORMALIZATION_MAP: Record<string, string> = {
  // paune variants
  paune: 'paune',
  pone: 'paune',
  paun: 'paune',
  पौने: 'paune',
  पोने: 'paune',
  पुने: 'paune',
  पौना: 'paune',
  // sawa variants
  sawa: 'sawa',
  sava: 'sawa',
  shava: 'sawa',
  सवा: 'sawa',
  सावा: 'sawa',
  सवां: 'sawa',
  सवाँ: 'sawa',
  शव: 'sawa',
  // dedh variants
  dedh: 'dedh',
  डेढ़: 'dedh',
  डेढ: 'dedh',
  देढ़: 'dedh',
  // dhai variants
  dhai: 'dhai',
  adhaai: 'dhai',
  ढाई: 'dhai',
  ढ़ाई: 'dhai',
  अढ़ाई: 'dhai',
  // saade variants
  saade: 'saade',
  sadhe: 'saade',
  saadhe: 'saade',
  साढ़े: 'saade',
  साढे: 'saade',
  साड़े: 'saade',
  साडे: 'saade',
  सादे: 'saade',
};

/**
 * Normalizes Devanagari digits and Indian fractional number words
 * (paune/pone/पौने/पोने, sawa/सवा, dedh/डेढ़, dhai/ढाई, saade/साढ़े) before parsing.
 */
export function normalizeNumberWords(input: string): string {
  const digitsNormalized = normalizeDevanagariDigits(input);
  return digitsNormalized.replace(/[\p{L}\p{M}]+/gu, (word) => {
    const lower = word.toLowerCase();
    return PHRASE_NORMALIZATION_MAP[lower] ?? word;
  });
}

const TIME_COLON_PATTERN = /^\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:am|pm))?$/i;
const TIME_DOT_PATTERN = /^(\d{1,2})\.(\d{2})$/;
const DATE_PATTERN = /^\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?$/;

export function isTimeOrDateToken(raw: string): boolean {
  const trimmed = raw.trim();
  if (TIME_COLON_PATTERN.test(trimmed) || DATE_PATTERN.test(trimmed)) {
    return true;
  }
  const dotMatch = trimmed.match(TIME_DOT_PATTERN);
  if (dotMatch) {
    const h = parseInt(dotMatch[1], 10);
    const mm = parseInt(dotMatch[2], 10);
    return h <= 23 && mm < 60;
  }
  return false;
}

/**
 * For a time-like token h:mm (or h.mm / h-mm), returns candidate rupee amounts
 * sorted ascending and never returns the literal reading h*100+mm:
 * - h:45 -> [h*100-25, h*100+75] (e.g. 4:45 -> [375, 475], 3:45 -> [275, 375], 12:45 -> [1175, 1275])
 * - h:15 -> [h*100+25] (e.g. 4:15 -> [425])
 * - h:30 -> [h*100+50] (e.g. 2:30 -> [250], 1:30 -> [150])
 * - h:00 -> [h*100]
 */
export function extractTimeAmountCandidates(text: string): number[] | null {
  const normalized = normalizeDevanagariDigits(text);
  const m = normalized.match(/\b(\d{1,2})[:.-](\d{2})\b/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);

  const candidates: number[] = [];
  if (mm === 45) {
    const low = h * 100 - 25;
    const high = h * 100 + 75;
    if (low > 0) candidates.push(low);
    if (high > 0) candidates.push(high);
  } else if (mm === 15) {
    const val = h * 100 + 25;
    if (val > 0) candidates.push(val);
  } else if (mm === 30) {
    const val = h * 100 + 50;
    if (val > 0) candidates.push(val);
  } else if (mm === 0) {
    const val = h * 100;
    if (val > 0) candidates.push(val);
  }

  return Array.from(new Set(candidates)).sort((a, b) => a - b);
}

export interface TimeOrDateToken {
  raw: string;
  start: number;
  end: number;
  candidates: number[] | null;
}

export function extractTimeOrDateTokens(text: string): TimeOrDateToken[] {
  return tokenize(text)
    .filter((t) => t.isTimeOrDate)
    .map((t) => ({
      raw: t.raw,
      start: t.start,
      end: t.end,
      candidates: extractTimeAmountCandidates(t.raw),
    }));
}

const HINDI_UNITS_ROMAN: Record<string, number> = {
  ek: 1,
  do: 2,
  teen: 3,
  tin: 3,
  char: 4,
  chaar: 4,
  paanch: 5,
  panch: 5,
  chhah: 6,
  chhe: 6,
  che: 6,
  saat: 7,
  sat: 7,
  aath: 8,
  ath: 8,
  nau: 9,
  no: 9,
  das: 10,
  gyarah: 11,
  barah: 12,
  terah: 13,
  chaudah: 14,
  pandrah: 15,
  solah: 16,
  satrah: 17,
  atharah: 18,
  unnees: 19,
  bees: 20,
  bis: 20,
  ikkees: 21,
  baais: 22,
  teis: 23,
  chaubees: 24,
  pachchees: 25,
  pachis: 25,
  chhabbees: 26,
  sattais: 27,
  atthais: 28,
  untees: 29,
  tees: 30,
  tis: 30,
  paintees: 35,
  chalees: 40,
  chalis: 40,
  pachaas: 50,
  pachas: 50,
  saath: 60,
  sath: 60,
  sattar: 70,
  pachattar: 75,
  assi: 80,
  nabbe: 90,
};

const HINDI_UNITS_DEVANAGARI: Record<string, number> = {
  एक: 1,
  दो: 2,
  तीन: 3,
  चार: 4,
  पांच: 5,
  पाँच: 5,
  छह: 6,
  छे: 6,
  सात: 7,
  आठ: 8,
  नौ: 9,
  दस: 10,
  ग्यारह: 11,
  बारह: 12,
  तेरह: 13,
  चौदह: 14,
  पंद्रह: 15,
  पन्द्रह: 15,
  सोलह: 16,
  सत्रह: 17,
  अठारह: 18,
  उन्नीस: 19,
  बीस: 20,
  पच्चीस: 25,
  तीस: 30,
  पैंतीस: 35,
  चालीस: 40,
  पैंतालीस: 45,
  पचास: 50,
  पचपन: 55,
  साठ: 60,
  सत्तर: 70,
  पचहत्तर: 75,
  अस्सी: 80,
  नब्बे: 90,
};

const ENGLISH_UNITS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const MULTIPLIER_TOKENS: Record<string, number> = {
  sau: 100,
  so: 100,
  सौ: 100,
  hundred: 100,
  hazaar: 1000,
  hazar: 1000,
  हजार: 1000,
  हज़ार: 1000,
  thousand: 1000,
  lakh: 100000,
  लाख: 100000,
};

const FRACTION_MODIFIERS: Record<string, { kind: 'dedh' | 'dhai' | 'sawa' | 'saade' | 'paune' }> = {
  dedh: { kind: 'dedh' },
  dhai: { kind: 'dhai' },
  sawa: { kind: 'sawa' },
  saade: { kind: 'saade' },
  paune: { kind: 'paune' },
};

function getUnitValue(token: string): number | null {
  if (/^\d+(?:\.\d+)?$/.test(token)) {
    return parseFloat(token);
  }
  if (token in HINDI_UNITS_ROMAN) return HINDI_UNITS_ROMAN[token];
  if (token in HINDI_UNITS_DEVANAGARI) return HINDI_UNITS_DEVANAGARI[token];
  if (token in ENGLISH_UNITS) return ENGLISH_UNITS[token];
  return null;
}

interface Token {
  raw: string;
  norm: string;
  start: number;
  end: number;
  isTimeOrDate: boolean;
}

function tokenize(text: string): Token[] {
  const normalizedDigits = normalizeDevanagariDigits(text);
  const tokens: Token[] = [];
  // Match time/date patterns (3:45, 3.45, 3-45, 12/05/2026) intact first so they are NEVER split!
  const regex =
    /\b\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:am|pm))?\b|\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b|\b\d{1,2}\.\d{2}\b|\d[\d,]*(?:\.\d+)?|[\p{L}\p{M}]+/giu;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(normalizedDigits)) !== null) {
    const raw = match[0];
    const isTD = isTimeOrDateToken(raw);
    const lower = raw.replace(/,/g, '').toLowerCase();
    const norm = isTD ? lower : (PHRASE_NORMALIZATION_MAP[lower] ?? lower);
    tokens.push({
      raw,
      norm,
      start: match.index,
      end: match.index + raw.length,
      isTimeOrDate: isTD,
    });
  }
  return tokens;
}

/**
 * Extract all numeric amounts (digits, English words, Hindi/Devanagari words,
 * and normalized Indian fractional expressions like "dedh sau", "sawa do sau",
 * "paune teen sau", "saade teen sau", "dhai sau", "do hazaar").
 * Time-like ("3:45") and date-like ("12/05") tokens are never split into numbers.
 */
export function extractNumbers(text: string): ExtractedNumber[] {
  const tokens = tokenize(text);
  const results: ExtractedNumber[] = [];
  let i = 0;

  while (i < tokens.length) {
    const t = tokens[i];
    if (t.isTimeOrDate) {
      i += 1;
      continue;
    }

    const mod = FRACTION_MODIFIERS[t.norm];

    // Case 1: Fractional modifier ("dedh sau", "dhai sau", "sawa do sau", "paune teen sau", "saade teen sau")
    if (mod) {
      if (mod.kind === 'dedh' || mod.kind === 'dhai') {
        const base = mod.kind === 'dedh' ? 1.5 : 2.5;
        const next = tokens[i + 1];
        if (next && next.norm in MULTIPLIER_TOKENS) {
          const mult = MULTIPLIER_TOKENS[next.norm];
          results.push({
            value: base * mult,
            raw: text.slice(t.start, next.end),
            start: t.start,
            end: next.end,
          });
          i += 2;
          continue;
        }
        i += 1;
        continue;
      }

      const next = tokens[i + 1];
      const nextNext = tokens[i + 2];

      if (next && next.norm in MULTIPLIER_TOKENS) {
        const mult = MULTIPLIER_TOKENS[next.norm];
        const factor =
          mod.kind === 'sawa' ? 1.25 : mod.kind === 'saade' ? 1.5 : 0.75;
        results.push({
          value: factor * mult,
          raw: text.slice(t.start, next.end),
          start: t.start,
          end: next.end,
        });
        i += 2;
        continue;
      }

      if (next && !next.isTimeOrDate) {
        const unit = getUnitValue(next.norm);
        // Handle Chrome ASR writing "sawa 200" ("शव 200") for "sawa do sau" (225)
        if (unit !== null && /^\d+$/.test(next.norm) && unit >= 100) {
          if (unit < 1000 && unit % 100 === 0) {
            const baseUnit = unit / 100;
            const adjusted =
              mod.kind === 'sawa'
                ? baseUnit + 0.25
                : mod.kind === 'saade'
                  ? baseUnit + 0.5
                  : baseUnit - 0.25;
            results.push({
              value: adjusted * 100,
              raw: text.slice(t.start, next.end),
              start: t.start,
              end: next.end,
            });
            i += 2;
            continue;
          }
          if (unit >= 1000 && unit % 1000 === 0) {
            const baseUnit = unit / 1000;
            const adjusted =
              mod.kind === 'sawa'
                ? baseUnit + 0.25
                : mod.kind === 'saade'
                  ? baseUnit + 0.5
                  : baseUnit - 0.25;
            results.push({
              value: adjusted * 1000,
              raw: text.slice(t.start, next.end),
              start: t.start,
              end: next.end,
            });
            i += 2;
            continue;
          }
        }

        if (unit !== null && nextNext && nextNext.norm in MULTIPLIER_TOKENS) {
          const mult = MULTIPLIER_TOKENS[nextNext.norm];
          const adjusted =
            mod.kind === 'sawa'
              ? unit + 0.25
              : mod.kind === 'saade'
                ? unit + 0.5
                : unit - 0.25;
          results.push({
            value: adjusted * mult,
            raw: text.slice(t.start, nextNext.end),
            start: t.start,
            end: nextNext.end,
          });
          i += 3;
          continue;
        }
      }

      i += 1;
      continue;
    }

    // Case 2: Standalone multiplier like "sau" (100) or "hazaar" (1000)
    // Skip if immediately preceded by a time/date token (e.g. "3:45 sau" from ASR)
    if (
      t.norm in MULTIPLIER_TOKENS &&
      (i === 0 || (!tokens[i - 1].isTimeOrDate && getUnitValue(tokens[i - 1].norm) === null))
    ) {
      const mult = MULTIPLIER_TOKENS[t.norm];
      let total = mult;
      let end = t.end;
      let j = i + 1;
      if (j < tokens.length && !tokens[j].isTimeOrDate) {
        const u = getUnitValue(tokens[j].norm);
        if (u !== null && u < mult) {
          total += u;
          end = tokens[j].end;
          j += 1;
        }
      }
      results.push({
        value: total,
        raw: text.slice(t.start, end),
        start: t.start,
        end,
      });
      i = j;
      continue;
    }

    // Case 3: Unit or numeric literal possibly followed by multipliers
    const startUnit = getUnitValue(t.norm);
    if (startUnit !== null) {
      if (t.norm === 'do' || t.norm === 'दो') {
        const next = tokens[i + 1];
        const prev = tokens[i - 1];
        const nextIsMult = next && next.norm in MULTIPLIER_TOKENS;
        const nextIsMoney =
          next &&
          ['rupaye', 'rupee', 'rupees', 'rs', 'रुपये', 'रुपए', 'din', 'दिन'].includes(
            next.norm,
          );
        const prevIsAmtWord =
          prev && ['sau', 'hazaar', 'सौ', 'हजार', 'हज़ार'].includes(prev.norm);
        if (!nextIsMult && !nextIsMoney && !prevIsAmtWord) {
          i += 1;
          continue;
        }
      }

      let total = 0;
      let current = startUnit;
      let end = t.end;
      let j = i + 1;

      while (j < tokens.length && !tokens[j].isTimeOrDate) {
        const tk = tokens[j];
        if (tk.norm in MULTIPLIER_TOKENS) {
          const mult = MULTIPLIER_TOKENS[tk.norm];
          current = current * mult;
          total += current;
          current = 0;
          end = tk.end;
          j += 1;
          continue;
        }

        const nextU = getUnitValue(tk.norm);
        if (nextU !== null) {
          if (
            (tk.norm === 'do' || tk.norm === 'दो') &&
            !(tokens[j + 1] && tokens[j + 1].norm in MULTIPLIER_TOKENS)
          ) {
            break;
          }
          const isTensPlusUnit =
            current >= 20 && current % 10 === 0 && current < 100 && nextU > 0 && nextU < 10;
          const afterMultiplier = total > 0 && current === 0 && nextU < 1000;
          if (isTensPlusUnit || afterMultiplier) {
            current += nextU;
            end = tk.end;
            j += 1;
            continue;
          }
        }
        break;
      }

      results.push({
        value: total + current,
        raw: text.slice(t.start, end),
        start: t.start,
        end,
      });
      i = j;
      continue;
    }

    i += 1;
  }

  return results;
}
