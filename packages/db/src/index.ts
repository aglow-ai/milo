import { runMigrations } from './migrations/index.js';
import { ConversationsRepo } from './repos/conversations.js';
import { ItemsRepo } from './repos/items.js';
import { MemoriesRepo } from './repos/memories.js';
import { ProfileRepo } from './repos/profile.js';
import { SettingsRepo } from './repos/settings.js';
import { TriggersRepo } from './repos/triggers.js';
import { SqliteClient } from './sqlite.js';

export * from './sqlite.js';
export * from './fts/tokenizer.js';
export * from './migrations/index.js';
export * from './repos/conversations.js';
export * from './repos/profile.js';
export * from './repos/memories.js';
export * from './repos/items.js';
export * from './repos/triggers.js';
export * from './repos/settings.js';

export interface MiloDb {
  client: SqliteClient;
  conversations: ConversationsRepo;
  profile: ProfileRepo;
  memories: MemoriesRepo;
  items: ItemsRepo;
  triggers: TriggersRepo;
  settings: SettingsRepo;
  close(): void;
}

export function createMiloDb(dbPath: string): MiloDb {
  const client = new SqliteClient(dbPath);
  runMigrations(client);

  return {
    client,
    conversations: new ConversationsRepo(client),
    profile: new ProfileRepo(client),
    memories: new MemoriesRepo(client),
    items: new ItemsRepo(client),
    triggers: new TriggersRepo(client),
    settings: new SettingsRepo(client),
    close: () => client.close(),
  };
}
