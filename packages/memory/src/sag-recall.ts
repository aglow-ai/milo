import { z } from 'zod';
import type { MiloDb } from '@milo/db';
import { type ModelRouter, generateStructured } from '@milo/llm';
import { formatLocalDateTime } from '@milo/shared';

export interface RecallEvidence {
  id: string;
  source: 'memory' | 'message' | 'item';
  timestamp: number;
  snippet: string;
  reason?: string;
}

export interface DeepRecallResult {
  query: string;
  hopsUsed: number;
  queriesExecuted: string[];
  evidence: RecallEvidence[];
}

const QueryExpansionSchema = z.object({
  queries: z.array(z.string().min(1)).min(1).max(6),
});

const JudgeSchema = z.object({
  selected_ids: z.array(z.string()),
  sufficient: z.boolean(),
  next_hop_queries: z.array(z.string()).default([]),
  rationale: z.string().optional(),
});

interface CandidateDoc {
  id: string;
  source: 'memory' | 'message' | 'item';
  timestamp: number;
  snippet: string;
}

export class SagRecallEngine {
  constructor(
    private readonly db: MiloDb,
    private readonly router: ModelRouter,
  ) {}

  /**
   * Hot-path single-hop FTS5 retrieval (zero LLM calls, sub-millisecond).
   */
  fastRecall(query: string, limit = 6): RecallEvidence[] {
    if (!query.trim()) return [];
    const hits = this.db.memories.searchFts(query, { limit });
    if (hits.length > 0) {
      this.db.memories.recordAccess(hits.map((h) => h.memory.id));
    }
    return hits.map((h) => ({
      id: h.memory.id,
      source: 'memory',
      timestamp: h.memory.valid_from,
      snippet: `[${h.memory.category}] ${h.memory.content}`,
    }));
  }

  /**
   * SAG2 / SAG-Mem embedding-free multi-hop retrieval:
   * Query Expansion -> SQLite FTS5 BM25 Search -> Lightweight Judge -> Expand next hop.
   */
  async deepRecall(params: {
    query: string;
    timeHint?: string;
    excludeConversationId?: string;
    maxHops?: number;
    timezone?: string;
  }): Promise<DeepRecallResult> {
    const maxHops = Math.min(3, Math.max(1, params.maxHops ?? 2));
    const timezone = params.timezone ?? 'Asia/Shanghai';
    const queriesExecuted: string[] = [];
    const selectedEvidence = new Map<string, RecallEvidence>();

    let currentQueries = await this.expandInitialQueries(params.query, params.timeHint);
    let hopsUsed = 0;

    for (let hop = 1; hop <= maxHops; hop++) {
      if (currentQueries.length === 0) break;
      hopsUsed = hop;

      const candidates = new Map<string, CandidateDoc>();

      for (const q of currentQueries) {
        const cleanQ = q.trim();
        if (!cleanQ) continue;
        queriesExecuted.push(cleanQ);

        // 1. Memories FTS (include superseded so timeline shifts are visible)
        for (const hit of this.db.memories.searchFts(cleanQ, {
          includeSuperseded: true,
          limit: 6,
        })) {
          if (selectedEvidence.has(hit.memory.id)) continue;
          const statusTag = hit.memory.status === 'superseded' ? ' (历史已失效)' : '';
          candidates.set(hit.memory.id, {
            id: hit.memory.id,
            source: 'memory',
            timestamp: hit.memory.valid_from,
            snippet: `[记忆/${hit.memory.category}${statusTag} | ${formatLocalDateTime(hit.memory.valid_from, timezone)}] ${hit.memory.content}`,
          });
        }

        // 2. Full conversation messages FTS + +/- 1 turn window context
        for (const hit of this.db.conversations.searchMessagesFts(cleanQ, {
          limit: 6,
          excludeConversationId: params.excludeConversationId,
        })) {
          if (selectedEvidence.has(hit.message.id)) continue;
          const win = this.db.conversations.getMessageWindow(hit.message.id, 1);
          const windowText = win
            .map((m) => `${m.role === 'user' ? '用户' : 'Milo'}: ${m.content.slice(0, 260)}`)
            .join(' | ');
          candidates.set(hit.message.id, {
            id: hit.message.id,
            source: 'message',
            timestamp: hit.message.created_at,
            snippet: `[历史对话 | ${formatLocalDateTime(hit.message.created_at, timezone)}] ${windowText}`,
          });
        }

        // 3. Items FTS (events, tasks, notes)
        for (const hit of this.db.items.searchFts(cleanQ, { limit: 4 })) {
          if (selectedEvidence.has(hit.item.id)) continue;
          const timeLabel = hit.item.start_at
            ? formatLocalDateTime(hit.item.start_at, timezone)
            : hit.item.due_at
              ? `截止 ${formatLocalDateTime(hit.item.due_at, timezone)}`
              : formatLocalDateTime(hit.item.updated_at, timezone);
          candidates.set(hit.item.id, {
            id: hit.item.id,
            source: 'item',
            timestamp: hit.item.start_at ?? hit.item.due_at ?? hit.item.updated_at,
            snippet: `[${hit.item.type} | ${timeLabel}] ${hit.item.title}${hit.item.content ? `: ${hit.item.content.slice(0, 200)}` : ''}`,
          });
        }
      }

      if (candidates.size === 0) break;

      const candidateList = [...candidates.values()].slice(0, 15);

      const judgment = await this.judgeCandidates(
        params.query,
        [...selectedEvidence.values()],
        candidateList,
        hop < maxHops,
      );

      for (const id of judgment.selected_ids) {
        const doc = candidates.get(id);
        if (doc) {
          selectedEvidence.set(id, {
            ...doc,
            reason: judgment.rationale,
          });
        }
      }

      const nextQueries = judgment.next_hop_queries ?? [];
      if (judgment.sufficient || nextQueries.length === 0) {
        break;
      }
      currentQueries = nextQueries.slice(0, 3);
    }

    const evidence = [...selectedEvidence.values()].sort((a, b) => b.timestamp - a.timestamp);
    const memoryIds = evidence.filter((e) => e.source === 'memory').map((e) => e.id);
    this.db.memories.recordAccess(memoryIds);

    return {
      query: params.query,
      hopsUsed,
      queriesExecuted,
      evidence,
    };
  }

