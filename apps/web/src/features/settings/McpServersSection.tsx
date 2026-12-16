import { useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  KeyRound,
  Plug,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { McpServerConfig, McpServerRuntimeStatus } from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch.js';
import { api } from '../../lib/api.js';
import { AddMcpModal } from './AddMcpModal.js';

interface McpServersSectionProps {
  configs: McpServerConfig[];
  statuses: McpServerRuntimeStatus[];
  onRefresh: () => Promise<void>;
}

const STATUS_STYLE: Record<
  McpServerRuntimeStatus['status'],
  { label: string; color: string; bg: string }
> = {
  connected: { label: '已连接', color: 'var(--emerald)', bg: 'var(--emerald-soft)' },
  connecting: { label: '连接中', color: 'var(--amber)', bg: 'var(--amber-soft)' },
  error: { label: '连接失败', color: 'var(--rose)', bg: 'var(--rose-soft)' },
  disconnected: { label: '已停用', color: 'var(--text-muted)', bg: 'var(--bg-subtle)' },
};

export function McpServersSection({ configs, statuses, onRefresh }: McpServersSectionProps) {
  const { pushToast } = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});

  const statusMap = new Map(statuses.map((s) => [s.id, s]));

  async function withBusy(id: string, fn: () => Promise<void>) {
    setBusyIds((prev) => ({ ...prev, [id]: true }));
    try {
      await fn();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '操作失败', 'error');
    } finally {
      setBusyIds((prev) => ({ ...prev, [id]: false }));
    }
  }

  async function handleToggleServer(cfg: McpServerConfig, enabled: boolean) {
    await withBusy(cfg.id, async () => {
      await api.updateMcpServer(cfg.id, { enabled });
      await onRefresh();
      pushToast(enabled ? `已启用「${cfg.name}」` : `已停用「${cfg.name}」`, 'info');
    });
  }

  async function handleToggleTool(cfg: McpServerConfig, toolName: string, enabled: boolean) {
    const nextDisabled = new Set(cfg.disabledTools ?? []);
    if (enabled) nextDisabled.delete(toolName);
    else nextDisabled.add(toolName);
    await withBusy(cfg.id, async () => {
      await api.updateMcpServer(cfg.id, { disabledTools: [...nextDisabled] });
      await onRefresh();
    });
  }

  async function handleReconnect(cfg: McpServerConfig) {
    await withBusy(cfg.id, async () => {
      const res = await api.reconnectMcpServer(cfg.id);
      await onRefresh();
      if (res.status?.status === 'connected') {
        pushToast(`「${cfg.name}」重连成功，发现 ${res.status.toolCount} 个工具`, 'success');
      } else {
        pushToast(`「${cfg.name}」重连失败：${res.status?.lastError ?? '未知错误'}`, 'error');
      }
    });
  }

  async function handleDelete(cfg: McpServerConfig) {
    await withBusy(cfg.id, async () => {
      await api.deleteMcpServer(cfg.id);
      await onRefresh();
      pushToast(`已移除 MCP 服务器「${cfg.name}」`, 'info');
    });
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
        className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
          >
            <Plug className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[15.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              MCP 外部服务扩展
            </h2>
            <p className="mt-0.5 text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
              按标准 Model Context Protocol 接入 GitHub、Notion、本地文件系统或任意远程工具服务。
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold text-white transition hover:opacity-95 cursor-pointer"
          style={{ background: 'var(--accent)' }}
        >
          <Plus className="w-4 h-4" />
          添加 MCP
        </button>
      </div>

      {/* Body */}
      <div className="p-5">
        {configs.length === 0 ? (
          <div
            className="rounded-xl border border-dashed px-5 py-8 text-center"
            style={{ borderColor: 'var(--border-strong)', background: 'var(--bg-subtle)' }}
          >
            <Plug className="mx-auto h-7 w-7 opacity-50" style={{ color: 'var(--text-muted)' }} />
            <p className="mt-2.5 text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
              尚未添加任何 MCP 外部服务
            </p>
            <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
              点击右上角「添加 MCP」，支持表单配置或直接粘贴 Claude Desktop / Cursor 的 <code>mcpServers</code> JSON。
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {configs.map((cfg) => {
              const runtime = statusMap.get(cfg.id);
              const statusKey = !cfg.enabled ? 'disconnected' : (runtime?.status ?? 'disconnected');
              const st = STATUS_STYLE[statusKey];
              const isExpanded = expandedId === cfg.id;
              const isBusy = Boolean(busyIds[cfg.id]);
              const envKeys = Object.keys(cfg.env ?? {});

              return (
                <div
                  key={cfg.id}
                  className="rounded-xl border overflow-hidden transition"
                  style={{
                    background: 'var(--bg-subtle)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : cfg.id)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      ) : (
                        <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      )}
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ background: st.color }}
                      />
                      <span className="truncate text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {cfg.name}
                      </span>
                      <span
                        className="rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold uppercase"
                        style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
                      >
                        {cfg.transport}
                      </span>
                      <span
                        className="rounded-md px-2 py-0.5 text-[11px] font-medium"
                        style={{ background: st.bg, color: st.color }}
                      >
                        {st.label}
                        {runtime && runtime.toolCount > 0 ? ` · ${runtime.toolCount} 个工具` : ''}
                      </span>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleReconnect(cfg)}
                        disabled={isBusy || !cfg.enabled}
                        title="重新连接并刷新工具列表"
                        className="rounded-lg border p-1.5 transition hover:opacity-80 disabled:opacity-40 cursor-pointer"
                        style={{
                          background: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                      </button>

                      <ToggleSwitch
                        checked={cfg.enabled}
                        onChange={(v) => void handleToggleServer(cfg, v)}
                        disabled={isBusy}
                        label={`启用 ${cfg.name}`}
                      />

                      <button
                        type="button"
                        onClick={() => void handleDelete(cfg)}
                        disabled={isBusy}
                        title="删除此 MCP 服务"
                        className="rounded-lg p-1.5 transition hover:opacity-80 cursor-pointer"
                        style={{ color: 'var(--rose)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Error Banner */}
                  {cfg.enabled && runtime?.status === 'error' && runtime.lastError && (
                    <div
                      className="flex items-start gap-2 border-t px-4 py-2.5 text-[12px]"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        background: 'var(--rose-soft)',
                        color: 'var(--rose)',
                      }}
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="break-all">{runtime.lastError}</span>
                    </div>
                  )}

                  {/* Expanded Details: Connection info + Env keys + Per-tool switches */}
                  {isExpanded && (
                    <div
                      className="border-t px-4 py-3.5 space-y-3"
                      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
                    >
                      <div className="text-[12px] font-mono break-all" style={{ color: 'var(--text-secondary)' }}>
                        {cfg.transport === 'stdio'
                          ? `$ ${cfg.command ?? ''} ${(cfg.args ?? []).join(' ')}`
                          : cfg.url}
                      </div>

                      {envKeys.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <KeyRound className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                          {envKeys.map((k) => (
                            <span
                              key={k}
                              className="rounded-md px-2 py-0.5 text-[11px] font-mono"
                              style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                            >
                              {k}=••••••
                            </span>
                          ))}
                        </div>
                      )}

                      {runtime && runtime.tools.length > 0 ? (
                        <div className="space-y-1.5 pt-1">
                          <div className="text-[11.5px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                            暴露工具开关（共 {runtime.tools.length} 个）
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {runtime.tools.map((t) => (
                              <div
                                key={t.llmName}
                                className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
                                style={{
                                  background: 'var(--bg-subtle)',
                                  borderColor: 'var(--border-subtle)',
                                }}
                              >
                                <div className="min-w-0">
                                  <div
                                    className="truncate text-[12.5px] font-mono font-medium"
                                    style={{ color: 'var(--text-primary)' }}
                                  >
                                    {t.name}
                                  </div>
                                  <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                    {t.description}
                                  </div>
                                </div>
                                <ToggleSwitch
                                  checked={t.enabled}
                                  onChange={(v) => void handleToggleTool(cfg, t.name, v)}
                                  disabled={isBusy || !cfg.enabled}
                                  label={`启用 ${t.name}`}
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                          {cfg.enabled ? '暂未发现工具，可点击右上角重连按钮刷新。' : '启用后自动握手并拉取工具列表。'}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <AddMcpModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onAdded={() => void onRefresh()}
      />
    </div>
  );
}
