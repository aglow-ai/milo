import { useEffect, useState } from 'react';
import { Code2, Plus, Trash2, Wrench, X } from 'lucide-react';
import type { McpServerConfig, McpTransport } from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { api } from '../../lib/api.js';

interface AddMcpModalProps {
  open: boolean;
  onClose: () => void;
  onAdded: () => void;
}

interface EnvPair {
  key: string;
  value: string;
}

const SAMPLE_MCP_JSON = `{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/Users/you/Documents"],
      "env": {}
    }
  }
}`;

export function AddMcpModal({ open, onClose, onAdded }: AddMcpModalProps) {
  const { pushToast } = useToast();
  const [mode, setMode] = useState<'form' | 'json'>('form');
  const [submitting, setSubmitting] = useState(false);

  // Form mode state
  const [name, setName] = useState('');
  const [transport, setTransport] = useState<McpTransport>('stdio');
  const [command, setCommand] = useState('npx');
  const [argsText, setArgsText] = useState('');
  const [url, setUrl] = useState('');
  const [envPairs, setEnvPairs] = useState<EnvPair[]>([{ key: '', value: '' }]);

  // JSON mode state
  const [rawJson, setRawJson] = useState(SAMPLE_MCP_JSON);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (mode === 'json') {
        const res = await api.addMcpServer({ rawJson });
        pushToast(`已导入 ${res.added.length} 个 MCP 服务器`, 'success');
      } else {
        const trimmedName = name.trim();
        if (!trimmedName) {
          pushToast('请填写服务器名称', 'error');
          setSubmitting(false);
          return;
        }
        const id =
          trimmedName
            .toLowerCase()
            .replace(/[^a-z0-9_-]+/g, '-')
            .replace(/^-+|-+$/g, '') || `mcp-${Date.now()}`;

        const env: Record<string, string> = {};
        for (const pair of envPairs) {
          const k = pair.key.trim();
          if (k) env[k] = pair.value;
        }

        const payload: McpServerConfig = {
          id,
          name: trimmedName,
          enabled: true,
          transport,
          command: transport === 'stdio' ? command.trim() : undefined,
          args:
            transport === 'stdio'
              ? argsText
                  .split(/\s+/)
                  .map((s) => s.trim())
                  .filter(Boolean)
              : undefined,
          env: Object.keys(env).length > 0 ? env : undefined,
          url: transport === 'http' ? url.trim() : undefined,
          disabledTools: [],
          timeoutMs: 30000,
        };
        await api.addMcpServer(payload);
        pushToast(`已添加 MCP 服务器「${trimmedName}」`, 'success');
      }
      onAdded();
      onClose();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '添加 MCP 服务器失败', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="添加 MCP 服务器"
        className="w-full max-w-[560px] rounded-2xl border overflow-hidden"
        style={{
          background: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          boxShadow: 'var(--shadow-float)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h3 className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              添加 MCP 外部服务
            </h3>
            <p className="mt-0.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              stdio 子进程自动执行环境变量白名单隔离，不泄露 Milo 主模型 Key。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 opacity-60 hover:opacity-100 cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
            aria-label="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switch */}
        <div
          className="grid grid-cols-2 gap-1.5 border-b p-2"
          style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={() => setMode('form')}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-[13px] font-medium transition cursor-pointer"
            style={{
              background: mode === 'form' ? 'var(--bg-surface)' : 'transparent',
              color: mode === 'form' ? 'var(--text-primary)' : 'var(--text-secondary)',
              boxShadow: mode === 'form' ? 'var(--shadow-card)' : 'none',
            }}
          >
            <Wrench className="w-3.5 h-3.5" />
            表单配置
          </button>
          <button
            type="button"
            onClick={() => setMode('json')}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-[13px] font-medium transition cursor-pointer"
            style={{
              background: mode === 'json' ? 'var(--bg-surface)' : 'transparent',
              color: mode === 'json' ? 'var(--text-primary)' : 'var(--text-secondary)',
              boxShadow: mode === 'json' ? 'var(--shadow-card)' : 'none',
            }}
          >
            <Code2 className="w-3.5 h-3.5" />
            粘贴 mcpServers JSON
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          {mode === 'form' ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    服务名称
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="如 GitHub / Notion / Filesystem"
                    className="w-full rounded-xl border px-3 py-2 text-[13px] outline-none"
                    style={{
                      background: 'var(--bg-subtle)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    传输协议
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['stdio', 'http'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTransport(t)}
                        className="rounded-xl border py-2 text-[12.5px] font-medium transition cursor-pointer"
                        style={{
                          background: transport === t ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                          borderColor: transport === t ? 'var(--accent)' : 'var(--border-subtle)',
                          color: transport === t ? 'var(--accent)' : 'var(--text-secondary)',
                        }}
                      >
                        {t === 'stdio' ? '本地 stdio' : '远程 HTTP'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {transport === 'stdio' ? (
                <>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      启动命令 (Command)
                    </label>
                    <input
                      type="text"
                      required
                      value={command}
                      onChange={(e) => setCommand(e.target.value)}
                      placeholder="npx / uvx / node"
                      className="w-full rounded-xl border px-3 py-2 text-[13px] font-mono outline-none"
                      style={{
                        background: 'var(--bg-subtle)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      命令行参数 (Args，空格分隔)
                    </label>
                    <input
                      type="text"
                      value={argsText}
                      onChange={(e) => setArgsText(e.target.value)}
                      placeholder="-y @modelcontextprotocol/server-github"
                      className="w-full rounded-xl border px-3 py-2 text-[13px] font-mono outline-none"
                      style={{
                        background: 'var(--bg-subtle)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>

                  {/* Key-Value Env Editor */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        专用环境变量 (Env，仅注入此子进程)
                      </label>
                      <button
                        type="button"
                        onClick={() => setEnvPairs((prev) => [...prev, { key: '', value: '' }])}
                        className="inline-flex items-center gap-1 text-[11.5px] font-medium cursor-pointer"
                        style={{ color: 'var(--accent)' }}
                      >
                        <Plus className="w-3 h-3" />
                        添加变量
                      </button>
                    </div>
                    <div className="space-y-2">
                      {envPairs.map((pair, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={pair.key}
                            onChange={(e) =>
                              setEnvPairs((prev) =>
                                prev.map((p, i) => (i === idx ? { ...p, key: e.target.value } : p)),
                              )
                            }
                            placeholder="如 GITHUB_TOKEN"
                            className="w-2/5 rounded-xl border px-3 py-1.5 text-[12.5px] font-mono outline-none"
                            style={{
                              background: 'var(--bg-subtle)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          />
                          <input
                            type="password"
                            value={pair.value}
                            onChange={(e) =>
                              setEnvPairs((prev) =>
                                prev.map((p, i) => (i === idx ? { ...p, value: e.target.value } : p)),
                              )
                            }
                            placeholder="环境变量值"
                            className="flex-1 rounded-xl border px-3 py-1.5 text-[12.5px] font-mono outline-none"
                            style={{
                              background: 'var(--bg-subtle)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setEnvPairs((prev) => prev.filter((_, i) => i !== idx))}
                            className="rounded-lg p-1.5 opacity-60 hover:opacity-100 cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div>
                  <label className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Streamable HTTP 服务端点 (URL)
                  </label>
                  <input
                    type="url"
                    required
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://mcp.example.com/mcp"
                    className="w-full rounded-xl border px-3 py-2 text-[13px] font-mono outline-none"
                    style={{
                      background: 'var(--bg-subtle)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              )}
            </>
          ) : (
            <div className="space-y-2">
              <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                可直接粘贴标准 Claude Desktop / Cursor 的 <code>mcpServers</code> JSON，一次导入多个服务。
              </p>
              <textarea
                rows={10}
                value={rawJson}
                onChange={(e) => setRawJson(e.target.value)}
                className="w-full rounded-xl border p-3 text-[12.5px] font-mono leading-relaxed outline-none"
                style={{
                  background: 'var(--bg-subtle)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border px-4 py-2 text-[13px] font-medium cursor-pointer"
              style={{
                background: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl px-5 py-2 text-[13px] font-semibold text-white transition hover:opacity-95 disabled:opacity-50 cursor-pointer"
              style={{ background: 'var(--accent)' }}
            >
              {submitting ? '连接并保存中...' : '添加并连接'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
