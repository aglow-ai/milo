import type { SqliteClient } from '../sqlite.js';

interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'v1_initial_schema',
    sql: `
      -- 1. Conversations & Messages (lossless full-text archive)
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL DEFAULT '新对话',
        summary TEXT,
        summary_upto_msg_id TEXT,
        last_consolidated_msg_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool', 'system')),
        content TEXT NOT NULL,
        content_tokens TEXT,
        tool_calls_json TEXT,
        tool_actions_json TEXT,
        tool_call_id TEXT,
        token_estimate INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_messages_conv_time ON messages(conversation_id, created_at);

      -- 2. L1 Core User Profile
      CREATE TABLE IF NOT EXISTS user_profile (
        section TEXT PRIMARY KEY,
        content_json TEXT NOT NULL,
        trust_level TEXT NOT NULL DEFAULT 'inferred' CHECK (trust_level IN ('user_explicit', 'inferred')),
        version INTEGER NOT NULL DEFAULT 1,
        updated_at INTEGER NOT NULL
      );

      -- 3. L2 Bi-temporal Atomic Memories
      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        content TEXT NOT NULL,
        content_tokens TEXT,
        provenance TEXT NOT NULL,
        source_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
        trust_level TEXT NOT NULL CHECK (trust_level IN ('user_explicit', 'inferred', 'external')),
        importance REAL NOT NULL DEFAULT 0.5,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'superseded', 'deleted')),
        superseded_by TEXT REFERENCES memories(id) ON DELETE SET NULL,
        valid_from INTEGER NOT NULL,
        valid_until INTEGER,
        access_count INTEGER NOT NULL DEFAULT 0,
        last_accessed_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_memories_active ON memories(status, category, importance DESC);

      -- 4. Unified Action & Entity Primitives (event / task / note / extensible)
      CREATE TABLE IF NOT EXISTS items (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        content_tokens TEXT,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'in_progress', 'done', 'cancelled', 'archived')),
        start_at INTEGER,
        end_at INTEGER,
        due_at INTEGER,
        priority INTEGER NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 3),
        tags_json TEXT NOT NULL DEFAULT '[]',
        props_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_items_type_status ON items(type, status);
      CREATE INDEX IF NOT EXISTS idx_items_time_range ON items(start_at, end_at);
      CREATE INDEX IF NOT EXISTS idx_items_due ON items(due_at, status);

      -- 5. Lightweight Entity/Memory Graph Links
      CREATE TABLE IF NOT EXISTS item_links (
        id TEXT PRIMARY KEY,
        from_kind TEXT NOT NULL CHECK (from_kind IN ('item', 'memory')),
        from_id TEXT NOT NULL,
        to_kind TEXT NOT NULL CHECK (to_kind IN ('item', 'memory')),
        to_id TEXT NOT NULL,
        relation TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_links_from ON item_links(from_kind, from_id);
      CREATE INDEX IF NOT EXISTS idx_links_to ON item_links(to_kind, to_id);

      -- 6. Unified Persistent Scheduler Triggers
      CREATE TABLE IF NOT EXISTS triggers (
        id TEXT PRIMARY KEY,
        item_id TEXT REFERENCES items(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('reminder', 'briefing', 'sleep_consolidate')),
        title TEXT NOT NULL,
        trigger_at INTEGER NOT NULL,
        rrule TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'triggered', 'acknowledged', 'snoozed', 'dismissed', 'cancelled')),
        snoozed_until INTEGER,
        channels_json TEXT NOT NULL DEFAULT '["in_app","browser","macos"]',
        payload_json TEXT NOT NULL DEFAULT '{}',
        last_fired_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_triggers_due ON triggers(status, trigger_at);

      -- 7. Key-Value App Settings
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      -- FTS5 Virtual Indexes (SAG-Mem & Global Search)
      CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
        message_id UNINDEXED,
        conversation_id UNINDEXED,
        content_tokens,
        tokenize = 'unicode61'
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
        memory_id UNINDEXED,
        content_tokens,
        tokenize = 'unicode61'
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(
        item_id UNINDEXED,
        type UNINDEXED,
        content_tokens,
        tokenize = 'unicode61'
      );
    `,
  },
  {
    version: 2,
    name: 'v2_memory_keywords_and_ttl',
    sql: `
      ALTER TABLE memories ADD COLUMN keywords_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE memories ADD COLUMN ttl_kind TEXT NOT NULL DEFAULT 'permanent'
        CHECK (ttl_kind IN ('permanent', 'episodic'));
      CREATE INDEX IF NOT EXISTS idx_memories_ttl ON memories(status, ttl_kind, importance DESC);
    `,
  },
  {
    version: 3,
    name: 'v3_dynamic_profile_sections',
    sql: `
      UPDATE OR IGNORE user_profile SET section = '基本画像' WHERE section = 'identity';
      UPDATE OR IGNORE user_profile SET section = '个人偏好' WHERE section = 'preferences';
      UPDATE OR IGNORE user_profile SET section = '作息与习惯' WHERE section = 'routines';
      UPDATE OR IGNORE user_profile SET section = '重要人物' WHERE section = 'relationships';
      UPDATE OR IGNORE user_profile SET section = '当前目标' WHERE section = 'goals';
    `,
  },
];

export function runMigrations(db: SqliteClient): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations')
    .all() as Array<{ version: number }>;
  const applied = new Set(appliedRows.map((r) => r.version));

  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    db.transaction(() => {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        m.version,
        m.name,
        Date.now(),
      );
    });
  }
}
