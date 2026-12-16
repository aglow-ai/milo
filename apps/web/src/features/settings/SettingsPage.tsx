import { useCallback, useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import type { AppSettings, ProviderConfig } from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { useAppShell } from '../../context/AppShellContext.js';
import { api } from '../../lib/api.js';
import { ActiveModelBanner } from './ActiveModelBanner.js';
import { ContextBudgetSection } from './ContextBudgetSection.js';
import { LiteModelCard } from './LiteModelCard.js';
import { NotificationSection } from './NotificationSection.js';
import { ProviderConfigCard } from './ProviderConfigCard.js';

export function SettingsPage() {
  const { pushToast } = useToast();
  const { triggerRefresh } = useAppShell();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const { settings: s } = await api.getSettings();
      setSettings(s);
      setSavedSnapshot(JSON.stringify(s));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '加载设置失败', 'error');
    }
  }, [pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!settings) {
    return (
      <div className="flex h-full items-center justify-center text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
        正在加载设置...
      </div>
    );
  }

  const isDirty = JSON.stringify(settings) !== savedSnapshot;

  function updateProvider(id: string, patch: Partial<ProviderConfig>) {
    setSettings((prev) =>
      prev
        ? { ...prev, providers: prev.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)) }
        : prev,
    );
  }

  function selectPrimary(providerId: string, model: string) {
    setSettings((prev) =>
      prev
        ? {
            ...prev,
            primarySlot: { providerId, model },
          }
        : prev,
    );
  }

  async function handleSave() {
    if (!settings) return;
    setSaving(true);
    try {
      const { settings: updated } = await api.updateSettings(settings);
      setSettings(updated);
      setSavedSnapshot(JSON.stringify(updated));
      triggerRefresh();
      pushToast('所有设置已保存生效', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存设置失败', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="h-full overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[820px] space-y-8 pb-16">
        {/* Sticky-feel Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              系统设置
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: 'var(--text-secondary)' }}>
              所有凭证与记忆均仅存储在本地 SQLite，不上传至任何第三方中转服务。
            </p>
          </div>
          <div className="flex items-center gap-3">
            {isDirty && (
              <span className="text-[12px] font-medium" style={{ color: 'var(--amber)' }}>
                有未保存修改
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-[13.5px] font-semibold text-white transition hover:opacity-95 disabled:opacity-50 cursor-pointer"
              style={{
                background: 'var(--accent)',
                boxShadow: isDirty ? '0 4px 14px var(--accent-ring)' : 'var(--shadow-card)',
              }}
            >
              <Save className="w-4 h-4" />
              {saving ? '保存中...' : '保存设置'}
            </button>
          </div>
        </div>

        {/* Section 1: Clear Active Model Summary + Tabbed Provider Editor + Optional Lite Toggle */}
        <section className="space-y-4">
          <ActiveModelBanner settings={settings} />

          <ProviderConfigCard
            providers={settings.providers}
            primarySlot={settings.primarySlot}
            onUpdateProvider={updateProvider}
            onSelectPrimary={selectPrimary}
          />

          <LiteModelCard
            settings={settings}
            onChangeLiteSlot={(liteSlot) => setSettings({ ...settings, liteSlot })}
          />
        </section>

        <NotificationSection
          notifications={settings.notifications}
          onChange={(notifications) => setSettings({ ...settings, notifications })}
        />

        <ContextBudgetSection
          timezone={settings.timezone}
          contextBudget={settings.contextBudget}
          onTimezoneChange={(timezone) => setSettings({ ...settings, timezone })}
          onBudgetChange={(contextBudget) => setSettings({ ...settings, contextBudget })}
        />
      </div>
    </div>
  );
}
