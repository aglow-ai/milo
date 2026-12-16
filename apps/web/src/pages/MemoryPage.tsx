import { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  Check,
  Download,
  Edit3,
  History,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  type Memory,
  type MemoryCategory,
  PROFILE_SECTION_LABELS,
  type ProfileEntry,
  type ProfileSectionKey,
  type UserProfileSection,
} from '@milo/shared';
import type { QuickCreateKind } from '../components/QuickCreateModal.js';
import { useToast } from '../components/Toast.js';
import { api } from '../lib/api.js';
import { formatDateTimeShort } from '../lib/format.js';

interface MemoryPageProps {
  refreshSignal: number;
  hasConfiguredModel: boolean;
  onOpenQuickCreate: (kind: QuickCreateKind) => void;
}

const SECTION_ORDER: ProfileSectionKey[] = [
  'identity',
  'preferences',
  'routines',
  'relationships',
  'goals',
];

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: '偏好',
  fact: '事实',
  habit: '习惯',
  relationship: '人物',
  decision: '决定',
  context: '背景',
};

export function MemoryPage({
  refreshSignal,
  hasConfiguredModel,
  onOpenQuickCreate,
}: MemoryPageProps) {
  const { pushToast } = useToast();
  const [sections, setSections] = useState<UserProfileSection[]>([]);
  const [profileTokens, setProfileTokens] = useState({ used: 0, max: 1000 });
  const [memories, setMemories] = useState<Memory[]>([]);

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'superseded' | 'all'>('active');
  const [categoryFilter, setCategoryFilter] = useState<MemoryCategory | ''>('');
  const [consolidating, setConsolidating] = useState(false);

  // Inline L1 profile editing state
  const [addingSection, setAddingSection] = useState<ProfileSectionKey | null>(null);
  const [newEntryKey, setNewEntryKey] = useState('');
  const [newEntryVal, setNewEntryVal] = useState('');

  // Inline L2 memory editing state
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editingMemContent, setEditingMemContent] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [prof, mems] = await Promise.all([
        api.getProfile(),
        api.listMemories({
          status: statusFilter,
          category: categoryFilter || undefined,
          q: query.trim() || undefined,
        }),
      ]);
      setSections(prof.sections);
      setProfileTokens({ used: prof.tokenEstimate, max: prof.maxTokens });
      setMemories(mems.memories);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '加载记忆失败', 'error');
    }
  }, [statusFilter, categoryFilter, query, pushToast]);

  useEffect(() => {
    const t = setTimeout(() => void loadAll(), query ? 200 : 0);
    return () => clearTimeout(t);
  }, [loadAll, refreshSignal, query]);

  const sectionByKey = new Map(sections.map((s) => [s.section, s]));

  async function handleAddProfileEntry(section: ProfileSectionKey) {
    if (!newEntryKey.trim() || !newEntryVal.trim()) return;
    const current = sectionByKey.get(section)?.entries ?? [];
    const next: ProfileEntry[] = [
      ...current.filter((e) => e.key.toLowerCase() !== newEntryKey.trim().toLowerCase()),
      { key: newEntryKey.trim(), value: newEntryVal.trim(), updated_at: Date.now() },
    ];
    await api.updateProfileSection(section, next);
    setAddingSection(null);
    setNewEntryKey('');
    setNewEntryVal('');
    void loadAll();
    pushToast('已更新核心画像', 'success');
  }

  async function handleRemoveProfileEntry(section: ProfileSectionKey, key: string) {
    const current = sectionByKey.get(section)?.entries ?? [];
    const next = current.filter((e) => e.key !== key);
    await api.updateProfileSection(section, next);
    void loadAll();
    pushToast('已移除画像条目', 'info');
  }

  async function handleSaveMemoryEdit(id: string) {
    if (!editingMemContent.trim()) return;
    await api.updateMemory(id, { content: editingMemContent.trim() });
    setEditingMemId(null);
    void loadAll();
    pushToast('记忆已更新并标记为用户确认', 'success');
  }

  async function handleDeleteMemory(id: string) {
    await api.deleteMemory(id);
    void loadAll();
    pushToast('已删除记忆', 'info');
  }

  async function handleRunSleepConsolidation() {
    if (consolidating) return;
    setConsolidating(true);
    try {
      const { results } = await api.consolidateMemories();
      const totalAdded = results.reduce((s, r) => s + r.added, 0);
      const totalUpdated = results.reduce((s, r) => s + r.updated, 0);
      const totalSuperseded = results.reduce((s, r) => s + r.superseded, 0);
      if (totalAdded + totalUpdated + totalSuperseded > 0) {
        pushToast(
          `Sleep-Time 整理完成：新增 ${totalAdded} · 更新 ${totalUpdated} · 演进替代 ${totalSuperseded}`,
          'success',
        );
      } else {
        pushToast('所有历史对话均已整理完毕，暂无新变更', 'info');
      }
      void loadAll();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '后台整理失败', 'error');
    } finally {
      setConsolidating(false);
    }
  }

  const tokenPct = Math.min(100, Math.round((profileTokens.used / Math.max(1, profileTokens.max)) * 100));

  return (
    <div className="h-full overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1160px] space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              记忆与个人画像
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: 'var(--text-secondary)' }}>
              Milo 对你的所有认知均透明可控：L1 核心画像常驻对话上下文，L2 双时态记忆由 SAG-Mem 与 Sleep-Time 持续演化。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRunSleepConsolidation()}
              disabled={consolidating || !hasConfiguredModel}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-[13px] font-medium transition hover:opacity-85 disabled:opacity-45 cursor-pointer"
              style={{
                background: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <Wand2 className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              {consolidating ? '整理中...' : '立即 Sleep-Time 整理'}
            </button>
            <a
              href="/api/memories/export.md"
              download="milo-memory-snapshot.md"
              className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-[13px] font-medium transition hover:opacity-85"
              style={{
                background: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <Download className="w-4 h-4" />
              导出 Markdown
            </a>
            <button
              type="button"
              onClick={() => onOpenQuickCreate('memory')}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold text-white transition hover:opacity-95 cursor-pointer"
              style={{ background: 'var(--accent)' }}
            >
              <Plus className="w-4 h-4" />
              添加记忆
            </button>
          </div>
        </div>

        {/* Two-column layout */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: L1 Core Profile (5 cols) */}
          <section className="lg:col-span-5 space-y-4">
            <div
              className="rounded-2xl border p-4"
              style={{
                background: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                boxShadow: 'var(--shadow-card)',
              }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                  <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    L1 核心画像（关于我）
                  </h2>
                </div>
                <span className="text-[11.5px] font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {profileTokens.used} / {profileTokens.max} tokens
                </span>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--bg-subtle)' }}>
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${tokenPct}%`,
                    background: tokenPct > 85 ? 'var(--crimson)' : 'var(--accent)',
                  }}
                />
              </div>
              <p className="mt-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                常驻 System Prompt 稳定前缀区，享受 Prefix Cache；外部低可信数据严禁自动篡改。
              </p>
            </div>

            {SECTION_ORDER.map((key) => {
              const sec = sectionByKey.get(key);
              const entries = sec?.entries ?? [];
              const isAdding = addingSection === key;
              return (
                <div
                  key={key}
                  className="rounded-2xl border p-4"
                  style={{
                    background: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    boxShadow: 'var(--shadow-card)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <h3 className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {PROFILE_SECTION_LABELS[key]}
                      </h3>
                      {sec && (
                        <span
                          className="rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                          style={{
                            background: sec.trust_level === 'user_explicit' ? 'var(--emerald-soft)' : 'var(--amber-soft)',
                            color: sec.trust_level === 'user_explicit' ? 'var(--emerald)' : 'var(--amber)',
                          }}
                        >
                          {sec.trust_level === 'user_explicit' ? '用户确认' : '对话推断'}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingSection(isAdding ? null : key);
                        setNewEntryKey('');
                        setNewEntryVal('');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium transition hover:opacity-80 cursor-pointer"
                      style={{ color: 'var(--accent)', background: 'var(--accent-soft)' }}
                    >
                      <Plus className="w-3 h-3" />
                      添加
                    </button>
                  </div>

                  {entries.length === 0 && !isAdding ? (
                    <p className="mt-2.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                      暂无记录，随对话自动沉淀或手动添加。
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {entries.map((entry) => (
                        <div
                          key={entry.key}
                          className="group flex items-start justify-between gap-2 rounded-xl px-3 py-2 text-[13px]"
                          style={{ background: 'var(--bg-canvas)' }}
                        >
                          <div className="min-w-0">
                            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                              {entry.key}：
                            </span>
                            <span style={{ color: 'var(--text-secondary)' }}>{entry.value}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleRemoveProfileEntry(key, entry.key)}
                            className="opacity-0 group-hover:opacity-70 hover:!opacity-100 rounded p-0.5 cursor-pointer"
                            style={{ color: 'var(--crimson)' }}
                            title="移除条目"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {isAdding && (
                    <div className="mt-3 space-y-2 rounded-xl border p-3" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-canvas)' }}>
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={newEntryKey}
                          onChange={(e) => setNewEntryKey(e.target.value)}
                          placeholder="属性名（如：饮品）"
                          className="rounded-lg border px-2.5 py-1.5 text-[12.5px] outline-none"
                          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                        />
                        <input
                          type="text"
                          value={newEntryVal}
                          onChange={(e) => setNewEntryVal(e.target.value)}
                          placeholder="内容（如：控糖、不喝咖啡）"
                          className="col-span-2 rounded-lg border px-2.5 py-1.5 text-[12.5px] outline-none"
                          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                        />
                      </div>
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAddingSection(null)}
                          className="rounded-lg px-2.5 py-1 text-[12px] cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAddProfileEntry(key)}
                          className="rounded-lg px-3 py-1 text-[12px] font-medium text-white cursor-pointer"
                          style={{ background: 'var(--accent)' }}
                        >
                          保存
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          {/* Right: L2 Bi-Temporal Memory Library (7 cols) */}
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
                      onClick={() => setStatusFilter(st)}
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

              {/* Search & Category filters */}
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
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
                  onClick={() => setCategoryFilter('')}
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
                    onClick={() => setCategoryFilter(cat)}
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

            {/* Memories List */}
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
                  const isEditing = editingMemId === m.id;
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
                              background:
                                m.trust_level === 'user_explicit' ? 'var(--emerald-soft)' : 'var(--amber-soft)',
                              color:
                                m.trust_level === 'user_explicit' ? 'var(--emerald)' : 'var(--amber)',
                            }}
                          >
                            <ShieldCheck className="w-3 h-3" />
                            {m.trust_level === 'user_explicit' ? '用户确认' : '对话推断'}
                          </span>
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
                                setEditingMemId(m.id);
                                setEditingMemContent(m.content);
                              }}
                              className="rounded-lg p-1.5 cursor-pointer"
                              style={{ color: 'var(--text-secondary)' }}
                              title="编辑记忆"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteMemory(m.id)}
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
                            value={editingMemContent}
                            onChange={(e) => setEditingMemContent(e.target.value)}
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
                              onClick={() => setEditingMemId(null)}
                              className="rounded-lg px-3 py-1 text-[12px] cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSaveMemoryEdit(m.id)}
                              className="inline-flex items-center gap-1 rounded-lg px-3 py-1 text-[12px] font-medium text-white cursor-pointer"
                              style={{ background: 'var(--accent)' }}
                            >
                              <Check className="w-3.5 h-3.5" />
                              保存
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p
                          className={`mt-2.5 text-[14px] leading-relaxed ${isSuperseded ? 'line-through' : ''}`}
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {m.content}
                        </p>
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
        </div>
      </div>
    </div>
  );
}
