import { useCallback, useEffect, useState } from 'react';
import { Cpu, Layers } from 'lucide-react';
import type { AppSettings, ToolsSettings } from '@milo/shared';
import { type ToolsOverviewResponse, api } from '../../lib/api.js';
import { CoreToolsOverviewCard } from './CoreToolsOverviewCard.js';
import { McpServersSection } from './McpServersSection.js';
import { WebToolsCard } from './WebToolsCard.js';

interface ToolsSectionProps {
  settings: AppSettings;
  onChangeTools: (next: ToolsSettings) => void;
  onSyncFromServer: () => Promise<void>;
}

export function ToolsSection({ settings, onChangeTools, onSyncFromServer }: ToolsSectionProps) {
  const [overview, setOverview] = useState<ToolsOverviewResponse | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const data = await api.getTools();
      setOverview(data);
    } catch {
      // Handled gracefully by parent
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, settings.tools.mcpServers.length]);

  const hasMainOpenAIKey = settings.providers.some(
    (p) => p.type === 'openai' && p.apiKey.trim().length > 0,
  );

  async function handleMcpRefresh() {
    await Promise.all([loadOverview(), onSyncFromServer()]);
  }

  return (
    <section className="space-y-5">
      {/* Compact Governance & KV-Cache Status Strip */}
      {overview && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-[12.5px]"
          style={{
            background: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            boxShadow: 'var(--shadow-card)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <span style={{ color: 'var(--text-secondary)' }}>
              当前活跃工具：
              <strong className="ml-1 tabular-nums" style={{ color: 'var(--text-primary)' }}>
                {overview.totalEnabled} 个
              </strong>
              <span className="ml-2" style={{ color: 'var(--text-muted)' }}>
                （核心 {overview.core.filter((t) => t.enabled).length} · 联网{' '}
                {overview.web.filter((t) => t.enabled).length} · MCP{' '}
                {overview.mcp.filter((t) => t.enabled).length}）
              </span>
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5" style={{ color: 'var(--emerald)' }} />
            <span
              className="rounded-full px-2.5 py-0.5 text-[11.5px] font-medium"
              style={{
                background: overview.usesSearchToolsFallback ? 'var(--indigo-soft)' : 'var(--emerald-soft)',
                color: overview.usesSearchToolsFallback ? 'var(--indigo)' : 'var(--emerald)',
              }}
            >
              {overview.usesSearchToolsFallback
                ? `KV-Cache 保护模式（> ${overview.directToolLimit} 工具，自动切换 search_tools + call_tool）`
                : `直连模式（≤ ${overview.directToolLimit} 工具，Prefix Cache 稳定）`}
            </span>
          </div>
        </div>
      )}

      {/* 1. Web Search & Web Fetch (with independent OpenAI config) */}
      <WebToolsCard
        web={settings.tools.web}
        hasMainOpenAIKey={hasMainOpenAIKey}
        onChange={(web) => onChangeTools({ ...settings.tools, web })}
      />

      {/* 2. MCP External Servers */}
      <McpServersSection
        configs={overview?.mcpConfigs ?? settings.tools.mcpServers}
        statuses={overview?.mcpServers ?? []}
        onRefresh={handleMcpRefresh}
      />

      {/* 3. Core 10 Primitives */}
      <CoreToolsOverviewCard
        coreTools={overview?.core ?? []}
        disabledCoreTools={settings.tools.disabledCoreTools}
        onChangeDisabled={(disabledCoreTools) =>
          onChangeTools({ ...settings.tools, disabledCoreTools })
        }
      />
    </section>
  );
}
