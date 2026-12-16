import { useState } from 'react';
import { Plus, Sparkles, X } from 'lucide-react';
import {
  PROFILE_SECTION_LABELS,
  type ProfileEntry,
  type ProfileSectionKey,
  type UserProfileSection,
} from '@milo/shared';

const SECTION_ORDER: ProfileSectionKey[] = [
  'identity',
  'preferences',
  'routines',
  'relationships',
  'goals',
];

interface ProfilePanelProps {
  sections: UserProfileSection[];
  tokenUsed: number;
  tokenMax: number;
  onUpdateSection: (section: ProfileSectionKey, entries: ProfileEntry[]) => Promise<void>;
}

export function ProfilePanel({
  sections,
  tokenUsed,
  tokenMax,
  onUpdateSection,
}: ProfilePanelProps) {
  const [addingSection, setAddingSection] = useState<ProfileSectionKey | null>(null);
  const [newKey, setNewKey] = useState('');
  const [newVal, setNewVal] = useState('');

  const byKey = new Map(sections.map((s) => [s.section, s]));
  const tokenPct = Math.min(100, Math.round((tokenUsed / Math.max(1, tokenMax)) * 100));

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

  async function handleRemove(section: ProfileSectionKey, key: string) {
    const current = byKey.get(section)?.entries ?? [];
    await onUpdateSection(
      section,
      current.filter((e) => e.key !== key),
    );
  }

  return (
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
            {tokenUsed} / {tokenMax} tokens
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
          作为结构化核心画像按话题动态召回，不再硬塞进 System Prompt（零缓存失效）；外部低可信数据严禁自动篡改。
        </p>
      </div>

      {SECTION_ORDER.map((key) => {
        const sec = byKey.get(key);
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
                  setNewKey('');
                  setNewVal('');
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
                      onClick={() => void handleRemove(key, entry.key)}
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
              <div
                className="mt-3 space-y-2 rounded-xl border p-3"
                style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-canvas)' }}
              >
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={newKey}
                    onChange={(e) => setNewKey(e.target.value)}
                    placeholder="属性名（如：饮品）"
                    className="rounded-lg border px-2.5 py-1.5 text-[12.5px] outline-none"
                    style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  />
                  <input
                    type="text"
                    value={newVal}
                    onChange={(e) => setNewVal(e.target.value)}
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
        );
      })}
    </section>
  );
}
