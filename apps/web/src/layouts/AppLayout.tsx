import { Suspense, useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import {
  Brain,
  CalendarClock,
  MessageCircle,
  Moon,
  Plus,
  Settings,
  Sun,
} from 'lucide-react';
import {
  type QuickCreateKind,
  QuickCreateModal,
} from '../components/QuickCreateModal.js';
import { ReminderOverlay } from '../components/ReminderOverlay.js';
import { PageLoader } from '../components/ui/PageLoader.js';
import { AppShellContext } from '../context/AppShellContext.js';
import { useGlobalEvents } from '../hooks/useGlobalEvents.js';
import { useTheme } from '../hooks/useTheme.js';
import { type HealthInfo, api } from '../lib/api.js';

const ROUTE_TITLES: Array<[string, string]> = [
  ['/chat', '对话 — Milo'],
  ['/schedule', '日程与任务 — Milo'],
  ['/memory', '记忆与画像 — Milo'],
  ['/settings', '系统设置 — Milo'],
];

export function AppLayout() {
  const location = useLocation();
  const { dark, toggleTheme } = useTheme();
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [counts, setCounts] = useState({ openSchedule: 0, activeMemories: 0 });
  const [quickCreate, setQuickCreate] = useState<{ open: boolean; kind: QuickCreateKind }>({
    open: false,
    kind: 'task',
  });

  const triggerRefresh = useCallback(() => setRefreshSignal((s) => s + 1), []);
  const openQuickCreate = useCallback(
    (kind: QuickCreateKind) => setQuickCreate({ open: true, kind }),
    [],
  );

  const { sseConnected, liveAlerts, handleReminderAction } = useGlobalEvents(triggerRefresh);

  useEffect(() => {
    const matched = ROUTE_TITLES.find(([prefix]) => location.pathname.startsWith(prefix));
    document.title = matched ? matched[1] : 'Milo — 你的个人记忆与日程助手';
  }, [location.pathname]);

  const loadMeta = useCallback(async () => {
    try {
      const [h, itemsRes, memsRes] = await Promise.all([
        api.getHealth(),
        api.listItems({ types: 'event,task', status: 'active,in_progress' }),
        api.listMemories({ status: 'active', limit: 1 }),
      ]);
      setHealth(h);
      setCounts({
        openSchedule: itemsRes.items.length,
        activeMemories: memsRes.counts?.active ?? memsRes.memories.length,
      });
    } catch {
      // Server may still be starting
    }
  }, []);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta, refreshSignal]);

  // Global Cmd/Ctrl+K shortcut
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

  const navItems = [
    { to: '/chat', label: '对话', Icon: MessageCircle },
    { to: '/schedule', label: '日程与任务', Icon: CalendarClock, badge: counts.openSchedule },
    { to: '/memory', label: '记忆与画像', Icon: Brain, badge: counts.activeMemories },
    { to: '/settings', label: '设置', Icon: Settings },
  ];

  return (
    <AppShellContext.Provider
      value={{ health, refreshSignal, triggerRefresh, openQuickCreate }}
    >
      <div className="flex h-screen w-screen overflow-hidden" style={{ background: 'var(--bg-canvas)' }}>
        {/* Left Navigation Rail */}
        <nav
          className="flex w-[64px] lg:w-[216px] shrink-0 flex-col justify-between border-r py-4 px-2 lg:px-3"
          style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="space-y-6">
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

            <div className="space-y-1">
              {navItems.map(({ to, label, Icon, badge }) => (
                <NavLink
                  key={to}
                  to={to}
                  title={label}
                  className="relative flex w-full items-center justify-center lg:justify-between rounded-xl px-2.5 py-2.5 text-[13.5px] font-medium transition no-underline"
                  style={({ isActive }) => ({
                    background: isActive ? 'var(--bg-surface)' : 'transparent',
                    color: isActive ? 'var(--accent)' : 'var(--text-secondary)',
                    boxShadow: isActive ? 'var(--shadow-card)' : 'none',
                  })}
                >
                  {({ isActive }) => (
                    <>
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
                              background: isActive ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                              color: isActive ? 'var(--accent)' : 'var(--text-secondary)',
                            }}
                          >
                            {badge}
                          </span>
                        </>
                      )}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => openQuickCreate('task')}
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
                onClick={toggleTheme}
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

        {/* Nested Route Outlet with Route-Level Code Splitting */}
        <main className="min-w-0 flex-1 overflow-hidden">
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </main>

        <ReminderOverlay
          alerts={liveAlerts}
          onAction={(id, action, mins) => void handleReminderAction(id, action, mins)}
        />

        <QuickCreateModal
          open={quickCreate.open}
          initialKind={quickCreate.kind}
          onClose={() => setQuickCreate((prev) => ({ ...prev, open: false }))}
          onCreated={triggerRefresh}
        />
      </div>
    </AppShellContext.Provider>
  );
}
