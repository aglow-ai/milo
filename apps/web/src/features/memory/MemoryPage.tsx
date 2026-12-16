import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Brain, Download, History, Plus, Sparkles, User } from 'lucide-react';
import type {
  Memory,
  MemoryCategory,
  ProfileEntry,
  ProfileSectionKey,
  UserProfileSection,
} from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { useAppShell } from '../../context/AppShellContext.js';
import { type MemoryCounts, api } from '../../lib/api.js';
import { MemoryLibrary } from './MemoryLibrary.js';
import { ProfilePanel } from './ProfilePanel.js';

type MemoryTabId = 'profile' | 'list' | 'history';

const PAGE_SIZE = 20;

function resolveTab(raw?: string): MemoryTabId {
  if (raw === 'list' || raw === 'history' || raw === 'profile') return raw;
  return 'profile';
}

export function MemoryPage() {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { health, refreshSignal, openQuickCreate } = useAppShell();

  const activeTab = resolveTab(tab);

  const [sections, setSections] = useState<UserProfileSection[]>([]);
  const [counts, setCounts] = useState<MemoryCounts>({
    active: 0,
    permanent: 0,
    episodic: 0,
    superseded: 0,
  });

  // Paginated list state for active / history tabs
  const [memories, setMemories] = useState<Memory[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [query, setQuery] = useState('');
  const [ttlFilter, setTtlFilter] = useState<'all' | 'permanent' | 'episodic'>('all');
  const [categoryFilter, setCategoryFilter] = useState<MemoryCategory | ''>('');
  const [consolidating, setConsolidating] = useState(false);

  const loadProfileAndCounts = useCallback(async () => {
    try {
      const [prof, meta] = await Promise.all([
        api.getProfile(),
        api.listMemories({ status: 'active', limit: 1 }),
      ]);
      setSections(prof.sections);
      if (meta.counts) setCounts(meta.counts);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '加载画像失败', 'error');
    }
  }, [pushToast]);

  const loadMemoryPage = useCallback(
    async (offset: number, append: boolean) => {
      if (activeTab === 'profile') return;
      if (append) setLoadingMore(true);
      else setLoadingList(true);

      try {
        const res = await api.listMemories({
          status: activeTab === 'history' ? 'superseded' : 'active',
          category: categoryFilter || undefined,
          ttl_kind:
            activeTab === 'list' && ttlFilter !== 'all' ? ttlFilter : undefined,
          q: query.trim() || undefined,
          limit: PAGE_SIZE,
          offset,
        });
        setMemories((prev) => (append ? [...prev, ...res.memories] : res.memories));
        setTotal(res.total);
        setHasMore(res.hasMore);
        if (res.counts) setCounts(res.counts);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '加载记忆失败', 'error');
      } finally {
        setLoadingList(false);
        setLoadingMore(false);
      }
    },
    [activeTab, categoryFilter, ttlFilter, query, pushToast],
  );

  useEffect(() => {
    void loadProfileAndCounts();
  }, [loadProfileAndCounts, refreshSignal]);

  useEffect(() => {
    if (activeTab === 'profile') return;
    const t = setTimeout(() => void loadMemoryPage(0, false), query ? 180 : 0);
    return () => clearTimeout(t);
  }, [activeTab, loadMemoryPage, refreshSignal, query]);

  const profileCount = sections.reduce((sum, s) => sum + s.entries.length, 0);

  async function handleUpdateSection(section: ProfileSectionKey, entries: ProfileEntry[]) {
    await api.updateProfileSection(section, entries);
    void loadProfileAndCounts();
    pushToast('已更新个人画像', 'success');
  }

  async function handleRenameSection(section: ProfileSectionKey, nextSection: ProfileSectionKey) {
    await api.renameProfileSection(section, nextSection);
    void loadProfileAndCounts();
    pushToast(`已将分类重命名为「${nextSection}」`, 'success');
  }

  async function handleDeleteSection(section: ProfileSectionKey) {
    await api.deleteProfileSection(section);
    void loadProfileAndCounts();
    pushToast(`已删除分类「${section}」`, 'info');
  }

  async function handleEditMemory(id: string, content: string) {
    const { memory } = await api.updateMemory(id, { content });
    setMemories((prev) => prev.map((m) => (m.id === id ? memory : m)));
    pushToast('记忆已更新', 'success');
  }

  async function handleDeleteMemory(id: string) {
    await api.deleteMemory(id);
    setMemories((prev) => prev.filter((m) => m.id !== id));
    setTotal((t) => Math.max(0, t - 1));
    void loadProfileAndCounts();
    pushToast('已删除记忆', 'info');
  }

  async function handleRunConsolidation() {
    if (consolidating) return;
    setConsolidating(true);
    try {
      const { results } = await api.consolidateMemories();
      const added = results.reduce((s, r) => s + r.added, 0);
      const updated = results.reduce((s, r) => s + r.updated, 0);
      const superseded = results.reduce((s, r) => s + r.superseded, 0);
      if (added + updated + superseded > 0) {
        pushToast(`整理完成：新增 ${added} · 更新 ${updated} · 替代 ${superseded}`, 'success');
      } else {
        pushToast('近期对话已全部整理完成，暂无新增内容', 'info');
      }
      await loadProfileAndCounts();
      if (activeTab !== 'profile') {
        await loadMemoryPage(0, false);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '整理记忆失败', 'error');
    } finally {
      setConsolidating(false);
    }
  }

  const tabs: Array<{ id: MemoryTabId; label: string; count: number; Icon: typeof User }> = [
    { id: 'profile', label: '个人画像', count: profileCount, Icon: User },
    { id: 'list', label: '记忆库', count: counts.active, Icon: Brain },
    { id: 'history', label: '历史变化', count: counts.superseded, Icon: History },
  ];

  return (
    <div className="h-full overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[880px] space-y-6 pb-16">
        {/* Clean Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              记忆与画像
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: 'var(--text-secondary)' }}>
              Milo 在日常对话中记住的关于你的一切，随时可查看、编辑或删除。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRunConsolidation()}
              disabled={consolidating || !health?.hasConfiguredModel}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-[13px] font-medium transition hover:opacity-85 disabled:opacity-45 cursor-pointer"
              style={{
                background: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              {consolidating ? '整理中...' : '整理对话记忆'}
            </button>

            <a
              href="/api/memories/export.md"
              download="milo-memory-snapshot.md"
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[13px] font-medium transition hover:opacity-85 no-underline"
              style={{
                background: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
              title="导出为 Markdown 文件"
            >
              <Download className="w-3.5 h-3.5" />
              导出
            </a>

            <button
              type="button"
              onClick={() => openQuickCreate('memory')}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold text-white transition hover:opacity-95 cursor-pointer"
              style={{ background: 'var(--accent)' }}
            >
              <Plus className="w-4 h-4" />
              添加记忆
            </button>
          </div>
        </div>

        {/* Consistent 3-Tab Sub-Navigation */}
        <div
          className="grid grid-cols-3 gap-1.5 rounded-2xl border p-1.5"
          style={{
            background: 'var(--bg-sidebar)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {tabs.map(({ id, label, count, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigate(`/memory/${id}`)}
                className="inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium transition cursor-pointer"
                style={{
                  background: active ? 'var(--bg-surface)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  boxShadow: active ? 'var(--shadow-card)' : 'none',
                }}
              >
                <Icon
                  className="w-4 h-4 shrink-0"
                  style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}
                />
                <span>{label}</span>
                <span
                  className="rounded-full px-1.5 py-0.5 text-[11px] tabular-nums"
                  style={{
                    background: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    color: active ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active View */}
        {activeTab === 'profile' && (
          <ProfilePanel
            sections={sections}
            onUpdateSection={handleUpdateSection}
            onRenameSection={handleRenameSection}
            onDeleteSection={handleDeleteSection}
          />
        )}

        {(activeTab === 'list' || activeTab === 'history') && (
          <MemoryLibrary
            memories={memories}
            total={total}
            hasMore={hasMore}
            loading={loadingList}
            loadingMore={loadingMore}
            counts={counts}
            mode={activeTab === 'history' ? 'superseded' : 'active'}
            query={query}
            ttlFilter={ttlFilter}
            categoryFilter={categoryFilter}
            onQueryChange={setQuery}
            onTtlChange={setTtlFilter}
            onCategoryChange={setCategoryFilter}
            onLoadMore={() => void loadMemoryPage(memories.length, true)}
            onEdit={handleEditMemory}
            onDelete={handleDeleteMemory}
          />
        )}
      </div>
    </div>
  );
}
