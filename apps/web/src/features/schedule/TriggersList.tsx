import { Bell, Check, Clock, Repeat, Trash2 } from 'lucide-react';
import type { Trigger } from '@milo/shared';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { formatDateTimeShort } from '../../lib/format.js';

interface TriggersListProps {
  triggers: Trigger[];
  onCreate: () => void;
  onAction: (id: string, action: 'ack' | 'snooze' | 'dismiss' | 'cancel', snoozeMinutes?: number) => void;
}

const STATUS_BADGES = {
  pending: { label: '待触发', color: 'var(--indigo)', bg: 'var(--indigo-soft)' },
  triggered: { label: '已触发 · 待确认', color: 'var(--accent)', bg: 'var(--accent-soft)' },
  snoozed: { label: '已推迟', color: 'var(--amber)', bg: 'var(--amber-soft)' },
  acknowledged: { label: '已确认', color: 'var(--emerald)', bg: 'var(--emerald-soft)' },
  dismissed: { label: '已忽略', color: 'var(--text-muted)', bg: 'var(--bg-subtle)' },
  cancelled: { label: '已取消', color: 'var(--text-muted)', bg: 'var(--bg-subtle)' },
};

export function TriggersList({ triggers, onCreate, onAction }: TriggersListProps) {
  if (triggers.length === 0) {
    return (
      <EmptyState
        icon={Bell}
        title="暂无提醒触发器"
        desc="支持一次性提醒与每天/工作日/每周周期提醒，关闭网页也能通过 macOS 原生通知送达。"
        actionLabel="新建提醒"
        onAction={onCreate}
      />
    );
  }

  return (
    <div className="space-y-3">
      {triggers.map((trg) => {
        const badge = STATUS_BADGES[trg.status];
        return (
          <div
            key={trg.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4"
            style={{
              background: 'var(--bg-surface)',
              borderColor: trg.status === 'triggered' ? 'var(--accent)' : 'var(--border-subtle)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                  style={{ background: badge.bg, color: badge.color }}
                >
                  {badge.label}
                </span>
                <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {trg.title}
                </h3>
              </div>
              <div
                className="mt-1.5 flex flex-wrap items-center gap-3 text-[12px] tabular-nums"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {formatDateTimeShort(trg.snoozed_until ?? trg.trigger_at)}
                </span>
                {trg.rrule && (
                  <span className="inline-flex items-center gap-1">
                    <Repeat className="w-3.5 h-3.5" />
                    {trg.rrule}
                  </span>
                )}
              </div>
            </div>

            {trg.status !== 'acknowledged' && trg.status !== 'cancelled' && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onAction(trg.id, 'ack')}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-white cursor-pointer"
                  style={{ background: 'var(--accent)' }}
                >
                  <Check className="w-3.5 h-3.5" />
                  知道了
                </button>
                <button
                  type="button"
                  onClick={() => onAction(trg.id, 'snooze', 10)}
                  className="rounded-lg border px-2.5 py-1.5 text-[12px] font-medium cursor-pointer"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  +10m
                </button>
                <button
                  type="button"
                  onClick={() => onAction(trg.id, 'snooze', 60)}
                  className="rounded-lg border px-2.5 py-1.5 text-[12px] font-medium cursor-pointer"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  +1h
                </button>
                <button
                  type="button"
                  onClick={() => onAction(trg.id, 'cancel')}
                  className="rounded-lg p-1.5 opacity-60 hover:opacity-100 cursor-pointer"
                  style={{ color: 'var(--crimson)' }}
                  title="取消提醒"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
