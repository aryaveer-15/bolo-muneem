import type { NluResult } from '../types';

export function normalizeVoiceAlternatives(
  alternatives: string[],
  fallbackTranscript: string,
): string[] {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of alternatives) {
    const trimmed = raw.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      clean.push(trimmed);
    }
  }
  const fb = fallbackTranscript.trim();
  if (fb && !seen.has(fb)) {
    clean.unshift(fb);
  }
  return clean;
}

export function isParsedAlternativeUnderstood(nlu: NluResult): boolean {
  return nlu.intent !== 'unknown' && nlu.confidence >= 0.6;
}

export async function resolveBestVoiceAlternative(
  alternatives: string[],
  fallbackTranscript: string,
  parseFn: (transcript: string) => Promise<NluResult>,
): Promise<{ transcript: string; nlu: NluResult } | null> {
  const candidates = normalizeVoiceAlternatives(alternatives, fallbackTranscript);
  if (candidates.length === 0) return null;

  let firstParsed: { transcript: string; nlu: NluResult } | null = null;
  for (const candidate of candidates) {
    const nlu = await parseFn(candidate);
    if (!firstParsed) {
      firstParsed = { transcript: candidate, nlu };
    }
    if (isParsedAlternativeUnderstood(nlu)) {
      return { transcript: candidate, nlu };
    }
  }

  return firstParsed;
}
