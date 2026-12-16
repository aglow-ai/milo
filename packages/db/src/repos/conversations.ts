import {
  type ChatMessage,
  type Conversation,
  type MessageRole,
  type ToolActionCard,
  estimateTokens,
  generateId,
} from '@milo/shared';
import { buildFtsMatchQuery, tokenizeForFts } from '../fts/tokenizer.js';
import type { SqliteClient } from '../sqlite.js';

interface ConversationRow {
  id: string;
  title: string;
  summary: string | null;
  summary_upto_msg_id: string | null;
  last_consolidated_msg_id: string | null;
  created_at: number;
  updated_at: number;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: MessageRole;
  content: string;
  tool_calls_json: string | null;
  tool_actions_json: string | null;
  tool_call_id: string | null;
  token_estimate: number;
  created_at: number;
}

function mapConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    summary_upto_msg_id: row.summary_upto_msg_id,
    last_consolidated_msg_id: row.last_consolidated_msg_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapMessage(row: MessageRow): ChatMessage {
  return {
    id: row.id,
    conversation_id: row.conversation_id,
    role: row.role,
    content: row.content,
    tool_calls: row.tool_calls_json ? (JSON.parse(row.tool_calls_json) as unknown[]) : undefined,
    tool_actions: row.tool_actions_json
      ? (JSON.parse(row.tool_actions_json) as ToolActionCard[])
      : undefined,
    tool_call_id: row.tool_call_id,
    token_estimate: row.token_estimate,
    created_at: row.created_at,
  };
}

export interface MessageSearchHit {
  message: ChatMessage;
  score: number;
}

export class ConversationsRepo {
  constructor(private readonly db: SqliteClient) {}

  create(title = '新对话'): Conversation {
    const now = Date.now();
    const id = generateId('conv');
    this.db
      .prepare(
        'INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)',
      )
      .run(id, title, now, now);
    return this.getById(id)!;
  }

  getById(id: string): Conversation | null {
    const row = this.db
      .prepare('SELECT * FROM conversations WHERE id = ?')
      .get(id) as ConversationRow | undefined;
    return row ? mapConversation(row) : null;
  }

  list(limit = 50): Conversation[] {
    const rows = this.db
      .prepare('SELECT * FROM conversations ORDER BY updated_at DESC LIMIT ?')
      .all(limit) as unknown as ConversationRow[];
    return rows.map(mapConversation);
  }

  updateTitle(id: string, title: string): Conversation | null {
    const now = Date.now();
    this.db
      .prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?')
      .run(title.slice(0, 120), now, id);
    return this.getById(id);
  }

  updateSummary(id: string, summary: string, uptoMsgId: string): void {
    this.db
      .prepare(
        'UPDATE conversations SET summary = ?, summary_upto_msg_id = ?, updated_at = ? WHERE id = ?',
      )
      .run(summary, uptoMsgId, Date.now(), id);
  }

  updateConsolidatedWatermark(id: string, lastMsgId: string): void {
    this.db
      .prepare('UPDATE conversations SET last_consolidated_msg_id = ? WHERE id = ?')
      .run(lastMsgId, id);
  }

  delete(id: string): boolean {
    const res = this.db.transaction(() => {
      this.db.prepare('DELETE FROM messages_fts WHERE conversation_id = ?').run(id);
      return this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
    });
    return Number(res.changes) > 0;
  }

