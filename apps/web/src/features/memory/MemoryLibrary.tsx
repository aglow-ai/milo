import { useMemo, useState } from 'react';
import { Brain, Check, Edit3, Loader2, Search, Trash2 } from 'lucide-react';
import type { Memory, MemoryCategory } from '@milo/shared';
import type { MemoryCounts } from '../../lib/api.js';
import { formatDateTimeShort } from '../../lib/format.js';

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: '偏好',
  fact: '事实',
  habit: '习惯',
  relationship: '人物',
  decision: '决定',
  context: '动态',
};

type TimeBucket = '今天' | '近 7 天' | '近 30 天' | '更早';

function getTimeBucket(ts: number, startOfToday: number): TimeBucket {
  if (ts >= startOfToday) return '今天';
  const dayMs = 24 * 60 * 60 * 1000;
  if (ts >= startOfToday - 6 * dayMs) return '近 7 天';
  if (ts >= startOfToday - 29 * dayMs) return '近 30 天';
  return '更早';
}

interface MemoryLibraryProps {
  memories: Memory[];
  total: number;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  counts: MemoryCounts;
  mode: 'active' | 'superseded';
  query: string;
  ttlFilter: 'all' | 'permanent' | 'episodic';
  categoryFilter: MemoryCategory | '';
  onQueryChange: (q: string) => void;
  onTtlChange: (t: 'all' | 'permanent' | 'episodic') => void;
  onCategoryChange: (c: MemoryCategory | '') => void;
  onLoadMore: () => void;
  onEdit: (id: string, content: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function MemoryLibrary({
  memories,
  total,
  hasMore,
  loading,
  loadingMore,
  counts,
  mode,
  query,
  ttlFilter,
  categoryFilter,
  onQueryChange,
  onTtlChange,
  onCategoryChange,
  onLoadMore,
  onEdit,
  onDelete,
}: MemoryLibraryProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  const grouped = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const order: TimeBucket[] = ['今天', '近 7 天', '近 30 天', '更早'];
    const map = new Map<TimeBucket, Memory[]>();

    for (const m of memories) {
      const bucket = getTimeBucket(m.created_at, startOfToday);
      const list = map.get(bucket) ?? [];
      list.push(m);
      map.set(bucket, list);
    }

    return order
      .map((label) => ({ label, items: map.get(label) ?? [] }))
      .filter((g) => g.items.length > 0);
  }, [memories]);

  async function saveEdit(id: string) {
    if (!editingText.trim()) return;
    await onEdit(id, editingText.trim());
    setEditingId(null);
  }

