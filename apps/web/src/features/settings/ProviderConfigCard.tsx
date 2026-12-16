import { useState } from 'react';
import { Check, CheckCircle2, Eye, EyeOff, XCircle, Zap } from 'lucide-react';
import type { LLMProviderType, ModelSlot, ProviderConfig } from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { api } from '../../lib/api.js';
import { isProviderReady } from './ActiveModelBanner.js';

export const PROVIDER_META: Record<
  LLMProviderType,
  { shortName: string; badge: string; desc: string; presets: string[]; placeholderUrl: string }
> = {
  openai: {
    shortName: 'OpenAI 兼容',
    badge: 'OpenAI / DeepSeek / Ollama',
    desc: '官方端点原生走 /v1/responses，第三方兼容端点自动走 /v1/chat/completions',
    presets: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna', 'deepseek-flash'],
    placeholderUrl: 'https://api.openai.com/v1',
  },
  gemini: {
    shortName: 'Google Gemini',
    badge: 'Google 原生',
    desc: '原生接入 Google Gemini API（自动过滤思考片段，支持原生结构化 JSON）',
    presets: ['gemini-4-carbon', 'gemini-4-neon', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    placeholderUrl: '留空使用 Google 官方端点',
  },
  anthropic: {
    shortName: 'Anthropic Claude',
    badge: 'Claude 原生',
    desc: '原生接入 Claude Messages API（自动注入 Prompt Prefix Cache 降低重复输入成本）',
    presets: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-sonnet-4-6'],
    placeholderUrl: '留空使用 Anthropic 官方端点',
  },
};

interface ProviderConfigCardProps {
  providers: ProviderConfig[];
  primarySlot: ModelSlot | null;
  onUpdateProvider: (id: string, patch: Partial<ProviderConfig>) => void;
  onSelectPrimary: (providerId: string, model: string) => void;
}

export function ProviderConfigCard({
  providers,
  primarySlot,
  onUpdateProvider,
  onSelectPrimary,
}: ProviderConfigCardProps) {
  const { pushToast } = useToast();
  const [selectedId, setSelectedId] = useState<string>(
    primarySlot?.providerId ?? providers[0]?.id ?? '',
  );
  const [revealedKey, setRevealedKey] = useState(false);
  const [testResults, setTestResults] = useState<
    Record<string, { loading: boolean; ok?: boolean; latencyMs?: number; error?: string }>
  >({});

  const activeProvider = providers.find((p) => p.id === selectedId) ?? providers[0];
  if (!activeProvider) return null;

  const isPrimary = primarySlot?.providerId === activeProvider.id;
  const meta = PROVIDER_META[activeProvider.type];
  const currentModel = isPrimary
    ? primarySlot?.model || activeProvider.defaultModel
    : activeProvider.defaultModel;
  const tr = testResults[activeProvider.id];

  function handleModelChange(nextModel: string) {
    onUpdateProvider(activeProvider.id, { defaultModel: nextModel });
    if (isPrimary) {
      onSelectPrimary(activeProvider.id, nextModel);
    }
  }

  async function handleTest() {
    setTestResults((prev) => ({ ...prev, [activeProvider.id]: { loading: true } }));
    try {
      const res = await api.testLLM(activeProvider, currentModel);
      setTestResults((prev) => ({
        ...prev,
        [activeProvider.id]: { loading: false, ok: res.ok, latencyMs: res.latencyMs, error: res.error },
      }));
      if (res.ok) {
        pushToast(`${activeProvider.name} 连接成功 (${res.latencyMs}ms)`, 'success');
      } else {
        pushToast(`${activeProvider.name} 连接失败：${res.error}`, 'error');
      }
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [activeProvider.id]: {
          loading: false,
          ok: false,
          error: err instanceof Error ? err.message : '测试失败',
        },
      }));
    }
  }

  return (
    <div
      className="rounded-2xl border overflow-hidden"
      style={{
        background: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      {/* Top 3-Provider Tab Bar */}
      <div
        className="grid grid-cols-3 border-b p-1.5 gap-1.5"
        style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
      >
        {providers.map((p) => {
          const selected = p.id === activeProvider.id;
          const isUsing = primarySlot?.providerId === p.id;
          const ready = isProviderReady(p);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setSelectedId(p.id);
                setRevealedKey(false);
              }}
              className="flex flex-col sm:flex-row items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-[13px] font-medium transition cursor-pointer"
              style={{
                background: selected ? 'var(--bg-surface)' : 'transparent',
                color: selected ? 'var(--text-primary)' : 'var(--text-secondary)',
                boxShadow: selected ? 'var(--shadow-card)' : 'none',
              }}
            >
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ background: ready ? 'var(--emerald)' : 'var(--border-strong)' }}
                title={ready ? '已配置凭证' : '未配置 API Key'}
              />
              <span className="truncate">{PROVIDER_META[p.type].shortName}</span>
              {isUsing && (
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold shrink-0"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  使用中
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Selected Provider Form */}
      <div className="p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-[15.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                {activeProvider.name}
              </h3>
              <span
                className="rounded-md px-2 py-0.5 text-[11px] font-medium"
                style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
              >
                {meta.badge}
              </span>
            </div>
            <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              {meta.desc}
            </p>
          </div>

          {isPrimary ? (
            <span
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-semibold"
              style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}
            >
              <Check className="w-3.5 h-3.5" />
              当前主对话提供商
            </span>
          ) : (
            <button
              type="button"
              onClick={() => {
                onSelectPrimary(activeProvider.id, currentModel);
                pushToast(`已切换主对话为 ${activeProvider.name} / ${currentModel}（记得保存）`, 'info');
              }}
              className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-semibold text-white transition hover:opacity-95 cursor-pointer"
              style={{ background: 'var(--accent)' }}
            >
              设为当前主对话模型
            </button>
          )}
        </div>

        {/* Credentials */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div>
            <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              API Key
            </label>
            <div className="relative">
              <input
                type={revealedKey ? 'text' : 'password'}
                value={activeProvider.apiKey}
                onChange={(e) => onUpdateProvider(activeProvider.id, { apiKey: e.target.value })}
                placeholder={activeProvider.type === 'openai' ? 'sk-... (本地 Ollama 可留空)' : '输入 API Key'}
                className="w-full rounded-xl border py-2 pl-3 pr-9 text-[13px] font-mono outline-none"
                style={{
                  background: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={() => setRevealedKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                aria-label="显示或隐藏 API Key"
              >
                {revealedKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              Base URL（可选代理 / 本地地址）
            </label>
            <input
              type="text"
              value={activeProvider.baseURL ?? ''}
              onChange={(e) => onUpdateProvider(activeProvider.id, { baseURL: e.target.value })}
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

        {/* Model Selection (single source of truth!) */}
        <div>
          <label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            使用模型（可点击下方推荐或直接输入任意模型 ID）
          </label>
          <input
            type="text"
            value={currentModel}
            onChange={(e) => handleModelChange(e.target.value)}
            className="w-full sm:w-[320px] rounded-xl border px-3 py-2 text-[13.5px] font-mono outline-none"
            style={{
              background: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {meta.presets.map((preset) => {
              const chosen = currentModel === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleModelChange(preset)}
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[12px] font-mono transition hover:opacity-85 cursor-pointer"
                  style={{
                    background: chosen ? 'var(--accent-soft)' : 'var(--bg-canvas)',
                    borderColor: chosen ? 'var(--accent)' : 'var(--border-subtle)',
                    color: chosen ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {chosen && <Check className="w-3 h-3" />}
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer: Connection Test */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="min-w-0 flex-1">
            {tr && !tr.loading ? (
              <div
                className="inline-flex items-center gap-1.5 text-[12.5px] font-medium"
                style={{ color: tr.ok ? 'var(--emerald)' : 'var(--crimson)' }}
              >
                {tr.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                <span className="truncate">
                  {tr.ok ? `连通性正常，响应延迟 ${tr.latencyMs}ms` : `连接失败：${tr.error}`}
                </span>
              </div>
            ) : (
              <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                建议先测试连通性，再点击右上角「保存设置」
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleTest()}
            disabled={tr?.loading}
            className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-[12.5px] font-medium transition hover:opacity-85 disabled:opacity-50 cursor-pointer"
            style={{
              background: 'var(--bg-canvas)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Zap className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            {tr?.loading ? '正在测试...' : '测试连通性'}
          </button>
        </div>
      </div>
    </div>
  );
}
