import { useState } from 'react';
import { Bell, Send } from 'lucide-react';
import type { NotificationSettings } from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch.js';
import { api } from '../../lib/api.js';

interface NotificationSectionProps {
  notifications: NotificationSettings;
  onChange: (next: NotificationSettings) => void;
}

export function NotificationSection({ notifications, onChange }: NotificationSectionProps) {
  const { pushToast } = useToast();
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default',
  );

  async function handleTestNotify() {
    try {
      await api.testNotify();
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && notifications.browser) {
        new Notification('Milo 浏览器通知测试', { body: '浏览器系统通知已就绪！' });
      }
      pushToast('已发送测试提醒（应用内 + macOS 原生通知）', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '测试通知失败', 'error');
    }
  }

  async function handleRequestBrowserPerm() {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setBrowserPerm(perm);
    pushToast(
      perm === 'granted' ? '已获得浏览器通知权限' : '浏览器通知权限未开启',
      perm === 'granted' ? 'success' : 'info',
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          <h2 className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            提醒通道与免打扰
          </h2>
        </div>
        <button
          type="button"
          onClick={() => void handleTestNotify()}
          className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-[12.5px] font-medium transition hover:opacity-85 cursor-pointer"
          style={{
            background: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <Send className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          发送测试提醒
        </button>
      </div>

      <div
        className="rounded-2xl border p-5 space-y-4"
        style={{
          background: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            { key: 'inApp' as const, label: '应用内实时浮窗', desc: '支持一键确认与 Snooze' },
            { key: 'browser' as const, label: '浏览器系统通知', desc: `当前权限：${browserPerm}` },
            { key: 'macos' as const, label: 'macOS 原生通知', desc: '关闭网页也能准时送达' },
          ].map((item) => {
            const checked = notifications[item.key];
            return (
              <div
                key={item.key}
                onClick={() => onChange({ ...notifications, [item.key]: !checked })}
                className="flex items-start justify-between gap-2 rounded-xl border p-3.5 cursor-pointer transition"
                style={{
                  borderColor: checked ? 'var(--accent)' : 'var(--border-subtle)',
                  background: 'var(--bg-canvas)',
                }}
              >
                <div>
                  <p className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {item.label}
                  </p>
                  <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    {item.desc}
                  </p>
                </div>
                <ToggleSwitch
                  checked={checked}
                  onChange={(next) => onChange({ ...notifications, [item.key]: next })}
                  label={item.label}
                />
              </div>
            );
          })}
        </div>

        {browserPerm !== 'granted' && (
          <button
            type="button"
            onClick={() => void handleRequestBrowserPerm()}
            className="text-[12.5px] font-medium hover:underline cursor-pointer"
            style={{ color: 'var(--accent)' }}
          >
            点击向浏览器申请桌面通知权限 →
          </button>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-1">
          <div>
            <label className="block text-[12px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              外部 Webhook 推送 URL（可选：飞书 / 钉钉 / Bark）
            </label>
            <input
              type="url"
              value={notifications.webhookUrl}
              onChange={(e) => onChange({ ...notifications, webhookUrl: e.target.value })}
              placeholder="https://..."
              className="w-full rounded-xl border px-3 py-2 text-[13px] outline-none"
              style={{
                background: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                免打扰时段（DND）
              </label>
              <ToggleSwitch
                checked={notifications.dndEnabled}
                onChange={(next) => onChange({ ...notifications, dndEnabled: next })}
                label="开启免打扰时段"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="time"
                disabled={!notifications.dndEnabled}
                value={notifications.dndStart}
                onChange={(e) => onChange({ ...notifications, dndStart: e.target.value })}
                className="flex-1 rounded-xl border px-3 py-2 text-[13px] tabular-nums disabled:opacity-45"
                style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
              <span style={{ color: 'var(--text-muted)' }}>至</span>
              <input
                type="time"
                disabled={!notifications.dndEnabled}
                value={notifications.dndEnd}
                onChange={(e) => onChange({ ...notifications, dndEnd: e.target.value })}
                className="flex-1 rounded-xl border px-3 py-2 text-[13px] tabular-nums disabled:opacity-45"
                style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
