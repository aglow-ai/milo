import type { AgentOrchestrator } from '@milo/agent';
import type { ChatStreamEvent, ToolActionCard } from '@milo/shared';

export interface ActiveRunSnapshot {
  conversationId: string;
  text: string;
  cards: ToolActionCard[];
  status: string;
  startedAt: number;
}

interface ActiveRunEntry {
  conversationId: string;
  startedAt: number;
  abortController: AbortController;
  text: string;
  cards: ToolActionCard[];
  status: string;
  finished: boolean;
  terminalEvent?: ChatStreamEvent;
  subscribers: Set<(ev: ChatStreamEvent) => void>;
  finishListeners: Set<() => void>;
}

/**
 * Keeps Agent turns running in the background independently of individual HTTP/SSE connections.
 * Switching pages, refreshing the browser, or closing a tab will never abort an in-flight turn;
 * only an explicit stopRun(conversationId) cancels it.
 */
export class ActiveRunManager {
  private readonly runs = new Map<string, ActiveRunEntry>();

  isRunning(conversationId: string): boolean {
    const entry = this.runs.get(conversationId);
    return Boolean(entry && !entry.finished);
  }

  getSnapshot(conversationId: string): ActiveRunSnapshot | null {
    const entry = this.runs.get(conversationId);
    if (!entry || entry.finished) return null;
    return {
      conversationId: entry.conversationId,
      text: entry.text,
      cards: [...entry.cards],
      status: entry.status,
      startedAt: entry.startedAt,
    };
  }

  getRunningSummary(): Record<string, { status: string; startedAt: number }> {
    const summary: Record<string, { status: string; startedAt: number }> = {};
    for (const [id, entry] of this.runs) {
      if (!entry.finished) {
        summary[id] = {
          status: entry.status || (entry.text ? '正在生成回复...' : '思考中...'),
          startedAt: entry.startedAt,
        };
      }
    }
    return summary;
  }

  startRun(params: {
    conversationId: string;
    content: string;
    orchestrator: AgentOrchestrator;
    initialSubscriber?: (ev: ChatStreamEvent) => void;
    onDataChanged?: (scope: 'items' | 'triggers' | 'memories' | 'profile') => void;
    onRunFinished?: () => void;
  }): () => void {
    const existing = this.runs.get(params.conversationId);
    if (existing && !existing.finished) {
      throw new Error('当前会话正在生成回复，请稍候或先停止当前生成');
    }

    const entry: ActiveRunEntry = {
      conversationId: params.conversationId,
      startedAt: Date.now(),
      abortController: new AbortController(),
      text: '',
      cards: [],
      status: '思考中...',
      finished: false,
      subscribers: new Set(),
      finishListeners: new Set(),
    };
    if (params.initialSubscriber) {
      entry.subscribers.add(params.initialSubscriber);
    }
    if (params.onRunFinished) {
      entry.finishListeners.add(params.onRunFinished);
    }
    this.runs.set(params.conversationId, entry);

    const emit = (ev: ChatStreamEvent) => {
      if (ev.type === 'status') {
        entry.status = ev.message;
      } else if (ev.type === 'token') {
        entry.status = '';
        entry.text += ev.text;
      } else if (ev.type === 'tool_action') {
        entry.cards.push(ev.card);
      } else if (ev.type === 'done' || ev.type === 'error') {
        entry.terminalEvent = ev;
      }

      for (const listener of entry.subscribers) {
        try {
          listener(ev);
        } catch {
          // Ignore broken viewer listeners
        }
      }
    };

    void params.orchestrator
      .runTurn(params.conversationId, params.content, {
        signal: entry.abortController.signal,
        onEvent: emit,
        onDataChanged: params.onDataChanged,
      })
      .catch((err) => {
        if (!entry.terminalEvent) {
          emit({
            type: 'error',
            code: 'AGENT_ERROR',
            message: err instanceof Error ? err.message : String(err),
          });
        }
      })
      .finally(() => {
        entry.finished = true;
        for (const fn of entry.finishListeners) {
          try {
            fn();
          } catch {
            // ignore
          }
        }
        entry.finishListeners.clear();
        // Keep briefly for racing reconnects, then clean up
        setTimeout(() => {
          if (this.runs.get(params.conversationId) === entry) {
            this.runs.delete(params.conversationId);
          }
        }, 5_000);
      });

    return () => {
      if (params.initialSubscriber) {
        entry.subscribers.delete(params.initialSubscriber);
      }
    };
  }

  /**
   * Subscribes a viewer to an active (or just-finished) run.
   * When replaySnapshot=true (used by GET /stream reconnect), replays accumulated
   * status, cards, and text before streaming live deltas.
   */
  subscribe(
    conversationId: string,
    listener: (ev: ChatStreamEvent) => void,
    options?: { replaySnapshot?: boolean; onFinished?: () => void },
  ): { unsubscribe: () => void; alreadyFinished: boolean } | null {
    const entry = this.runs.get(conversationId);
    if (!entry) return null;

    if (options?.replaySnapshot) {
      if (!entry.finished && entry.status) {
        listener({ type: 'status', message: entry.status });
      }
      for (const card of entry.cards) {
        listener({ type: 'tool_action', card });
      }
      if (entry.text) {
        listener({ type: 'token', text: entry.text });
      }
    }

    if (entry.finished) {
      if (entry.terminalEvent) {
        listener(entry.terminalEvent);
      }
      options?.onFinished?.();
      return { unsubscribe: () => {}, alreadyFinished: true };
    }

    entry.subscribers.add(listener);
    if (options?.onFinished) {
      entry.finishListeners.add(options.onFinished);
    }
    return {
      unsubscribe: () => {
        entry.subscribers.delete(listener);
        if (options?.onFinished) {
          entry.finishListeners.delete(options.onFinished);
        }
      },
      alreadyFinished: false,
    };
  }

  stopRun(conversationId: string): boolean {
    const entry = this.runs.get(conversationId);
    if (!entry || entry.finished) return false;
    entry.abortController.abort();
    return true;
  }

  abortAll(): void {
    for (const entry of this.runs.values()) {
      if (!entry.finished) {
        entry.abortController.abort();
      }
    }
    this.runs.clear();
  }
}