  addMessage(input: {
    conversation_id: string;
    role: MessageRole;
    content: string;
    tool_calls?: unknown[];
    tool_actions?: ToolActionCard[];
    tool_call_id?: string | null;
    created_at?: number;
  }): ChatMessage {
    const id = generateId('msg');
    const now = input.created_at ?? Date.now();
    const contentTokens = tokenizeForFts(input.content);
    const tokenEst = estimateTokens(
      input.content + (input.tool_calls ? JSON.stringify(input.tool_calls) : ''),
    );

    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO messages (
            id, conversation_id, role, content, content_tokens,
            tool_calls_json, tool_actions_json, tool_call_id, token_estimate, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.conversation_id,
          input.role,
          input.content,
          contentTokens,
          input.tool_calls ? JSON.stringify(input.tool_calls) : null,
          input.tool_actions && input.tool_actions.length > 0
            ? JSON.stringify(input.tool_actions)
            : null,
          input.tool_call_id ?? null,
          tokenEst,
          now,
        );

      if (input.role === 'user' || input.role === 'assistant') {
        if (contentTokens) {
          this.db
            .prepare(
              'INSERT INTO messages_fts (message_id, conversation_id, content_tokens) VALUES (?, ?, ?)',
            )
            .run(id, input.conversation_id, contentTokens);
        }
      }

      this.db
        .prepare('UPDATE conversations SET updated_at = ? WHERE id = ?')
        .run(now, input.conversation_id);
    });

    return this.getMessageById(id)!;
  }

  getMessageById(id: string): ChatMessage | null {
    const row = this.db
      .prepare('SELECT * FROM messages WHERE id = ?')
      .get(id) as MessageRow | undefined;
    return row ? mapMessage(row) : null;
  }

  listMessages(conversationId: string, options?: { afterId?: string | null; limit?: number }): ChatMessage[] {
    const limit = options?.limit ?? 500;
    if (options?.afterId) {
      const anchor = this.getMessageById(options.afterId);
      if (anchor) {
        const rows = this.db
          .prepare(
            `SELECT * FROM messages
             WHERE conversation_id = ? AND (created_at > ? OR (created_at = ? AND id > ?))
             ORDER BY created_at ASC, id ASC LIMIT ?`,
          )
          .all(
            conversationId,
            anchor.created_at,
            anchor.created_at,
            anchor.id,
            limit,
          ) as unknown as MessageRow[];
        return rows.map(mapMessage);
      }
    }
    const rows = this.db
      .prepare(
        'SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, id ASC LIMIT ?',
      )
      .all(conversationId, limit) as unknown as MessageRow[];
    return rows.map(mapMessage);
  }

  /**
   * Returns a message plus +/- radius surrounding user/assistant messages for SAG-Mem context expansion.
   */
  getMessageWindow(messageId: string, radius = 1): ChatMessage[] {
    const target = this.getMessageById(messageId);
    if (!target) return [];
    const all = this.db
      .prepare(
        `SELECT * FROM messages
         WHERE conversation_id = ? AND role IN ('user', 'assistant')
         ORDER BY created_at ASC, id ASC`,
      )
      .all(target.conversation_id) as unknown as MessageRow[];
    const idx = all.findIndex((m) => m.id === messageId);
    if (idx === -1) return [target];
    const start = Math.max(0, idx - radius);
    const end = Math.min(all.length, idx + radius + 1);
    return all.slice(start, end).map(mapMessage);
  }

  searchMessagesFts(
    query: string,
    options?: { limit?: number; excludeConversationId?: string; fromTime?: number; toTime?: number },
  ): MessageSearchHit[] {
    const matchQuery = buildFtsMatchQuery(query, 'OR');
    if (!matchQuery) return [];
    const limit = options?.limit ?? 12;

    const conditions: string[] = ['messages_fts MATCH ?'];
    const params: Array<string | number> = [matchQuery];

    if (options?.excludeConversationId) {
      conditions.push('m.conversation_id != ?');
      params.push(options.excludeConversationId);
    }
    if (options?.fromTime !== undefined) {
      conditions.push('m.created_at >= ?');
      params.push(options.fromTime);
    }
    if (options?.toTime !== undefined) {
      conditions.push('m.created_at <= ?');
      params.push(options.toTime);
    }
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT m.*, bm25(messages_fts) AS rank_score
         FROM messages_fts
         JOIN messages m ON m.id = messages_fts.message_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY rank_score ASC
         LIMIT ?`,
      )
      .all(...params) as unknown as Array<MessageRow & { rank_score: number }>;

    return rows.map((row) => ({
      message: mapMessage(row),
      score: Math.abs(row.rank_score),
    }));
  }

  listConversationsNeedingConsolidation(idleBeforeMs: number, limit = 5): Conversation[] {
    const rows = this.db
      .prepare(
        `SELECT c.*
         FROM conversations c
         WHERE c.updated_at <= ?
           AND EXISTS (
             SELECT 1 FROM messages m
             WHERE m.conversation_id = c.id
               AND m.role IN ('user', 'assistant')
               AND (
                 c.last_consolidated_msg_id IS NULL
                 OR m.created_at > (SELECT created_at FROM messages WHERE id = c.last_consolidated_msg_id)
               )
           )
         ORDER BY c.updated_at ASC
         LIMIT ?`,
      )
      .all(idleBeforeMs, limit) as unknown as ConversationRow[];
    return rows.map(mapConversation);
  }
}
