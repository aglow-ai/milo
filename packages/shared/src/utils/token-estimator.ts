/**
 * Fast, dependency-free local token estimator tailored for mixed CJK + Latin text.
 * Uses conservative upper-bound weighting so context budgets remain safe across providers.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjkCount = 0;
  let otherCount = 0;

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // CJK Unified Ideographs, Hiragana, Katakana, Hangul, CJK punctuation
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount++;
    } else {
      otherCount++;
    }
  }

  // CJK averages ~0.65-0.85 tokens/char across GPT/Claude/Gemini; Latin averages ~0.28 tokens/char
  return Math.ceil(cjkCount * 0.8 + otherCount * 0.28);
}

export function truncateToTokenBudget(
  text: string,
  maxTokens: number,
  suffix = '\n...(已截断，请缩小范围或分页查询)',
): { text: string; truncated: boolean } {
  if (estimateTokens(text) <= maxTokens) {
    return { text, truncated: false };
  }
  const suffixTokens = estimateTokens(suffix);
  const target = Math.max(32, maxTokens - suffixTokens);

  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (estimateTokens(text.slice(0, mid)) <= target) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return { text: text.slice(0, low) + suffix, truncated: true };
}
