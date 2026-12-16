import type { LucideIcon } from 'lucide-react';
import { Plus } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  desc: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ icon: Icon, title, desc, actionLabel, onAction }: EmptyStateProps) {
  return (
    <div
      className="flex flex-col items-center justify-center rounded-2xl border border-dashed py-14 px-6 text-center"
      style={{ borderColor: 'var(--border-strong)', background: 'var(--bg-surface)' }}
    >
      <div
        className="flex h-12 w-12 items-center justify-center rounded-2xl"
        style={{ background: 'var(--bg-sidebar)', color: 'var(--text-muted)' }}
      >
        <Icon className="w-6 h-6" />
      </div>
      <h3 className="mt-4 text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
        {title}
      </h3>
      <p className="mt-1.5 max-w-[380px] text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        {desc}
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold text-white cursor-pointer"
          style={{ background: 'var(--accent)' }}
        >
          <Plus className="w-4 h-4" />
          {actionLabel}
        </button>
      )}
    </div>
  );
}
