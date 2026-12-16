import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Bell, Calendar, CheckCircle2, FileText, Plus, Search } from 'lucide-react';
import type { Item, Trigger } from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { useAppShell } from '../../context/AppShellContext.js';
import { api } from '../../lib/api.js';
import { EventsList } from './EventsList.js';
import { NotesGrid } from './NotesGrid.js';
import { TasksList } from './TasksList.js';
import { TriggersList } from './TriggersList.js';

type SubTab = 'events' | 'tasks' | 'reminders' | 'notes';
const VALID_TABS = new Set<SubTab>(['events', 'tasks', 'reminders', 'notes']);

export function SchedulePage() {
  const { subTab } = useParams<{ subTab?: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { refreshSignal, openQuickCreate } = useAppShell();

  const tab: SubTab = subTab && VALID_TABS.has(subTab as SubTab) ? (subTab as SubTab) : 'events';
  const setTab = (next: SubTab) => navigate(next === 'events' ? '/schedule' : `/schedule/${next}`);

  const [items, setItems] = useState<Item[]>([]);
  const [triggers, setTriggers] = useState<Trigger[]>([]);
  const [search, setSearch] = useState('');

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

  const q = search.trim().toLowerCase();
  const events = useMemo(
    () =>
      items.filter(
        (i) => i.type === 'event' && (!q || i.title.toLowerCase().includes(q) || i.content.toLowerCase().includes(q)),
      ),
    [items, q],
  );
  const allTasks = useMemo(
    () =>
      items.filter(
        (i) => i.type === 'task' && (!q || i.title.toLowerCase().includes(q) || i.content.toLowerCase().includes(q)),
      ),
    [items, q],
  );
  const notes = useMemo(
    () =>
      items.filter(
        (i) => i.type === 'note' && (!q || i.title.toLowerCase().includes(q) || i.content.toLowerCase().includes(q)),
      ),
    [items, q],
  );
  const filteredTriggers = useMemo(
    () => triggers.filter((t) => !q || t.title.toLowerCase().includes(q)),
    [triggers, q],
  );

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
      action === 'snooze' ? `已推迟 ${snoozeMinutes ?? 10} 分钟` : action === 'ack' ? '已确认提醒' : '已取消提醒',
      'success',
    );
  }

  return (
    <div className="h-full overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1040px] space-y-6">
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
              openQuickCreate(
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

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { id: 'events' as SubTab, label: '日程安排', value: events.length, Icon: Calendar, color: 'var(--indigo)', bg: 'var(--indigo-soft)' },
            { id: 'tasks' as SubTab, label: '待办任务', value: openTaskCount, Icon: CheckCircle2, color: 'var(--emerald)', bg: 'var(--emerald-soft)' },
            { id: 'reminders' as SubTab, label: '活跃提醒', value: activeReminderCount, Icon: Bell, color: 'var(--accent)', bg: 'var(--accent-soft)' },
            { id: 'notes' as SubTab, label: '速记归档', value: notes.length, Icon: FileText, color: 'var(--amber)', bg: 'var(--amber-soft)' },
          ].map(({ id, label, value, Icon, color, bg }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className="flex items-center gap-3.5 rounded-2xl border p-4 text-left transition cursor-pointer"
              style={{
                background: 'var(--bg-surface)',
                borderColor: tab === id ? color : 'var(--border-subtle)',
                boxShadow: 'var(--shadow-card)',
              }}
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: bg, color }}>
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
          ))}
        </div>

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

        {tab === 'events' && (
          <EventsList
            events={events}
            onCreate={() => openQuickCreate('event')}
            onDelete={(ev) => void handleDeleteItem(ev)}
          />
        )}
        {tab === 'tasks' && (
          <TasksList
            allTasks={allTasks}
            onCreate={() => openQuickCreate('task')}
            onToggle={(t) => void handleToggleTask(t)}
            onDelete={(t) => void handleDeleteItem(t)}
          />
        )}
        {tab === 'reminders' && (
          <TriggersList
            triggers={filteredTriggers}
            onCreate={() => openQuickCreate('reminder')}
            onAction={(id, action, mins) => void handleTriggerAction(id, action, mins)}
          />
        )}
        {tab === 'notes' && (
          <NotesGrid
            notes={notes}
            onCreate={() => openQuickCreate('note')}
            onDelete={(n) => void handleDeleteItem(n)}
          />
        )}
      </div>
    </div>
  );
}
