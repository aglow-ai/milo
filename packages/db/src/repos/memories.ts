import {
  type CreateMemoryInput,
  type Memory,
  type MemoryCategory,
  type MemoryProvenance,
  type MemoryStatus,
  type MemoryTtlKind,
  type TrustLevel,
  generateId,
} from '@milo/shared';
import { buildFtsMatchQuery, tokenizeForFts } from '../fts/tokenizer.js';
import type { SqliteClient } from '../sqlite.js';

interface MemoryRow {
  id: string;
  category: MemoryCategory;
  content: string;
  keywords_json: string | null;
  ttl_kind: MemoryTtlKind | null;
  provenance: MemoryProvenance;
  source_message_id: string | null;
  trust_level: TrustLevel;
  importance: number;
  status: MemoryStatus;
  superseded_by: string | null;
  valid_from: number;
  valid_until: number | null;
  access_count: number;
  last_accessed_at: number | null;
  created_at: number;
}

function parseKeywords(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function normalizeKeywords(keywords?: string[]): string[] {
  if (!keywords || keywords.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of keywords) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean.slice(0, 40));
    if (out.length >= 12) break;
  }
  return out;
}

function buildMemoryFtsTokens(content: string, keywords: string[]): string {
  const combined = keywords.length > 0 ? `${content} ${keywords.join(' ')}` : content;
  return tokenizeForFts(combined);
}

function inferDefaultTtlKind(category: MemoryCategory): MemoryTtlKind {
  return category === 'context' ? 'episodic' : 'permanent';
}

function mapMemory(row: MemoryRow): Memory {
  return {
    id: row.id,
    category: row.category,
    content: row.content,
    keywords: parseKeywords(row.keywords_json),
    ttl_kind: row.ttl_kind ?? inferDefaultTtlKind(row.category),
    provenance: row.provenance,
    source_message_id: row.source_message_id,
    trust_level: row.trust_level,
    importance: row.importance,
    status: row.status,
    superseded_by: row.superseded_by,
    valid_from: row.valid_from,
    valid_until: row.valid_until,
    access_count: row.access_count,
    last_accessed_at: row.last_accessed_at,
    created_at: row.created_at,
  };
}

export interface MemorySearchHit {
  memory: Memory;
  score: number;
}

export interface MemoryCounts {
  active: number;
  permanent: number;
  episodic: number;
  superseded: number;
}

export interface MemoryPageResult {
  items: Memory[];
  total: number;
  hasMore: boolean;
}

export class MemoriesRepo {
  constructor(private readonly db: SqliteClient) {}

