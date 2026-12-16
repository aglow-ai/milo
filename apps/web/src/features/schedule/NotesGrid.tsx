import { FileText, Trash2 } from 'lucide-react';
import type { Item } from '@milo/shared';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { formatDateTimeShort } from '../../lib/format.js';

interface NotesGridProps {
  notes: Item[];
  onCreate: () => void;
  onDelete: (note: Item) => void;
}

export function NotesGrid({ notes, onCreate, onDelete }: NotesGridProps) {
  if (notes.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="暂无速记归档"
        desc="随手记下的灵感，以及对话中粘贴的超长文本会自动归档于此并支持全文检索。"
        actionLabel="新建速记"
        onAction={onCreate}
      />
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
      {notes.map((n) => (
        <div
          key={n.id}
          className="group flex flex-col justify-between rounded-2xl border p-4"
          style={{
            background: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            boxShadow: 'var(--shadow-card)',
          }}
        >
          <div>
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                {n.title}
              </h3>
              <button
                type="button"
                onClick={() => onDelete(n)}
                className="opacity-0 group-hover:opacity-75 hover:!opacity-100 rounded-lg p-1 cursor-pointer"
                style={{ color: 'var(--crimson)' }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <p
              className="mt-2 line-clamp-4 whitespace-pre-wrap text-[13px] leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {n.content || '（无正文）'}
            </p>
          </div>
          <div className="mt-3 flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
            <div className="flex flex-wrap gap-1">
              {n.tags.map((tag) => (
                <span key={tag} className="rounded-md px-1.5 py-0.5" style={{ background: 'var(--bg-subtle)' }}>
                  #{tag}
                </span>
              ))}
            </div>
            <span className="tabular-nums">{formatDateTimeShort(n.updated_at)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
