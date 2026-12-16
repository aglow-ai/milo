import { afterEach, describe, expect, it } from 'vitest';
import { type MiloDb, createMiloDb } from '@milo/db';
import { DEFAULT_APP_SETTINGS, type Trigger } from '@milo/shared';
import { type NotificationChannel, SchedulerEngine } from './index.js';

describe('@milo/scheduler', () => {
  let db: MiloDb;

  afterEach(() => db?.close());

  it('fires recurring RRULE triggers and spawns the next occurrence', async () => {
    db = createMiloDb(':memory:');
    const now = Date.parse('2026-12-16T09:00:00+08:00');
    const delivered: string[] = [];

    const mockMac: NotificationChannel = {
      type: 'macos',
      async send(payload) {
        delivered.push(payload.body);
      },
    };

    db.triggers.create({
      title: '每日晨间复盘',
      trigger_at: now - 1000,
      rrule: 'FREQ=DAILY;INTERVAL=1',
    });

    const engine = new SchedulerEngine(db, () => DEFAULT_APP_SETTINGS, {
      customChannels: [mockMac],
    });
    const firedEvents: Trigger[] = [];
    engine.on('reminder_fired', (t) => firedEvents.push(t));

    const claimed = await engine.tick(now, false);
    expect(claimed).toHaveLength(1);
    expect(firedEvents).toHaveLength(1);
    expect(delivered).toHaveLength(1);

    // Next day's pending occurrence should be created automatically
    const pending = db.triggers.list({ status: 'pending' });
    expect(pending).toHaveLength(1);
    expect(pending[0].trigger_at).toBeGreaterThan(now);
  });

  it('aggregates multiple missed reminders into a single catchup event on startup', async () => {
    db = createMiloDb(':memory:');
    const now = Date.now();
    db.triggers.create({ title: '错过的提醒 A', trigger_at: now - 60_000 });
    db.triggers.create({ title: '错过的提醒 B', trigger_at: now - 30_000 });

    const delivered: string[] = [];
    const mockMac: NotificationChannel = {
      type: 'macos',
      async send(payload) {
        delivered.push(payload.title);
      },
    };

    const engine = new SchedulerEngine(db, () => DEFAULT_APP_SETTINGS, {
      customChannels: [mockMac],
    });
    const catchupBatches: Trigger[][] = [];
    engine.on('reminder_catchup', (batch) => catchupBatches.push(batch));

    await engine.tick(now, true);
    expect(catchupBatches).toHaveLength(1);
    expect(catchupBatches[0]).toHaveLength(2);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toContain('2 条错过');
  });
});
