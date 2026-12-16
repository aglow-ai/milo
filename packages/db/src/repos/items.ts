import {
  type Item,
  type ItemLink,
  type ItemPriority,
  type ItemStatus,
  type LinkKind,
  type UpsertItemInput,
  generateId,
  validateItemProps,
} from '@milo/shared';
import { buildFtsMatchQuery, tokenizeForFts } from '../fts/tokenizer.js';
import type { SqliteClient } from '../sqlite.js';

interface ItemRow {
  id: string;
  type: string;
  title: string;
  content: string;
  status: ItemStatus;
  start_at: number | null;
  end_at: number | null;
  due_at: number | null;
  priority: ItemPriority;
  tags_json: string;
  props_json: string;
  created_at: number;
  updated_at: number;
}

interface LinkRow {
  id: string;
  from_kind: LinkKind;
  from_id: string;
  to_kind: LinkKind;
  to_id: string;
  relation: string;
  created_at: number;
}

function mapItem(row: ItemRow): Item {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    content: row.content,
    status: row.status,
    start_at: row.start_at,
    end_at: row.end_at,
    due_at: row.due_at,
    priority: row.priority,
    tags: JSON.parse(row.tags_json) as string[],
    props: JSON.parse(row.props_json) as Record<string, unknown>,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapLink(row: LinkRow): ItemLink {
  return {
    id: row.id,
    from_kind: row.from_kind,
    from_id: row.from_id,
    to_kind: row.to_kind,
    to_id: row.to_id,
    relation: row.relation,
    created_at: row.created_at,
  };
}

export interface ItemSearchHit {
  item: Item;
  score: number;
}

export class ItemsRepo {
  constructor(private readonly db: SqliteClient) {}

  upsert(input: UpsertItemInput): { item: Item; created: boolean } {
    const now = Date.now();
    const existing = input.id ? this.getById(input.id) : null;

    if (existing) {
      const mergedProps = validateItemProps(input.type ?? existing.type, {
        ...existing.props,
        ...(input.props ?? {}),
      });
      const nextTitle = input.title ?? existing.title;
      const nextContent = input.content ?? existing.content;
      const nextTags = input.tags ?? existing.tags;
      const nextStatus = input.status ?? existing.status;

      if (input.type === 'task' && nextStatus === 'done' && !mergedProps.completed_at) {
        mergedProps.completed_at = now;
      }

      const tokens = tokenizeForFts(`${nextTitle} ${nextContent} ${nextTags.join(' ')}`);

      this.db.transaction(() => {
        this.db
          .prepare(
            `UPDATE items
             SET type = ?, title = ?, content = ?, content_tokens = ?, status = ?,
                 start_at = ?, end_at = ?, due_at = ?, priority = ?,
                 tags_json = ?, props_json = ?, updated_at = ?
             WHERE id = ?`,
          )
          .run(
            input.type ?? existing.type,
            nextTitle,
            nextContent,
            tokens,
            nextStatus,
            input.start_at !== undefined ? input.start_at : existing.start_at,
            input.end_at !== undefined ? input.end_at : existing.end_at,
            input.due_at !== undefined ? input.due_at : existing.due_at,
            input.priority ?? existing.priority,
            JSON.stringify(nextTags),
            JSON.stringify(mergedProps),
            now,
            existing.id,
          );

        this.db.prepare('DELETE FROM items_fts WHERE item_id = ?').run(existing.id);
        if (tokens) {
          this.db
            .prepare('INSERT INTO items_fts (item_id, type, content_tokens) VALUES (?, ?, ?)')
            .run(existing.id, input.type ?? existing.type, tokens);
        }
      });

      return { item: this.getById(existing.id)!, created: false };
    }

    const id = input.id ?? generateId(input.type.slice(0, 4));
    const validatedProps = validateItemProps(input.type, input.props ?? {});
    const tags = input.tags ?? [];
    const content = input.content ?? '';
    const tokens = tokenizeForFts(`${input.title} ${content} ${tags.join(' ')}`);

    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO items (
            id, type, title, content, content_tokens, status,
            start_at, end_at, due_at, priority, tags_json, props_json,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.type,
          input.title,
          content,
          tokens,
          input.status ?? 'active',
          input.start_at ?? null,
          input.end_at ?? null,
          input.due_at ?? null,
          input.priority ?? 2,
          JSON.stringify(tags),
          JSON.stringify(validatedProps),
          now,
          now,
        );

      if (tokens) {
        this.db
          .prepare('INSERT INTO items_fts (item_id, type, content_tokens) VALUES (?, ?, ?)')
          .run(id, input.type, tokens);
      }
    });

    return { item: this.getById(id)!, created: true };
  }

  getById(id: string): Item | null {
    const row = this.db
      .prepare('SELECT * FROM items WHERE id = ?')
      .get(id) as ItemRow | undefined;
    return row ? mapItem(row) : null;
  }

  query(options?: {
    types?: string[];
    status?: ItemStatus | ItemStatus[] | 'all';
    fromTime?: number;
    toTime?: number;
    keyword?: string;
    limit?: number;
  }): Item[] {
    const limit = options?.limit ?? 100;

    if (options?.keyword && options.keyword.trim()) {
      const hits = this.searchFts(options.keyword, {
        types: options.types,
        limit: limit * 2,
      });
      return hits
        .map((h) => h.item)
        .filter((item) => {
          if (options.status && options.status !== 'all') {
            const statuses = Array.isArray(options.status) ? options.status : [options.status];
            if (!statuses.includes(item.status)) return false;
          } else if (item.status === 'cancelled') {
            return false;
          }
          const t = item.start_at ?? item.due_at;
          if (options.fromTime !== undefined && t !== null && t < options.fromTime) return false;
          if (options.toTime !== undefined && t !== null && t > options.toTime) return false;
          return true;
        })
        .slice(0, limit);
    }

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (options?.types && options.types.length > 0) {
      conditions.push(`type IN (${options.types.map(() => '?').join(',')})`);
      params.push(...options.types);
    }

    if (options?.status && options.status !== 'all') {
      const statuses = Array.isArray(options.status) ? options.status : [options.status];
      conditions.push(`status IN (${statuses.map(() => '?').join(',')})`);
      params.push(...statuses);
    } else if (!options?.status) {
      conditions.push("status != 'cancelled'");
    }

    if (options?.fromTime !== undefined && options?.toTime !== undefined) {
      conditions.push(
        `((start_at IS NOT NULL AND start_at <= ? AND COALESCE(end_at, start_at) >= ?) OR (due_at IS NOT NULL AND due_at BETWEEN ? AND ?))`,
      );
      params.push(options.toTime, options.fromTime, options.fromTime, options.toTime);
    } else if (options?.fromTime !== undefined) {
      conditions.push(`(COALESCE(end_at, start_at, due_at) >= ?)`);
      params.push(options.fromTime);
    } else if (options?.toTime !== undefined) {
      conditions.push(`(COALESCE(start_at, due_at) <= ?)`);
      params.push(options.toTime);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT * FROM items
         ${where}
         ORDER BY
           CASE WHEN status = 'done' THEN 1 ELSE 0 END ASC,
           COALESCE(start_at, due_at, 9999999999999) ASC,
           priority ASC,
           updated_at DESC
         LIMIT ?`,
      )
      .all(...params) as unknown as ItemRow[];
    return rows.map(mapItem);
  }

  delete(id: string, hard = false): boolean {
    return this.db.transaction(() => {
      if (hard) {
        this.db.prepare('DELETE FROM items_fts WHERE item_id = ?').run(id);
        this.db
          .prepare(
            "DELETE FROM item_links WHERE (from_kind = 'item' AND from_id = ?) OR (to_kind = 'item' AND to_id = ?)",
          )
          .run(id, id);
        const res = this.db.prepare('DELETE FROM items WHERE id = ?').run(id);
        return Number(res.changes) > 0;
      }

      this.db
        .prepare("UPDATE triggers SET status = 'cancelled' WHERE item_id = ? AND status IN ('pending', 'snoozed')")
        .run(id);
      const res = this.db
        .prepare("UPDATE items SET status = 'cancelled', updated_at = ? WHERE id = ?")
        .run(Date.now(), id);
      return Number(res.changes) > 0;
    });
  }

  searchFts(query: string, options?: { types?: string[]; limit?: number }): ItemSearchHit[] {
    const matchQuery = buildFtsMatchQuery(query, 'OR');
    if (!matchQuery) return [];
    const limit = options?.limit ?? 12;

    const conditions: string[] = ['items_fts MATCH ?', "i.status != 'cancelled'"];
    const params: Array<string | number> = [matchQuery];

    if (options?.types && options.types.length > 0) {
      conditions.push(`i.type IN (${options.types.map(() => '?').join(',')})`);
      params.push(...options.types);
    }
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT i.*, bm25(items_fts) AS rank_score
         FROM items_fts
         JOIN items i ON i.id = items_fts.item_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY rank_score ASC
         LIMIT ?`,
      )
      .all(...params) as unknown as Array<ItemRow & { rank_score: number }>;

    return rows.map((row) => ({
      item: mapItem(row),
      score: Math.abs(row.rank_score),
    }));
  }

  createLink(input: {
    from_kind: LinkKind;
    from_id: string;
    to_kind: LinkKind;
    to_id: string;
    relation: string;
  }): ItemLink {
    const id = generateId('lnk');
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO item_links (id, from_kind, from_id, to_kind, to_id, relation, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.from_kind, input.from_id, input.to_kind, input.to_id, input.relation, now);
    const row = this.db.prepare('SELECT * FROM item_links WHERE id = ?').get(id) as unknown as LinkRow;
    return mapLink(row);
  }

  getLinksFor(kind: LinkKind, id: string): ItemLink[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM item_links
         WHERE (from_kind = ? AND from_id = ?) OR (to_kind = ? AND to_id = ?)
         ORDER BY created_at DESC`,
      )
      .all(kind, id, kind, id) as unknown as LinkRow[];
    return rows.map(mapLink);
  }
}
