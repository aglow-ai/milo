import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  Save,
  Send,
  Sliders,
  XCircle,
  Zap,
} from 'lucide-react';
import type { AppSettings, LLMProviderType, ProviderConfig } from '@milo/shared';
import { useToast } from '../components/Toast.js';
import { api } from '../lib/api.js';

interface SettingsPageProps {
  onSettingsUpdated: () => void;
}

const PROVIDER_META: Record<
  LLMProviderType,
  { badge: string; desc: string; presets: string[]; placeholderUrl: string }
> = {
  openai: {
    badge: 'OpenAI 协议',
    desc: '兼容 OpenAI、DeepSeek、OpenRouter、SiliconFlow 及本地 Ollama',
    presets: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna', 'deepseek-flash'],
    placeholderUrl: 'https://api.openai.com/v1',
  },
  gemini: {
    badge: 'Google 原生',
    desc: '原生接入 Google Gemini API（支持上下文缓存与原生结构化 JSON）',
    presets: ['gemini-4-carbon', 'gemini-4-neon', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    placeholderUrl: '留空使用 Google 官方端点',
  },
  anthropic: {
    badge: 'Anthropic 原生',
    desc: '原生接入 Claude Messages API（自动开启 Prompt Prefix Cache 降本 90%）',
    presets: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-sonnet-4-6'],
    placeholderUrl: '留空使用 Anthropic 官方端点',
  },
};

export function SettingsPage({ onSettingsUpdated }: SettingsPageProps) {
  const { pushToast } = useToast();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [testResults, setTestResults] = useState<
    Record<string, { loading: boolean; ok?: boolean; latencyMs?: number; error?: string }>
  >({});
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default',
  );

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
    setSettings((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        providers: prev.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      };
    });
  }

  async function handleSave() {
    if (!settings) return;
    setSaving(true);
    try {
      const { settings: updated } = await api.updateSettings(settings);
      setSettings(updated);
      onSettingsUpdated();
      pushToast('所有设置已保存生效', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存设置失败', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleTestProvider(provider: ProviderConfig) {
    setTestResults((prev) => ({ ...prev, [provider.id]: { loading: true } }));
    try {
      const res = await api.testLLM(provider, provider.defaultModel);
      setTestResults((prev) => ({
        ...prev,
        [provider.id]: { loading: false, ok: res.ok, latencyMs: res.latencyMs, error: res.error },
      }));
      if (res.ok) {
        pushToast(`${provider.name} 连接成功 (${res.latencyMs}ms)`, 'success');
      } else {
        pushToast(`${provider.name} 连接失败：${res.error}`, 'error');
      }
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [provider.id]: { loading: false, ok: false, error: err instanceof Error ? err.message : '测试失败' },
      }));
    }
  }

  async function handleTestNotify() {
    try {
      await api.testNotify();
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && settings?.notifications.browser) {
        new Notification('Milo 浏览器通知测试', { body: '浏览器系统通知已就绪！' });
      }
      pushToast('已发送测试提醒（应用内 + macOS 原生通知）', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '测试通知失败', 'error');
    }
  }

  async function handleRequestBrowserPerm() {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setBrowserPerm(perm);
    pushToast(perm === 'granted' ? '已获得浏览器通知权限' : '浏览器通知权限未开启', perm === 'granted' ? 'success' : 'info');
  }

  return (
    <div className="h-full overflow-y-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-[880px] space-y-6 pb-16">
        {/* Header */}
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

        {/* Section 1: Multi-Provider LLM Config */}
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              模型提供商（OpenAI / Gemini / Claude）
            </h2>
          </div>

          <div className="space-y-3.5">
            {settings.providers.map((p) => {
              const meta = PROVIDER_META[p.type];
              const tr = testResults[p.id];
              const isRevealed = Boolean(revealedKeys[p.id]);
              return (
                <div
                  key={p.id}
                  className="rounded-2xl border p-5 space-y-4"
                  style={{
                    background: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    boxShadow: 'var(--shadow-card)',
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {p.name}
                        </h3>
                        <span
                          className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                        >
                          {meta.badge}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                        {meta.desc}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleTestProvider(p)}
                      disabled={tr?.loading}
                      className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12.5px] font-medium transition hover:opacity-85 disabled:opacity-50 cursor-pointer"
                      style={{
                        background: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <Zap className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                      {tr?.loading ? '测试中...' : '测试连通性'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                        API Key
                      </label>
                      <div className="relative">
                        <input
                          type={isRevealed ? 'text' : 'password'}
                          value={p.apiKey}
                          onChange={(e) => updateProvider(p.id, { apiKey: e.target.value })}
                          placeholder={p.type === 'openai' ? 'sk-... (本地 Ollama 可留空)' : '输入 API Key'}
                          className="w-full rounded-xl border py-2 pl-3 pr-9 text-[13px] font-mono outline-none"
                          style={{
                            background: 'var(--bg-canvas)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => setRevealedKeys((prev) => ({ ...prev, [p.id]: !isRevealed }))}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                          aria-label="显示或隐藏 API Key"
                        >
                          {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                        Base URL（可选自定义代理/本地端点）
                      </label>
                      <input
                        type="text"
                        value={p.baseURL ?? ''}
                        onChange={(e) => updateProvider(p.id, { baseURL: e.target.value })}
                        placeholder={meta.placeholderUrl}
                        className="w-full rounded-xl border px-3 py-2 text-[13px] font-mono outline-none"
                        style={{
                          background: 'var(--bg-canvas)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                      默认模型名称
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={p.defaultModel}
                        onChange={(e) => updateProvider(p.id, { defaultModel: e.target.value })}
                        className="w-full sm:w-[260px] rounded-xl border px-3 py-2 text-[13px] font-mono outline-none"
                        style={{
                          background: 'var(--bg-canvas)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {meta.presets.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => updateProvider(p.id, { defaultModel: preset })}
                            className="rounded-lg border px-2 py-1 text-[11.5px] font-mono transition hover:opacity-85 cursor-pointer"
                            style={{
                              background: p.defaultModel === preset ? 'var(--accent-soft)' : 'var(--bg-canvas)',
                              borderColor: p.defaultModel === preset ? 'var(--accent)' : 'var(--border-subtle)',
                              color: p.defaultModel === preset ? 'var(--accent)' : 'var(--text-secondary)',
                            }}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {tr && !tr.loading && (
                    <div
                      className="flex items-center gap-2 rounded-xl px-3 py-2 text-[12.5px]"
                      style={{
                        background: tr.ok ? 'var(--emerald-soft)' : 'var(--crimson-soft)',
                        color: tr.ok ? 'var(--emerald)' : 'var(--crimson)',
                      }}
                    >
                      {tr.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                      <span>
                        {tr.ok
                          ? `连接成功，延迟 ${tr.latencyMs}ms`
                          : `连接失败：${tr.error}`}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Cross-Provider Model Slot Routing */}
          <div
            className="rounded-2xl border p-5 space-y-4"
            style={{
              background: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <div>
              <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                双槽位路由（支持跨厂商混搭）
              </h3>
              <p className="mt-0.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                例如主对话使用 Claude / Gemini Pro，后台 SAG2 Judge 与 Sleep-Time 记忆整理使用 Gemini Flash / DeepSeek 降本提速。
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2 rounded-xl border p-3.5" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-canvas)' }}>
                <p className="text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  主对话槽位 (Primary)
                </p>
                <select
                  value={settings.primarySlot?.providerId ?? ''}
                  onChange={(e) => {
                    const pid = e.target.value;
                    const prov = settings.providers.find((x) => x.id === pid);
                    setSettings({
                      ...settings,
                      primarySlot: prov ? { providerId: prov.id, model: prov.defaultModel } : null,
                    });
                  }}
                  className="w-full rounded-lg border px-2.5 py-2 text-[13px] outline-none"
                  style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                >
                  {settings.providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={settings.primarySlot?.model ?? ''}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      primarySlot: settings.primarySlot
                        ? { ...settings.primarySlot, model: e.target.value }
                        : null,
                    })
                  }
                  placeholder="模型名称"
                  className="w-full rounded-lg border px-2.5 py-1.5 text-[12.5px] font-mono outline-none"
                  style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                />
              </div>

              <div className="space-y-2 rounded-xl border p-3.5" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-canvas)' }}>
                <p className="text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  后台轻量槽位 (Lite · 可选)
                </p>
                <select
                  value={settings.liteSlot?.providerId ?? ''}
                  onChange={(e) => {
                    const pid = e.target.value;
                    if (!pid) {
                      setSettings({ ...settings, liteSlot: null });
                      return;
                    }
                    const prov = settings.providers.find((x) => x.id === pid);
                    setSettings({
                      ...settings,
                      liteSlot: prov ? { providerId: prov.id, model: prov.defaultModel } : null,
                    });
                  }}
                  className="w-full rounded-lg border px-2.5 py-2 text-[13px] outline-none"
                  style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                >
                  <option value="">默认复用主对话模型</option>
                  {settings.providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {settings.liteSlot ? (
                  <input
                    type="text"
                    value={settings.liteSlot.model}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        liteSlot: { ...settings.liteSlot!, model: e.target.value },
                      })
                    }
                    placeholder="轻量模型名称"
                    className="w-full rounded-lg border px-2.5 py-1.5 text-[12.5px] font-mono outline-none"
                    style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  />
                ) : (
                  <div
                    className="w-full rounded-lg border border-dashed px-2.5 py-1.5 text-[12px] font-mono"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                  >
                    当前复用主对话：{settings.primarySlot?.model || '未配置'}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Notifications & DND */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <h2 className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                提醒通道与免打扰
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void handleTestNotify()}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-[12.5px] font-medium transition hover:opacity-85 cursor-pointer"
              style={{
                background: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <Send className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              发送测试提醒
            </button>
          </div>

          <div
            className="rounded-2xl border p-5 space-y-4"
            style={{
              background: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                { key: 'inApp' as const, label: '应用内实时浮窗', desc: '支持一键确认与 Snooze' },
                { key: 'browser' as const, label: '浏览器系统通知', desc: `当前权限：${browserPerm}` },
                { key: 'macos' as const, label: 'macOS 原生通知', desc: '关闭网页也能准时送达' },
              ].map((item) => {
                const checked = settings.notifications[item.key];
                return (
                  <div
                    key={item.key}
                    onClick={() =>
                      setSettings({
                        ...settings,
                        notifications: { ...settings.notifications, [item.key]: !checked },
                      })
                    }
                    className="flex items-start justify-between gap-2 rounded-xl border p-3.5 cursor-pointer transition"
                    style={{ borderColor: checked ? 'var(--accent)' : 'var(--border-subtle)', background: 'var(--bg-canvas)' }}
                  >
                    <div>
                      <p className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {item.label}
                      </p>
                      <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        {item.desc}
                      </p>
                    </div>
                    <ToggleSwitch
                      checked={checked}
                      onChange={(next) =>
                        setSettings({
                          ...settings,
                          notifications: { ...settings.notifications, [item.key]: next },
                        })
                      }
                      label={item.label}
                    />
                  </div>
                );
              })}
            </div>

            {browserPerm !== 'granted' && (
              <button
                type="button"
                onClick={() => void handleRequestBrowserPerm()}
                className="text-[12.5px] font-medium hover:underline cursor-pointer"
                style={{ color: 'var(--accent)' }}
              >
                点击向浏览器申请桌面通知权限 →
              </button>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-1">
              <div>
                <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  外部 Webhook 推送 URL（可选：飞书 / 钉钉 / Bark）
                </label>
                <input
                  type="url"
                  value={settings.notifications.webhookUrl}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      notifications: { ...settings.notifications, webhookUrl: e.target.value },
                    })
                  }
                  placeholder="https://..."
                  className="w-full rounded-xl border px-3 py-2 text-[13px] outline-none"
                  style={{
                    background: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    免打扰时段（DND）
                  </label>
                  <ToggleSwitch
                    checked={settings.notifications.dndEnabled}
                    onChange={(next) =>
                      setSettings({
                        ...settings,
                        notifications: { ...settings.notifications, dndEnabled: next },
                      })
                    }
                    label="开启免打扰时段"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    disabled={!settings.notifications.dndEnabled}
                    value={settings.notifications.dndStart}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        notifications: { ...settings.notifications, dndStart: e.target.value },
                      })
                    }
                    className="flex-1 rounded-xl border px-3 py-2 text-[13px] tabular-nums disabled:opacity-45"
                    style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  />
                  <span style={{ color: 'var(--text-muted)' }}>至</span>
                  <input
                    type="time"
                    disabled={!settings.notifications.dndEnabled}
                    value={settings.notifications.dndEnd}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        notifications: { ...settings.notifications, dndEnd: e.target.value },
                      })
                    }
                    className="flex-1 rounded-xl border px-3 py-2 text-[13px] tabular-nums disabled:opacity-45"
                    style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Timezone & Context Budget */}
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              时区与上下文预算
            </h2>
          </div>

          <div
            className="grid grid-cols-1 gap-4 rounded-2xl border p-5 sm:grid-cols-2"
            style={{
              background: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <div>
              <label className="flex items-center gap-1.5 text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                <Globe className="w-3.5 h-3.5" />
                本地时区
              </label>
              <select
                value={settings.timezone}
                onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
                className="w-full rounded-xl border px-3 py-2 text-[13px] outline-none"
                style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                <option value="Asia/Shanghai">Asia/Shanghai (UTC+8 中国标准时间)</option>
                <option value="Asia/Tokyo">Asia/Tokyo (UTC+9)</option>
                <option value="Asia/Singapore">Asia/Singapore (UTC+8)</option>
                <option value="America/Los_Angeles">America/Los_Angeles (PT)</option>
                <option value="America/New_York">America/New_York (ET)</option>
                <option value="Europe/London">Europe/London (UK)</option>
                <option value="UTC">UTC</option>
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                工作上下文预算上限 (maxContextTokens)
              </label>
              <input
                type="number"
                min={4096}
                max={200000}
                step={2000}
                value={settings.contextBudget.maxContextTokens}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    contextBudget: { ...settings.contextBudget, maxContextTokens: Number(e.target.value) || 24000 },
                  })
                }
                className="w-full rounded-xl border px-3 py-2 text-[13px] tabular-nums outline-none"
                style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                L1 核心画像 Token 封顶 (默认 1000)
              </label>
              <input
                type="number"
                min={300}
                max={2000}
                step={100}
                value={settings.contextBudget.maxProfileTokens}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    contextBudget: { ...settings.contextBudget, maxProfileTokens: Number(e.target.value) || 1000 },
                  })
                }
                className="w-full rounded-xl border px-3 py-2 text-[13px] tabular-nums outline-none"
                style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                Sleep-Time 自动整理空闲阈值（分钟）
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={settings.contextBudget.sleepIdleMinutes}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    contextBudget: { ...settings.contextBudget, sleepIdleMinutes: Number(e.target.value) || 3 },
                  })
                }
                className="w-full rounded-xl border px-3 py-2 text-[13px] tabular-nums outline-none"
                style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer"
      style={{
        background: checked ? 'var(--accent)' : 'var(--border-strong)',
      }}
    >
      <span
        className="inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform"
        style={{
          transform: checked ? 'translateX(18px)' : 'translateX(3px)',
        }}
      />
    </button>
  );
}
