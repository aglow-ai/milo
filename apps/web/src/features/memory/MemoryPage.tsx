import { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Wand2 } from 'lucide-react';
import type {
  Memory,
  MemoryCategory,
  ProfileEntry,
  ProfileSectionKey,
  UserProfileSection,
} from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { useAppShell } from '../../context/AppShellContext.js';
import { api } from '../../lib/api.js';
import { MemoryLibrary } from './MemoryLibrary.js';
import { ProfilePanel } from './ProfilePanel.js';

export function MemoryPage() {
  const { pushToast } = useToast();
  const { health, refreshSignal, openQuickCreate } = useAppShell();

  const [sections, setSections] = useState<UserProfileSection[]>([]);
  const [profileTokens, setProfileTokens] = useState({ used: 0, max: 1000 });
  const [memories, setMemories] = useState<Memory[]>([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'superseded' | 'all'>('active');
  const [categoryFilter, setCategoryFilter] = useState<MemoryCategory | ''>('');
  const [consolidating, setConsolidating] = useState(false);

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

  async function handleUpdateSection(section: ProfileSectionKey, entries: ProfileEntry[]) {
    await api.updateProfileSection(section, entries);
    void loadAll();
    pushToast('已更新核心画像', 'success');
  }

  async function handleEditMemory(id: string, content: string) {
    await api.updateMemory(id, { content });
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
      const added = results.reduce((s, r) => s + r.added, 0);
      const updated = results.reduce((s, r) => s + r.updated, 0);
      const superseded = results.reduce((s, r) => s + r.superseded, 0);
      if (added + updated + superseded > 0) {
        pushToast(`Sleep-Time 整理完成：新增 ${added} · 更新 ${updated} · 演进替代 ${superseded}`, 'success');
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

  return (
    <div className="h-full overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[1160px] space-y-6">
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
              disabled={consolidating || !health?.hasConfiguredModel}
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
              className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-[13px] font-medium transition hover:opacity-85 no-underline"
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
              onClick={() => openQuickCreate('memory')}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold text-white transition hover:opacity-95 cursor-pointer"
              style={{ background: 'var(--accent)' }}
            >
              <Plus className="w-4 h-4" />
              添加记忆
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <ProfilePanel
            sections={sections}
            tokenUsed={profileTokens.used}
            tokenMax={profileTokens.max}
            onUpdateSection={handleUpdateSection}
          />
          <MemoryLibrary
            memories={memories}
            query={query}
            statusFilter={statusFilter}
            categoryFilter={categoryFilter}
            onQueryChange={setQuery}
            onStatusChange={setStatusFilter}
            onCategoryChange={setCategoryFilter}
            onEdit={handleEditMemory}
            onDelete={handleDeleteMemory}
          />
        </div>
      </div>
    </div>
  );
}
