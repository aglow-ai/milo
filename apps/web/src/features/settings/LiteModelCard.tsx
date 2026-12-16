import { Sparkles } from 'lucide-react';
import type { AppSettings, LLMProviderType } from '@milo/shared';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch.js';
import { PROVIDER_META } from './ProviderConfigCard.js';

const LITE_PRESETS: Record<LLMProviderType, string[]> = {
  openai: ['gpt-6-luna', 'deepseek-flash'],
  gemini: ['gemini-3.5-flash-lite', 'gemini-3.8-flash'],
  anthropic: ['claude-haiku-5-5'],
};

interface LiteModelCardProps {
  settings: AppSettings;
  onChangeLiteSlot: (liteSlot: AppSettings['liteSlot']) => void;
}

export function LiteModelCard({ settings, onChangeLiteSlot }: LiteModelCardProps) {
  const enabled = settings.liteSlot !== null;
  const selectedProvider = settings.liteSlot
    ? settings.providers.find((p) => p.id === settings.liteSlot?.providerId)
    : null;

  function handleToggle(next: boolean) {
    if (!next) {
      onChangeLiteSlot(null);
      return;
    }
    const base =
      settings.providers.find((p) => p.id === settings.primarySlot?.providerId) ??
      settings.providers[0];
    if (base) {
      onChangeLiteSlot({
        providerId: base.id,
        model: LITE_PRESETS[base.type][0] ?? base.defaultModel,
      });
    }
  }

  return (
    <div
      className="rounded-2xl border p-4 sm:p-5"
      style={{
        background: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{ background: 'var(--indigo-soft)', color: 'var(--indigo)' }}
          >
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <p className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              高级：为后台记忆整理单独指定轻量模型
            </p>
            <p className="mt-0.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              关闭时自动复用上方主对话模型；开启后可指定更便宜的 Flash / Haiku / Luna 模型处理 Sleep-Time 记忆整理与 SAG-Mem 多跳判断。
            </p>
          </div>
        </div>
        <ToggleSwitch
          checked={enabled}
          onChange={handleToggle}
          label="单独指定后台轻量模型"
        />
      </div>

      {enabled && settings.liteSlot && selectedProvider && (
        <div
          className="mt-4 grid grid-cols-1 gap-3 border-t pt-4 sm:grid-cols-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              轻量模型提供商（需在上方填好对应 API Key）
            </label>
            <select
              value={settings.liteSlot.providerId}
              onChange={(e) => {
                const prov = settings.providers.find((x) => x.id === e.target.value);
                if (prov) {
                  onChangeLiteSlot({
                    providerId: prov.id,
                    model: LITE_PRESETS[prov.type][0] ?? prov.defaultModel,
                  });
                }
              }}
              className="w-full rounded-xl border px-3 py-2 text-[13px] outline-none"
              style={{
                background: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              {settings.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {PROVIDER_META[p.type].shortName} ({p.name})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              轻量模型 ID
            </label>
            <input
              type="text"
              value={settings.liteSlot.model}
              onChange={(e) =>
                onChangeLiteSlot({ ...settings.liteSlot!, model: e.target.value })
              }
              className="w-full rounded-xl border px-3 py-2 text-[13px] font-mono outline-none"
              style={{
                background: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {LITE_PRESETS[selectedProvider.type].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChangeLiteSlot({ ...settings.liteSlot!, model: preset })}
                  className="rounded-lg border px-2 py-0.5 text-[11.5px] font-mono cursor-pointer"
                  style={{
                    background:
                      settings.liteSlot?.model === preset ? 'var(--indigo-soft)' : 'var(--bg-canvas)',
                    borderColor:
                      settings.liteSlot?.model === preset ? 'var(--indigo)' : 'var(--border-subtle)',
                    color:
                      settings.liteSlot?.model === preset ? 'var(--indigo)' : 'var(--text-secondary)',
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
