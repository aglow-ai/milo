import { Globe, Sliders } from 'lucide-react';
import type { ContextBudgetSettings } from '@milo/shared';

interface ContextBudgetSectionProps {
  timezone: string;
  contextBudget: ContextBudgetSettings;
  onTimezoneChange: (tz: string) => void;
  onBudgetChange: (next: ContextBudgetSettings) => void;
}

export function ContextBudgetSection({
  timezone,
  contextBudget,
  onTimezoneChange,
  onBudgetChange,
}: ContextBudgetSectionProps) {
  return (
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
            value={timezone}
            onChange={(e) => onTimezoneChange(e.target.value)}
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
            value={contextBudget.maxContextTokens}
            onChange={(e) =>
              onBudgetChange({ ...contextBudget, maxContextTokens: Number(e.target.value) || 24000 })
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
            value={contextBudget.maxProfileTokens}
            onChange={(e) =>
              onBudgetChange({ ...contextBudget, maxProfileTokens: Number(e.target.value) || 1000 })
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
            value={contextBudget.sleepIdleMinutes}
            onChange={(e) =>
              onBudgetChange({ ...contextBudget, sleepIdleMinutes: Number(e.target.value) || 3 })
            }
            className="w-full rounded-xl border px-3 py-2 text-[13px] tabular-nums outline-none"
            style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
        </div>
      </div>
    </section>
  );
}