  create(input: CreateMemoryInput): Memory {
    const id = generateId('mem');
    const now = Date.now();
    const keywords = normalizeKeywords(input.keywords);
    const ttlKind: MemoryTtlKind = input.ttl_kind ?? inferDefaultTtlKind(input.category);
    const contentTokens = buildMemoryFtsTokens(input.content, keywords);

    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO memories (
            id, category, content, content_tokens, keywords_json, ttl_kind,
            provenance, source_message_id, trust_level, importance, status, valid_from, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        )
        .run(
          id,
          input.category,
          input.content.trim(),
          contentTokens,
          JSON.stringify(keywords),
          ttlKind,
          input.provenance ?? 'conversation',
          input.source_message_id ?? null,
          input.trust_level ?? 'inferred',
          input.importance ?? 0.5,
          input.valid_from ?? now,
          now,
        );

      if (contentTokens) {
        this.db
          .prepare('INSERT INTO memories_fts (memory_id, content_tokens) VALUES (?, ?)')
          .run(id, contentTokens);
      }
    });

    return this.getById(id)!;
  }

  getById(id: string): Memory | null {
    const row = this.db
      .prepare('SELECT * FROM memories WHERE id = ?')
      .get(id) as MemoryRow | undefined;
    return row ? mapMemory(row) : null;
  }

  update(
    id: string,
    patch: Partial<{
      category: MemoryCategory;
      content: string;
      keywords: string[];
      ttl_kind: MemoryTtlKind;
      importance: number;
      trust_level: TrustLevel;
      status: MemoryStatus;
    }>,
  ): Memory | null {
    const existing = this.getById(id);
    if (!existing) return null;

    const nextContent = patch.content !== undefined ? patch.content.trim() : existing.content;
    const nextKeywords =
      patch.keywords !== undefined ? normalizeKeywords(patch.keywords) : existing.keywords;
    const nextTtlKind = patch.ttl_kind ?? existing.ttl_kind;
    const nextTokens = buildMemoryFtsTokens(nextContent, nextKeywords);

    this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE memories
           SET category = ?, content = ?, content_tokens = ?, keywords_json = ?, ttl_kind = ?,
               importance = ?, trust_level = ?, status = ?
           WHERE id = ?`,
        )
        .run(
          patch.category ?? existing.category,
          nextContent,
          nextTokens,
          JSON.stringify(nextKeywords),
          nextTtlKind,
          patch.importance ?? existing.importance,
          patch.trust_level ?? existing.trust_level,
          patch.status ?? existing.status,
          id,
        );

      this.db.prepare('DELETE FROM memories_fts WHERE memory_id = ?').run(id);
      if (nextTokens && (patch.status ?? existing.status) !== 'deleted') {
        this.db
          .prepare('INSERT INTO memories_fts (memory_id, content_tokens) VALUES (?, ?)')
          .run(id, nextTokens);
      }
    });

    return this.getById(id);
  }

  /**
   * Bi-temporal superseding: marks the old fact valid_until=now & status='superseded'
   * and atomically creates the replacement memory linked via superseded_by.
   */
  supersede(oldId: string, replacement: CreateMemoryInput): { old: Memory; created: Memory } | null {
    const existing = this.getById(oldId);
    if (!existing) return null;

    const now = Date.now();
    return this.db.transaction(() => {
      const created = this.create({
        ...replacement,
        valid_from: replacement.valid_from ?? now,
      });

      this.db
        .prepare(
          `UPDATE memories
           SET status = 'superseded', valid_until = ?, superseded_by = ?
           WHERE id = ?`,
        )
        .run(now, created.id, oldId);

      return { old: this.getById(oldId)!, created };
    });
  }

  softDelete(id: string): boolean {
    const res = this.db.transaction(() => {
      this.db.prepare('DELETE FROM memories_fts WHERE memory_id = ?').run(id);
      return this.db
        .prepare(`UPDATE memories SET status = 'deleted', valid_until = ? WHERE id = ?`)
        .run(Date.now(), id);
    });
    return Number(res.changes) > 0;
  }

  getCounts(): MemoryCounts {
    const rows = this.db
      .prepare(
        `SELECT status, ttl_kind, COUNT(*) AS cnt
         FROM memories
         WHERE status != 'deleted'
         GROUP BY status, ttl_kind`,
      )
      .all() as Array<{ status: MemoryStatus; ttl_kind: MemoryTtlKind | null; cnt: number }>;

    const counts: MemoryCounts = { active: 0, permanent: 0, episodic: 0, superseded: 0 };
    for (const row of rows) {
      const n = Number(row.cnt) || 0;
      if (row.status === 'active') {
        counts.active += n;
        if (row.ttl_kind === 'episodic') counts.episodic += n;
        else counts.permanent += n;
      } else if (row.status === 'superseded') {
        counts.superseded += n;
      }
    }
    return counts;
  }

  listPage(options?: {
    status?: MemoryStatus | 'all';
    category?: MemoryCategory;
    ttlKind?: MemoryTtlKind;
    query?: string;
    limit?: number;
    offset?: number;
  }): MemoryPageResult {
    const limit = Math.min(100, Math.max(1, options?.limit ?? 20));
    const offset = Math.max(0, options?.offset ?? 0);

    if (options?.query && options.query.trim()) {
      const allHits = this.searchFts(options.query, {
        includeSuperseded: options.status === 'all' || options.status === 'superseded',
        category: options.category,
        ttlKind: options.ttlKind,
        limit: 500,
      })
        .map((h) => h.memory)
        .filter((m) =>
          options.status && options.status !== 'all' ? m.status === options.status : m.status !== 'deleted',
        );

      const items = allHits.slice(offset, offset + limit);
      return {
        items,
        total: allHits.length,
        hasMore: offset + items.length < allHits.length,
      };
    }

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (options?.status && options.status !== 'all') {
      conditions.push('status = ?');
      params.push(options.status);
    } else {
      conditions.push("status != 'deleted'");
    }

    if (options?.category) {
      conditions.push('category = ?');
      params.push(options.category);
    }

    if (options?.ttlKind) {
      conditions.push('ttl_kind = ?');
      params.push(options.ttlKind);
    }

    const whereClause = conditions.join(' AND ');
    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM memories WHERE ${whereClause}`)
      .get(...params) as { cnt: number } | undefined;
    const total = Number(countRow?.cnt) || 0;

    const rows = this.db
      .prepare(
        `SELECT * FROM memories
         WHERE ${whereClause}
         ORDER BY created_at DESC, importance DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as unknown as MemoryRow[];

    const items = rows.map(mapMemory);
    return {
      items,
      total,
      hasMore: offset + items.length < total,
    };
  }

  list(options?: {
    status?: MemoryStatus | 'all';
    category?: MemoryCategory;
    ttlKind?: MemoryTtlKind;
    query?: string;
    limit?: number;
  }): Memory[] {
    return this.listPage({
      status: options?.status,
      category: options?.category,
      ttlKind: options?.ttlKind,
      query: options?.query,
      limit: options?.limit ?? 100,
      offset: 0,
    }).items;
  }

  /**
   * Hybrid ranking over FTS5 (content + scene keywords):
   * relevance (BM25) × importanceWeight × lifecycleTimeDecay × accessBoost.
   */
  searchFts(
    query: string,
    options?: {
      includeSuperseded?: boolean;
      category?: MemoryCategory;
      ttlKind?: MemoryTtlKind;
      limit?: number;
    },
  ): MemorySearchHit[] {
    const matchQuery = buildFtsMatchQuery(query, 'OR');
    if (!matchQuery) return [];

    const limit = options?.limit ?? 12;
    const candidateLimit = Math.max(limit * 3, 24);
    const conditions: string[] = ['memories_fts MATCH ?'];
    const params: Array<string | number> = [matchQuery];

    if (options?.includeSuperseded) {
      conditions.push("m.status != 'deleted'");
    } else {
      conditions.push("m.status = 'active'");
    }

    if (options?.category) {
      conditions.push('m.category = ?');
      params.push(options.category);
    }

    if (options?.ttlKind) {
      conditions.push('m.ttl_kind = ?');
      params.push(options.ttlKind);
    }

    params.push(candidateLimit);

    const rows = this.db
      .prepare(
        `SELECT m.*, bm25(memories_fts) AS rank_score
         FROM memories_fts
         JOIN memories m ON m.id = memories_fts.memory_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY rank_score ASC
         LIMIT ?`,
      )
      .all(...params) as unknown as Array<MemoryRow & { rank_score: number }>;

    const now = Date.now();
    return rows
      .map((row) => {
        const memory = mapMemory(row);
        const relevance = 1 / (1 + Math.abs(row.rank_score));
        const ageDays = Math.max(0, (now - memory.valid_from) / (1000 * 60 * 60 * 24));
        const timeDecay =
          memory.ttl_kind === 'episodic'
            ? Math.max(0.15, Math.exp(-ageDays / 21))
            : Math.max(0.85, Math.exp(-ageDays / 365));
        const importanceWeight = 0.65 + 0.55 * memory.importance;
        const accessBoost = 1 + Math.min(0.25, Math.log1p(memory.access_count) * 0.08);
        const combined = relevance * importanceWeight * timeDecay * accessBoost;
        return { memory, score: combined };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  recordAccess(ids: string[]): void {
    if (ids.length === 0) return;
    const now = Date.now();
    this.db.transaction(() => {
      const stmt = this.db.prepare(
        'UPDATE memories SET access_count = access_count + 1, last_accessed_at = ? WHERE id = ?',
      );
      for (const id of ids) {
        stmt.run(now, id);
      }
    });
  }
}
