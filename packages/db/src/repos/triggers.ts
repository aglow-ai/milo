import {
  type CreateTriggerInput,
  type NotificationChannelType,
  type Trigger,
  type TriggerAction,
  type TriggerKind,
  type TriggerStatus,
  generateId,
} from '@milo/shared';
import type { SqliteClient } from '../sqlite.js';

interface TriggerRow {
  id: string;
  item_id: string | null;
  kind: TriggerKind;
  title: string;
  trigger_at: number;
  rrule: string | null;
  status: TriggerStatus;
  snoozed_until: number | null;
  channels_json: string;
  payload_json: string;
  last_fired_at: number | null;
  created_at: number;
}

function mapTrigger(row: TriggerRow): Trigger {
  return {
    id: row.id,
    item_id: row.item_id,
    kind: row.kind,
    title: row.title,
    trigger_at: row.trigger_at,
    rrule: row.rrule,
    status: row.status,
    snoozed_until: row.snoozed_until,
    channels: JSON.parse(row.channels_json) as NotificationChannelType[],
    payload: JSON.parse(row.payload_json) as Record<string, unknown>,
    last_fired_at: row.last_fired_at,
    created_at: row.created_at,
  };
}

export class TriggersRepo {
  constructor(private readonly db: SqliteClient) {}

  create(input: CreateTriggerInput): Trigger {
    const id = generateId('trg');
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO triggers (
          id, item_id, kind, title, trigger_at, rrule, status,
          channels_json, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
      )
      .run(
        id,
        input.item_id ?? null,
        input.kind ?? 'reminder',
        input.title,
        input.trigger_at,
        input.rrule ?? null,
        JSON.stringify(input.channels ?? ['in_app', 'browser', 'macos']),
        JSON.stringify(input.payload ?? {}),
        now,
      );
    return this.getById(id)!;
  }

  getById(id: string): Trigger | null {
    const row = this.db
      .prepare('SELECT * FROM triggers WHERE id = ?')
      .get(id) as TriggerRow | undefined;
    return row ? mapTrigger(row) : null;
  }

  list(options?: {
    status?: TriggerStatus | TriggerStatus[] | 'all';
    kind?: TriggerKind;
    itemId?: string;
    fromTime?: number;
    toTime?: number;
    limit?: number;
  }): Trigger[] {
    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (options?.status && options.status !== 'all') {
      const statuses = Array.isArray(options.status) ? options.status : [options.status];
      conditions.push(`status IN (${statuses.map(() => '?').join(',')})`);
      params.push(...statuses);
    } else if (!options?.status) {
      conditions.push("status NOT IN ('cancelled', 'dismissed')");
    }

    if (options?.kind) {
      conditions.push('kind = ?');
      params.push(options.kind);
    }
    if (options?.itemId) {
      conditions.push('item_id = ?');
      params.push(options.itemId);
    }
    if (options?.fromTime !== undefined) {
      conditions.push('COALESCE(snoozed_until, trigger_at) >= ?');
      params.push(options.fromTime);
    }
    if (options?.toTime !== undefined) {
      conditions.push('COALESCE(snoozed_until, trigger_at) <= ?');
      params.push(options.toTime);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(options?.limit ?? 100);

    const rows = this.db
      .prepare(
        `SELECT * FROM triggers
         ${where}
         ORDER BY COALESCE(snoozed_until, trigger_at) ASC
         LIMIT ?`,
      )
      .all(...params) as unknown as TriggerRow[];
    return rows.map(mapTrigger);
  }

  /**
   * Atomically claims all due pending/snoozed triggers and transitions them to 'triggered'
   * so concurrent or repeated ticks can never double-fire a reminder.
   */
  claimDueTriggers(nowMs: number): Trigger[] {
    return this.db.transaction(() => {
      const dueRows = this.db
        .prepare(
          `SELECT * FROM triggers
           WHERE (status = 'pending' AND trigger_at <= ?)
              OR (status = 'snoozed' AND snoozed_until IS NOT NULL AND snoozed_until <= ?)
           ORDER BY COALESCE(snoozed_until, trigger_at) ASC`,
        )
        .all(nowMs, nowMs) as unknown as TriggerRow[];

      if (dueRows.length === 0) return [];

      const updateStmt = this.db.prepare(
        `UPDATE triggers
         SET status = 'triggered', last_fired_at = ?, snoozed_until = NULL
         WHERE id = ?`,
      );
      for (const row of dueRows) {
        updateStmt.run(nowMs, row.id);
      }

      return dueRows.map((row) =>
        mapTrigger({
          ...row,
          status: 'triggered',
          last_fired_at: nowMs,
          snoozed_until: null,
        }),
      );
    });
  }

  applyAction(id: string, input: TriggerAction): Trigger | null {
    const existing = this.getById(id);
    if (!existing) return null;

    const now = Date.now();
    switch (input.action) {
      case 'ack':
        this.db.prepare("UPDATE triggers SET status = 'acknowledged' WHERE id = ?").run(id);
        break;
      case 'dismiss':
        this.db.prepare("UPDATE triggers SET status = 'dismissed' WHERE id = ?").run(id);
        break;
      case 'cancel':
        this.db.prepare("UPDATE triggers SET status = 'cancelled' WHERE id = ?").run(id);
        break;
      case 'snooze': {
        const minutes = input.snooze_minutes ?? 10;
        const nextMs = now + minutes * 60 * 1000;
        this.db
          .prepare("UPDATE triggers SET status = 'snoozed', snoozed_until = ? WHERE id = ?")
          .run(nextMs, id);
        break;
      }
    }
    return this.getById(id);
  }

  cancelForItem(itemId: string): number {
    const res = this.db
      .prepare(
        "UPDATE triggers SET status = 'cancelled' WHERE item_id = ? AND status IN ('pending', 'snoozed')",
      )
      .run(itemId);
    return Number(res.changes);
  }

  delete(id: string): boolean {
    const res = this.db.prepare('DELETE FROM triggers WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }
}
