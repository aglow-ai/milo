import { useState } from 'react';
import { ChevronDown, ChevronRight, ShieldCheck } from 'lucide-react';
import type { ToolSummaryInfo } from '@milo/shared';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch.js';

interface CoreToolsOverviewCardProps {
  coreTools: ToolSummaryInfo[];
  disabledCoreTools: string[];
  onChangeDisabled: (next: string[]) => void;
}

const CORE_LABELS: Record<string, string> = {
  upsert_item: '创建/更新日程与任务',
  query_items: '查询日程、任务与速记',
  delete_item: '取消/删除事项',
  link_items: '关联事项与记忆',
  schedule_trigger: '设定定时/重复提醒',
  manage_trigger: '确认/推迟/取消提醒',
  list_triggers: '列出提醒列表',
  deep_recall: 'SAG-Mem 深度回忆',
  remember: '主动写入长期记忆',
  forget: '遗忘指定记忆',
};

const RISK_BADGES: Record<ToolSummaryInfo['riskLevel'], { label: string; color: string; bg: string }> = {
  read: { label: '只读', color: 'var(--emerald)', bg: 'var(--emerald-soft)' },
  write: { label: '写入', color: 'var(--indigo)', bg: 'var(--indigo-soft)' },
  destructive: { label: '删除', color: 'var(--amber)', bg: 'var(--amber-soft)' },
};

export function CoreToolsOverviewCard({
  coreTools,
  disabledCoreTools,
  onChangeDisabled,
}: CoreToolsOverviewCardProps) {
  const [expanded, setExpanded] = useState(false);
  const disabledSet = new Set(disabledCoreTools);
  const enabledCount = coreTools.filter((t) => !disabledSet.has(t.llmName)).length;

  function toggleTool(name: string, enabled: boolean) {
    const next = new Set(disabledCoreTools);
    if (enabled) next.delete(name);
    else next.add(name);
    onChangeDisabled([...next]);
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
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}
          >
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                核心内置原语工具
              </h2>
              <span
                className="rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}
              >
                {enabledCount} / {coreTools.length} 已启用
              </span>
            </div>
            <p className="mt-0.5 text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
              直接操作本地 SQLite 的日程、提醒与长期记忆，默认全部开启（通常无需修改）。
            </p>
          </div>
        </div>
        {expanded ? (
          <ChevronDown className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
        ) : (
          <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
        )}
      </button>

      {expanded && (
        <div
          className="grid grid-cols-1 gap-2.5 border-t p-5 sm:grid-cols-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {coreTools.map((tool) => {
            const isOn = !disabledSet.has(tool.llmName);
            const risk = RISK_BADGES[tool.riskLevel];
            return (
              <div
                key={tool.llmName}
                className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5"
                style={{
                  background: 'var(--bg-subtle)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                      {CORE_LABELS[tool.llmName] ?? tool.llmName}
                    </span>
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-semibold shrink-0"
                      style={{ background: risk.bg, color: risk.color }}
                    >
                      {risk.label}
                    </span>
                  </div>
                  <div className="truncate text-[11.5px] font-mono" style={{ color: 'var(--text-muted)' }}>
                    {tool.llmName}
                  </div>
                </div>
                <ToggleSwitch
                  checked={isOn}
                  onChange={(v) => toggleTool(tool.llmName, v)}
                  label={`启用 ${tool.llmName}`}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
