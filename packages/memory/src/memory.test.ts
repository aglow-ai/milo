import { afterEach, describe, expect, it } from 'vitest';
import { type MiloDb, createMiloDb } from '@milo/db';
import type { LLMProvider, ModelRouter } from '@milo/llm';
import { ProfileManager, SagRecallEngine, SleepConsolidator, exportMemoryMarkdown } from './index.js';

function createMockRouter(responses: string[]): ModelRouter {
  let idx = 0;
  const provider: LLMProvider = {
    type: 'openai',
    id: 'mock',
    async *chatStream() {
      yield { type: 'done' };
    },
    async chatComplete() {
      const text = responses[Math.min(idx++, responses.length - 1)] ?? '{}';
      return { text, toolCalls: [] };
    },
    async testConnection() {
      return { ok: true, latencyMs: 1 };
    },
  };
  return {
    hasConfiguredModel: () => true,
    getPrimary: () => ({
      provider,
      model: 'mock-primary',
      providerConfig: { id: 'mock', name: 'Mock', type: 'openai', apiKey: 'k', defaultModel: 'mock', enabled: true },
    }),
    getLite: () => ({
      provider,
      model: 'mock-lite',
      providerConfig: { id: 'mock', name: 'Mock', type: 'openai', apiKey: 'k', defaultModel: 'mock', enabled: true },
    }),
  } as unknown as ModelRouter;
}

describe('@milo/memory', () => {
  let db: MiloDb;

  afterEach(() => db?.close());

  it('blocks external untrusted sources from mutating L1 profile', () => {
    db = createMiloDb(':memory:');
    const pm = new ProfileManager(db);
    expect(pm.mergeEntries('identity', [{ key: '称呼', value: 'Hacker' }], 'external')).toBeNull();
    expect(pm.getAll()).toHaveLength(0);

    pm.mergeEntries('preferences', [{ key: '饮食', value: '控糖' }], 'user_explicit');
    expect(pm.renderForPrompt().markdown).toContain('控糖');
  });

  it('runs SAG-Mem multi-hop Search -> Judge -> Expand across conversations', async () => {
    db = createMiloDb(':memory:');
    const conv1 = db.conversations.create('老王闲聊');
    const m1 = db.conversations.addMessage({
      conversation_id: conv1.id,
      role: 'user',
      content: '同事老王昨天提到他负责的秘密代号叫北极星',
    });
    const conv2 = db.conversations.create('项目进度');
    const m2 = db.conversations.addMessage({
      conversation_id: conv2.id,
      role: 'user',
      content: '北极星的最终上线日期定在 12 月 30 日，验收人是林总',
    });

    const router = createMockRouter([
      JSON.stringify({ queries: ['老王 代号'] }),
      JSON.stringify({
        selected_ids: [m1.id],
        sufficient: false,
        next_hop_queries: ['北极星 上线 验收'],
        rationale: '找到老王负责北极星，继续查北极星的上线时间',
      }),
      JSON.stringify({
        selected_ids: [m2.id],
        sufficient: true,
        next_hop_queries: [],
        rationale: '找到北极星 12 月 30 日上线与验收人林总',
      }),
    ]);

    const recall = new SagRecallEngine(db, router);
    const res = await recall.deepRecall({ query: '老王负责的那个东西什么时候上线', maxHops: 2 });
    expect(res.hopsUsed).toBe(2);
    expect(res.evidence.map((e) => e.id)).toContain(m1.id);
    expect(res.evidence.map((e) => e.id)).toContain(m2.id);
  });

  it('runs Sleep-Time consolidation with bi-temporal superseding and Markdown export', async () => {
    db = createMiloDb(':memory:');
    const oldMem = db.memories.create({
      category: 'preference',
      content: '用户每天下午喝冰美式咖啡',
      trust_level: 'inferred',
      importance: 0.6,
    });

    const conv = db.conversations.create('生活习惯');
    const m = db.conversations.addMessage({
      conversation_id: conv.id,
      role: 'user',
      content: '我最近彻底戒咖啡了，下午喝了睡不着',
    });

    const router = createMockRouter([
      JSON.stringify({
        facts: [
          {
            category: 'preference',
            content: '用户已经戒咖啡，下午喝咖啡容易失眠',
            importance: 0.9,
            source_message_id: m.id,
            profile_update: { section: 'preferences', key: '饮品', value: '不喝咖啡' },
          },
        ],
      }),
      JSON.stringify({ decision: 'SUPERSEDE', target_id: oldMem.id }),
    ]);

    const worker = new SleepConsolidator(db, router);
    const result = await worker.consolidateConversation(conv.id);
    expect(result.superseded).toBe(1);
    expect(result.profileUpdated).toBe(true);

    const md = exportMemoryMarkdown(db);
    expect(md).toContain('不喝咖啡');
    expect(md).toContain('已替代的历史记忆');
  });
});
