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

  it('uses scene keywords, deduplicates profile/memory overlap, and builds compact Topic Map', () => {
    db = createMiloDb(':memory:');
    const pm = new ProfileManager(db);
    pm.mergeEntries('identity', [{ key: '居住地', value: '用户居住在上海。' }], 'user_explicit');

    db.memories.create({
      category: 'fact',
      content: '用户居住在上海。',
      keywords: ['城市', '周边', '出行', '上海'],
      ttl_kind: 'permanent',
      trust_level: 'user_explicit',
      importance: 0.95,
    });
    db.memories.create({
      category: 'preference',
      content: '带父母出游时尽量避免泡温泉，偏好轻松休闲节奏',
      keywords: ['父母', '老人', '旅游', '度假', '行程', '温泉'],
      ttl_kind: 'permanent',
      trust_level: 'inferred',
      importance: 0.85,
    });

    const recall = new SagRecallEngine(db, { hasConfiguredModel: () => false } as unknown as ModelRouter);

    // Follow-up query with zero literal overlap to "上海" still recalls both via multi-turn context + keywords!
    const hits = recall.contextualRecall({
      latestUserText: '多玩一两天，需要轻松一点的行程',
      recentUserTexts: ['元旦想去周边游玩有什么推荐的'],
      limit: 6,
    });

    expect(hits.some((h) => h.snippet.includes('上海'))).toBe(true);
    expect(hits.some((h) => h.snippet.includes('避免泡温泉'))).toBe(true);
    // Must never inject "用户居住在上海" twice from both profile and memories
    expect(hits.filter((h) => h.snippet.includes('上海'))).toHaveLength(1);

    const topicMap = recall.buildTopicMap();
    expect(topicMap).toContain('基本画像(居住地)');
    expect(topicMap).toContain('主题关键词');
  });

  it('runs batch Sleep-Time consolidation with bi-temporal superseding and Markdown export', async () => {
    db = createMiloDb(':memory:');
    const oldMem = db.memories.create({
      category: 'preference',
      content: '用户每天下午喝冰美式咖啡',
      keywords: ['咖啡', '饮品', '下午'],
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
            keywords: ['咖啡', '饮品', '睡眠', '忌口'],
            ttl_kind: 'permanent',
            importance: 0.9,
            source_message_id: m.id,
            profile_update: { section: 'preferences', key: '饮品', value: '不喝咖啡' },
          },
        ],
      }),
      JSON.stringify({
        decisions: [
          {
            fact_index: 0,
            decision: 'SUPERSEDE',
            target_id: oldMem.id,
            merged_keywords: ['咖啡', '饮品', '睡眠', '忌口'],
          },
        ],
      }),
    ]);

    const worker = new SleepConsolidator(db, router);
    const result = await worker.consolidateConversation(conv.id);
    expect(result.superseded).toBe(1);
    expect(result.profileUpdated).toBe(true);

    const active = db.memories.list({ status: 'active' });
    expect(active[0]?.keywords).toContain('睡眠');

    const md = exportMemoryMarkdown(db);
    expect(md).toContain('不喝咖啡');
    expect(md).toContain('已替代的历史记忆');
  });
});
