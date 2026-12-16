import { afterEach, describe, expect, it } from 'vitest';
import { type MiloDb, createMiloDb, tokenizeForFts } from './index.js';

describe('@milo/db', () => {
  let db: MiloDb;

  afterEach(() => {
    db?.close();
  });

  it('tokenizes Chinese + Latin text with bigrams and recalls via FTS5', () => {
    db = createMiloDb(':memory:');
    expect(tokenizeForFts('老王推荐的日料店叫松屋')).toContain('日料');

    const conv = db.conversations.create('美食聊天');
    const m1 = db.conversations.addMessage({
      conversation_id: conv.id,
      role: 'user',
      content: '上周老王推荐了静安寺那家叫做鮨一的日料店',
    });
    db.conversations.addMessage({
      conversation_id: conv.id,
      role: 'assistant',
      content: '好的，我记住了静安寺的鮨一日料店。',
    });

    const hits = db.conversations.searchMessagesFts('日料店 静安寺');
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits.map((h) => h.message.id)).toContain(m1.id);

    const exactHits = db.conversations.searchMessagesFts('老王 鮨一');
    expect(exactHits[0].message.id).toBe(m1.id);

    const win = db.conversations.getMessageWindow(m1.id, 1);
    expect(win).toHaveLength(2);
  });

  it('supports bi-temporal memory superseding and trust guardrails on L1 profile', () => {
    db = createMiloDb(':memory:');
    const oldMem = db.memories.create({
      category: 'preference',
      content: '每天下午喝一杯冰美式咖啡',
      trust_level: 'inferred',
      importance: 0.7,
    });

    const res = db.memories.supersede(oldMem.id, {
      category: 'preference',
      content: '最近戒咖啡了，下午喝咖啡容易失眠',
      trust_level: 'user_explicit',
      importance: 0.9,
    });

    expect(res?.old.status).toBe('superseded');
    expect(res?.old.superseded_by).toBe(res?.created.id);
    expect(res?.old.valid_until).not.toBeNull();

    const activeHits = db.memories.searchFts('咖啡');
    expect(activeHits).toHaveLength(1);
    expect(activeHits[0].memory.id).toBe(res?.created.id);

    // L1 trust guardrail
    db.profile.upsertSection('preferences', [{ key: '饮品', value: '不喝咖啡' }], 'user_explicit');
    const updated = db.profile.upsertSection(
      'preferences',
      [{ key: '饮品', value: '不喝咖啡，控糖' }],
      'inferred',
    );
    expect(updated.trust_level).toBe('user_explicit');
  });

  it('claims due triggers atomically without double-firing', () => {
    db = createMiloDb(':memory:');
    const now = Date.now();
    const { item } = db.items.upsert({
      type: 'event',
      title: '产品需求评审',
      start_at: now + 900_000,
      props: { location: '3F 会议室' },
    });

    const trg = db.triggers.create({
      item_id: item.id,
      title: '15分钟后开会：产品需求评审',
      trigger_at: now - 1000,
    });

    const firstClaim = db.triggers.claimDueTriggers(now);
    expect(firstClaim).toHaveLength(1);
    expect(firstClaim[0].id).toBe(trg.id);
    expect(firstClaim[0].status).toBe('triggered');

    // Second claim must be idempotent
    const secondClaim = db.triggers.claimDueTriggers(now + 1000);
    expect(secondClaim).toHaveLength(0);

    // Snooze and re-claim later
    db.triggers.applyAction(trg.id, { action: 'snooze', snooze_minutes: 10 });
    expect(db.triggers.claimDueTriggers(now + 5 * 60_000)).toHaveLength(0);
    expect(db.triggers.claimDueTriggers(now + 11 * 60_000)).toHaveLength(1);
  });
});
