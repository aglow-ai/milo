const zhSegmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
const CJK_CHAR_RE = /[\u3400-\u4dbf\u4e00-\u9fff]/;
const CJK_RUN_RE = /[\u3400-\u4dbf\u4e00-\u9fff]+/g;

/**
 * Produces space-separated tokens optimized for SQLite FTS5 unicode61:
 * - Segments Chinese phrases with Intl.Segmenter
 * - Adds 2-character bigrams for CJK sequences so partial names/terms match reliably
 * - Keeps lowercase Latin words & numbers
 */
export function tokenizeForFts(text: string): string {
  if (!text) return '';
  const tokens = new Set<string>();

  for (const seg of zhSegmenter.segment(text)) {
    const word = seg.segment.trim().toLowerCase();
    if (!word) continue;
    if (seg.isWordLike) {
      tokens.add(word);
    }
  }

  // Add CJK bigrams & individual chars for 2-char phrases to maximize recall
  const cjkRuns = text.match(CJK_RUN_RE);
  if (cjkRuns) {
    for (const run of cjkRuns) {
      if (run.length === 1) {
        tokens.add(run);
      } else {
        for (let i = 0; i < run.length - 1; i++) {
          tokens.add(run.slice(i, i + 2));
        }
      }
    }
  }

  // Filter out pure punctuation / whitespace
  const cleaned: string[] = [];
  for (const t of tokens) {
    if (CJK_CHAR_RE.test(t) || /[a-z0-9]/.test(t)) {
      cleaned.push(t);
    }
  }
  return cleaned.join(' ');
}

/**
 * Builds a safe SQLite FTS5 MATCH query from arbitrary user text.
 * Never throws syntax errors on quotes, hyphens, colons, or boolean keywords.
 */
export function buildFtsMatchQuery(rawQuery: string, operator: 'OR' | 'AND' = 'OR'): string {
  const tokenized = tokenizeForFts(rawQuery);
  if (!tokenized) return '';

  const terms = tokenized
    .split(/\s+/)
    .map((t) => t.replace(/"/g, '').trim())
    .filter((t) => t.length > 0 && !['and', 'or', 'not', 'near'].includes(t.toLowerCase()))
    .slice(0, 24);

  if (terms.length === 0) return '';
  return terms.map((t) => `"${t}"`).join(` ${operator} `);
}
