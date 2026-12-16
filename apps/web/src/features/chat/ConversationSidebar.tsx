import { useMemo, useState } from 'react';
import { MessageSquarePlus, Search, Trash2 } from 'lucide-react';
import type { Conversation } from '@milo/shared';
import type { RunningRunInfo } from '../../lib/api.js';
import { formatRelativeTime } from '../../lib/format.js';

interface ConversationSidebarProps {
  conversations: Conversation[];
  runningRuns: Record<string, RunningRunInfo>;
  activeConvId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDelete: (id: string) => void;
}

export function ConversationSidebar({
  conversations,
  runningRuns,
  activeConvId,
  onSelect,
  onNewChat,
  onDelete,
}: ConversationSidebarProps) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, search]);

  const runningCount = Object.keys(runningRuns).length;

  return (
    <aside
      className="hidden md:flex w-[252px] shrink-0 flex-col border-r"
      style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="p-3 space-y-2.5">
        <button
          type="button"
          onClick={onNewChat}
          className="flex w-full items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-[13.5px] font-semibold text-white transition hover:opacity-95 cursor-pointer"
          style={{ background: 'var(--accent)', boxShadow: 'var(--shadow-card)' }}
        >
          <MessageSquarePlus className="w-4 h-4" />
          新建对话
        </button>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索历史对话..."
            className="w-full rounded-xl border py-1.5 pl-8 pr-3 text-[12.5px] outline-none"
            style={{
              background: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        {runningCount > 0 && (
          <div
            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <span className="relative flex h-2 w-2 shrink-0">
              <span
                className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75"
                style={{ background: 'var(--accent)' }}
              />
              <span
                className="relative inline-flex h-2 w-2 rounded-full"
                style={{ background: 'var(--accent)' }}
              />
            </span>
            <span>{runningCount} 个对话正在后台回复</span>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
        {filtered.length === 0 ? (
          <p className="px-3 py-8 text-center text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            暂无历史会话
          </p>
        ) : (
          filtered.map((conv) => {
            const active = conv.id === activeConvId;
            const runInfo = runningRuns[conv.id];
            const isRunning = Boolean(runInfo);

            return (
              <div
                key={conv.id}
                onClick={() => onSelect(conv.id)}
                className="group flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 cursor-pointer transition"
                style={{
                  background: active
                    ? 'var(--bg-surface)'
                    : isRunning
                      ? 'var(--accent-soft)'
                      : 'transparent',
                  borderColor: isRunning
                    ? 'var(--accent-ring)'
                    : active
                      ? 'var(--border-subtle)'
                      : 'transparent',
                  boxShadow: active ? 'var(--shadow-card)' : 'none',
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isRunning && (
                      <span className="relative flex h-2 w-2 shrink-0" title="正在回复中">
                        <span
                          className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75"
                          style={{ background: 'var(--accent)' }}
                        />
                        <span
                          className="relative inline-flex h-2 w-2 rounded-full"
                          style={{ background: 'var(--accent)' }}
                        />
                      </span>
                    )}
                    <p
                      className="truncate text-[13px] font-medium"
                      style={{
                        color: active || isRunning ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {conv.title}
                    </p>
                  </div>

                  <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
                    {isRunning ? (
                      <span
                        className="truncate text-[11px] font-medium"
                        style={{ color: 'var(--accent)' }}
                      >
                        {runInfo.status || '正在回复...'}
                      </span>
                    ) : (
                      <p className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {formatRelativeTime(conv.updated_at)}
                      </p>
                    )}
                  </div>
                </div>

                {isRunning ? (
                  <span
                    className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                    style={{
                      background: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      color: 'var(--accent)',
                    }}
                  >
                    回复中
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(conv.id);
                    }}
                    className="opacity-0 group-hover:opacity-70 hover:!opacity-100 rounded-lg p-1 transition cursor-pointer"
                    style={{ color: 'var(--crimson)' }}
                    aria-label="删除会话"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
