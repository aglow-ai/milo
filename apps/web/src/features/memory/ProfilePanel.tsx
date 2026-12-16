import { useState } from 'react';
import {
  Check,
  Edit3,
  FolderPlus,
  Plus,
  Tag,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  type ProfileEntry,
  type ProfileSectionKey,
  SUGGESTED_PROFILE_SECTIONS,
  type UserProfileSection,
  getProfileSectionLabel,
} from '@milo/shared';

interface ProfilePanelProps {
  sections: UserProfileSection[];
  onUpdateSection: (section: ProfileSectionKey, entries: ProfileEntry[]) => Promise<void>;
  onRenameSection: (section: ProfileSectionKey, nextSection: ProfileSectionKey) => Promise<void>;
  onDeleteSection: (section: ProfileSectionKey) => Promise<void>;
}

export function ProfilePanel({
  sections,
  onUpdateSection,
  onRenameSection,
  onDeleteSection,
}: ProfilePanelProps) {
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  const [renamingSection, setRenamingSection] = useState<{
    orig: string;
    next: string;
  } | null>(null);

  const [addingEntrySection, setAddingEntrySection] = useState<string | null>(null);
  const [newKey, setNewKey] = useState('');
  const [newVal, setNewVal] = useState('');

  const [editingEntry, setEditingEntry] = useState<{
    section: string;
    origKey: string;
    key: string;
    value: string;
  } | null>(null);

  const existingNames = new Set(sections.map((s) => getProfileSectionLabel(s.section)));
  const availableSuggestions = SUGGESTED_PROFILE_SECTIONS.filter((s) => !existingNames.has(s));

  async function handleCreateCategory(rawName: string) {
    const name = rawName.trim();
    if (!name) return;
    const existing = sections.find((s) => s.section === name);
    if (!existing) {
      await onUpdateSection(name, []);
    }
    setCreatingCategory(false);
    setNewCategoryName('');
    setAddingEntrySection(name);
    setNewKey('');
    setNewVal('');
  }

  async function handleConfirmRename() {
    if (!renamingSection) return;
    const next = renamingSection.next.trim();
    if (!next || next === renamingSection.orig) {
      setRenamingSection(null);
      return;
    }
    await onRenameSection(renamingSection.orig, next);
    setRenamingSection(null);
  }

  async function handleAddEntry(section: string) {
    if (!newKey.trim() || !newVal.trim()) return;
    const current = sections.find((s) => s.section === section)?.entries ?? [];
    const next: ProfileEntry[] = [
      ...current.filter((e) => e.key.toLowerCase() !== newKey.trim().toLowerCase()),
      { key: newKey.trim(), value: newVal.trim(), updated_at: Date.now() },
    ];
    await onUpdateSection(section, next);
    setAddingEntrySection(null);
    setNewKey('');
    setNewVal('');
  }

  async function handleSaveEditEntry() {
    if (!editingEntry || !editingEntry.key.trim() || !editingEntry.value.trim()) return;
    const current = sections.find((s) => s.section === editingEntry.section)?.entries ?? [];
    const next = current.map((e) =>
      e.key === editingEntry.origKey
        ? { key: editingEntry.key.trim(), value: editingEntry.value.trim(), updated_at: Date.now() }
        : e,
    );
    await onUpdateSection(editingEntry.section, next);
    setEditingEntry(null);
  }

  async function handleRemoveEntry(section: string, key: string) {
    const current = sections.find((s) => s.section === section)?.entries ?? [];
    await onUpdateSection(
      section,
      current.filter((e) => e.key !== key),
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
          分类会随你的日常对话自然生长，也支持自由新建、重命名或删除任意维度。
        </p>
        <button
          type="button"
          onClick={() => {
            setCreatingCategory((v) => !v);
            setNewCategoryName('');
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12.5px] font-medium transition hover:opacity-85 cursor-pointer"
          style={{
            background: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <FolderPlus className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          新建分类
        </button>
      </div>

      {/* Inline New Category Creator */}
      {creatingCategory && (
        <div
          className="rounded-2xl border p-4 space-y-3"
          style={{
            background: 'var(--bg-surface)',
            borderColor: 'var(--accent-ring)',
            boxShadow: 'var(--shadow-card)',
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateCategory(newCategoryName);
                if (e.key === 'Escape') setCreatingCategory(false);
              }}
              placeholder="输入自定义分类名，如：健康与运动、工作与技术、投资偏好..."
              autoFocus
              className="flex-1 min-w-[220px] rounded-xl border px-3 py-2 text-[13px] outline-none"
              style={{
                background: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <button
              type="button"
              onClick={() => void handleCreateCategory(newCategoryName)}
              disabled={!newCategoryName.trim()}
              className="rounded-xl px-4 py-2 text-[13px] font-semibold text-white transition hover:opacity-95 disabled:opacity-45 cursor-pointer"
              style={{ background: 'var(--accent)' }}
            >
              创建
            </button>
            <button
              type="button"
              onClick={() => setCreatingCategory(false)}
              className="rounded-xl px-3 py-2 text-[13px] cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              取消
            </button>
          </div>

          {availableSuggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                常用推荐：
              </span>
              {availableSuggestions.map((label) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => void handleCreateCategory(label)}
                  className="rounded-lg border px-2.5 py-1 text-[12px] font-medium transition hover:opacity-85 cursor-pointer"
                  style={{
                    background: 'var(--bg-subtle)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  + {label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Empty State */}
      {sections.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center rounded-2xl border border-dashed py-14 px-6 text-center"
          style={{ borderColor: 'var(--border-strong)', background: 'var(--bg-surface)' }}
        >
          <User className="w-7 h-7 opacity-50" style={{ color: 'var(--text-muted)' }} />
          <p className="mt-3 text-[14px] font-medium" style={{ color: 'var(--text-primary)' }}>
            还没有建立个人画像
          </p>
          <p className="mt-1 max-w-[360px] text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            和 Milo 聊天时会自动沉淀关于你的信息，也可以先从下面挑选一个维度手动开始。
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {SUGGESTED_PROFILE_SECTIONS.slice(0, 5).map((label) => (
              <button
                key={label}
                type="button"
                onClick={() => void handleCreateCategory(label)}
                className="rounded-xl border px-3 py-1.5 text-[12.5px] font-medium transition hover:opacity-85 cursor-pointer"
                style={{
                  background: 'var(--bg-subtle)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                + {label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {sections.map((sec, idx) => {
            const label = getProfileSectionLabel(sec.section);
            const entries = sec.entries ?? [];
            const isAdding = addingEntrySection === sec.section;
            const isRenaming = renamingSection?.orig === sec.section;
            const spanFull = idx === sections.length - 1 && sections.length % 2 === 1;

            return (
              <div
                key={sec.section}
                className={`rounded-2xl border overflow-hidden ${spanFull ? 'md:col-span-2' : ''}`}
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  boxShadow: 'var(--shadow-card)',
                }}
              >
                {/* Card Header */}
                <div
                  className="group/header flex items-center justify-between gap-2 border-b px-4 py-3"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  {isRenaming ? (
                    <div className="flex flex-1 items-center gap-1.5">
                      <input
                        type="text"
                        value={renamingSection.next}
                        onChange={(e) =>
                          setRenamingSection({ ...renamingSection, next: e.target.value })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleConfirmRename();
                          if (e.key === 'Escape') setRenamingSection(null);
                        }}
                        autoFocus
                        className="flex-1 rounded-lg border px-2.5 py-1 text-[13px] font-semibold outline-none"
                        style={{
                          background: 'var(--bg-canvas)',
                          borderColor: 'var(--accent)',
                          color: 'var(--text-primary)',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => void handleConfirmRename()}
                        className="rounded-lg p-1.5 text-white cursor-pointer"
                        style={{ background: 'var(--accent)' }}
                        title="确认重命名"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingSection(null)}
                        className="rounded-lg p-1.5 cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                        title="取消"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2 min-w-0">
                        <Tag className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                        <h2
                          className="truncate text-[14px] font-semibold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {label}
                        </h2>
                        {entries.length > 0 && (
                          <span
                            className="text-[11.5px] tabular-nums"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {entries.length}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setRenamingSection({ orig: sec.section, next: label })}
                          className="opacity-0 group-hover/header:opacity-100 rounded-lg p-1 transition hover:opacity-80 cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                          title="重命名分类"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteSection(sec.section)}
                          className="opacity-0 group-hover/header:opacity-100 rounded-lg p-1 transition hover:opacity-80 cursor-pointer"
                          style={{ color: 'var(--crimson)' }}
                          title="删除整个分类"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEntry(null);
                            setAddingEntrySection(isAdding ? null : sec.section);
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
                    </>
                  )}
                </div>

                {/* Entries List */}
                <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {entries.length === 0 && !isAdding ? (
                    <div className="px-4 py-5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                      暂无条目，点击右上角「添加」即可记录。
                    </div>
                  ) : (
                    entries.map((entry) => {
                      const isEditingThis =
                        editingEntry?.section === sec.section &&
                        editingEntry.origKey === entry.key;

                      if (isEditingThis) {
                        return (
                          <div
                            key={entry.key}
                            className="p-3.5 space-y-2.5"
                            style={{ background: 'var(--bg-subtle)' }}
                          >
                            <div className="grid grid-cols-3 gap-2">
                              <input
                                type="text"
                                value={editingEntry.key}
                                onChange={(e) =>
                                  setEditingEntry({ ...editingEntry, key: e.target.value })
                                }
                                className="rounded-lg border px-2.5 py-1.5 text-[12.5px] outline-none"
                                style={{
                                  background: 'var(--bg-surface)',
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--text-primary)',
                                }}
                              />
                              <input
                                type="text"
                                value={editingEntry.value}
                                onChange={(e) =>
                                  setEditingEntry({ ...editingEntry, value: e.target.value })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void handleSaveEditEntry();
                                  if (e.key === 'Escape') setEditingEntry(null);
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
                                onClick={() => setEditingEntry(null)}
                                className="rounded-lg px-2.5 py-1 text-[12px] cursor-pointer"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                取消
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveEditEntry()}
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
                              className="shrink-0 text-[12.5px] font-medium sm:w-[96px]"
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
                                setEditingEntry({
                                  section: sec.section,
                                  origKey: entry.key,
                                  key: entry.key,
                                  value: entry.value,
                                })
                              }
                              className="rounded-lg p-1 cursor-pointer hover:opacity-80"
                              style={{ color: 'var(--text-secondary)' }}
                              title="编辑条目"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRemoveEntry(sec.section, entry.key)}
                              className="rounded-lg p-1 cursor-pointer hover:opacity-80"
                              style={{ color: 'var(--crimson)' }}
                              title="移除条目"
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
                          placeholder="属性名"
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
                          placeholder="具体内容"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleAddEntry(sec.section);
                            if (e.key === 'Escape') setAddingEntrySection(null);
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
                          onClick={() => setAddingEntrySection(null)}
                          className="rounded-lg px-2.5 py-1 text-[12px] cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAddEntry(sec.section)}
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
      )}
    </div>
  );
}
