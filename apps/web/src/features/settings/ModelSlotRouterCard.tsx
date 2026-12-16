import type { AppSettings } from '@milo/shared';

interface ModelSlotRouterCardProps {
  settings: AppSettings;
  onChange: (patch: Pick<AppSettings, 'primarySlot' | 'liteSlot'>) => void;
}

export function ModelSlotRouterCard({ settings, onChange }: ModelSlotRouterCardProps) {
  return (
    <div
      className="rounded-2xl border p-5 space-y-4"
      style={{
        background: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <div>
        <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          双槽位路由（支持跨厂商混搭）
        </h3>
        <p className="mt-0.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
          例如主对话使用 Claude / Gemini Carbon / GPT-6.3，后台 SAG2 Judge 与 Sleep-Time 记忆整理使用 Gemini Flash / DeepSeek 降本提速。
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div
          className="space-y-2 rounded-xl border p-3.5"
          style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-canvas)' }}
        >
          <p className="text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            主对话槽位 (Primary)
          </p>
          <select
            value={settings.primarySlot?.providerId ?? ''}
            onChange={(e) => {
              const prov = settings.providers.find((x) => x.id === e.target.value);
              onChange({
                primarySlot: prov ? { providerId: prov.id, model: prov.defaultModel } : null,
                liteSlot: settings.liteSlot,
              });
            }}
            className="w-full rounded-lg border px-2.5 py-2 text-[13px] outline-none"
            style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            {settings.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={settings.primarySlot?.model ?? ''}
            onChange={(e) =>
              onChange({
                primarySlot: settings.primarySlot ? { ...settings.primarySlot, model: e.target.value } : null,
                liteSlot: settings.liteSlot,
              })
            }
            placeholder="模型名称"
            className="w-full rounded-lg border px-2.5 py-1.5 text-[12.5px] font-mono outline-none"
            style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
        </div>

        <div
          className="space-y-2 rounded-xl border p-3.5"
          style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-canvas)' }}
        >
          <p className="text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            后台轻量槽位 (Lite · 可选)
          </p>
          <select
            value={settings.liteSlot?.providerId ?? ''}
            onChange={(e) => {
              if (!e.target.value) {
                onChange({ primarySlot: settings.primarySlot, liteSlot: null });
                return;
              }
              const prov = settings.providers.find((x) => x.id === e.target.value);
              onChange({
                primarySlot: settings.primarySlot,
                liteSlot: prov ? { providerId: prov.id, model: prov.defaultModel } : null,
              });
            }}
            className="w-full rounded-lg border px-2.5 py-2 text-[13px] outline-none"
            style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <option value="">默认复用主对话模型</option>
            {settings.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {settings.liteSlot ? (
            <input
              type="text"
              value={settings.liteSlot.model}
              onChange={(e) =>
                onChange({
                  primarySlot: settings.primarySlot,
                  liteSlot: { ...settings.liteSlot!, model: e.target.value },
                })
              }
              placeholder="轻量模型名称"
              className="w-full rounded-lg border px-2.5 py-1.5 text-[12.5px] font-mono outline-none"
              style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          ) : (
            <div
              className="w-full rounded-lg border border-dashed px-2.5 py-1.5 text-[12px] font-mono"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
            >
              当前复用主对话：{settings.primarySlot?.model || '未配置'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
