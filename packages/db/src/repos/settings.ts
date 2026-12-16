import {
  type AppSettings,
  AppSettingsSchema,
  DEFAULT_APP_SETTINGS,
  DEFAULT_TOOLS_SETTINGS,
} from '@milo/shared';
import type { SqliteClient } from '../sqlite.js';

const APP_SETTINGS_KEY = 'app_settings';

export class SettingsRepo {
  constructor(private readonly db: SqliteClient) {}

  getRaw<T = unknown>(key: string): T | null {
    const row = this.db
      .prepare('SELECT value_json FROM settings WHERE key = ?')
      .get(key) as { value_json: string } | undefined;
    return row ? (JSON.parse(row.value_json) as T) : null;
  }

  setRaw(key: string, value: unknown): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), now);
  }

  getAppSettings(): AppSettings {
    const stored = this.getRaw<Partial<AppSettings>>(APP_SETTINGS_KEY);
    if (!stored) {
      return structuredClone(DEFAULT_APP_SETTINGS);
    }
    return AppSettingsSchema.parse({
      ...DEFAULT_APP_SETTINGS,
      ...stored,
      notifications: {
        ...DEFAULT_APP_SETTINGS.notifications,
        ...(stored.notifications ?? {}),
      },
      contextBudget: {
        ...DEFAULT_APP_SETTINGS.contextBudget,
        ...(stored.contextBudget ?? {}),
      },
      tools: {
        ...DEFAULT_TOOLS_SETTINGS,
        ...(stored.tools ?? {}),
        web: {
          ...DEFAULT_TOOLS_SETTINGS.web,
          ...(stored.tools?.web ?? {}),
        },
        mcpServers: stored.tools?.mcpServers ?? DEFAULT_TOOLS_SETTINGS.mcpServers,
        disabledCoreTools: stored.tools?.disabledCoreTools ?? DEFAULT_TOOLS_SETTINGS.disabledCoreTools,
      },
    });
  }

  updateAppSettings(patch: Partial<AppSettings>): AppSettings {
    const current = this.getAppSettings();
    const merged = AppSettingsSchema.parse({
      ...current,
      ...patch,
      notifications: {
        ...current.notifications,
        ...(patch.notifications ?? {}),
      },
      contextBudget: {
        ...current.contextBudget,
        ...(patch.contextBudget ?? {}),
      },
      tools: {
        ...current.tools,
        ...(patch.tools ?? {}),
        web: {
          ...current.tools.web,
          ...(patch.tools?.web ?? {}),
        },
        mcpServers: patch.tools?.mcpServers ?? current.tools.mcpServers,
        disabledCoreTools: patch.tools?.disabledCoreTools ?? current.tools.disabledCoreTools,
      },
    });
    this.setRaw(APP_SETTINGS_KEY, merged);
    return merged;
  }
}
