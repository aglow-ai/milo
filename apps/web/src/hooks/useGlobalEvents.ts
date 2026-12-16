import { useCallback, useEffect, useState } from 'react';
import type { GlobalStreamEvent, Trigger } from '@milo/shared';
import { useToast } from '../components/Toast.js';
import { api } from '../lib/api.js';

export function useGlobalEvents(onDataChanged: () => void) {
  const { pushToast } = useToast();
  const [sseConnected, setSseConnected] = useState(false);
  const [liveAlerts, setLiveAlerts] = useState<Trigger[]>([]);

  useEffect(() => {
    const es = new EventSource('/api/events/stream');
    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);

    const handleEvent = (raw: MessageEvent) => {
      try {
        const ev = JSON.parse(raw.data) as GlobalStreamEvent;
        if (ev.type === 'reminder_fired') {
          setLiveAlerts((prev) => [ev.trigger, ...prev.filter((a) => a.id !== ev.trigger.id)].slice(0, 5));
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
            new Notification('Milo 提醒', { body: ev.trigger.title });
          }
        } else if (ev.type === 'reminder_catchup') {
          setLiveAlerts((prev) => [...ev.triggers, ...prev].slice(0, 5));
          pushToast(`你有 ${ev.triggers.length} 条离线期间错过的提醒`, 'info');
        } else if (ev.type === 'memory_consolidated') {
          pushToast(
            `Milo 已自动沉淀新记忆（+${ev.added} / 更新 ${ev.updated} / 替代 ${ev.superseded}）`,
            'info',
          );
          onDataChanged();
        } else if (ev.type === 'data_changed') {
          onDataChanged();
        }
      } catch {
        // ignore keepalive
      }
    };

    es.addEventListener('reminder_fired', handleEvent);
    es.addEventListener('reminder_catchup', handleEvent);
    es.addEventListener('memory_consolidated', handleEvent);
    es.addEventListener('data_changed', handleEvent);

    return () => es.close();
  }, [pushToast, onDataChanged]);

  const handleReminderAction = useCallback(
    async (id: string, action: 'ack' | 'snooze' | 'dismiss', snoozeMinutes?: number) => {
      setLiveAlerts((prev) => prev.filter((a) => a.id !== id));
      if (id.startsWith('test_')) return;
      try {
        await api.actOnTrigger(id, { action, snooze_minutes: snoozeMinutes });
        onDataChanged();
        if (action === 'snooze') {
          pushToast(`已推迟 ${snoozeMinutes ?? 10} 分钟后再提醒`, 'success');
        }
      } catch {
        // ignore if already dismissed
      }
    },
    [onDataChanged, pushToast],
  );

  return { sseConnected, liveAlerts, handleReminderAction };
}
