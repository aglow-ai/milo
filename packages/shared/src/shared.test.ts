import { describe, expect, it } from 'vitest';
import {
  buildDateAnchorBlock,
  estimateTokens,
  parseIsoToMs,
  truncateToTokenBudget,
  validateItemProps,
} from './index.js';

describe('@milo/shared', () => {
  it('validates builtin item props strictly', () => {
    expect(validateItemProps('event', { location: '会议室 A', all_day: false })).toEqual({
      location: '会议室 A',
      all_day: false,
    });
    expect(() => validateItemProps('event', { unknownField: 123 })).toThrow();
    expect(validateItemProps('custom_habit', { streak: 5 })).toEqual({ streak: 5 });
  });

  it('estimates mixed CJK and Latin tokens and truncates cleanly', () => {
    const text = '你好世界 Hello World '.repeat(100);
    const tokens = estimateTokens(text);
    expect(tokens).toBeGreaterThan(200);
    const res = truncateToTokenBudget(text, 80);
    expect(res.truncated).toBe(true);
    expect(estimateTokens(res.text)).toBeLessThanOrEqual(82);
  });

  it('parses ISO and naive local datetime strings reliably', () => {
    const ms = parseIsoToMs('2026-12-17T15:00:00', 'Asia/Shanghai');
    expect(ms).toBe(Date.parse('2026-12-17T15:00:00+08:00'));

    const anchor = buildDateAnchorBlock(Date.parse('2026-12-16T19:00:00+08:00'), 'Asia/Shanghai');
    expect(anchor).toContain('2026-12-16');
    expect(anchor).toContain('今天');
    expect(anchor).toContain('2026-12-17');
    expect(anchor).toContain('明天');
  });
});