  return (
    <div className="space-y-4">
      {/* Compact Search & Filter Toolbar */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="搜索记忆内容或关键词..."
              className="w-full rounded-xl border py-2 pl-10 pr-3.5 text-[13.5px] outline-none"
              style={{
                background: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {mode === 'active' && (
            <div
              className="inline-flex rounded-xl border p-0.5 text-[12.5px]"
              style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
            >
              {(
                [
                  ['all', `全部 ${counts.active}`],
                  ['permanent', `长期 ${counts.permanent}`],
                  ['episodic', `近期 ${counts.episodic}`],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => onTtlChange(val)}
                  className="rounded-lg px-3 py-1.5 font-medium transition tabular-nums cursor-pointer"
                  style={{
                    background: ttlFilter === val ? 'var(--bg-surface)' : 'transparent',
                    color: ttlFilter === val ? 'var(--text-primary)' : 'var(--text-secondary)',
                    boxShadow: ttlFilter === val ? 'var(--shadow-card)' : 'none',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Minimal Category Filter */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onCategoryChange('')}
            className="rounded-lg px-2.5 py-1 text-[12px] font-medium transition cursor-pointer"
            style={{
              background: categoryFilter === '' ? 'var(--accent-soft)' : 'transparent',
              color: categoryFilter === '' ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            全部分类
          </button>
          {(Object.keys(CATEGORY_LABELS) as MemoryCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => onCategoryChange(cat)}
              className="rounded-lg px-2.5 py-1 text-[12px] font-medium transition cursor-pointer"
              style={{
                background: categoryFilter === cat ? 'var(--accent-soft)' : 'transparent',
                color: categoryFilter === cat ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
      </div>

      {/* Loading / Empty / Time-Grouped List */}
      {loading && memories.length === 0 ? (
        <div
          className="flex items-center justify-center gap-2 rounded-2xl border py-14 text-[13px]"
          style={{
            background: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--accent)' }} />
          正在加载记忆...
        </div>
      ) : memories.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center rounded-2xl border border-dashed py-14 px-6 text-center"
          style={{ borderColor: 'var(--border-strong)', background: 'var(--bg-surface)' }}
        >
          <Brain className="w-7 h-7 opacity-50" style={{ color: 'var(--text-muted)' }} />
          <p className="mt-3 text-[14px] font-medium" style={{ color: 'var(--text-primary)' }}>
            {mode === 'superseded' ? '暂无已更新的历史记录' : '没有匹配的记忆'}
          </p>
          <p className="mt-1 max-w-[340px] text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            {mode === 'superseded'
              ? '当你的偏好或计划发生变化时，被替代的旧记录会保留在这里。'
              : '平时和 Milo 自然聊天，系统会自动把有价值的信息沉淀到这里。'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map(({ label, items }) => (
            <div key={label} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {label}
                </span>
              </div>

              <div
                className="rounded-2xl border overflow-hidden divide-y"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  boxShadow: 'var(--shadow-card)',
                }}
              >
                {items.map((m) => {
                  const isSuperseded = m.status === 'superseded';
                  const isEditing = editingId === m.id;
                  const visibleKeywords = (m.keywords ?? []).slice(0, 4);

                  return (
                    <div
                      key={m.id}
                      className="group px-5 py-3.5 transition"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        opacity: isSuperseded ? 0.72 : 1,
                      }}
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            rows={2}
                            value={editingText}
                            onChange={(e) => setEditingText(e.target.value)}
                            autoFocus
                            className="w-full rounded-xl border px-3 py-2 text-[13.5px] outline-none"
                            style={{
                              background: 'var(--bg-canvas)',
                              borderColor: 'var(--accent)',
                              color: 'var(--text-primary)',
                            }}
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-lg px-3 py-1 text-[12px] cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={() => void saveEdit(m.id)}
                              className="inline-flex items-center gap-1 rounded-lg px-3 py-1 text-[12px] font-medium text-white cursor-pointer"
                              style={{ background: 'var(--accent)' }}
                            >
                              <Check className="w-3.5 h-3.5" />
                              保存
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-[14px] leading-relaxed ${isSuperseded ? 'line-through' : ''}`}
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {m.content}
                            </p>

                            <div
                              className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                                {CATEGORY_LABELS[m.category]}
                              </span>
                              <span>·</span>
                              <span>{m.ttl_kind === 'episodic' ? '近期动态' : '长期记忆'}</span>
                              <span>·</span>
                              <span className="tabular-nums">{formatDateTimeShort(m.valid_from)}</span>
                              {m.trust_level === 'user_explicit' && (
                                <>
                                  <span>·</span>
                                  <span style={{ color: 'var(--emerald)' }}>已确认</span>
                                </>
                              )}
                              {visibleKeywords.length > 0 && (
                                <>
                                  <span>·</span>
                                  <span className="truncate">
                                    {visibleKeywords.map((kw) => `#${kw}`).join(' ')}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          {!isSuperseded && (
                            <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(m.id);
                                  setEditingText(m.content);
                                }}
                                className="rounded-lg p-1.5 cursor-pointer hover:opacity-80"
                                style={{ color: 'var(--text-secondary)' }}
                                title="编辑记忆"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void onDelete(m.id)}
                                className="rounded-lg p-1.5 cursor-pointer hover:opacity-80"
                                style={{ color: 'var(--crimson)' }}
                                title="删除记忆"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Pagination Footer */}
          <div className="flex flex-col items-center gap-2.5 pt-2">
            <span className="text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              已显示 {memories.length} / 共 {total} 条
            </span>
            {hasMore && (
              <button
                type="button"
                onClick={onLoadMore}
                disabled={loadingMore}
                className="inline-flex items-center gap-2 rounded-xl border px-5 py-2 text-[13px] font-medium transition hover:opacity-85 disabled:opacity-50 cursor-pointer"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                  boxShadow: 'var(--shadow-card)',
                }}
              >
                {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--accent)' }} />}
                {loadingMore ? '加载中...' : '加载更多'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
