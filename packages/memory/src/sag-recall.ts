import { z } from 'zod';
import type { MiloDb } from '@milo/db';
import { type ModelRouter, generateStructured } from '@milo/llm';
import {
  PROFILE_SECTION_LABELS,
  formatLocalDateTime,
} from '@milo/shared';

export interface RecallEvidence {
  id: string;
  source: 'memory' | 'message' | 'item' | 'profile';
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

function normalizeForDedup(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s，。！？、；：""''（）()[\]【】.,!?;:'"-]+/g, '')
    .trim();
}

const LOCATION_HINT_REGEX =
  /(周边|旅游|游玩|旅行|出发|去哪|景点|餐厅|美食|外卖|天气|周末|元旦|假期|度假|爬山|泡温泉|本地|附近|机票|高铁|开车|自驾|酒店|民宿|吃什么|好玩|逛街)/;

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
   * Contextual tail memory recall (Memory 2.0):
   * - Combines latest user input + recent 2 turns to handle short follow-ups ("多玩一两天")
   * - Matches memories FTS5 (content + scene keywords, ranked by BM25 × importance × lifecycle decay)
   * - Matches relevant structured profile facets (without dumping entire profile into systemPrompt!)
   * - Deduplicates overlapping facts across profile & memories so nothing is injected twice
   */
  contextualRecall(params: {
    latestUserText: string;
    recentUserTexts?: string[];
    limit?: number;
  }): RecallEvidence[] {
    const limit = params.limit ?? 6;
    const combinedQuery = [
      params.latestUserText.trim(),
      ...(params.recentUserTexts ?? []).slice(-2).map((t) => t.trim()),
    ]
      .filter(Boolean)
      .join(' ');

    if (!combinedQuery) return [];

    const results: RecallEvidence[] = [];
    const seenNormalized = new Set<string>();

    const tryPush = (ev: RecallEvidence, dedupText: string): boolean => {
      const norm = normalizeForDedup(dedupText);
      if (!norm) return false;
      for (const existing of seenNormalized) {
        if (existing === norm || existing.includes(norm) || norm.includes(existing)) {
          return false;
        }
      }
      seenNormalized.add(norm);
      results.push(ev);
      return true;
    };

    // 1. FTS5 + keyword + importance + decay scored memories
    const memHits = this.db.memories.searchFts(combinedQuery, { limit: limit + 4 });
    const accessedIds: string[] = [];
    for (const hit of memHits) {
      if (results.length >= limit) break;
      const ttlBadge = hit.memory.ttl_kind === 'episodic' ? '·近期' : '';
      const added = tryPush(
        {
          id: hit.memory.id,
          source: 'memory',
          timestamp: hit.memory.valid_from,
          snippet: `[${hit.memory.category}${ttlBadge}] ${hit.memory.content}`,
        },
        hit.memory.content,
      );
      if (added) accessedIds.push(hit.memory.id);
    }

    if (accessedIds.length > 0) {
      this.db.memories.recordAccess(accessedIds);
    }

    // 2. Relevant structured profile facets (only matched facets, never blindly dumped!)
    const sections = this.db.profile.getAllSections();
    const lowerQuery = combinedQuery.toLowerCase();
    const wantsLocation = LOCATION_HINT_REGEX.test(combinedQuery);

    for (const sec of sections) {
      for (const entry of sec.entries) {
        if (results.length >= limit + 2) break;
        const keyLower = entry.key.toLowerCase();
        const valLower = entry.value.toLowerCase();
        const isLocationEntry =
          sec.section === 'identity' &&
          /(居住|城市|所在地|位置|住址|地点)/.test(entry.key + entry.value);
        const isCommunicationStyle =
          sec.section === 'preferences' && /(沟通|风格|称呼|语言)/.test(entry.key);

        const matchedByText =
          lowerQuery.includes(keyLower) ||
          valLower
            .split(/[\s，。、；：]+/)
            .some((token) => token.length >= 2 && lowerQuery.includes(token));

        if (matchedByText || (wantsLocation && isLocationEntry) || isCommunicationStyle) {
          tryPush(
            {
              id: `profile:${sec.section}:${entry.key}`,
              source: 'profile',
              timestamp: entry.updated_at ?? sec.updated_at,
              snippet: `[画像/${PROFILE_SECTION_LABELS[sec.section]}] ${entry.key}：${entry.value}`,
            },
            entry.value,
          );
        }
      }
    }

    return results.slice(0, limit);
  }

