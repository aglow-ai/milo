import { useMemo, useState } from 'react';
import { CheckCircle2, Circle, Clock, Trash2 } from 'lucide-react';
import type { Item } from '@milo/shared';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { formatDateTimeShort } from '../../lib/format.js';

interface TasksListProps {
  allTasks: Item[];
  onCreate: () => void;
  onToggle: (task: Item) => void;
  onDelete: (task: Item) => void;
}

export function TasksList({ allTasks, onCreate, onToggle, onDelete }: TasksListProps) {
  const [filter, setFilter] = useState<'open' | 'p1' | 'done' | 'all'>('open');

  const tasks = useMemo(() => {
    return allTasks.filter((t) => {
      if (filter === 'open') return t.status !== 'done';
      if (filter === 'p1') return t.status !== 'done' && t.priority === 1;
      if (filter === 'done') return t.status === 'done';
      return true;
    });
  }, [allTasks, filter]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5">
        {(
          [
            ['open', '进行中'],
            ['p1', '高优 P1'],
            ['done', '已完成'],
            ['all', '全部'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className="rounded-full border px-3 py-1 text-[12px] font-medium transition cursor-pointer"
            style={{
              background: filter === k ? 'var(--accent-soft)' : 'var(--bg-surface)',
              borderColor: filter === k ? 'var(--accent)' : 'var(--border-subtle)',
              color: filter === k ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {tasks.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="当前筛选下没有任务"
          desc="把想做的事直接告诉 Milo，或者手动添加一条待办任务。"
          actionLabel="新建任务"
          onAction={onCreate}
        />
      ) : (
        tasks.map((task) => {
          const isDone = task.status === 'done';
          const isOverdue = !isDone && task.due_at !== null && task.due_at < Date.now();
          return (
            <div
              key={task.id}
              className="group flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 transition"
              style={{
                background: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                boxShadow: 'var(--shadow-card)',
                opacity: isDone ? 0.68 : 1,
              }}
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onToggle(task)}
                  className="mt-0.5 shrink-0 cursor-pointer"
                  style={{
                    color: isDone
                      ? 'var(--emerald)'
                      : task.priority === 1
                        ? 'var(--crimson)'
                        : task.priority === 2
                          ? 'var(--amber)'
                          : 'var(--text-muted)',
                  }}
                  aria-label="切换任务完成状态"
                >
                  {isDone ? <CheckCircle2 className="w-5 h-5" /> : <Circle className="w-5 h-5" />}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-[14.5px] font-medium ${isDone ? 'line-through' : ''}`}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {task.title}
                    </span>
                    <span
                      className="rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold"
                      style={{
                        background:
                          task.priority === 1
                            ? 'var(--crimson-soft)'
                            : task.priority === 2
                              ? 'var(--amber-soft)'
                              : 'var(--bg-subtle)',
                        color:
                          task.priority === 1
                            ? 'var(--crimson)'
                            : task.priority === 2
                              ? 'var(--amber)'
                              : 'var(--text-secondary)',
                      }}
                    >
                      P{task.priority}
                    </span>
                    {task.due_at && (
                      <span
                        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] tabular-nums"
                        style={{
                          background: isOverdue ? 'var(--crimson-soft)' : 'var(--bg-subtle)',
                          color: isOverdue ? 'var(--crimson)' : 'var(--text-secondary)',
                        }}
                      >
                        <Clock className="w-3 h-3" />
                        {isOverdue ? '已逾期 · ' : '截止 '}
                        {formatDateTimeShort(task.due_at)}
                      </span>
                    )}
                  </div>
                  {task.content && (
                    <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                      {task.content}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDelete(task)}
                className="opacity-0 group-hover:opacity-75 hover:!opacity-100 rounded-lg p-2 transition cursor-pointer"
                style={{ color: 'var(--crimson)' }}
                title="删除任务"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          );
        })
      )}
    </div>
  );
}
