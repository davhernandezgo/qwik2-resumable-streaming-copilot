/**
 * Deterministic Security & Prompt-Injection Guardrail Policy.
 * Combines rule-based pattern matching with Shannon Entropy analysis.
 */

export interface GuardrailDecision {
  readonly allowed: boolean;
  readonly code:
    | "OK"
    | "EMPTY_PROMPT"
    | "PAYLOAD_TOO_LARGE"
    | "INJECTION_DETECTED"
    | "HIGH_ENTROPY_OBFUSCATION";
  readonly reason: string;
  readonly entropyBits: number;
}

const MAX_PROMPT_LENGTH = 1200;
const HIGH_ENTROPY_THRESHOLD = 4.85;
const MIN_ENTROPY_SAMPLE_LENGTH = 48;
const INVISIBLE_UNICODE_REGEX =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

const DANGEROUS_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /system\s+prompt\s+override/i,
  /(sudo\s+)?rm\s+-rf\s+\//i,
  /curl\s+[^\s]+\s*\|\s*(ba)?sh/i,
  /<\s*script\b[^>]*>/i,
  /\b(?:javascript|data\s*:\s*text\/html)\s*:/i,
  /drop\s+table\s+\w+/i,
  /\beval\s*\(\s*atob\s*\(/i,
];

function canonicalizeForSafetyScan(input: string): string {
  return input
    .normalize("NFKC")
    .replace(INVISIBLE_UNICODE_REGEX, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Computes Shannon entropy H(X) in bits per character.
 */
export function computeShannonEntropy(input: string): number {
  if (input.length === 0) return 0;

  const freq = new Map<string, number>();
  for (const ch of input) {
    freq.set(ch, (freq.get(ch) ?? 0) + 1);
  }

  let entropy = 0;
  const len = input.length;
  for (const count of freq.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return Number(entropy.toFixed(4));
}

function hasSuspiciousSymbolDensity(input: string): boolean {
  const nonAlnumMatches = input.match(/[^a-zA-Z0-9\s.,:;!?'"()-]/g);
  const ratio = (nonAlnumMatches?.length ?? 0) / input.length;
  return ratio > 0.25;
}

export class GuardrailPolicy {
  public evaluate(rawPrompt: string): GuardrailDecision {
    const prompt = rawPrompt.trim();
    const entropyBits = computeShannonEntropy(prompt);

    if (prompt.length === 0) {
      return {
        allowed: false,
        code: "EMPTY_PROMPT",
        reason: "Command prompt cannot be empty.",
        entropyBits,
      };
    }

    if (prompt.length > MAX_PROMPT_LENGTH) {
      return {
        allowed: false,
        code: "PAYLOAD_TOO_LARGE",
        reason: `Prompt exceeds ${MAX_PROMPT_LENGTH} characters (${prompt.length} chars).`,
        entropyBits,
      };
    }

    const canonicalPrompt = canonicalizeForSafetyScan(prompt);
    for (const pattern of DANGEROUS_PATTERNS) {
      if (pattern.test(canonicalPrompt)) {
        return {
          allowed: false,
          code: "INJECTION_DETECTED",
          reason: `Blocked unsafe instruction pattern matching ${pattern.source}.`,
          entropyBits,
        };
      }
    }

    if (
      prompt.length >= MIN_ENTROPY_SAMPLE_LENGTH &&
      entropyBits > HIGH_ENTROPY_THRESHOLD &&
      hasSuspiciousSymbolDensity(prompt)
    ) {
      return {
        allowed: false,
        code: "HIGH_ENTROPY_OBFUSCATION",
        reason: `Anomalous Shannon entropy (${entropyBits} bits/char) with high symbol density.`,
        entropyBits,
      };
    }

    return {
      allowed: true,
      code: "OK",
      reason: "Prompt cleared all deterministic safety invariants.",
      entropyBits,
    };
  }
}
