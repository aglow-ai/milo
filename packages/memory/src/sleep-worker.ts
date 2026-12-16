import { z } from 'zod';
import type { MiloDb } from '@milo/db';
import { type ModelRouter, generateStructured } from '@milo/llm';
import {
  MemoryCategorySchema,
  MemoryTtlKindSchema,
  ProfileSectionKeySchema,
} from '@milo/shared';
import { ProfileManager } from './profile.js';

const ExtractedFactSchema = z.object({
  facts: z.array(
    z.object({
      category: MemoryCategorySchema,
      content: z.string().min(2).max(400),
      keywords: z.array(z.string().min(1).max(32)).max(8).default([]),
      ttl_kind: MemoryTtlKindSchema.default('permanent'),
      importance: z.number().min(0.1).max(1).default(0.6),
      source_message_id: z.string().optional(),
      profile_update: z
        .object({
          section: ProfileSectionKeySchema,
          key: z.string().min(1).max(60),
          value: z.string().min(1).max(200),
        })
        .nullable()
        .optional(),
    }),
  ),
});

const BatchResolutionSchema = z.object({
  decisions: z.array(
    z.object({
      fact_index: z.number().int().min(0),
      decision: z.enum(['ADD', 'UPDATE', 'SUPERSEDE', 'NOOP']),
      target_id: z.string().nullable().optional(),
      merged_content: z.string().optional(),
      merged_keywords: z.array(z.string().min(1).max(32)).max(10).optional(),
    }),
  ),
});

export interface ConsolidationResult {
  conversationId: string;
  added: number;
  updated: number;
  superseded: number;
  profileUpdated: boolean;
}

export class SleepConsolidator {
  private readonly profileManager: ProfileManager;
  private readonly inFlight = new Set<string>();
  private readonly pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private onConsolidatedCallback?: (result: ConsolidationResult) => void;

  constructor(
    private readonly db: MiloDb,
    private readonly router: ModelRouter,
  ) {
    this.profileManager = new ProfileManager(db);
  }

  setOnConsolidated(cb: (result: ConsolidationResult) => void): void {
    this.onConsolidatedCallback = cb;
  }

