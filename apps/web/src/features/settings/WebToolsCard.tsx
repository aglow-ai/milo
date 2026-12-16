import { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Search,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { WebFetchMode, WebSearchProvider, WebToolsSettings } from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch.js';
import { type WebSearchTestResult, api } from '../../lib/api.js';

interface WebToolsCardProps {
  web: WebToolsSettings;
  hasMainOpenAIKey: boolean;
  onChange: (next: WebToolsSettings) => void;
}

const SEARCH_PROVIDERS: Array<{ id: WebSearchProvider; label: string; desc: string }> = [
  { id: 'openai', label: 'OpenAI 联网', desc: '原生 /v1/responses 联网检索（推荐）' },
  { id: 'auto', label: '自动回退', desc: '按 OpenAI → Tavily → Brave → SearXNG 顺序自动尝试' },
  { id: 'tavily', label: 'Tavily', desc: '专为 Agent 设计的结构化搜索 API' },
  { id: 'brave', label: 'Brave Search', desc: '隐私优先的独立搜索索引' },
  { id: 'searxng', label: 'SearXNG', desc: '自建开源元搜索引擎（零 API 费用）' },
];

const FETCH_MODES: Array<{ id: WebFetchMode; label: string; desc: string }> = [
  { id: 'auto', label: '自动（推荐）', desc: '本地 SSRF 防护抓取优先，遇反爬/空壳自动转 OpenAI' },
  { id: 'local', label: '仅本地抽取', desc: '完全本地 Readability + Markdown 转换，零额外模型费用' },
  { id: 'openai', label: 'OpenAI 联网读取', desc: '直接通过独立 OpenAI 联网接口读取并整理网页正文' },
];

const OPENAI_WEB_MODELS = ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna'];

export function WebToolsCard({ web, hasMainOpenAIKey, onChange }: WebToolsCardProps) {
  const { pushToast } = useToast();
  const [revealOpenAI, setRevealOpenAI] = useState(false);
  const [revealTavily, setRevealTavily] = useState(false);
  const [revealBrave, setRevealBrave] = useState(false);
  const [testQuery, setTestQuery] = useState('Node.js LTS 最新版本');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<WebSearchTestResult | null>(null);

  const disabledSet = new Set(web.disabledTools ?? []);
  const webSearchOn = !disabledSet.has('web_search');
  const webFetchOn = !disabledSet.has('web_fetch');

  function toggleSubTool(toolName: 'web_search' | 'web_fetch', enabled: boolean) {
    const next = new Set(web.disabledTools ?? []);
    if (enabled) next.delete(toolName);
    else next.add(toolName);
    onChange({ ...web, disabledTools: [...next] });
  }

  const showOpenAIConfig =
    web.searchProvider === 'openai' ||
    web.searchProvider === 'auto' ||
    web.fetchMode === 'openai' ||
    web.fetchMode === 'auto';

  const showTavily = web.searchProvider === 'tavily' || web.searchProvider === 'auto';
  const showBrave = web.searchProvider === 'brave' || web.searchProvider === 'auto';
  const showSearxng = web.searchProvider === 'searxng' || web.searchProvider === 'auto';

  async function handleTestSearch() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testWebSearch(web, testQuery);
      setTestResult(res);
      if (res.ok) {
        pushToast(`联网搜索成功 (${res.providerUsed}, ${res.latencyMs}ms)`, 'success');
      } else {
        pushToast(`联网搜索失败：${res.error}`, 'error');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '测试失败';
      setTestResult({ ok: false, latencyMs: 0, error: message });
      pushToast(message, 'error');
    } finally {
      setTesting(false);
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
      {/* Header */}
      <div
        className="flex items-center justify-between gap-4 border-b px-5 py-4"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ background: 'var(--indigo-soft)', color: 'var(--indigo)' }}
          >
            <Globe className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[15.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                联网搜索与网页读取
              </h2>
              <span
                className="rounded-md px-1.5 py-0.5 text-[11px] font-medium"
                style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
              >
                web_search · web_fetch
              </span>
            </div>
            <p className="mt-0.5 text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
              让 Milo 实时检索最新资讯、技术文档并安全抓取网页正文（默认启用 SSRF 防护与外部内容隔离）。
            </p>
          </div>
        </div>

        <ToggleSwitch
          checked={web.enabled}
          onChange={(enabled) => onChange({ ...web, enabled })}
          label="启用联网工具包"
        />
      </div>

      {web.enabled && (
        <div className="p-5 space-y-6">
          {/* Sub-tool fine-grained switches */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div
              className="flex items-center justify-between rounded-xl border px-3.5 py-2.5"
              style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  联网搜索 (`web_search`)
                </div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  按关键词检索实时事实与来源引用
                </div>
              </div>
              <ToggleSwitch
                checked={webSearchOn}
                onChange={(v) => toggleSubTool('web_search', v)}
                label="启用 web_search"
              />
            </div>

            <div
              className="flex items-center justify-between rounded-xl border px-3.5 py-2.5"
              style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  网页正文读取 (`web_fetch`)
                </div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  读取用户发送或搜索命中的 URL 正文
                </div>
              </div>
              <ToggleSwitch
                checked={webFetchOn}
                onChange={(v) => toggleSubTool('web_fetch', v)}
                label="启用 web_fetch"
              />
            </div>
          </div>

          {/* Search Provider Selector */}
          <div className="space-y-2.5">
            <label className="block text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
              搜索引擎提供商
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {SEARCH_PROVIDERS.map((p) => {
                const active = web.searchProvider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onChange({ ...web, searchProvider: p.id })}
                    className="rounded-xl border px-3 py-2 text-left transition cursor-pointer"
                    style={{
                      background: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                      borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                    }}
                  >
                    <div
                      className="text-[12.5px] font-semibold"
                      style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}
                    >
                      {p.label}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {SEARCH_PROVIDERS.find((p) => p.id === web.searchProvider)?.desc}
            </p>
          </div>

          {/* Independent OpenAI Web Config */}
          {showOpenAIConfig && (
            <div
              className="rounded-xl border p-4 space-y-3.5"
              style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                  <span className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    OpenAI 联网独立配置（web_search / web_fetch 专用）
                  </span>
                </div>
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    background: web.openaiApiKey.trim()
                      ? 'var(--emerald-soft)'
                      : hasMainOpenAIKey
                        ? 'var(--indigo-soft)'
                        : 'var(--amber-soft)',
                    color: web.openaiApiKey.trim()
                      ? 'var(--emerald)'
                      : hasMainOpenAIKey
                        ? 'var(--indigo)'
                        : 'var(--amber)',
                  }}
                >
                  {web.openaiApiKey.trim()
                    ? '使用独立 Key'
                    : hasMainOpenAIKey
                      ? '留空将自动复用主 OpenAI 凭证'
                      : '请填写 API Key'}
                </span>
              </div>

              <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                即使主对话使用 Claude 或 Gemini，也可以在此单独配置 OpenAI 联网 API Key、Base URL 与模型；若 Key 留空，将自动回退复用「模型配置」中的 OpenAI 凭证。
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    独立 OpenAI API Key
                  </label>
                  <div className="relative">
                    <input
                      type={revealOpenAI ? 'text' : 'password'}
                      value={web.openaiApiKey}
                      onChange={(e) => onChange({ ...web, openaiApiKey: e.target.value })}
                      placeholder={hasMainOpenAIKey ? '留空自动复用主 OpenAI Key' : 'sk-...'}
                      className="w-full rounded-xl border px-3 py-2 pr-9 text-[13px] outline-none"
                      style={{
                        background: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setRevealOpenAI((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                      aria-label="显示或隐藏 API Key"
                    >
                      {revealOpenAI ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    独立 Base URL
                  </label>
                  <input
                    type="text"
                    value={web.openaiBaseUrl}
                    onChange={(e) => onChange({ ...web, openaiBaseUrl: e.target.value })}
                    placeholder="https://api.openai.com/v1"
                    className="w-full rounded-xl border px-3 py-2 text-[13px] outline-none"
                    style={{
                      background: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  联网专用模型
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={web.openaiModel}
                    onChange={(e) => onChange({ ...web, openaiModel: e.target.value })}
                    placeholder="gpt-6.3-astra"
                    className="w-full sm:w-56 rounded-xl border px-3 py-1.5 text-[13px] outline-none"
                    style={{
                      background: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  {OPENAI_WEB_MODELS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onChange({ ...web, openaiModel: m })}
                      className="rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition cursor-pointer"
                      style={{
                        background: web.openaiModel === m ? 'var(--accent-soft)' : 'var(--bg-surface)',
                        borderColor: web.openaiModel === m ? 'var(--accent)' : 'var(--border-subtle)',
                        color: web.openaiModel === m ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Third-party Search Provider Keys */}
          {(showTavily || showBrave || showSearxng) && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {showTavily && (
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Tavily API Key
                  </label>
                  <div className="relative">
                    <input
                      type={revealTavily ? 'text' : 'password'}
                      value={web.tavilyApiKey}
                      onChange={(e) => onChange({ ...web, tavilyApiKey: e.target.value })}
                      placeholder="tvly-..."
                      className="w-full rounded-xl border px-3 py-2 pr-9 text-[13px] outline-none"
                      style={{
                        background: 'var(--bg-subtle)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setRevealTavily((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {revealTavily ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {showBrave && (
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Brave Search API Key
                  </label>
                  <div className="relative">
                    <input
                      type={revealBrave ? 'text' : 'password'}
                      value={web.braveApiKey}
                      onChange={(e) => onChange({ ...web, braveApiKey: e.target.value })}
                      placeholder="BSA..."
                      className="w-full rounded-xl border px-3 py-2 pr-9 text-[13px] outline-none"
                      style={{
                        background: 'var(--bg-subtle)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setRevealBrave((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {revealBrave ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {showSearxng && (
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    SearXNG 自建实例地址
                  </label>
                  <input
                    type="text"
                    value={web.searxngBaseUrl}
                    onChange={(e) => onChange({ ...web, searxngBaseUrl: e.target.value })}
                    placeholder="https://search.example.com"
                    className="w-full rounded-xl border px-3 py-2 text-[13px] outline-none"
                    style={{
                      background: 'var(--bg-subtle)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Fetch Mode Selector */}
          <div className="space-y-2.5">
            <label className="block text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
              网页正文读取模式（web_fetch）
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {FETCH_MODES.map((m) => {
                const active = web.fetchMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onChange({ ...web, fetchMode: m.id })}
                    className="rounded-xl border p-3 text-left transition cursor-pointer"
                    style={{
                      background: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                      borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                    }}
                  >
                    <div
                      className="text-[12.5px] font-semibold"
                      style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}
                    >
                      {m.label}
                    </div>
                    <p className="mt-1 text-[11.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                      {m.desc}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-1">
              <div>
                <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  允许 r.jina.ai 兜底抓取动态 SPA 页面
                </div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  默认关闭；开启后当本地抓取遇 JS 空壳且无 OpenAI 可用时，会将目标 URL 发送至 r.jina.ai 渲染。
                </div>
              </div>
              <ToggleSwitch
                checked={web.allowJinaReader}
                onChange={(allowJinaReader) => onChange({ ...web, allowJinaReader })}
                label="允许 r.jina.ai 兜底"
              />
            </div>
          </div>

          {/* Live Web Search Tester */}
          <div
            className="rounded-xl border p-4 space-y-3"
            style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={testQuery}
                onChange={(e) => setTestQuery(e.target.value)}
                placeholder="输入测试关键词，验证当前联网配置..."
                className="flex-1 min-w-[200px] rounded-xl border px-3 py-2 text-[13px] outline-none"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={() => void handleTestSearch()}
                disabled={testing}
                className="inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-[13px] font-medium transition hover:opacity-90 disabled:opacity-50 cursor-pointer"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <Search className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                {testing ? '搜索测试中...' : '测试联网搜索'}
              </button>
            </div>

            {testResult && (
              <div
                className="rounded-xl border p-3 text-[12.5px] space-y-2"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: testResult.ok ? 'var(--emerald)' : 'var(--rose)',
                }}
              >
                <div className="flex items-center gap-2 font-medium">
                  {testResult.ok ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--emerald)' }} />
                      <span style={{ color: 'var(--emerald)' }}>
                        连接成功 · {testResult.providerUsed} ({testResult.latencyMs}ms)
                      </span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-4 h-4 shrink-0" style={{ color: 'var(--rose)' }} />
                      <span style={{ color: 'var(--rose)' }}>测试失败：{testResult.error}</span>
                    </>
                  )}
                </div>

                {testResult.summary && (
                  <p className="line-clamp-3 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {testResult.summary}
                  </p>
                )}

                {testResult.results && testResult.results.length > 0 && (
                  <div className="space-y-1 pt-1">
                    {testResult.results.slice(0, 3).map((r, idx) => (
                      <a
                        key={`${r.url}-${idx}`}
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 text-[12px] hover:underline"
                        style={{ color: 'var(--indigo)' }}
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span className="truncate">{r.title}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
