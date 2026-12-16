import { lazy } from 'react';
import { Navigate, createBrowserRouter } from 'react-router';
import { AppLayout } from './layouts/AppLayout.js';

const ChatPage = lazy(() =>
  import('./features/chat/ChatPage.js').then((m) => ({ default: m.ChatPage })),
);
const SchedulePage = lazy(() =>
  import('./features/schedule/SchedulePage.js').then((m) => ({ default: m.SchedulePage })),
);
const MemoryPage = lazy(() =>
  import('./features/memory/MemoryPage.js').then((m) => ({ default: m.MemoryPage })),
);
const SettingsPage = lazy(() =>
  import('./features/settings/SettingsPage.js').then((m) => ({ default: m.SettingsPage })),
);

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <Navigate to="/chat" replace /> },
      { path: 'chat', element: <ChatPage /> },
      { path: 'chat/:conversationId', element: <ChatPage /> },
      { path: 'schedule', element: <SchedulePage /> },
      { path: 'schedule/:subTab', element: <SchedulePage /> },
      { path: 'memory', element: <MemoryPage /> },
      { path: 'memory/:tab', element: <MemoryPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'settings/:section', element: <SettingsPage /> },
      { path: '*', element: <Navigate to="/chat" replace /> },
    ],
  },
]);
