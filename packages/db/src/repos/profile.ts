import {
  PROFILE_SECTION_LABELS,
  type ProfileEntry,
  type ProfileSectionKey,
  type ProfileTrustLevel,
  type UserProfileSection,
  estimateTokens,
} from '@milo/shared';
import type { SqliteClient } from '../sqlite.js';

interface ProfileRow {
  section: ProfileSectionKey;
  content_json: string;
  trust_level: ProfileTrustLevel;
  version: number;
  updated_at: number;
}

function mapRow(row: ProfileRow): UserProfileSection {
  return {
    section: row.section,
    entries: JSON.parse(row.content_json) as ProfileEntry[],
    trust_level: row.trust_level,
    version: row.version,
    updated_at: row.updated_at,
  };
}

export class ProfileRepo {
  constructor(private readonly db: SqliteClient) {}

  getSection(section: ProfileSectionKey): UserProfileSection | null {
    const row = this.db
      .prepare('SELECT * FROM user_profile WHERE section = ?')
      .get(section) as ProfileRow | undefined;
    return row ? mapRow(row) : null;
  }

  getAllSections(): UserProfileSection[] {
    const rows = this.db
      .prepare('SELECT * FROM user_profile ORDER BY section ASC')
      .all() as unknown as ProfileRow[];
    return rows.map(mapRow);
  }

  upsertSection(
    section: ProfileSectionKey,
    entries: ProfileEntry[],
    trustLevel: ProfileTrustLevel = 'inferred',
  ): UserProfileSection {
    const now = Date.now();
    const existing = this.getSection(section);

    // Trust guardrail: inferred updates must not silently downgrade user_explicit trust
    const effectiveTrust: ProfileTrustLevel =
      existing?.trust_level === 'user_explicit' && trustLevel === 'inferred'
        ? 'user_explicit'
        : trustLevel;

    const normalized = entries.map((e) => ({
      key: e.key.trim(),
      value: e.value.trim(),
      updated_at: e.updated_at ?? now,
    }));

    if (existing) {
      this.db
        .prepare(
          `UPDATE user_profile
           SET content_json = ?, trust_level = ?, version = version + 1, updated_at = ?
           WHERE section = ?`,
        )
        .run(JSON.stringify(normalized), effectiveTrust, now, section);
    } else {
      this.db
        .prepare(
          `INSERT INTO user_profile (section, content_json, trust_level, version, updated_at)
           VALUES (?, ?, ?, 1, ?)`,
        )
        .run(section, JSON.stringify(normalized), effectiveTrust, now);
    }
    return this.getSection(section)!;
  }

  deleteSection(section: ProfileSectionKey): boolean {
    const res = this.db.prepare('DELETE FROM user_profile WHERE section = ?').run(section);
    return Number(res.changes) > 0;
  }

  renderMarkdown(maxTokens = 1000): { markdown: string; tokenEstimate: number } {
    const sections = this.getAllSections();
    if (sections.length === 0) {
      return { markdown: '（暂无核心画像，将随日常对话逐步了解用户）', tokenEstimate: 20 };
    }

    const order: ProfileSectionKey[] = [
      'identity',
      'preferences',
      'routines',
      'relationships',
      'goals',
    ];
    const byKey = new Map(sections.map((s) => [s.section, s]));

    const lines: string[] = [];
    let currentTokens = 0;

    for (const key of order) {
      const sec = byKey.get(key);
      if (!sec || sec.entries.length === 0) continue;
      const header = `### ${PROFILE_SECTION_LABELS[key]}`;
      const headerTokens = estimateTokens(header);
      if (currentTokens + headerTokens > maxTokens) break;

      const sectionLines: string[] = [header];
      currentTokens += headerTokens;

      for (const entry of sec.entries) {
        const line = `- **${entry.key}**：${entry.value}`;
        const t = estimateTokens(line);
        if (currentTokens + t > maxTokens) break;
        sectionLines.push(line);
        currentTokens += t;
      }

      if (sectionLines.length > 1) {
        lines.push(...sectionLines);
      }
    }

    const markdown = lines.join('\n');
    return { markdown, tokenEstimate: estimateTokens(markdown) };
  }
}
