import { useCallback, useEffect, useState } from 'react';

export type NavTab = 'chat' | 'schedule' | 'memory' | 'settings';
export type ScheduleSubTab = 'events' | 'tasks' | 'reminders' | 'notes';

export type AppRoute =
  | { page: 'chat'; conversationId: string | null }
  | { page: 'schedule'; subTab: ScheduleSubTab }
  | { page: 'memory' }
  | { page: 'settings' };

const VALID_SCHEDULE_TABS = new Set<ScheduleSubTab>(['events', 'tasks', 'reminders', 'notes']);

export function parseRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const segments = clean.split('/').filter(Boolean);

  if (segments.length === 0 || segments[0] === 'chat') {
    return {
      page: 'chat',
      conversationId: segments[1] ? decodeURIComponent(segments[1]) : null,
    };
  }

  if (segments[0] === 'schedule') {
    const candidate = segments[1] as ScheduleSubTab | undefined;
    const subTab = candidate && VALID_SCHEDULE_TABS.has(candidate) ? candidate : 'events';
    return { page: 'schedule', subTab };
  }

  if (segments[0] === 'memory') {
    return { page: 'memory' };
  }

  if (segments[0] === 'settings') {
    return { page: 'settings' };
  }

  return { page: 'chat', conversationId: null };
}

export function routeToPath(route: AppRoute): string {
  switch (route.page) {
    case 'chat':
      return route.conversationId ? `/chat/${encodeURIComponent(route.conversationId)}` : '/chat';
    case 'schedule':
      return route.subTab === 'events' ? '/schedule' : `/schedule/${route.subTab}`;
    case 'memory':
      return '/memory';
    case 'settings':
      return '/settings';
  }
}

const PAGE_TITLES: Record<NavTab, string> = {
  chat: '对话 — Milo',
  schedule: '日程与任务 — Milo',
  memory: '记忆与画像 — Milo',
  settings: '系统设置 — Milo',
};

export function useAppRouter() {
  const [route, setRoute] = useState<AppRoute>(() => parseRoute(window.location.pathname));

  useEffect(() => {
    // Normalize root "/" -> "/chat" cleanly without pushing extra history entry
    if (window.location.pathname === '/' || window.location.pathname === '') {
      window.history.replaceState(null, '', '/chat');
    }
  }, []);

  useEffect(() => {
    document.title = PAGE_TITLES[route.page];
  }, [route.page]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((target: AppRoute | string, options?: { replace?: boolean }) => {
    const nextPath = typeof target === 'string' ? target : routeToPath(target);
    const nextRoute = typeof target === 'string' ? parseRoute(target) : target;

    if (window.location.pathname !== nextPath) {
      if (options?.replace) {
        window.history.replaceState(null, '', nextPath);
      } else {
        window.history.pushState(null, '', nextPath);
      }
    }
    setRoute(nextRoute);
  }, []);

  return { route, navigate };
}