  /**
   * Compact ~40-60 token Memory Topic Map placed in the dynamic tail so the model
   * knows what domains of user memory exist and can call deep_recall when needed—
   * without stuffing full memory text into systemPrompt.
   */
  buildTopicMap(): string {
    const sections = this.db.profile.getAllSections();
    const activeMemories = this.db.memories.list({ status: 'active', limit: 60 });

    if (sections.length === 0 && activeMemories.length === 0) {
      return '';
    }

    const parts: string[] = [];

    // Summarize profile keys by section (keys only, not full prose!)
    for (const sec of sections) {
      const keys = sec.entries.map((e) => e.key).slice(0, 6);
      if (keys.length > 0) {
        parts.push(`${PROFILE_SECTION_LABELS[sec.section]}(${keys.join('、')})`);
      }
    }

    // Collect top keywords across active memories not already obvious
    const kwFreq = new Map<string, number>();
    const catCounts = new Map<string, number>();
    for (const mem of activeMemories) {
      catCounts.set(mem.category, (catCounts.get(mem.category) ?? 0) + 1);
      for (const kw of mem.keywords) {
        kwFreq.set(kw, (kwFreq.get(kw) ?? 0) + 1);
      }
    }

    const topKeywords = [...kwFreq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([kw]) => kw);

    if (topKeywords.length > 0) {
      parts.push(`主题关键词(${topKeywords.join('、')})`);
    } else if (parts.length === 0 && activeMemories.length > 0) {
      parts.push(`长期记忆(${activeMemories.length}条)`);
    }

    if (parts.length === 0) return '';
    return `可用用户记忆目录（共 ${activeMemories.length} 条活跃记忆，需要未展示的细节时可调用 deep_recall）：${parts.join('；')}`;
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

        // 3. Items FTS (past events, tasks, notes)
        for (const item of this.db.items.query({ keyword: cleanQ, status: 'all', limit: 4 })) {
          if (selectedEvidence.has(item.id)) continue;
          candidates.set(item.id, {
            id: item.id,
            source: 'item',
            timestamp: item.updated_at,
            snippet: `[${item.type}/${item.status} | ${formatLocalDateTime(item.start_at ?? item.due_at ?? item.updated_at, timezone)}] ${item.title}${item.content ? `: ${item.content.slice(0, 200)}` : ''}`,
          });
        }
      }

      if (candidates.size === 0) break;

      const candidateList = [...candidates.values()].slice(0, 14);
      const judgment = await this.judgeCandidates(params.query, candidateList, hop < maxHops);

      for (const id of judgment.selected_ids) {
        const doc = candidates.get(id);
        if (doc) {
          selectedEvidence.set(id, {
            id: doc.id,
            source: doc.source,
            timestamp: doc.timestamp,
            snippet: doc.snippet,
            reason: judgment.rationale,
          });
        }
      }

      if (judgment.sufficient || judgment.next_hop_queries.length === 0) {
        break;
      }

      currentQueries = judgment.next_hop_queries.slice(0, 4);
    }

    const memoryIds = [...selectedEvidence.values()]
      .filter((e) => e.source === 'memory')
      .map((e) => e.id);
    if (memoryIds.length > 0) {
      this.db.memories.recordAccess(memoryIds);
    }

    return {
      query: params.query,
      hopsUsed,
      queriesExecuted,
      evidence: [...selectedEvidence.values()].sort((a, b) => b.timestamp - a.timestamp),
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
            '你是个人记忆检索词扩展器。根据用户的问题，拆解出 2~4 条简洁的中文/英文全文检索关键词组合（含同义词、关键实体名、可能提到的概念），用于在 SQLite FTS5 中召回历史记忆和聊天记录。',
          messages: [
            {
              role: 'user',
              content: `问题：${query}${timeHint ? `\n时间线索：${timeHint}` : ''}`,
            },
          ],
        },
        QueryExpansionSchema,
      );
      const merged = new Set<string>([query, ...res.queries]);
      return [...merged].slice(0, 5);
    } catch {
      return [query];
    }
  }

  private async judgeCandidates(
    originalQuery: string,
    candidates: CandidateDoc[],
    allowNextHop: boolean,
  ): Promise<z.infer<typeof JudgeSchema>> {
    if (!this.router.hasConfiguredModel()) {
      return {
        selected_ids: candidates.slice(0, 5).map((c) => c.id),
        sufficient: true,
        next_hop_queries: [],
      };
    }

    try {
      const slot = this.router.getLite();
      const formatted = candidates
        .map((c) => `- ID: ${c.id}\n  ${c.snippet}`)
        .join('\n');

      const res = await generateStructured(
        slot.provider,
        {
          model: slot.model,
          systemPrompt: [
            '你是 SAG-Mem 多跳回忆系统的轻量评审器（Judge）。',
            '任务：',
            '1. 从候选证据中挑选与原始问题真正相关的 ID 填入 selected_ids。',
            '2. 判断当前证据是否足以回答问题（sufficient: true/false）。',
            allowNextHop
              ? '3. 若证据中出现了新线索（如人名、项目代号、地点、事件）需要继续追查，将下一跳检索词填入 next_hop_queries（最多 3 条）。'
              : '3. 这是最后一跳，next_hop_queries 必须为空数组。',
          ].join('\n'),
          messages: [
            {
              role: 'user',
              content: `原始问题：${originalQuery}\n\n候选证据：\n${formatted}`,
            },
          ],
        },
        JudgeSchema,
      );
      return {
        selected_ids: res.selected_ids,
        sufficient: res.sufficient,
        next_hop_queries: res.next_hop_queries ?? [],
        rationale: res.rationale,
      };
    } catch {
      return {
        selected_ids: candidates.slice(0, 5).map((c) => c.id),
        sufficient: true,
        next_hop_queries: [],
      };
    }
  }
}
