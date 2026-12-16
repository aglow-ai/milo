import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Bell, Cpu, Save, SlidersHorizontal, Wrench } from 'lucide-react';
import type { AppSettings, ProviderConfig, ToolsSettings } from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { useAppShell } from '../../context/AppShellContext.js';
import { api } from '../../lib/api.js';
import { ActiveModelBanner } from './ActiveModelBanner.js';
import { ContextBudgetSection } from './ContextBudgetSection.js';
import { LiteModelCard } from './LiteModelCard.js';
import { NotificationSection } from './NotificationSection.js';
import { ProviderConfigCard } from './ProviderConfigCard.js';
import { ToolsSection } from './ToolsSection.js';

type SettingsTabId = 'models' | 'tools' | 'notifications' | 'general';

const SETTINGS_TABS: Array<{ id: SettingsTabId; label: string; Icon: typeof Cpu }> = [
  { id: 'models', label: '模型配置', Icon: Cpu },
  { id: 'tools', label: '工具与 MCP', Icon: Wrench },
  { id: 'notifications', label: '提醒与通知', Icon: Bell },
  { id: 'general', label: '偏好与预算', Icon: SlidersHorizontal },
];

function resolveSection(raw?: string): SettingsTabId {
  if (raw === 'tools' || raw === 'notifications' || raw === 'general' || raw === 'models') {
    return raw;
  }
  return 'models';
}

export function SettingsPage() {
  const { section } = useParams<{ section?: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { triggerRefresh } = useAppShell();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [saving, setSaving] = useState(false);

  const activeTab = resolveSection(section);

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

  function updateTools(tools: ToolsSettings) {
    setSettings((prev) => (prev ? { ...prev, tools } : prev));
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
      <div className="mx-auto max-w-[840px] space-y-6 pb-16">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              系统设置
            </h1>
            <p className="mt-1 text-[13.5px]" style={{ color: 'var(--text-secondary)' }}>
              所有凭证、工具配置与记忆均仅存储在本地 SQLite，不上传至任何第三方中转服务。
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

        {/* 4-Tab Sub-Navigation */}
        <div
          className="grid grid-cols-2 gap-1.5 rounded-2xl border p-1.5 sm:grid-cols-4"
          style={{
            background: 'var(--bg-sidebar)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {SETTINGS_TABS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigate(`/settings/${id}`)}
                className="inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium transition cursor-pointer"
                style={{
                  background: active ? 'var(--bg-surface)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  boxShadow: active ? 'var(--shadow-card)' : 'none',
                }}
              >
                <Icon
                  className="w-4 h-4 shrink-0"
                  style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Active Tab Content */}
        {activeTab === 'models' && (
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
        )}

        {activeTab === 'tools' && (
          <ToolsSection
            settings={settings}
            onChangeTools={updateTools}
            onSyncFromServer={load}
          />
        )}

        {activeTab === 'notifications' && (
          <NotificationSection
            notifications={settings.notifications}
            onChange={(notifications) => setSettings({ ...settings, notifications })}
          />
        )}

        {activeTab === 'general' && (
          <ContextBudgetSection
            timezone={settings.timezone}
            contextBudget={settings.contextBudget}
            onTimezoneChange={(timezone) => setSettings({ ...settings, timezone })}
            onBudgetChange={(contextBudget) => setSettings({ ...settings, contextBudget })}
          />
        )}
      </div>
    </div>
  );
}
