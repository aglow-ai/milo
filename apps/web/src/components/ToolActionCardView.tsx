import {
  Bell,
  Brain,
  Calendar,
  CheckSquare,
  FileText,
  Link2,
  Search,
  Undo2,
} from 'lucide-react';
import type { ToolActionCard } from '@milo/shared';

interface ToolActionCardViewProps {
  card: ToolActionCard;
  onUndo?: (card: ToolActionCard) => void;
  onNavigate?: (tab: 'schedule' | 'memory') => void;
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
};

export function ToolActionCardView({ card, onUndo, onNavigate }: ToolActionCardViewProps) {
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

  return (
    <div
      className="flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-[13px] transition"
      style={{
        background: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <div
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
        style={{ background: iconConfig.bg, color: iconConfig.color }}
      >
        <Icon className="w-4 h-4" />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span
            className="rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold"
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
        {onNavigate && (card.entityKind === 'event' || card.entityKind === 'task' || card.entityKind === 'trigger') && (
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
  );
}
