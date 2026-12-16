import { useEffect, useState } from 'react';
import { Bell, Brain, Calendar, CheckSquare, FileText, X } from 'lucide-react';
import type { ItemPriority, MemoryCategory } from '@milo/shared';
import { api } from '../lib/api.js';
import { toDateTimeLocalValue } from '../lib/format.js';
import { useToast } from './Toast.js';

export type QuickCreateKind = 'event' | 'task' | 'reminder' | 'note' | 'memory';

interface QuickCreateModalProps {
  open: boolean;
  initialKind?: QuickCreateKind;
  onClose: () => void;
  onCreated: () => void;
}

const KINDS: Array<{ id: QuickCreateKind; label: string; Icon: typeof Calendar }> = [
  { id: 'event', label: '日程', Icon: Calendar },
  { id: 'task', label: '任务', Icon: CheckSquare },
  { id: 'reminder', label: '提醒', Icon: Bell },
  { id: 'note', label: '速记', Icon: FileText },
  { id: 'memory', label: '记忆', Icon: Brain },
];

export function QuickCreateModal({
  open,
  initialKind = 'task',
  onClose,
  onCreated,
}: QuickCreateModalProps) {
  const { pushToast } = useToast();
  const [kind, setKind] = useState<QuickCreateKind>(initialKind);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [priority, setPriority] = useState<ItemPriority>(2);
  const [location, setLocation] = useState('');
  const [rrule, setRrule] = useState('');
  const [alsoRemind, setAlsoRemind] = useState(true);
  const [memCategory, setMemCategory] = useState<MemoryCategory>('preference');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setKind(initialKind);
      const nextHour = new Date(Date.now() + 3600_000);
      nextHour.setMinutes(0, 0, 0);
      setStartAt(toDateTimeLocalValue(nextHour.getTime()));
      setEndAt(toDateTimeLocalValue(nextHour.getTime() + 3600_000));
      setDueAt(toDateTimeLocalValue(Date.now() + 24 * 3600_000));
      setTitle('');
      setContent('');
      setLocation('');
      setRrule('');
      setPriority(2);
    }
  }, [open, initialKind]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      if (kind === 'memory') {
        await api.createMemory({
          category: memCategory,
          content: title.trim(),
          importance: 0.85,
          trust_level: 'user_explicit',
        });
        pushToast('已写入长期记忆', 'success');
      } else if (kind === 'reminder') {
        const triggerMs = startAt ? new Date(startAt).getTime() : Date.now() + 10 * 60_000;
        await api.createTrigger({
          title: title.trim(),
          trigger_at: triggerMs,
          rrule: rrule || null,
        });
        pushToast('已设定准时提醒', 'success');
      } else {
        const startMs = kind === 'event' && startAt ? new Date(startAt).getTime() : null;
        const endMs = kind === 'event' && endAt ? new Date(endAt).getTime() : null;
        const dueMs = kind === 'task' && dueAt ? new Date(dueAt).getTime() : null;

        const { item } = await api.createItem({
          type: kind,
          title: title.trim(),
          content: content.trim(),
          priority,
          start_at: startMs,
          end_at: endMs,
          due_at: dueMs,
          props:
            kind === 'event'
              ? {
                  ...(location.trim() ? { location: location.trim() } : {}),
                  ...(rrule ? { rrule } : {}),
                }
              : {},
        });

        if (kind === 'event' && alsoRemind && startMs) {
          await api.createTrigger({
            item_id: item.id,
            title: `15 分钟后：${item.title}`,
            trigger_at: Math.max(Date.now() + 5000, startMs - 15 * 60_000),
            rrule: rrule || null,
          });
        }
        pushToast(kind === 'event' ? '日程已创建' : kind === 'task' ? '任务已创建' : '速记已保存', 'success');
      }
      onCreated();
      onClose();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-create-title"
        className="animate-fade-up w-full max-w-[520px] rounded-2xl border p-5"
        style={{
          background: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          boxShadow: 'var(--shadow-float)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 id="quick-create-title" className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            快速记录
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 opacity-60 hover:opacity-100 cursor-pointer"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Kind selector */}
        <div
          className="mt-4 grid grid-cols-5 gap-1 rounded-xl p-1"
          style={{ background: 'var(--bg-sidebar)' }}
        >
          {KINDS.map(({ id, label, Icon }) => {
            const active = kind === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setKind(id)}
                className="flex items-center justify-center gap-1.5 rounded-lg py-2 text-[12.5px] font-medium transition cursor-pointer"
                style={{
                  background: active ? 'var(--bg-surface)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  boxShadow: active ? 'var(--shadow-card)' : 'none',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              {kind === 'memory' ? '希望 Milo 记住的内容' : '标题'}
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                kind === 'event'
                  ? '例如：与产品经理评审 Q1 路线图'
                  : kind === 'task'
                    ? '例如：整理季度复盘文档'
                    : kind === 'reminder'
                      ? '例如：20 分钟后关火 / 吃维生素'
                      : kind === 'memory'
                        ? '例如：最近在控糖，不喝奶茶和甜饮'
                        : '输入速记标题'
              }
              className="w-full rounded-xl border px-3.5 py-2.5 text-[14px] outline-none transition"
              style={{
                background: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {kind === 'event' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    开始时间
                  </label>
                  <input
                    type="datetime-local"
                    value={startAt}
                    onChange={(e) => setStartAt(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-[13px] tabular-nums outline-none"
                    style={{
                      background: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    结束时间
                  </label>
                  <input
                    type="datetime-local"
                    value={endAt}
                    onChange={(e) => setEndAt(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-[13px] tabular-nums outline-none"
                    style={{
                      background: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    地点（可选）
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="会议室 / 线上链接"
                    className="w-full rounded-xl border px-3 py-2 text-[13px] outline-none"
                    style={{
                      background: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    重复周期
                  </label>
                  <select
                    value={rrule}
                    onChange={(e) => setRrule(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-[13px] outline-none"
                    style={{
                      background: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="">不重复</option>
                    <option value="FREQ=DAILY">每天</option>
                    <option value="FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR">每个工作日</option>
                    <option value="FREQ=WEEKLY">每周</option>
                    <option value="FREQ=MONTHLY">每月</option>
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-[13px] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={alsoRemind}
                  onChange={(e) => setAlsoRemind(e.target.checked)}
                  className="accent-[#C85A28]"
                />
                自动提前 15 分钟提醒我
              </label>
            </>
          )}

          {kind === 'task' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  优先级
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {([1, 2, 3] as ItemPriority[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPriority(p)}
                      className="rounded-xl border py-2 text-[12.5px] font-medium transition cursor-pointer"
                      style={{
                        borderColor: priority === p ? 'var(--accent)' : 'var(--border-subtle)',
                        background: priority === p ? 'var(--accent-soft)' : 'var(--bg-canvas)',
                        color: priority === p ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {p === 1 ? '高 P1' : p === 2 ? '中 P2' : '低 P3'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  截止时间（可选）
                </label>
                <input
                  type="datetime-local"
                  value={dueAt}
                  onChange={(e) => setDueAt(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-[13px] tabular-nums outline-none"
                  style={{
                    background: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>
          )}

          {kind === 'reminder' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  提醒时间
                </label>
                <input
                  type="datetime-local"
                  value={startAt}
                  onChange={(e) => setStartAt(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-[13px] tabular-nums outline-none"
                  style={{
                    background: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  重复周期
                </label>
                <select
                  value={rrule}
                  onChange={(e) => setRrule(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-[13px] outline-none"
                  style={{
                    background: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="">仅提醒一次</option>
                  <option value="FREQ=DAILY">每天</option>
                  <option value="FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR">每个工作日</option>
                  <option value="FREQ=WEEKLY">每周</option>
                </select>
              </div>
            </div>
          )}

          {kind === 'memory' && (
            <div>
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                记忆类别
              </label>
              <select
                value={memCategory}
                onChange={(e) => setMemCategory(e.target.value as MemoryCategory)}
                className="w-full rounded-xl border px-3 py-2 text-[13px] outline-none"
                style={{
                  background: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="preference">个人偏好</option>
                <option value="fact">基础事实</option>
                <option value="habit">作息习惯</option>
                <option value="relationship">人际关系</option>
                <option value="decision">重要决定</option>
                <option value="context">背景上下文</option>
              </select>
            </div>
          )}

          {(kind === 'event' || kind === 'task' || kind === 'note') && (
            <div>
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                备注详情（可选）
              </label>
              <textarea
                rows={3}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="补充背景说明或要点..."
                className="w-full resize-none rounded-xl border px-3.5 py-2 text-[13.5px] outline-none"
                style={{
                  background: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-[13px] font-medium cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="rounded-xl px-5 py-2 text-[13px] font-semibold text-white transition disabled:opacity-50 cursor-pointer"
              style={{ background: 'var(--accent)' }}
            >
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
