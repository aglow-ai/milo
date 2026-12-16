import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { DEFAULT_APP_SETTINGS } from '@milo/shared';
import {
  type LLMProvider,
  ModelRouter,
  generateStructured,
  mapMessagesForAnthropic,
  normalizeLLMError,
} from './index.js';

describe('@milo/llm', () => {
  it('normalizes provider errors uniformly across OpenAI / Gemini / Claude', () => {
    expect(
      normalizeLLMError('openai', { status: 400, message: 'This model maximum context length is 8192' }).code,
    ).toBe('context_length_exceeded');
    expect(
      normalizeLLMError('anthropic', { status: 400, message: 'prompt is too long: 210000 tokens' }).code,
    ).toBe('context_length_exceeded');
    expect(
      normalizeLLMError('gemini', { status: 429, message: 'Resource has been exhausted (quota)' }).code,
    ).toBe('rate_limited');
    expect(normalizeLLMError('anthropic', { status: 401, message: 'invalid api key' }).code).toBe(
      'auth_failed',
    );
  });

  it('merges consecutive user/tool blocks cleanly for Anthropic strict alternating roles', () => {
    const mapped = mapMessagesForAnthropic([
      { role: 'user', content: '查日程' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 't1', name: 'query_items', arguments: '{}' }],
      },
      { role: 'tool', toolCallId: 't1', content: '{"items":[]}' },
      { role: 'user', content: '补充一点' },
    ]);
    expect(mapped).toHaveLength(3);
    expect(mapped[0].role).toBe('user');
    expect(mapped[1].role).toBe('assistant');
    expect(mapped[2].role).toBe('user');
    expect(Array.isArray(mapped[2].content) && mapped[2].content.length).toBe(2);
  });

  it('retries structured JSON generation once and parses fenced JSON', async () => {
    let calls = 0;
    const fakeProvider: LLMProvider = {
      type: 'openai',
      id: 'fake',
      async *chatStream() {
        yield { type: 'done' };
      },
      async chatComplete() {
        calls++;
        if (calls === 1) {
          return { text: 'invalid json', toolCalls: [] };
        }
        return { text: '```json\n{"ok": true, "items": ["a"]}\n```', toolCalls: [] };
      },
      async testConnection() {
        return { ok: true, latencyMs: 1 };
      },
    };

    const result = await generateStructured(
      fakeProvider,
      { model: 'test', messages: [{ role: 'user', content: 'test' }] },
      z.object({ ok: z.boolean(), items: z.array(z.string()) }),
    );
    expect(calls).toBe(2);
    expect(result).toEqual({ ok: true, items: ['a'] });
  });

  it('routes cross-provider primary (Anthropic) and lite (Gemini) slots seamlessly', () => {
    const settings = {
      ...DEFAULT_APP_SETTINGS,
      providers: [
        {
          id: 'claude',
          name: 'Claude',
          type: 'anthropic' as const,
          apiKey: 'sk-ant-test',
          defaultModel: 'claude-sonnet-4-20250514',
          enabled: true,
        },
        {
          id: 'gemini',
          name: 'Gemini',
          type: 'gemini' as const,
          apiKey: 'AIza-test',
          defaultModel: 'gemini-2.5-flash',
          enabled: true,
        },
      ],
      primarySlot: { providerId: 'claude', model: 'claude-sonnet-4-20250514' },
      liteSlot: { providerId: 'gemini', model: 'gemini-2.5-flash' },
    };

    const router = new ModelRouter(() => settings);
    expect(router.getPrimary().provider.type).toBe('anthropic');
    expect(router.getLite().provider.type).toBe('gemini');
  });
});
