import { AlertTriangle, CheckCircle2, Cpu, Sparkles } from 'lucide-react';
import type { AppSettings } from '@milo/shared';

interface ActiveModelBannerProps {
  settings: AppSettings;
}

export function isProviderReady(provider: AppSettings['providers'][number] | undefined): boolean {
  if (!provider) return false;
  if (provider.apiKey.trim().length > 0) return true;
  const url = provider.baseURL?.trim() ?? '';
  return url.includes('localhost') || url.includes('127.0.0.1');
}

export function ActiveModelBanner({ settings }: ActiveModelBannerProps) {
  const primaryProvider = settings.providers.find((p) => p.id === settings.primarySlot?.providerId);
  const primaryModel = settings.primarySlot?.model || primaryProvider?.defaultModel || '未选择';
  const primaryReady = isProviderReady(primaryProvider);

  const liteProvider = settings.liteSlot
    ? settings.providers.find((p) => p.id === settings.liteSlot?.providerId)
    : null;
  const liteModel = settings.liteSlot?.model || liteProvider?.defaultModel || '';

  return (
    <div
      className="rounded-2xl border p-4 sm:p-5"
      style={{
        background: primaryReady ? 'var(--bg-surface)' : 'var(--amber-soft)',
        borderColor: primaryReady ? 'var(--accent)' : 'var(--amber)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold"
            style={{
              background: primaryReady ? 'var(--emerald-soft)' : 'var(--bg-surface)',
              color: primaryReady ? 'var(--emerald)' : 'var(--amber)',
            }}
          >
            {primaryReady ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                当前已生效
              </>
            ) : (
              <>
                <AlertTriangle className="w-3.5 h-3.5" />
                待填写 API Key
              </>
            )}
          </span>
          <span className="text-[12.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            Milo 实际调用的模型配置
          </span>
        </div>
      </div>

      <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div
          className="flex items-center gap-3 rounded-xl border px-3.5 py-3"
          style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        >
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Cpu className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              主对话模型（日常聊天 & 日程工具）
            </p>
            <p className="mt-0.5 truncate text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              {primaryProvider?.name ?? '未选择'}
              <span className="mx-1.5 opacity-40">/</span>
              <span className="font-mono text-[13px]" style={{ color: 'var(--accent)' }}>
                {primaryModel}
              </span>
            </p>
          </div>
        </div>

        <div
          className="flex items-center gap-3 rounded-xl border px-3.5 py-3"
          style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        >
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
            style={{ background: 'var(--indigo-soft)', color: 'var(--indigo)' }}
          >
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              后台整理模型（记忆提炼 & 多跳回忆）
            </p>
            <p className="mt-0.5 truncate text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
              {settings.liteSlot && liteProvider ? (
                <>
                  {liteProvider.name}
                  <span className="mx-1.5 opacity-40">/</span>
                  <span className="font-mono text-[12.5px]" style={{ color: 'var(--indigo)' }}>
                    {liteModel}
                  </span>
                </>
              ) : (
                <span style={{ color: 'var(--text-secondary)' }}>
                  跟随主对话（<span className="font-mono">{primaryModel}</span>）
                </span>
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
