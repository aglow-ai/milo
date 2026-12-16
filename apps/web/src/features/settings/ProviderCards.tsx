import { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, XCircle, Zap } from 'lucide-react';
import type { LLMProviderType, ProviderConfig } from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { api } from '../../lib/api.js';

const PROVIDER_META: Record<
  LLMProviderType,
  { badge: string; desc: string; presets: string[]; placeholderUrl: string }
> = {
  openai: {
    badge: 'OpenAI 协议',
    desc: '官方端点原生走 /v1/responses，同时兼容 DeepSeek、OpenRouter、SiliconFlow 与本地 Ollama',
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

interface ProviderCardsProps {
  providers: ProviderConfig[];
  onUpdateProvider: (id: string, patch: Partial<ProviderConfig>) => void;
}

export function ProviderCards({ providers, onUpdateProvider }: ProviderCardsProps) {
  const { pushToast } = useToast();
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [testResults, setTestResults] = useState<
    Record<string, { loading: boolean; ok?: boolean; latencyMs?: number; error?: string }>
  >({});

  async function handleTest(provider: ProviderConfig) {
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

  return (
    <div className="space-y-3.5">
      {providers.map((p) => {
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
                onClick={() => void handleTest(p)}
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
                    onChange={(e) => onUpdateProvider(p.id, { apiKey: e.target.value })}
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
                  onChange={(e) => onUpdateProvider(p.id, { baseURL: e.target.value })}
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
                  onChange={(e) => onUpdateProvider(p.id, { defaultModel: e.target.value })}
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
                      onClick={() => onUpdateProvider(p.id, { defaultModel: preset })}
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
                <span>{tr.ok ? `连接成功，延迟 ${tr.latencyMs}ms` : `连接失败：${tr.error}`}</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
