import { Customer } from '../types';

const DEVANAGARI_CONSONANTS: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'ng',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'ny',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  क़: 'q',
  ख़: 'kh',
  ग़: 'gh',
  ज़: 'z',
  ड़: 'r',
  ढ़: 'rh',
  फ़: 'f',
};

const DEVANAGARI_VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
};

const DEVANAGARI_MATRAS: Record<string, string> = {
  'ा': 'a',
  'ि': 'i',
  'ी': 'i',
  'ु': 'u',
  'ू': 'u',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ं': 'n',
  'ँ': 'n',
  'ः': 'h',
  '्': '', // virama
};

/**
 * Lightweight Devanagari -> Roman transliteration for Hindi customer names & words.
 */
export function devanagariToRoman(input: string): string {
  let out = '';
  const chars = Array.from(input);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];

    // Handle nukta combinations like ज़, फ़
    const combo = next === '़' ? ch + next : null;
    if (combo && combo in DEVANAGARI_CONSONANTS) {
      i++;
      const after = chars[i + 1];
      out += DEVANAGARI_CONSONANTS[combo];
      if (after && after in DEVANAGARI_MATRAS) {
        out += DEVANAGARI_MATRAS[after];
        i++;
      } else if (after && after !== ' ' && after !== '्') {
        out += 'a';
      }
      continue;
    }

    if (ch in DEVANAGARI_CONSONANTS) {
      out += DEVANAGARI_CONSONANTS[ch];
      if (next && next in DEVANAGARI_MATRAS) {
        out += DEVANAGARI_MATRAS[next];
        i++;
      } else if (
        next &&
        next !== ' ' &&
        !(next in DEVANAGARI_VOWELS) &&
        !/[.,!?]/.test(next)
      ) {
        out += 'a';
      }
    } else if (ch in DEVANAGARI_VOWELS) {
      out += DEVANAGARI_VOWELS[ch];
    } else if (ch in DEVANAGARI_MATRAS) {
      out += DEVANAGARI_MATRAS[ch];
    } else {
      out += ch;
    }
  }
  return out;
}

const HONORIFICS = new Set(['ji', 'jee', 'bhai', 'bhaiya', 'sahab', 'saab', 'babu', 'uncle', 'aunty']);

export function normalizeNameCore(name: string): string {
  const roman = /[\u0900-\u097F]/.test(name) ? devanagariToRoman(name) : name;
  const cleaned = roman
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !HONORIFICS.has(w))
    .join(' ')
    .trim();
  return cleaned;
}

function phoneticNormalize(core: string): string {
  return core
    .replace(/w/g, 'v')
    .replace(/sh/g, 's')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/ey$/g, 'e')
    .replace(/ay$/g, 'e')
    .replace(/ph/g, 'f')
    .replace(/(.)\1+/g, '$1');
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
    }
  }
  return dp[m][n];
}

export function nameSimilarity(query: string, candidate: string): number {
  const qCore = normalizeNameCore(query);
  const cCore = normalizeNameCore(candidate);
  if (!qCore || !cCore) return 0;
  if (qCore === cCore) return 1.0;

  const qPhon = phoneticNormalize(qCore);
  const cPhon = phoneticNormalize(cCore);
  if (qPhon === cPhon) return 0.95;

  const maxLen = Math.max(qPhon.length, cPhon.length);
  if (maxLen === 0) return 0;
  const dist = levenshtein(qPhon, cPhon);
  const rawDist = levenshtein(qCore, cCore);
  const simPhon = 1 - dist / maxLen;
  const simRaw = 1 - rawDist / Math.max(qCore.length, cCore.length);

  // Also check substring / prefix match (e.g. "Sharma" vs "Sharma Kirana")
  let tokenBonus = 0;
  const qTokens = qPhon.split(' ');
  const cTokens = cPhon.split(' ');
  if (qTokens.some((qt) => cTokens.includes(qt))) {
    tokenBonus = 0.15;
  }

  return Math.min(1, Math.max(simPhon, simRaw) + tokenBonus);
}

export type FuzzyCustomerMatch =
  | { status: 'exact'; customer: Customer; score: number }
  | { status: 'ambiguous'; candidates: [Customer, Customer]; scores: [number, number] }
  | { status: 'none'; proposedName: string; proposedNameHi: string };

export function formatCustomerDisplayName(rawName: string): { name: string; nameHi: string } {
  const hasDevanagari = /[\u0900-\u097F]/.test(rawName);
  const romanBase = (hasDevanagari ? devanagariToRoman(rawName) : rawName)
    .trim()
    .replace(/\s+/g, ' ');
  const titled = romanBase
    .split(' ')
    .filter(Boolean)
    .map((w) => (w.toLowerCase() === 'ji' ? 'ji' : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');
  const name = titled || 'Naya Grahak';
  const nameHi = hasDevanagari ? rawName.trim() : name;
  return { name, nameHi };
}

export function matchCustomer(query: string, customers: Customer[]): FuzzyCustomerMatch {
  const scored = customers
    .map((customer) => ({
      customer,
      score: Math.max(
        nameSimilarity(query, customer.name),
        nameSimilarity(query, customer.nameHi),
      ),
    }))
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    const formatted = formatCustomerDisplayName(query);
    return { status: 'none', proposedName: formatted.name, proposedNameHi: formatted.nameHi };
  }

  const top = scored[0];
  const second = scored[1];

  // Clear single match above 0.8 (unless second is practically tied above 0.78 too)
  if (top.score >= 0.8) {
    if (second && second.score >= 0.78 && top.score - second.score <= 0.05) {
      return {
        status: 'ambiguous',
        candidates: [top.customer, second.customer],
        scores: [top.score, second.score],
      };
    }
    return { status: 'exact', customer: top.customer, score: top.score };
  }

  // Two close matches only when both genuinely resemble existing customers (not e.g. "Mama ji" at 0.60)
  if (top.score >= 0.72 && second && second.score >= 0.7 && top.score - second.score <= 0.1) {
    return {
      status: 'ambiguous',
      candidates: [top.customer, second.customer],
      scores: [top.score, second.score],
    };
  }

  // Decent single match (>= 0.72) when no close runner-up exists
  if (top.score >= 0.72 && (!second || top.score - second.score > 0.12)) {
    return { status: 'exact', customer: top.customer, score: top.score };
  }

  const formatted = formatCustomerDisplayName(query);
  return { status: 'none', proposedName: formatted.name, proposedNameHi: formatted.nameHi };
}
