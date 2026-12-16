import { createContext, useContext } from 'react';
import type { QuickCreateKind } from '../components/QuickCreateModal.js';
import type { HealthInfo } from '../lib/api.js';

export interface AppShellContextValue {
  health: HealthInfo | null;
  refreshSignal: number;
  triggerRefresh: () => void;
  openQuickCreate: (kind: QuickCreateKind) => void;
}

export const AppShellContext = createContext<AppShellContextValue>({
  health: null,
  refreshSignal: 0,
  triggerRefresh: () => {},
  openQuickCreate: () => {},
});

export function useAppShell() {
  return useContext(AppShellContext);
}
