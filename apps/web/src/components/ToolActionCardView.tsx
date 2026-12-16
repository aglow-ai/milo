import { useState } from 'react';
import {
  Bell,
  BookmarkPlus,
  Brain,
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Globe,
  Link2,
  Plug,
  Search,
  Undo2,
} from 'lucide-react';
import type { ToolActionCard } from '@milo/shared';
import { useToast } from './Toast.js';
import { api } from '../lib/api.js';

interface ToolActionCardViewProps {
  card: ToolActionCard;
  onUndo?: (card: ToolActionCard) => void;
  onNavigate?: (tab: 'schedule' | 'memory') => void;
}

interface CitationItem {
  title: string;
  url: string;
  snippet?: string;
}

const ACTION_BADGES: Record<ToolActionCard['action'], string> = {
  created: '已创建',
  updated: '已更新',
  deleted: '已取消',
  linked: '已关联',
  scheduled: '已设提醒',
  remembered: '已记住',
  forgotten: '已遗忘',
  recalled: '深度回忆',
  queried: '已查询',
  searched: '联网搜索',
  fetched: '网页读取',
  executed: '已执行',
};

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function ToolActionCardView({ card, onUndo, onNavigate }: ToolActionCardViewProps) {
  const { pushToast } = useToast();
  const [citationsOpen, setCitationsOpen] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [savedAsNote, setSavedAsNote] = useState(false);

  const iconConfig = (() => {
    switch (card.entityKind) {
      case 'event':
        return { Icon: Calendar, color: 'var(--indigo)', bg: 'var(--indigo-soft)', label: '日程' };
      case 'task':
        return { Icon: CheckSquare, color: 'var(--emerald)', bg: 'var(--emerald-soft)', label: '任务' };
      case 'trigger':
        return { Icon: Bell, color: 'var(--accent)', bg: 'var(--accent-soft)', label: '提醒' };
      case 'memory':
        return { Icon: Brain, color: 'var(--amber)', bg: 'var(--amber-soft)', label: '记忆' };
      case 'recall':
        return { Icon: Search, color: 'var(--indigo)', bg: 'var(--indigo-soft)', label: 'SAG-Mem' };
      case 'web_search':
        return { Icon: Globe, color: 'var(--indigo)', bg: 'var(--indigo-soft)', label: '联网' };
      case 'web_fetch':
        return { Icon: FileText, color: 'var(--emerald)', bg: 'var(--emerald-soft)', label: '网页' };
      case 'mcp':
        return { Icon: Plug, color: 'var(--amber)', bg: 'var(--amber-soft)', label: 'MCP' };
      case 'link':
        return { Icon: Link2, color: 'var(--text-secondary)', bg: 'var(--bg-subtle)', label: '关联' };
      default:
        return { Icon: FileText, color: 'var(--text-secondary)', bg: 'var(--bg-subtle)', label: '速记' };
    }
  })();

  const { Icon } = iconConfig;
  const canUndo =
    Boolean(onUndo) &&
    Boolean(card.entityId) &&
    (card.action === 'created' || card.action === 'scheduled' || card.action === 'remembered');

  const citations =
    card.entityKind === 'web_search' && Array.isArray(card.meta?.citations)
      ? (card.meta.citations as CitationItem[]).filter((c) => typeof c?.url === 'string')
      : [];

  const fetchUrl =
    card.entityKind === 'web_fetch' && typeof card.meta?.url === 'string'
      ? card.meta.url
      : undefined;

  async function handleSaveWebNote() {
    if (savingNote || savedAsNote || !fetchUrl) return;
    setSavingNote(true);
    try {
      const preview =
        typeof card.meta?.contentPreview === 'string' ? card.meta.contentPreview : '';
      await api.createItem({
        type: 'note',
        title: card.title || fetchUrl,
        content: `来源网址：${fetchUrl}\n\n${preview}`,
        tags: ['网页收藏'],
        props: { source_url: fetchUrl, domain: card.meta?.domain },
      });
      setSavedAsNote(true);
      pushToast('已将网页内容存为速记', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存速记失败', 'error');
    } finally {
      setSavingNote(false);
    }
  }

  return (
    <div
      className="rounded-xl border text-[13px] transition overflow-hidden"
      style={{
        background: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <div className="flex items-center gap-3 px-3.5 py-2.5">
        <div
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
          style={{ background: iconConfig.bg, color: iconConfig.color }}
        >
          <Icon className="w-4 h-4" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className="rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold shrink-0"
              style={{ background: iconConfig.bg, color: iconConfig.color }}
            >
              {iconConfig.label} · {ACTION_BADGES[card.action]}
            </span>
            <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
              {card.title}
            </span>
          </div>
          {card.subtitle && (
            <p className="mt-0.5 truncate text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {card.subtitle}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {citations.length > 0 && (
            <button
              type="button"
              onClick={() => setCitationsOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium transition hover:opacity-85 cursor-pointer"
              style={{ color: 'var(--indigo)', background: 'var(--indigo-soft)' }}
            >
              {citations.length} 条来源
              {citationsOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          )}

          {fetchUrl && (
            <>
              <a
                href={fetchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium transition hover:opacity-85"
                style={{ color: 'var(--text-secondary)', background: 'var(--bg-subtle)' }}
              >
                原网页
                <ExternalLink className="w-3 h-3" />
              </a>
              <button
                type="button"
                onClick={() => void handleSaveWebNote()}
                disabled={savingNote || savedAsNote}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium transition hover:opacity-85 disabled:opacity-70 cursor-pointer"
                style={{
                  color: savedAsNote ? 'var(--emerald)' : 'var(--accent)',
                  background: savedAsNote ? 'var(--emerald-soft)' : 'var(--accent-soft)',
                }}
              >
                {savedAsNote ? <Check className="w-3 h-3" /> : <BookmarkPlus className="w-3 h-3" />}
                {savedAsNote ? '已存速记' : savingNote ? '保存中...' : '存为速记'}
              </button>
            </>
          )}

          {onNavigate &&
            (card.entityKind === 'event' || card.entityKind === 'task' || card.entityKind === 'trigger') && (
              <button
                type="button"
                onClick={() => onNavigate('schedule')}
                className="rounded-lg px-2 py-1 text-[11.5px] font-medium transition hover:opacity-80 cursor-pointer"
                style={{ color: 'var(--text-secondary)', background: 'var(--bg-subtle)' }}
              >
                查看
              </button>
            )}
          {onNavigate && card.entityKind === 'memory' && (
            <button
              type="button"
              onClick={() => onNavigate('memory')}
              className="rounded-lg px-2 py-1 text-[11.5px] font-medium transition hover:opacity-80 cursor-pointer"
              style={{ color: 'var(--text-secondary)', background: 'var(--bg-subtle)' }}
            >
              记忆库
            </button>
          )}
          {canUndo && (
            <button
              type="button"
              onClick={() => onUndo?.(card)}
              title="撤销此操作"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium transition hover:opacity-80 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <Undo2 className="w-3 h-3" />
              撤销
            </button>
          )}
        </div>
      </div>

      {/* Collapsible citations drawer for web_search */}
      {citationsOpen && citations.length > 0 && (
        <div
          className="border-t px-3.5 py-2.5 space-y-2"
          style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-subtle)' }}
        >
          {citations.map((item, idx) => (
            <a
              key={`${item.url}-${idx}`}
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-start gap-2 rounded-lg px-2 py-1.5 transition hover:opacity-90"
              style={{ background: 'var(--bg-surface)' }}
            >
              <span
                className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-semibold tabular-nums"
                style={{ background: 'var(--indigo-soft)', color: 'var(--indigo)' }}
              >
                {idx + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className="truncate text-[12px] font-medium group-hover:underline"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {item.title}
                  </span>
                  <span
                    className="shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                    style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                  >
                    {safeHostname(item.url)}
                  </span>
                </div>
                {item.snippet && (
                  <p className="mt-0.5 line-clamp-2 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {item.snippet}
                  </p>
                )}
              </div>
              <ExternalLink className="mt-1 h-3 w-3 shrink-0 opacity-60" style={{ color: 'var(--text-muted)' }} />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
