import type { MiloDb } from '@milo/db';
import {
  type ProfileEntry,
  type ProfileSectionKey,
  type TrustLevel,
  type UserProfileSection,
  estimateTokens,
} from '@milo/shared';

export class ProfileManager {
  constructor(private readonly db: MiloDb) {}

  getAll(): UserProfileSection[] {
    return this.db.profile.getAllSections();
  }

  renderForPrompt(maxTokens = 1000): { markdown: string; tokenEstimate: number } {
    return this.db.profile.renderMarkdown(maxTokens);
  }

  /**
   * Merges entries into a profile section while enforcing trust guardrails:
   * external/untrusted sources are strictly forbidden from mutating L1 profile.
   */
  mergeEntries(
    section: ProfileSectionKey,
    incoming: ProfileEntry[],
    trustLevel: TrustLevel,
    maxSectionTokens = 250,
  ): UserProfileSection | null {
    if (trustLevel === 'external') {
      return null;
    }

    const existing = this.db.profile.getSection(section);
    const mergedMap = new Map<string, ProfileEntry>();
    for (const entry of existing?.entries ?? []) {
      mergedMap.set(entry.key.toLowerCase(), entry);
    }
    const now = Date.now();
    for (const entry of incoming) {
      mergedMap.set(entry.key.toLowerCase(), {
        key: entry.key.trim(),
        value: entry.value.trim(),
        updated_at: now,
      });
    }

    // Keep most recently updated entries within token budget
    const sorted = [...mergedMap.values()].sort(
      (a, b) => (b.updated_at ?? 0) - (a.updated_at ?? 0),
    );
    const bounded: ProfileEntry[] = [];
    let tokens = 0;
    for (const entry of sorted) {
      const t = estimateTokens(`${entry.key}: ${entry.value}`);
      if (tokens + t > maxSectionTokens && bounded.length > 0) continue;
      bounded.push(entry);
      tokens += t;
    }

    return this.db.profile.upsertSection(section, bounded, trustLevel);
  }

  replaceSection(
    section: ProfileSectionKey,
    entries: ProfileEntry[],
    trustLevel: 'user_explicit' | 'inferred' = 'user_explicit',
  ): UserProfileSection {
    return this.db.profile.upsertSection(section, entries, trustLevel);
  }
}
