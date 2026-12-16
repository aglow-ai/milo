import { z } from 'zod';
import type { MiloDb } from '@milo/db';
import { type ModelRouter, generateStructured } from '@milo/llm';
import {
  MemoryCategorySchema,
  ProfileSectionKeySchema,
} from '@milo/shared';
import { ProfileManager } from './profile.js';

const ExtractedFactSchema = z.object({
  facts: z.array(
    z.object({
      category: MemoryCategorySchema,
      content: z.string().min(2).max(400),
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

const ResolutionSchema = z.object({
  decision: z.enum(['ADD', 'UPDATE', 'SUPERSEDE', 'NOOP']),
  target_id: z.string().nullable().optional(),
  merged_content: z.string().optional(),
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

  constructor(
    private readonly db: MiloDb,
    private readonly router: ModelRouter,
  ) {
    this.profileManager = new ProfileManager(db);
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
      .filter((m) => m.role === 'user' || m.role === 'assistant');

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

      const extracted = await generateStructured(
        slot.provider,
        {
          model: slot.model,
          systemPrompt: [
            '你是个人助手 Milo 的后台 Sleep-Time 记忆整理器。',
            '从新增对话中提炼「具有长期价值、有明确对话依据」的原子事实（偏好、忌口、作息、职业背景、重要人物、长期目标、重要决定）。',
            '规则：',
            '1. 忽略一次性寒暄、临时天气/简单问答、未确认猜测。',
            '2. 每条事实必须简洁独立（如"用户近期在控糖，不吃甜点和奶茶"），附带 source_message_id。',
            '3. 如果该事实属于核心长期画像（identity/preferences/routines/relationships/goals），可同时填写 profile_update。',
            '4. 若无长期价值信息，返回 {"facts": []}。',
          ].join('\n'),
          messages: [{ role: 'user', content: transcript }],
          maxTokens: 900,
        },
        ExtractedFactSchema,
      );

      for (const fact of extracted.facts) {
        const similar = this.db.memories.searchFts(fact.content, { limit: 5 });

        if (similar.length === 0) {
          this.db.memories.create({
            category: fact.category,
            content: fact.content,
            provenance: 'conversation',
            source_message_id: fact.source_message_id ?? newMessages[newMessages.length - 1].id,
            trust_level: 'inferred',
            importance: fact.importance,
          });
          added++;
        } else {
          const existingBlock = similar
            .map((h) => `- (${h.memory.id}) [${h.memory.category}] ${h.memory.content}`)
            .join('\n');

          const res = await generateStructured(
            slot.provider,
            {
              model: slot.model,
              systemPrompt: [
                '比较「新提取的事实」与「已有活跃记忆」，做出双时态冲突消解决策：',
                '- ADD: 与已有记忆不重复、不冲突，新增一条。',
                '- UPDATE: 是对某条已有记忆的细节补充，给出 target_id 和 merged_content。',
                '- SUPERSEDE: 新事实推翻或替代了某条旧记忆（例如换工作、戒咖啡、改习惯），给出 target_id。',
                '- NOOP: 语义已完全被已有记忆覆盖，无需重复写入。',
                '输出 JSON: {"decision":"ADD|UPDATE|SUPERSEDE|NOOP","target_id":"...|null","merged_content":"..."}',
              ].join('\n'),
              messages: [
                {
                  role: 'user',
                  content: `新事实：[${fact.category}] ${fact.content}\n\n已有相似记忆：\n${existingBlock}`,
                },
              ],
              maxTokens: 250,
            },
            ResolutionSchema,
          );

          if (res.decision === 'ADD') {
            this.db.memories.create({
              category: fact.category,
              content: fact.content,
              provenance: 'conversation',
              source_message_id: fact.source_message_id ?? newMessages[newMessages.length - 1].id,
              trust_level: 'inferred',
              importance: fact.importance,
            });
            added++;
          } else if (res.decision === 'UPDATE' && res.target_id) {
            this.db.memories.update(res.target_id, {
              content: res.merged_content || fact.content,
              importance: Math.max(fact.importance ?? 0.6, 0.6),
            });
            updated++;
          } else if (res.decision === 'SUPERSEDE' && res.target_id) {
            this.db.memories.supersede(res.target_id, {
              category: fact.category,
              content: fact.content,
              provenance: 'conversation',
              source_message_id: fact.source_message_id ?? newMessages[newMessages.length - 1].id,
              trust_level: 'inferred',
              importance: Math.max(fact.importance ?? 0.7, 0.7),
            });
            superseded++;
          }
        }

        if (fact.profile_update) {
          this.profileManager.mergeEntries(
            fact.profile_update.section,
            [{ key: fact.profile_update.key, value: fact.profile_update.value }],
            'inferred',
          );
          profileUpdated = true;
        }
      }

      const lastMsg = newMessages[newMessages.length - 1];
      this.db.conversations.updateConsolidatedWatermark(conversationId, lastMsg.id);

      return { conversationId, added, updated, superseded, profileUpdated };
    } finally {
      this.inFlight.delete(conversationId);
    }
  }

  async consolidateIdleConversations(idleMinutes = 3): Promise<ConsolidationResult[]> {
    if (!this.router.hasConfiguredModel()) return [];
    const cutoff = Date.now() - idleMinutes * 60 * 1000;
    const convs = this.db.conversations.listConversationsNeedingConsolidation(cutoff, 3);
    const results: ConsolidationResult[] = [];
    for (const c of convs) {
      try {
        results.push(await this.consolidateConversation(c.id));
      } catch {
        // Ignore transient background errors; watermark remains untouched for next cycle
      }
    }
    return results;
  }
}
