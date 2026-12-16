import { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  CalendarClock,
  MessageCircle,
  Moon,
  Plus,
  Settings,
  Sun,
} from 'lucide-react';
import type { GlobalStreamEvent, Trigger } from '@milo/shared';
import {
  type QuickCreateKind,
  QuickCreateModal,
} from './components/QuickCreateModal.js';
import { ReminderOverlay } from './components/ReminderOverlay.js';
import { ToastProvider, useToast } from './components/Toast.js';
import { type HealthInfo, api } from './lib/api.js';
import { type NavTab, routeToPath, useAppRouter } from './lib/router.js';
import { ChatPage } from './pages/ChatPage.js';
import { MemoryPage } from './pages/MemoryPage.js';
import { SchedulePage } from './pages/SchedulePage.js';
import { SettingsPage } from './pages/SettingsPage.js';

function MiloShell() {
  const { pushToast } = useToast();
  const { route, navigate } = useAppRouter();
  const tab = route.page;
  const [dark, setDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('milo-theme');
    return saved === 'dark';
  });
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [liveAlerts, setLiveAlerts] = useState<Trigger[]>([]);
  const [counts, setCounts] = useState({ openSchedule: 0, activeMemories: 0 });
  const [quickCreate, setQuickCreate] = useState<{ open: boolean; kind: QuickCreateKind }>({
    open: false,
    kind: 'task',
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('milo-theme', dark ? 'dark' : 'light');
  }, [dark]);

  const loadMeta = useCallback(async () => {
    try {
      const [h, itemsRes, memsRes] = await Promise.all([
        api.getHealth(),
        api.listItems({ types: 'event,task', status: 'active,in_progress' }),
        api.listMemories({ status: 'active' }),
      ]);
      setHealth(h);
      setCounts({
        openSchedule: itemsRes.items.length,
        activeMemories: memsRes.memories.length,
      });
    } catch {
      // Server may still be starting
    }
  }, []);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta, refreshSignal]);

  // Global Cmd/Ctrl+K shortcut for quick capture
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickCreate((prev) => ({ open: !prev.open, kind: prev.kind }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Global SSE subscription for live reminders & background Sleep-Time updates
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
          setRefreshSignal((s) => s + 1);
        } else if (ev.type === 'data_changed') {
          setRefreshSignal((s) => s + 1);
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
  }, [pushToast]);

  async function handleReminderAction(
    id: string,
    action: 'ack' | 'snooze' | 'dismiss',
    snoozeMinutes?: number,
  ) {
    setLiveAlerts((prev) => prev.filter((a) => a.id !== id));
    if (id.startsWith('test_')) {
      return;
    }
    try {
      await api.actOnTrigger(id, { action, snooze_minutes: snoozeMinutes });
      setRefreshSignal((s) => s + 1);
      if (action === 'snooze') {
        pushToast(`已推迟 ${snoozeMinutes ?? 10} 分钟后再提醒`, 'success');
      }
    } catch {
      // ignore if already dismissed
    }
  }

  const navItems: Array<{
    id: NavTab;
    label: string;
    Icon: typeof MessageCircle;
    badge?: number;
  }> = [
    { id: 'chat', label: '对话', Icon: MessageCircle },
    { id: 'schedule', label: '日程与任务', Icon: CalendarClock, badge: counts.openSchedule },
    { id: 'memory', label: '记忆与画像', Icon: Brain, badge: counts.activeMemories },
    { id: 'settings', label: '设置', Icon: Settings },
  ];

  return (
    <div className="flex h-screen w-screen overflow-hidden" style={{ background: 'var(--bg-canvas)' }}>
      {/* Primary Left Navigation Rail */}
      <nav
        className="flex w-[64px] lg:w-[216px] shrink-0 flex-col justify-between border-r py-4 px-2 lg:px-3"
        style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="space-y-6">
          {/* Brand */}
          <div className="flex items-center justify-center lg:justify-start gap-2.5 px-1">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white font-bold text-[16px]"
              style={{ background: 'var(--accent)', boxShadow: '0 4px 12px var(--accent-ring)' }}
            >
              M
            </div>
            <div className="hidden lg:block min-w-0">
              <p className="text-[15px] font-bold tracking-tight leading-none" style={{ color: 'var(--text-primary)' }}>
                Milo
              </p>
              <p className="mt-1 text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                Personal Memory AI
              </p>
            </div>
          </div>

          {/* Nav Links */}
          <div className="space-y-1">
            {navItems.map(({ id, label, Icon, badge }) => {
              const active = tab === id;
              const href =
                id === 'chat'
                  ? '/chat'
                  : id === 'schedule'
                    ? '/schedule'
                    : id === 'memory'
                      ? '/memory'
                      : '/settings';
              return (
                <a
                  key={id}
                  href={href}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    navigate(href);
                  }}
                  className="relative flex w-full items-center justify-center lg:justify-between rounded-xl px-2.5 py-2.5 text-[13.5px] font-medium transition cursor-pointer no-underline"
                  style={{
                    background: active ? 'var(--bg-surface)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    boxShadow: active ? 'var(--shadow-card)' : 'none',
                  }}
                  title={label}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    <span className="hidden lg:inline">{label}</span>
                  </span>
                  {badge !== undefined && badge > 0 && (
                    <>
                      <span
                        className="lg:hidden absolute top-1.5 right-1.5 h-2 w-2 rounded-full"
                        style={{ background: 'var(--accent)' }}
                      />
                      <span
                        className="hidden lg:inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums"
                        style={{
                          background: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                          color: active ? 'var(--accent)' : 'var(--text-secondary)',
                        }}
                      >
                        {badge}
                      </span>
                    </>
                  )}
                </a>
              );
            })}
          </div>
        </div>

        {/* Bottom Actions */}
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setQuickCreate({ open: true, kind: 'task' })}
            className="flex w-full items-center justify-center lg:justify-between rounded-xl border px-2.5 py-2 text-[12.5px] font-medium transition hover:opacity-85 cursor-pointer"
            style={{
              background: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
            title="快速记录 (⌘K)"
          >
            <span className="flex items-center gap-2">
              <Plus className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <span className="hidden lg:inline">快速记录</span>
            </span>
            <kbd
              className="hidden lg:inline rounded px-1.5 py-0.5 text-[10.5px] font-mono"
              style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
            >
              ⌘K
            </kbd>
          </button>

          <div className="flex items-center justify-center lg:justify-between px-1.5 pt-1">
            <div className="hidden lg:flex items-center gap-1.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: sseConnected ? 'var(--emerald)' : 'var(--amber)' }}
              />
              {sseConnected ? '提醒守护在线' : '重连中...'}
            </div>
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className="rounded-lg p-1.5 transition hover:opacity-80 cursor-pointer"
              style={{ color: 'var(--text-secondary)', background: 'var(--bg-surface)' }}
              title={dark ? '切换至浅色模式' : '切换至深色模式'}
              aria-label="切换主题"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </nav>

      {/* Main Content Workspace */}
      <main className="min-w-0 flex-1 overflow-hidden">
        {route.page === 'chat' && (
          <ChatPage
            health={health}
            refreshSignal={refreshSignal}
            routeConversationId={route.conversationId}
            onSelectConversation={(convId, replace) =>
              navigate({ page: 'chat', conversationId: convId }, { replace })
            }
            onNavigate={(nextTab) => navigate(routeToPath(nextTab === 'schedule' ? { page: 'schedule', subTab: 'events' } : nextTab === 'chat' ? { page: 'chat', conversationId: null } : { page: nextTab }))}
            onOpenQuickCreate={(kind) => setQuickCreate({ open: true, kind })}
          />
        )}
        {route.page === 'schedule' && (
          <SchedulePage
            subTab={route.subTab}
            onChangeSubTab={(subTab) => navigate({ page: 'schedule', subTab })}
            refreshSignal={refreshSignal}
            onOpenQuickCreate={(kind) => setQuickCreate({ open: true, kind })}
          />
        )}
        {route.page === 'memory' && (
          <MemoryPage
            refreshSignal={refreshSignal}
            hasConfiguredModel={Boolean(health?.hasConfiguredModel)}
            onOpenQuickCreate={(kind) => setQuickCreate({ open: true, kind })}
          />
        )}
        {route.page === 'settings' && (
          <SettingsPage onSettingsUpdated={() => setRefreshSignal((s) => s + 1)} />
        )}
      </main>

      {/* Live Reminder Toast Overlay */}
      <ReminderOverlay alerts={liveAlerts} onAction={(id, action, mins) => void handleReminderAction(id, action, mins)} />

      {/* Global Quick Create Modal */}
      <QuickCreateModal
        open={quickCreate.open}
        initialKind={quickCreate.kind}
        onClose={() => setQuickCreate((prev) => ({ ...prev, open: false }))}
        onCreated={() => setRefreshSignal((s) => s + 1)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <MiloShell />
    </ToastProvider>
  );
}
