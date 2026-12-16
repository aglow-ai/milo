import { Link } from 'react-router';
import { Bell, Calendar, Check, CheckCircle2, Circle, Clock } from 'lucide-react';
import type { Item, Trigger } from '@milo/shared';
import { formatDateTimeShort } from '../../lib/format.js';

interface TodayGlancePanelProps {
  events: Item[];
  tasks: Item[];
  triggers: Trigger[];
  onQuickCreate: () => void;
  onToggleTask: (task: Item) => void;
  onAckTrigger: (trg: Trigger) => void;
}

export function TodayGlancePanel({
  events,
  tasks,
  triggers,
  onQuickCreate,
  onToggleTask,
  onAckTrigger,
}: TodayGlancePanelProps) {
  return (
    <aside
      className="hidden md:flex w-[280px] xl:w-[300px] shrink-0 flex-col border-l overflow-y-auto p-4 space-y-5"
      style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[11.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            今日一览
          </p>
          <p className="text-[15px] font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
            {new Date().toLocaleDateString('zh-CN', {
              month: 'long',
              day: 'numeric',
              weekday: 'short',
            })}
          </p>
        </div>
        <button
          type="button"
          onClick={onQuickCreate}
          className="rounded-lg border px-2.5 py-1 text-[12px] font-medium transition hover:opacity-80 cursor-pointer"
          style={{
            background: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          + 记录
        </button>
      </div>

      {/* Upcoming Schedule */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            <Calendar className="w-3.5 h-3.5" style={{ color: 'var(--indigo)' }} />
            近期日程 ({events.length})
          </span>
          <Link to="/schedule" className="text-[11.5px] hover:underline no-underline" style={{ color: 'var(--accent)' }}>
            全部
          </Link>
        </div>
        {events.length === 0 ? (
          <div
            className="rounded-xl border border-dashed p-3 text-center text-[12px]"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
          >
            暂无近期日程
          </div>
        ) : (
          <div className="space-y-1.5">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="rounded-xl border px-3 py-2"
                style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <p className="truncate text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  {ev.title}
                </p>
                <p className="mt-0.5 text-[11.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {formatDateTimeShort(ev.start_at)}
                  {(ev.props as { location?: string })?.location
                    ? ` · ${(ev.props as { location?: string }).location}`
                    : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Urgent Tasks */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            <CheckCircle2 className="w-3.5 h-3.5" style={{ color: 'var(--emerald)' }} />
            待办任务 ({tasks.length})
          </span>
          <Link to="/schedule/tasks" className="text-[11.5px] hover:underline no-underline" style={{ color: 'var(--accent)' }}>
            全部
          </Link>
        </div>
        {tasks.length === 0 ? (
          <div
            className="rounded-xl border border-dashed p-3 text-center text-[12px]"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
          >
            待办已全部清空
          </div>
        ) : (
          <div className="space-y-1.5">
            {tasks.map((t) => (
              <div
                key={t.id}
                className="flex items-start gap-2.5 rounded-xl border px-3 py-2"
                style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <button
                  type="button"
                  onClick={() => onToggleTask(t)}
                  className="mt-0.5 shrink-0 cursor-pointer"
                  style={{
                    color:
                      t.priority === 1
                        ? 'var(--crimson)'
                        : t.priority === 2
                          ? 'var(--amber)'
                          : 'var(--text-muted)',
                  }}
                  aria-label="完成任务"
                >
                  <Circle className="w-4 h-4" />
                </button>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium leading-snug" style={{ color: 'var(--text-primary)' }}>
                    {t.title}
                  </p>
                  {t.due_at && (
                    <p className="mt-0.5 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      截止 {formatDateTimeShort(t.due_at)}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Active Reminders */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            <Bell className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            近期提醒 ({triggers.length})
          </span>
          <Link to="/schedule/reminders" className="text-[11.5px] hover:underline no-underline" style={{ color: 'var(--accent)' }}>
            全部
          </Link>
        </div>
        {triggers.length === 0 ? (
          <div
            className="rounded-xl border border-dashed p-3 text-center text-[12px]"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
          >
            暂无待触发提醒
          </div>
        ) : (
          <div className="space-y-1.5">
            {triggers.map((trg) => (
              <div
                key={trg.id}
                className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
                style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    {trg.title}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    <Clock className="w-3 h-3" />
                    {formatDateTimeShort(trg.snoozed_until ?? trg.trigger_at)}
                  </p>
                </div>
                {trg.status === 'triggered' && (
                  <button
                    type="button"
                    onClick={() => onAckTrigger(trg)}
                    className="rounded-lg p-1.5 text-white cursor-pointer"
                    style={{ background: 'var(--accent)' }}
                    title="知道了"
                  >
                    <Check className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
