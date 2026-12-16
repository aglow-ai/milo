import { useCallback, useEffect, useState } from 'react';
import { Cpu, Save } from 'lucide-react';
import type { AppSettings, ProviderConfig } from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { useAppShell } from '../../context/AppShellContext.js';
import { api } from '../../lib/api.js';
import { ContextBudgetSection } from './ContextBudgetSection.js';
import { ModelSlotRouterCard } from './ModelSlotRouterCard.js';
import { NotificationSection } from './NotificationSection.js';
import { ProviderCards } from './ProviderCards.js';

export function SettingsPage() {
  const { pushToast } = useToast();
  const { triggerRefresh } = useAppShell();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const { settings: s } = await api.getSettings();
      setSettings(s);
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

  function updateProvider(id: string, patch: Partial<ProviderConfig>) {
    setSettings((prev) =>
      prev
        ? { ...prev, providers: prev.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)) }
        : prev,
    );
  }

  async function handleSave() {
    if (!settings) return;
    setSaving(true);
    try {
      const { settings: updated } = await api.updateSettings(settings);
      setSettings(updated);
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
      <div className="mx-auto max-w-[880px] space-y-6 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              系统设置
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: 'var(--text-secondary)' }}>
              所有凭证与数据均仅保存在本地单文件 SQLite 中，支持 OpenAI 兼容 / Gemini / Claude 跨厂商混搭。
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-[13.5px] font-semibold text-white transition hover:opacity-95 disabled:opacity-50 cursor-pointer"
            style={{ background: 'var(--accent)', boxShadow: 'var(--shadow-card)' }}
          >
            <Save className="w-4 h-4" />
            {saving ? '保存中...' : '保存设置'}
          </button>
        </div>

        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              模型提供商（OpenAI / Gemini / Claude）
            </h2>
          </div>

          <ProviderCards providers={settings.providers} onUpdateProvider={updateProvider} />
          <ModelSlotRouterCard
            settings={settings}
            onChange={(slots) => setSettings({ ...settings, ...slots })}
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
