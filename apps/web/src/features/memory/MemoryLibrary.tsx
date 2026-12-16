import { useState } from 'react';
import { Brain, Check, Edit3, History, Search, ShieldCheck, Trash2 } from 'lucide-react';
import type { Memory, MemoryCategory } from '@milo/shared';
import { formatDateTimeShort } from '../../lib/format.js';

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: '偏好',
  fact: '事实',
  habit: '习惯',
  relationship: '人物',
  decision: '决定',
  context: '背景',
};

interface MemoryLibraryProps {
  memories: Memory[];
  query: string;
  statusFilter: 'active' | 'superseded' | 'all';
  categoryFilter: MemoryCategory | '';
  onQueryChange: (q: string) => void;
  onStatusChange: (s: 'active' | 'superseded' | 'all') => void;
  onCategoryChange: (c: MemoryCategory | '') => void;
  onEdit: (id: string, content: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function MemoryLibrary({
  memories,
  query,
  statusFilter,
  categoryFilter,
  onQueryChange,
  onStatusChange,
  onCategoryChange,
  onEdit,
  onDelete,
}: MemoryLibraryProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  async function saveEdit(id: string) {
    if (!editingText.trim()) return;
    await onEdit(id, editingText.trim());
    setEditingId(null);
  }

  return (
    <section className="lg:col-span-7 space-y-4">
      <div
        className="rounded-2xl border p-4 space-y-3"
        style={{
          background: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Brain className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              L2 双时态长期记忆（{memories.length}）
            </h2>
          </div>
          <div className="inline-flex rounded-lg p-0.5 text-[12px]" style={{ background: 'var(--bg-sidebar)' }}>
            {(
              [
                ['active', '活跃记忆'],
                ['superseded', '历史演进'],
                ['all', '全部'],
              ] as const
            ).map(([st, label]) => (
              <button
                key={st}
                type="button"
                onClick={() => onStatusChange(st)}
                className="rounded-md px-2.5 py-1 font-medium transition cursor-pointer"
                style={{
                  background: statusFilter === st ? 'var(--bg-surface)' : 'transparent',
                  color: statusFilter === st ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="SQLite FTS5 全文搜索记忆内容..."
            className="w-full rounded-xl border py-2 pl-9 pr-3 text-[13px] outline-none"
            style={{
              background: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onCategoryChange('')}
            className="rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium cursor-pointer"
            style={{
              background: categoryFilter === '' ? 'var(--accent-soft)' : 'transparent',
              borderColor: categoryFilter === '' ? 'var(--accent)' : 'var(--border-subtle)',
              color: categoryFilter === '' ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            全部类别
          </button>
          {(Object.keys(CATEGORY_LABELS) as MemoryCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => onCategoryChange(cat)}
              className="rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium cursor-pointer"
              style={{
                background: categoryFilter === cat ? 'var(--accent-soft)' : 'transparent',
                borderColor: categoryFilter === cat ? 'var(--accent)' : 'var(--border-subtle)',
                color: categoryFilter === cat ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
      </div>

      {memories.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center rounded-2xl border border-dashed py-14 px-6 text-center"
          style={{ borderColor: 'var(--border-strong)', background: 'var(--bg-surface)' }}
        >
          <Brain className="w-8 h-8" style={{ color: 'var(--text-muted)' }} />
          <p className="mt-3 text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            {statusFilter === 'superseded' ? '暂无被替代的历史记忆' : '记忆库还很清爽'}
          </p>
          <p className="mt-1 max-w-[360px] text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
            在对话中自然分享你的习惯和偏好，或在对话里说“记住：……”，Milo 会自动沉淀到这里。
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {memories.map((m) => {
            const isSuperseded = m.status === 'superseded';
            const isEditing = editingId === m.id;
            return (
              <div
                key={m.id}
                className="group rounded-2xl border p-4 transition"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  boxShadow: 'var(--shadow-card)',
                  opacity: isSuperseded ? 0.72 : 1,
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                      style={{ background: 'var(--indigo-soft)', color: 'var(--indigo)' }}
                    >
                      {CATEGORY_LABELS[m.category]}
                    </span>
                    <span
                      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium"
                      style={{
                        background: m.trust_level === 'user_explicit' ? 'var(--emerald-soft)' : 'var(--amber-soft)',
                        color: m.trust_level === 'user_explicit' ? 'var(--emerald)' : 'var(--amber)',
                      }}
                    >
                      <ShieldCheck className="w-3 h-3" />
                      {m.trust_level === 'user_explicit' ? '用户确认' : '对话推断'}
                    </span>
                    {m.ttl_kind === 'episodic' && (
                      <span
                        className="rounded-md px-2 py-0.5 text-[11px] font-medium"
                        style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                        title="阶段性上下文记忆，随时间自动衰减淡出热召回"
                      >
                        近期上下文
                      </span>
                    )}
                    {isSuperseded && (
                      <span
                        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium"
                        style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                      >
                        <History className="w-3 h-3" />
                        已被新事实替代
                      </span>
                    )}
                  </div>

                  {!isSuperseded && !isEditing && (
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(m.id);
                          setEditingText(m.content);
                        }}
                        className="rounded-lg p-1.5 cursor-pointer"
                        style={{ color: 'var(--text-secondary)' }}
                        title="编辑记忆"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDelete(m.id)}
                        className="rounded-lg p-1.5 cursor-pointer"
                        style={{ color: 'var(--crimson)' }}
                        title="删除记忆"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {isEditing ? (
                  <div className="mt-2.5 space-y-2">
                    <textarea
                      rows={2}
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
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
                  <>
                    <p
                      className={`mt-2.5 text-[14px] leading-relaxed ${isSuperseded ? 'line-through' : ''}`}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {m.content}
                    </p>
                    {m.keywords && m.keywords.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {m.keywords.map((kw) => (
                          <span
                            key={kw}
                            className="rounded-md px-1.5 py-0.5 text-[11px]"
                            style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                          >
                            #{kw}
                          </span>
                        ))}
                      </div>
                    )}
                  </>
                )}

                <div
                  className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11.5px] tabular-nums"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span>
                    生效于 {formatDateTimeShort(m.valid_from)}
                    {m.valid_until ? ` → 失效于 ${formatDateTimeShort(m.valid_until)}` : ''}
                  </span>
                  <span>
                    重要度 {Math.round(m.importance * 100)}% · 引用 {m.access_count} 次
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