  /**
   * Schedules silent post-turn memory extraction (debounced so rapid back-and-forth turns
   * batch cleanly without blocking replies or requiring the user to say "请记住").
   */
  schedulePostTurn(conversationId: string, delayMs = 4000): void {
    if (!this.router.hasConfiguredModel()) return;

    const existingTimer = this.pendingTimers.get(conversationId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(() => {
      this.pendingTimers.delete(conversationId);
      void this.consolidateConversation(conversationId)
        .then((res) => {
          if (res.added + res.updated + res.superseded > 0 || res.profileUpdated) {
            this.onConsolidatedCallback?.(res);
          }
        })
        .catch(() => {
          // Silent background failure must never disturb user chat
        });
    }, delayMs);

    this.pendingTimers.set(conversationId, timer);
  }

  cancelAllTimers(): void {
    for (const timer of this.pendingTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();
  }

  async consolidateConversation(conversationId: string): Promise<ConsolidationResult> {
    if (this.inFlight.has(conversationId) || !this.router.hasConfiguredModel()) {
      return { conversationId, added: 0, updated: 0, superseded: 0, profileUpdated: false };
    }

    const conv = this.db.conversations.getById(conversationId);
    if (!conv) {
      return { conversationId, added: 0, updated: 0, superseded: 0, profileUpdated: false };
    }

    const newMessages = this.db.conversations
      .listMessages(conversationId, { afterId: conv.last_consolidated_msg_id })
      .filter((m) => m.role === 'user' || (m.role === 'assistant' && m.content.trim().length > 0));

    if (newMessages.length === 0) {
      return { conversationId, added: 0, updated: 0, superseded: 0, profileUpdated: false };
    }

    this.inFlight.add(conversationId);
    let added = 0;
    let updated = 0;
    let superseded = 0;
    let profileUpdated = false;

    try {
      const slot = this.router.getLite();
      const transcript = newMessages
        .map((m) => `[${m.id}] ${m.role === 'user' ? '用户' : 'Milo'}: ${m.content.slice(0, 600)}`)
        .join('\n');

      const existingProfileKeys = this.profileManager
        .getAll()
        .map((s) => `${s.section}: ${s.entries.map((e) => e.key).join('、')}`)
        .filter((line) => !line.endsWith(': '))
        .join(' | ');

      // Step 1: Extract structured candidate facts + scene keywords + lifecycle ttl_kind (1 LLM call)
      const extracted = await generateStructured(
        slot.provider,
        {
          model: slot.model,
          systemPrompt: [
            '你是个人助手 Milo 的后台静默记忆提炼器。',
            '从新增对话中提炼「用户自然流露的、有记忆价值的」原子事实与偏好（包括明确和隐式表达的喜好、忌讳、家人情况、居住地、作息、职业技术栈、长期目标、阶段性计划）。',
            '规则：',
            '1. 忽略纯寒暄、通用知识问答、助手单方面建议而用户未采纳的内容。',
            '2. 每条事实必须简洁独立、带清晰主语（如"用户父母60多岁，带父母出游不适合泡温泉，偏好轻松休闲节奏"），附带 source_message_id。',
            '3. 为每条事实生成 3~6 个高召回「场景触发词」keywords（如 ["父母","老人","旅游","出游","温泉","轻松","行程"]），覆盖用户未来可能用到的口语同义词。',
            '4. 区分生命周期 ttl_kind：permanent（居住地、家人、饮食偏好、职业习惯等长期属性）vs episodic（某次节日计划、短期项目、临时安排等阶段性上下文）。',
            '5. 仅当属于核心长期画像属性时，才填写 profile_update。section 和 key 均使用 2~6 字简洁中文短语（严禁英文下划线）：优先归入「当前已有画像分类」并复用同义键名；仅当出现独立的新生活维度（如「健康与身体」「工作与技术」「兴趣爱好」「投资理财」）时才创建新分类，避免为相似主题重复建类。',
            existingProfileKeys ? `当前已有画像分类与键名：${existingProfileKeys}` : '参考常用分类：基本画像、个人偏好、作息与习惯、重要人物、工作与项目、健康与身体、当前目标',
            '6. 若无值得记忆的内容，返回 {"facts": []}。',
          ]
            .filter(Boolean)
            .join('\n'),
          messages: [{ role: 'user', content: transcript }],
        },
        ExtractedFactSchema,
      );

      if (extracted.facts.length > 0) {
        // Partition facts into: zero similar memories (direct ADD) vs needs batch conflict resolution
        const batchConflictItems: Array<{
          factIndex: number;
          fact: (typeof extracted.facts)[number];
          similar: ReturnType<MiloDb['memories']['searchFts']>;
        }> = [];

        const directAddIndices = new Set<number>();

        for (let i = 0; i < extracted.facts.length; i++) {
          const fact = extracted.facts[i]!;
          const kws = fact.keywords ?? [];
          const queryText = `${fact.content} ${kws.join(' ')}`;
          const similar = this.db.memories.searchFts(queryText, { limit: 4 });
          if (similar.length === 0) {
            directAddIndices.add(i);
          } else {
            batchConflictItems.push({ factIndex: i, fact, similar });
          }
        }

        // Direct ADD for novel facts (0 extra LLM calls!)
        for (const i of directAddIndices) {
          const fact = extracted.facts[i]!;
          this.db.memories.create({
            category: fact.category,
            content: fact.content,
            keywords: fact.keywords ?? [],
            ttl_kind: fact.ttl_kind ?? 'permanent',
            provenance: 'conversation',
            source_message_id: fact.source_message_id ?? newMessages[newMessages.length - 1]!.id,
            trust_level: 'inferred',
            importance: fact.importance ?? 0.6,
          });
          added++;
          if (fact.profile_update) {
            const merged = this.profileManager.mergeEntries(
              fact.profile_update.section,
              [{ key: fact.profile_update.key, value: fact.profile_update.value }],
              'inferred',
            );
            if (merged) profileUpdated = true;
          }
        }

        // Step 2: Single batch LLM resolution for all facts that overlap existing memories (<= 1 LLM call!)
        if (batchConflictItems.length > 0) {
          const promptPayload = batchConflictItems
            .map(({ factIndex, fact, similar }) => {
              const existingBlock = similar
                .map(
                  (h) =>
                    `  - id=${h.memory.id} [${h.memory.category}/${h.memory.ttl_kind}] ${h.memory.content}`,
                )
                .join('\n');
              return `候选 #${factIndex}: [${fact.category}/${fact.ttl_kind ?? 'permanent'}] ${fact.content}\n  关键词: ${(fact.keywords ?? []).join(', ')}\n  相似已有记忆:\n${existingBlock}`;
            })
            .join('\n\n');

          const batchRes = await generateStructured(
            slot.provider,
            {
              model: slot.model,
              systemPrompt: [
                '你是双时态记忆批量冲突消解器。针对每一条候选事实，对比其相似已有记忆并给出决策：',
                '- ADD：全新独立事实，直接新增。',
                '- UPDATE：补充细化已有记忆（填 target_id、merged_content 及可选 merged_keywords）。',
                '- SUPERSEDE：旧事实已过时或被推翻（如戒咖啡、换城市），填 target_id，保留历史轨迹并新建当前事实。',
                '- NOOP：已有记忆已完整表达该含义，无需重复写入。',
              ].join('\n'),
              messages: [{ role: 'user', content: promptPayload }],
            },
            BatchResolutionSchema,
          );

          const decisionMap = new Map(batchRes.decisions.map((d) => [d.fact_index, d]));

          for (const { factIndex, fact } of batchConflictItems) {
            const res = decisionMap.get(factIndex);
            if (!res || res.decision === 'NOOP') {
              continue;
            }
            const factKeywords = fact.keywords ?? [];
            const factImportance = fact.importance ?? 0.6;
            const factTtl = fact.ttl_kind ?? 'permanent';

            if (res.decision === 'ADD') {
              this.db.memories.create({
                category: fact.category,
                content: fact.content,
                keywords: factKeywords,
                ttl_kind: factTtl,
                provenance: 'conversation',
                source_message_id: fact.source_message_id ?? newMessages[newMessages.length - 1]!.id,
                trust_level: 'inferred',
                importance: factImportance,
              });
              added++;
            } else if (res.decision === 'UPDATE' && res.target_id) {
              const existing = this.db.memories.getById(res.target_id);
              // Respect user_explicit trust guardrail: never overwrite explicit memory with inferred
              if (existing && existing.trust_level !== 'user_explicit') {
                const mergedKeywords = Array.from(
                  new Set([...existing.keywords, ...factKeywords, ...(res.merged_keywords ?? [])]),
                );
                this.db.memories.update(res.target_id, {
                  content: res.merged_content || fact.content,
                  keywords: mergedKeywords,
                  importance: Math.max(existing.importance, factImportance),
                });
                updated++;
              }
            } else if (res.decision === 'SUPERSEDE' && res.target_id) {
              const sup = this.db.memories.supersede(res.target_id, {
                category: fact.category,
                content: res.merged_content || fact.content,
                keywords: res.merged_keywords ?? factKeywords,
                ttl_kind: factTtl,
                provenance: 'conversation',
                source_message_id: fact.source_message_id ?? newMessages[newMessages.length - 1]!.id,
                trust_level: 'inferred',
                importance: factImportance,
              });
              if (sup) superseded++;
            }

            if (fact.profile_update) {
              const merged = this.profileManager.mergeEntries(
                fact.profile_update.section,
                [{ key: fact.profile_update.key, value: fact.profile_update.value }],
                'inferred',
              );
              if (merged) profileUpdated = true;
            }
          }
        }
      }

      const lastMsg = newMessages[newMessages.length - 1]!;
      this.db.conversations.updateConsolidatedWatermark(conversationId, lastMsg.id);
    } finally {
      this.inFlight.delete(conversationId);
    }

    return { conversationId, added, updated, superseded, profileUpdated };
  }

  async consolidateIdleConversations(idleMinutes: number): Promise<ConsolidationResult[]> {
    const idleBeforeMs = Date.now() - idleMinutes * 60_000;
    const stale = this.db.conversations.listConversationsNeedingConsolidation(idleBeforeMs);
    const results: ConsolidationResult[] = [];
    for (const conv of stale) {
      try {
        results.push(await this.consolidateConversation(conv.id));
      } catch (err) {
        console.error(`[Milo SleepConsolidator] Failed on ${conv.id}:`, err);
      }
    }
    return results;
  }
}
