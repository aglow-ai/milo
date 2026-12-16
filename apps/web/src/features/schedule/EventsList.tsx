import { Calendar, Clock, MapPin, Repeat, Trash2 } from 'lucide-react';
import type { Item } from '@milo/shared';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { formatDateTimeShort } from '../../lib/format.js';

interface EventsListProps {
  events: Item[];
  onCreate: () => void;
  onDelete: (item: Item) => void;
}

export function EventsList({ events, onCreate, onDelete }: EventsListProps) {
  if (events.length === 0) {
    return (
      <EmptyState
        icon={Calendar}
        title="还没有安排日程"
        desc="你可以在对话里直接说“明天下午 3 点开需求评审”，或者点击右上角新建日程。"
        actionLabel="新建日程"
        onAction={onCreate}
      />
    );
  }

  return (
    <div className="space-y-3">
      {events.map((ev) => {
        const props = ev.props as { location?: string; rrule?: string };
        return (
          <div
            key={ev.id}
            className="group flex items-start justify-between gap-4 rounded-2xl border p-4 transition"
            style={{
              background: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className="mt-0.5 flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl text-[11px] font-semibold tabular-nums"
                style={{ background: 'var(--indigo-soft)', color: 'var(--indigo)' }}
              >
                {ev.start_at ? (
                  <>
                    <span>{new Date(ev.start_at).getMonth() + 1}月</span>
                    <span className="text-[14px] leading-none">{new Date(ev.start_at).getDate()}</span>
                  </>
                ) : (
                  <Calendar className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {ev.title}
                </h3>
                <div
                  className="mt-1 flex flex-wrap items-center gap-3 text-[12.5px] tabular-nums"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {formatDateTimeShort(ev.start_at)}
                    {ev.end_at
                      ? ` – ${new Date(ev.end_at).toLocaleTimeString('zh-CN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        })}`
                      : ''}
                  </span>
                  {props.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" />
                      {props.location}
                    </span>
                  )}
                  {props.rrule && (
                    <span
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]"
                      style={{ background: 'var(--bg-subtle)' }}
                    >
                      <Repeat className="w-3 h-3" />
                      {props.rrule}
                    </span>
                  )}
                </div>
                {ev.content && (
                  <p className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {ev.content}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDelete(ev)}
              className="opacity-0 group-hover:opacity-75 hover:!opacity-100 rounded-lg p-2 transition cursor-pointer"
              style={{ color: 'var(--crimson)' }}
              title="取消日程"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
