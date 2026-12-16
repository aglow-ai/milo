import { useState } from 'react';
import {
  Check,
  Clock,
  Edit3,
  Heart,
  Plus,
  Target,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  PROFILE_SECTION_LABELS,
  type ProfileEntry,
  type ProfileSectionKey,
  type UserProfileSection,
} from '@milo/shared';

const SECTION_META: Array<{
  key: ProfileSectionKey;
  Icon: typeof User;
  placeholderKey: string;
  placeholderVal: string;
}> = [
  { key: 'identity', Icon: User, placeholderKey: '如：居住地', placeholderVal: '如：上海' },
  { key: 'preferences', Icon: Heart, placeholderKey: '如：旅行节奏', placeholderVal: '如：带父母偏好轻松休闲' },
  { key: 'routines', Icon: Clock, placeholderKey: '如：饮食习惯', placeholderVal: '如：平时自己做饭' },
  { key: 'relationships', Icon: Users, placeholderKey: '如：父母', placeholderVal: '如：都在 60 多岁' },
  { key: 'goals', Icon: Target, placeholderKey: '如：减重目标', placeholderVal: '如：170 斤减到 130 斤' },
];

interface ProfilePanelProps {
  sections: UserProfileSection[];
  onUpdateSection: (section: ProfileSectionKey, entries: ProfileEntry[]) => Promise<void>;
}

export function ProfilePanel({ sections, onUpdateSection }: ProfilePanelProps) {
  const [addingSection, setAddingSection] = useState<ProfileSectionKey | null>(null);
  const [newKey, setNewKey] = useState('');
  const [newVal, setNewVal] = useState('');

  const [editing, setEditing] = useState<{
    section: ProfileSectionKey;
    origKey: string;
    key: string;
    value: string;
  } | null>(null);

  const byKey = new Map(sections.map((s) => [s.section, s]));

  async function handleAdd(section: ProfileSectionKey) {
    if (!newKey.trim() || !newVal.trim()) return;
    const current = byKey.get(section)?.entries ?? [];
    const next: ProfileEntry[] = [
      ...current.filter((e) => e.key.toLowerCase() !== newKey.trim().toLowerCase()),
      { key: newKey.trim(), value: newVal.trim(), updated_at: Date.now() },
    ];
    await onUpdateSection(section, next);
    setAddingSection(null);
    setNewKey('');
    setNewVal('');
  }

  async function handleSaveEdit() {
    if (!editing || !editing.key.trim() || !editing.value.trim()) return;
    const current = byKey.get(editing.section)?.entries ?? [];
    const next = current.map((e) =>
      e.key === editing.origKey
        ? { key: editing.key.trim(), value: editing.value.trim(), updated_at: Date.now() }
        : e,
    );
    await onUpdateSection(editing.section, next);
    setEditing(null);
  }

  async function handleRemove(section: ProfileSectionKey, key: string) {
    const current = byKey.get(section)?.entries ?? [];
    await onUpdateSection(
      section,
      current.filter((e) => e.key !== key),
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {SECTION_META.map(({ key, Icon, placeholderKey, placeholderVal }, idx) => {
        const sec = byKey.get(key);
        const entries = sec?.entries ?? [];
        const isAdding = addingSection === key;
        const spanFull = idx === SECTION_META.length - 1 && SECTION_META.length % 2 === 1;

        return (
          <div
            key={key}
            className={`rounded-2xl border overflow-hidden ${spanFull ? 'md:col-span-2' : ''}`}
            style={{
              background: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            {/* Card Header */}
            <div
              className="flex items-center justify-between border-b px-4 py-3"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center gap-2">
                <Icon className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {PROFILE_SECTION_LABELS[key]}
                </h2>
                {entries.length > 0 && (
                  <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {entries.length}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setAddingSection(isAdding ? null : key);
                  setNewKey('');
                  setNewVal('');
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium transition hover:opacity-80 cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                添加
              </button>
            </div>

            {/* Entries List */}
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {entries.length === 0 && !isAdding ? (
                <div className="px-4 py-5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                  暂未记录，聊天时会自动补充，也可点击右上角手动添加。
                </div>
              ) : (
                entries.map((entry) => {
                  const isEditingThis =
                    editing?.section === key && editing.origKey === entry.key;

                  if (isEditingThis) {
                    return (
                      <div key={entry.key} className="p-3.5 space-y-2.5" style={{ background: 'var(--bg-subtle)' }}>
                        <div className="grid grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={editing.key}
                            onChange={(e) => setEditing({ ...editing, key: e.target.value })}
                            className="rounded-lg border px-2.5 py-1.5 text-[12.5px] outline-none"
                            style={{
                              background: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          />
                          <input
                            type="text"
                            value={editing.value}
                            onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleSaveEdit();
                              if (e.key === 'Escape') setEditing(null);
                            }}
                            className="col-span-2 rounded-lg border px-2.5 py-1.5 text-[12.5px] outline-none"
                            style={{
                              background: 'var(--bg-surface)',
                              borderColor: 'var(--accent)',
                              color: 'var(--text-primary)',
                            }}
                          />
                        </div>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditing(null)}
                            className="rounded-lg px-2.5 py-1 text-[12px] cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveEdit()}
                            className="inline-flex items-center gap-1 rounded-lg px-3 py-1 text-[12px] font-medium text-white cursor-pointer"
                            style={{ background: 'var(--accent)' }}
                          >
                            <Check className="w-3 h-3" />
                            保存
                          </button>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={entry.key}
                      className="group flex items-start justify-between gap-3 px-4 py-3 text-[13.5px] transition"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-baseline sm:gap-3">
                        <span
                          className="shrink-0 text-[12.5px] font-medium sm:w-[92px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {entry.key}
                        </span>
                        <span className="leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                          {entry.value}
                        </span>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 transition">
                        <button
                          type="button"
                          onClick={() =>
                            setEditing({
                              section: key,
                              origKey: entry.key,
                              key: entry.key,
                              value: entry.value,
                            })
                          }
                          className="rounded-lg p-1 cursor-pointer hover:opacity-80"
                          style={{ color: 'var(--text-secondary)' }}
                          title="编辑"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemove(key, entry.key)}
                          className="rounded-lg p-1 cursor-pointer hover:opacity-80"
                          style={{ color: 'var(--crimson)' }}
                          title="删除"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}

              {isAdding && (
                <div className="p-3.5 space-y-2.5" style={{ background: 'var(--bg-subtle)' }}>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={newKey}
                      onChange={(e) => setNewKey(e.target.value)}
                      placeholder={placeholderKey}
                      autoFocus
                      className="rounded-lg border px-2.5 py-1.5 text-[12.5px] outline-none"
                      style={{
                        background: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <input
                      type="text"
                      value={newVal}
                      onChange={(e) => setNewVal(e.target.value)}
                      placeholder={placeholderVal}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleAdd(key);
                        if (e.key === 'Escape') setAddingSection(null);
                      }}
                      className="col-span-2 rounded-lg border px-2.5 py-1.5 text-[12.5px] outline-none"
                      style={{
                        background: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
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
                      onClick={() => void handleAdd(key)}
                      className="rounded-lg px-3 py-1 text-[12px] font-medium text-white cursor-pointer"
                      style={{ background: 'var(--accent)' }}
                    >
                      保存
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
