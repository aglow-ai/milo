import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  FileText,
  MapPin,
  Plus,
  Repeat,
  Search,
  Trash2,
} from 'lucide-react';
import type { Item, Trigger } from '@milo/shared';
import type { QuickCreateKind } from '../components/QuickCreateModal.js';
import { useToast } from '../components/Toast.js';
import { api } from '../lib/api.js';
import { formatDateTimeShort } from '../lib/format.js';

import type { ScheduleSubTab } from '../lib/router.js';

interface SchedulePageProps {
  subTab: ScheduleSubTab;
  onChangeSubTab: (tab: ScheduleSubTab) => void;
  refreshSignal: number;
  onOpenQuickCreate: (kind: QuickCreateKind) => void;
}

type SubTab = ScheduleSubTab;

export function SchedulePage({
  subTab,
  onChangeSubTab,
  refreshSignal,
  onOpenQuickCreate,
}: SchedulePageProps) {
  const { pushToast } = useToast();
  const tab = subTab;
  const setTab = onChangeSubTab;
  const [items, setItems] = useState<Item[]>([]);
  const [triggers, setTriggers] = useState<Trigger[]>([]);
  const [search, setSearch] = useState('');
  const [taskFilter, setTaskFilter] = useState<'open' | 'p1' | 'done' | 'all'>('open');

  const loadData = useCallback(async () => {
    try {
      const [itemsRes, trgRes] = await Promise.all([
        api.listItems({ status: 'active,in_progress,done' }),
        api.listTriggers('pending,triggered,snoozed,acknowledged'),
      ]);
      setItems(itemsRes.items);
      setTriggers(trgRes.triggers);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '加载日程与任务失败', 'error');
    }
  }, [pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshSignal]);

  const events = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (i) =>
        i.type === 'event' &&
        (!q || i.title.toLowerCase().includes(q) || i.content.toLowerCase().includes(q)),
    );
  }, [items, search]);

  const tasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (i.type !== 'task') return false;
      if (q && !i.title.toLowerCase().includes(q) && !i.content.toLowerCase().includes(q)) return false;
      if (taskFilter === 'open') return i.status !== 'done';
      if (taskFilter === 'p1') return i.status !== 'done' && i.priority === 1;
      if (taskFilter === 'done') return i.status === 'done';
      return true;
    });
  }, [items, search, taskFilter]);

  const notes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (i) =>
        i.type === 'note' &&
        (!q || i.title.toLowerCase().includes(q) || i.content.toLowerCase().includes(q)),
    );
  }, [items, search]);

  const filteredTriggers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return triggers.filter((t) => !q || t.title.toLowerCase().includes(q));
  }, [triggers, search]);

  const openTaskCount = items.filter((i) => i.type === 'task' && i.status !== 'done').length;
  const activeReminderCount = triggers.filter(
    (t) => t.status === 'pending' || t.status === 'triggered' || t.status === 'snoozed',
  ).length;

  async function handleToggleTask(task: Item) {
    const nextStatus = task.status === 'done' ? 'active' : 'done';
    await api.updateItem(task.id, { status: nextStatus });
    void loadData();
    pushToast(nextStatus === 'done' ? '任务已标记完成' : '任务已恢复待办', 'success');
  }

  async function handleDeleteItem(item: Item) {
    await api.deleteItem(item.id);
    void loadData();
    pushToast(`已删除：${item.title}`, 'info');
  }

  async function handleTriggerAction(
    id: string,
    action: 'ack' | 'snooze' | 'dismiss' | 'cancel',
    snoozeMinutes?: number,
  ) {
    await api.actOnTrigger(id, { action, snooze_minutes: snoozeMinutes });
    void loadData();
    pushToast(
      action === 'snooze'
        ? `已推迟 ${snoozeMinutes ?? 10} 分钟`
        : action === 'ack'
          ? '已确认提醒'
          : '已取消提醒',
      'success',
    );
  }

  return (
    <div className="h-full overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1040px] space-y-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              日程与任务
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: 'var(--text-secondary)' }}>
              所有通过对话或手动记录的日程、待办、提醒与速记都在此统一呈现。
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenQuickCreate(
                tab === 'events' ? 'event' : tab === 'tasks' ? 'task' : tab === 'reminders' ? 'reminder' : 'note',
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-[13.5px] font-semibold text-white transition hover:opacity-95 cursor-pointer"
            style={{ background: 'var(--accent)', boxShadow: 'var(--shadow-card)' }}
          >
            <Plus className="w-4 h-4" />
            新建{tab === 'events' ? '日程' : tab === 'tasks' ? '任务' : tab === 'reminders' ? '提醒' : '速记'}
          </button>
        </div>

        {/* Summary Metric Cards */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { id: 'events' as SubTab, label: '日程安排', value: events.length, Icon: Calendar, color: 'var(--indigo)', bg: 'var(--indigo-soft)' },
            { id: 'tasks' as SubTab, label: '待办任务', value: openTaskCount, Icon: CheckCircle2, color: 'var(--emerald)', bg: 'var(--emerald-soft)' },
            { id: 'reminders' as SubTab, label: '活跃提醒', value: activeReminderCount, Icon: Bell, color: 'var(--accent)', bg: 'var(--accent-soft)' },
            { id: 'notes' as SubTab, label: '速记归档', value: notes.length, Icon: FileText, color: 'var(--amber)', bg: 'var(--amber-soft)' },
          ].map(({ id, label, value, Icon, color, bg }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="flex items-center gap-3.5 rounded-2xl border p-4 text-left transition cursor-pointer"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: active ? color : 'var(--border-subtle)',
                  boxShadow: 'var(--shadow-card)',
                }}
              >
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={{ background: bg, color }}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {label}
                  </p>
                  <p className="text-[22px] font-semibold tabular-nums leading-tight" style={{ color: 'var(--text-primary)' }}>
                    {value}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Toolbar: Tabs + Search */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl p-1" style={{ background: 'var(--bg-sidebar)' }}>
            {(
              [
                ['events', '日程时间轴'],
                ['tasks', '待办任务'],
                ['reminders', '提醒触发器'],
                ['notes', '速记'],
              ] as Array<[SubTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className="rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition cursor-pointer"
                style={{
                  background: tab === id ? 'var(--bg-surface)' : 'transparent',
                  color: tab === id ? 'var(--text-primary)' : 'var(--text-secondary)',
                  boxShadow: tab === id ? 'var(--shadow-card)' : 'none',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-[260px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索标题或备注..."
              className="w-full rounded-xl border py-2 pl-9 pr-3 text-[13px] outline-none"
              style={{
                background: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
        </div>

        {/* Tab 1: Events Timeline */}
        {tab === 'events' && (
          <div className="space-y-3">
            {events.length === 0 ? (
              <EmptyState
                icon={Calendar}
                title="还没有安排日程"
                desc="你可以在对话里直接说“明天下午 3 点开需求评审”，或者点击右上角新建日程。"
                actionLabel="新建日程"
                onAction={() => onOpenQuickCreate('event')}
              />
            ) : (
              events.map((ev) => {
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
                        <div className="mt-1 flex flex-wrap items-center gap-3 text-[12.5px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {formatDateTimeShort(ev.start_at)}
                            {ev.end_at ? ` – ${new Date(ev.end_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}` : ''}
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
                      onClick={() => void handleDeleteItem(ev)}
                      className="opacity-0 group-hover:opacity-75 hover:!opacity-100 rounded-lg p-2 transition cursor-pointer"
                      style={{ color: 'var(--crimson)' }}
                      title="取消日程"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Tab 2: Tasks */}
        {tab === 'tasks' && (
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
                  onClick={() => setTaskFilter(k)}
                  className="rounded-full border px-3 py-1 text-[12px] font-medium transition cursor-pointer"
                  style={{
                    background: taskFilter === k ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: taskFilter === k ? 'var(--accent)' : 'var(--border-subtle)',
                    color: taskFilter === k ? 'var(--accent)' : 'var(--text-secondary)',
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
                onAction={() => onOpenQuickCreate('task')}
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
                        onClick={() => void handleToggleTask(task)}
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
                      onClick={() => void handleDeleteItem(task)}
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
        )}

        {/* Tab 3: Triggers / Reminders */}
        {tab === 'reminders' && (
          <div className="space-y-3">
            {filteredTriggers.length === 0 ? (
              <EmptyState
                icon={Bell}
                title="暂无提醒触发器"
                desc="支持一次性提醒与每天/工作日/每周周期提醒，关闭网页也能通过 macOS 原生通知送达。"
                actionLabel="新建提醒"
                onAction={() => onOpenQuickCreate('reminder')}
              />
            ) : (
              filteredTriggers.map((trg) => {
                const statusBadge = {
                  pending: { label: '待触发', color: 'var(--indigo)', bg: 'var(--indigo-soft)' },
                  triggered: { label: '已触发 · 待确认', color: 'var(--accent)', bg: 'var(--accent-soft)' },
                  snoozed: { label: '已推迟', color: 'var(--amber)', bg: 'var(--amber-soft)' },
                  acknowledged: { label: '已确认', color: 'var(--emerald)', bg: 'var(--emerald-soft)' },
                  dismissed: { label: '已忽略', color: 'var(--text-muted)', bg: 'var(--bg-subtle)' },
                  cancelled: { label: '已取消', color: 'var(--text-muted)', bg: 'var(--bg-subtle)' },
                }[trg.status];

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
                          style={{ background: statusBadge.bg, color: statusBadge.color }}
                        >
                          {statusBadge.label}
                        </span>
                        <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {trg.title}
                        </h3>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[12px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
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
                          onClick={() => void handleTriggerAction(trg.id, 'ack')}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-white cursor-pointer"
                          style={{ background: 'var(--accent)' }}
                        >
                          <Check className="w-3.5 h-3.5" />
                          知道了
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTriggerAction(trg.id, 'snooze', 10)}
                          className="rounded-lg border px-2.5 py-1.5 text-[12px] font-medium cursor-pointer"
                          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                        >
                          +10m
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTriggerAction(trg.id, 'snooze', 60)}
                          className="rounded-lg border px-2.5 py-1.5 text-[12px] font-medium cursor-pointer"
                          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                        >
                          +1h
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTriggerAction(trg.id, 'cancel')}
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
              })
            )}
          </div>
        )}

        {/* Tab 4: Notes */}
        {tab === 'notes' && (
          <div>
            {notes.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="暂无速记归档"
                desc="随手记下的灵感，以及对话中粘贴的超长文本会自动归档于此并支持全文检索。"
                actionLabel="新建速记"
                onAction={() => onOpenQuickCreate('note')}
              />
            ) : (
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                {notes.map((n) => (
                  <div
                    key={n.id}
                    className="group flex flex-col justify-between rounded-2xl border p-4"
                    style={{
                      background: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      boxShadow: 'var(--shadow-card)',
                    }}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {n.title}
                        </h3>
                        <button
                          type="button"
                          onClick={() => void handleDeleteItem(n)}
                          className="opacity-0 group-hover:opacity-75 hover:!opacity-100 rounded-lg p-1 cursor-pointer"
                          style={{ color: 'var(--crimson)' }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {n.content || '（无正文）'}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      <div className="flex flex-wrap gap-1">
                        {n.tags.map((tag) => (
                          <span key={tag} className="rounded-md px-1.5 py-0.5" style={{ background: 'var(--bg-subtle)' }}>
                            #{tag}
                          </span>
                        ))}
                      </div>
                      <span className="tabular-nums">{formatDateTimeShort(n.updated_at)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function EmptyState({
  icon: Icon,
  title,
  desc,
  actionLabel,
  onAction,
}: {
  icon: typeof Calendar;
  title: string;
  desc: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div
      className="flex flex-col items-center justify-center rounded-2xl border border-dashed py-14 px-6 text-center"
      style={{ borderColor: 'var(--border-strong)', background: 'var(--bg-surface)' }}
    >
      <div
        className="flex h-12 w-12 items-center justify-center rounded-2xl"
        style={{ background: 'var(--bg-sidebar)', color: 'var(--text-muted)' }}
      >
        <Icon className="w-6 h-6" />
      </div>
      <h3 className="mt-4 text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
        {title}
      </h3>
      <p className="mt-1.5 max-w-[380px] text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        {desc}
      </p>
      <button
        type="button"
        onClick={onAction}
        className="mt-5 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold text-white cursor-pointer"
        style={{ background: 'var(--accent)' }}
      >
        <Plus className="w-4 h-4" />
        {actionLabel}
      </button>
    </div>
  );
}