  private async expandInitialQueries(query: string, timeHint?: string): Promise<string[]> {
    if (!this.router.hasConfiguredModel()) {
      return [query];
    }
    try {
      const slot = this.router.getLite();
      const res = await generateStructured(
        slot.provider,
        {
          model: slot.model,
          systemPrompt:
            '你是个人记忆检索的查询扩展器。将用户问题扩展为 2-4 条简洁的中文/英文 BM25 关键词检索式（包含同义词、关联实体词、口语表达，例如"戒咖啡"可扩展为"咖啡 美式 拿铁 睡不着"）。输出 JSON: {"queries": [...]}',
          messages: [
            {
              role: 'user',
              content: `用户回忆目标：${query}${timeHint ? `\n时间线索：${timeHint}` : ''}`,
            },
          ],
          maxTokens: 200,
        },
        QueryExpansionSchema,
      );
      return [query, ...res.queries.filter((q) => q !== query)].slice(0, 4);
    } catch {
      return [query];
    }
  }

  private async judgeCandidates(
    query: string,
    alreadySelected: RecallEvidence[],
    candidates: CandidateDoc[],
    canExpandFurther: boolean,
  ) {
    if (!this.router.hasConfiguredModel()) {
      return {
        selected_ids: candidates.slice(0, 6).map((c) => c.id),
        sufficient: true,
        next_hop_queries: [],
      };
    }

    try {
      const slot = this.router.getLite();
      const existingBlock =
        alreadySelected.length > 0
          ? alreadySelected.map((e) => `- (${e.id}) ${e.snippet}`).join('\n')
          : '（无）';
      const candBlock = candidates.map((c) => `- (${c.id}) ${c.snippet}`).join('\n');

      return await generateStructured(
        slot.provider,
        {
          model: slot.model,
          systemPrompt: [
            '你是 SAG2 多跳证据裁决器（Judge）。',
            '根据用户查询、已有证据与本轮候选片段，筛选出真正相关的证据 ID。',
            canExpandFurther
              ? '如果已命中某个中间线索（如人名、地点、项目名）但还缺最终答案，设置 sufficient=false 并在 next_hop_queries 给出 1-2 个下一跳关键词检索式。'
              : '这是最后一跳，请设置 sufficient=true。',
            '输出 JSON: {"selected_ids":[...],"sufficient":true/false,"next_hop_queries":[...],"rationale":"简短说明"}',
          ].join('\n'),
          messages: [
            {
              role: 'user',
              content: `查询：${query}\n\n已有证据：\n${existingBlock}\n\n本轮候选：\n${candBlock}`,
            },
          ],
          maxTokens: 350,
        },
        JudgeSchema,
      );
    } catch {
      return {
        selected_ids: candidates.slice(0, 5).map((c) => c.id),
        sufficient: true,
        next_hop_queries: [],
      };
    }
  }
}
