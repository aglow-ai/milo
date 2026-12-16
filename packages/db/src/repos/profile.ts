import {
  type ProfileEntry,
  type ProfileSectionKey,
  type ProfileTrustLevel,
  type UserProfileSection,
  estimateTokens,
  getProfileSectionLabel,
  normalizeProfileSectionName,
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
    section: getProfileSectionLabel(row.section),
    entries: JSON.parse(row.content_json) as ProfileEntry[],
    trust_level: row.trust_level,
    version: row.version,
    updated_at: row.updated_at,
  };
}

export class ProfileRepo {
  constructor(private readonly db: SqliteClient) {}

  getSection(section: ProfileSectionKey): UserProfileSection | null {
    const normalized = normalizeProfileSectionName(section);
    const row = this.db
      .prepare('SELECT * FROM user_profile WHERE section = ?')
      .get(normalized) as ProfileRow | undefined;
    return row ? mapRow(row) : null;
  }

  getAllSections(): UserProfileSection[] {
    const rows = this.db
      .prepare('SELECT * FROM user_profile ORDER BY updated_at DESC, section ASC')
      .all() as unknown as ProfileRow[];
    const mapped = rows.map(mapRow);
    // Keep '基本画像' first when present for natural reading order
    return mapped.sort((a, b) => {
      if (a.section === '基本画像') return -1;
      if (b.section === '基本画像') return 1;
      return b.updated_at - a.updated_at;
    });
  }

  upsertSection(
    section: ProfileSectionKey,
    entries: ProfileEntry[],
    trustLevel: ProfileTrustLevel = 'inferred',
  ): UserProfileSection {
    const normalizedSection = normalizeProfileSectionName(section);
    const now = Date.now();
    const existing = this.getSection(normalizedSection);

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
        .run(JSON.stringify(normalized), effectiveTrust, now, normalizedSection);
    } else {
      this.db
        .prepare(
          `INSERT INTO user_profile (section, content_json, trust_level, version, updated_at)
           VALUES (?, ?, ?, 1, ?)`,
        )
        .run(normalizedSection, JSON.stringify(normalized), effectiveTrust, now);
    }
    return this.getSection(normalizedSection)!;
  }

  renameSection(oldSection: ProfileSectionKey, newSection: ProfileSectionKey): UserProfileSection | null {
    const from = normalizeProfileSectionName(oldSection);
    const to = normalizeProfileSectionName(newSection);
    const source = this.getSection(from);
    if (!source) return null;
    if (from === to) return source;

    const target = this.getSection(to);
    return this.db.transaction(() => {
      if (target) {
        const mergedMap = new Map<string, ProfileEntry>();
        for (const e of target.entries) mergedMap.set(e.key.toLowerCase(), e);
        for (const e of source.entries) mergedMap.set(e.key.toLowerCase(), e);
        const trust: ProfileTrustLevel =
          source.trust_level === 'user_explicit' || target.trust_level === 'user_explicit'
            ? 'user_explicit'
            : 'inferred';
        this.upsertSection(to, [...mergedMap.values()], trust);
        this.deleteSection(from);
      } else {
        this.db
          .prepare('UPDATE user_profile SET section = ?, updated_at = ? WHERE section = ?')
          .run(to, Date.now(), from);
      }
      return this.getSection(to)!;
    });
  }

  deleteSection(section: ProfileSectionKey): boolean {
    const normalized = normalizeProfileSectionName(section);
    const res = this.db.prepare('DELETE FROM user_profile WHERE section = ?').run(normalized);
    return Number(res.changes) > 0;
  }

  renderMarkdown(maxTokens = 1000): { markdown: string; tokenEstimate: number } {
    const sections = this.getAllSections();
    if (sections.length === 0) {
      return { markdown: '（暂无核心画像，将随日常对话逐步了解用户）', tokenEstimate: 0 };
    }

    const lines: string[] = [];
    let currentTokens = 0;

    for (const sec of sections) {
      if (sec.entries.length === 0) continue;
      const header = `### ${getProfileSectionLabel(sec.section)}`;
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
