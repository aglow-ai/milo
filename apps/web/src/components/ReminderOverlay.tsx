import { BellRing, Check, Clock, X } from 'lucide-react';
import type { Trigger } from '@milo/shared';
import { formatDateTimeShort } from '../lib/format.js';

interface ReminderOverlayProps {
  alerts: Trigger[];
  onAction: (id: string, action: 'ack' | 'snooze' | 'dismiss', snoozeMinutes?: number) => void;
}

export function ReminderOverlay({ alerts, onAction }: ReminderOverlayProps) {
  if (alerts.length === 0) return null;

  return (
    <div className="fixed top-4 right-4 z-50 flex flex-col gap-3 w-[360px] max-w-[calc(100vw-2rem)]">
      {alerts.map((trg) => {
        const isTest = Boolean((trg.payload as { isTest?: boolean })?.isTest);
        return (
          <div
            key={trg.id}
            className="animate-slide-in rounded-2xl border p-4"
            style={{
              background: 'var(--bg-surface)',
              borderColor: 'var(--accent)',
              boxShadow: 'var(--shadow-float)',
            }}
          >
            <div className="flex items-start gap-3">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <BellRing className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--accent)' }}
                  >
                    {isTest ? '测试提醒' : 'Milo 准时提醒'}
                  </span>
                  <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {formatDateTimeShort(trg.trigger_at)}
                  </span>
                </div>
                <p className="mt-1 text-[14px] font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>
                  {trg.title}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onAction(trg.id, 'ack')}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-white transition cursor-pointer"
                    style={{ background: 'var(--accent)' }}
                  >
                    <Check className="w-3.5 h-3.5" />
                    知道了
                  </button>
                  {!isTest && (
                    <>
                      <button
                        type="button"
                        onClick={() => onAction(trg.id, 'snooze', 10)}
                        className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition hover:opacity-80 cursor-pointer"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          background: 'var(--bg-surface-hover)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <Clock className="w-3 h-3" />
                        +10 分钟
                      </button>
                      <button
                        type="button"
                        onClick={() => onAction(trg.id, 'snooze', 60)}
                        className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition hover:opacity-80 cursor-pointer"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          background: 'var(--bg-surface-hover)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        +1 小时
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onAction(trg.id, 'dismiss')}
                    className="ml-auto rounded-lg p-1.5 opacity-60 hover:opacity-100 cursor-pointer"
                    aria-label="关闭提醒"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
