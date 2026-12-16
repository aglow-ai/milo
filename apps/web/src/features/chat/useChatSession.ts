import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { ChatMessage, ChatStreamEvent, Conversation, ToolActionCard } from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { type RunningRunInfo, api } from '../../lib/api.js';

export function useChatSession(refreshSignal: number, onGlanceRefresh: () => void) {
  const { conversationId } = useParams<{ conversationId?: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [runningRuns, setRunningRuns] = useState<Record<string, RunningRunInfo>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [streamCards, setStreamCards] = useState<ToolActionCard[]>([]);
  const [statusLabel, setStatusLabel] = useState('');
  const [consolidating, setConsolidating] = useState(false);

  // Only aborts the local HTTP SSE viewer connection; never stops the backend Agent run!
  const viewAbortRef = useRef<AbortController | null>(null);
  const skipNextLoadRef = useRef(false);
  const activeConvIdRef = useRef<string | null>(conversationId ?? null);

  // Keep latest callbacks in refs so effects keyed by activeConvId never re-fire on render
  const onGlanceRefreshRef = useRef(onGlanceRefresh);
  onGlanceRefreshRef.current = onGlanceRefresh;
  const pushToastRef = useRef(pushToast);
  pushToastRef.current = pushToast;

  const activeConvId = conversationId ?? null;
  activeConvIdRef.current = activeConvId;
  const activeConv = conversations.find((c) => c.id === activeConvId) ?? null;

  const selectConversation = useCallback(
    (id: string | null, replace = false) => {
      navigate(id ? `/chat/${encodeURIComponent(id)}` : '/chat', { replace });
    },
    [navigate],
  );

  const loadConversations = useCallback(async () => {
    try {
      const { conversations: list, runningRuns: running } = await api.listConversations();
      setConversations(list);
      if (running) {
        setRunningRuns(running);
      }
      const currentId = activeConvIdRef.current;
      if (currentId && !list.some((c) => c.id === currentId)) {
        selectConversation(list[0]?.id ?? null, true);
      } else if (!currentId && list.length > 0) {
        selectConversation(list[0].id, true);
      }
    } catch {
      // handled silently on startup
    }
  }, [selectConversation]);

  const loadConversationsRef = useRef(loadConversations);
  loadConversationsRef.current = loadConversations;

  const handleStreamEvent = useCallback((convId: string, ev: ChatStreamEvent) => {
    if (ev.type === 'status') {
      setRunningRuns((prev) => ({
        ...prev,
        [convId]: {
          status: ev.message || '正在生成回复...',
          startedAt: prev[convId]?.startedAt ?? Date.now(),
        },
      }));
    } else if (ev.type === 'token') {
      setRunningRuns((prev) =>
        prev[convId]
          ? { ...prev, [convId]: { ...prev[convId], status: '正在生成回复...' } }
          : prev,
      );
    } else if (ev.type === 'done' || ev.type === 'error') {
      setRunningRuns((prev) => {
        if (!(convId in prev)) return prev;
        const next = { ...prev };
        delete next[convId];
        return next;
      });
    }

    if (activeConvIdRef.current !== convId) return;
    if (ev.type === 'status') {
      setStatusLabel(ev.message);
    } else if (ev.type === 'token') {
      setStatusLabel('');
      setStreamText((prev) => prev + ev.text);
    } else if (ev.type === 'tool_action') {
      setStreamCards((prev) =>
        prev.some((c) => c.id === ev.card.id) ? prev : [...prev, ev.card],
      );
      onGlanceRefreshRef.current();
    } else if (ev.type === 'conversation_updated') {
      setConversations((prev) =>
        prev.map((c) => (c.id === ev.conversation.id ? ev.conversation : c)),
      );
    } else if (ev.type === 'done') {
      setMessages((prev) =>
        prev.some((m) => m.id === ev.message.id) ? prev : [...prev, ev.message],
      );
      setStreamText('');
      setStreamCards([]);
      setStatusLabel('');
      setStreaming(false);
      void loadConversationsRef.current();
      onGlanceRefreshRef.current();
    } else if (ev.type === 'error') {
      if (ev.code !== 'ABORTED') {
        pushToastRef.current(ev.message, 'error');
      }
      setStatusLabel('');
      setStreaming(false);
    }
  }, []);

  const attachToRunningStream = useCallback(
    async (convId: string) => {
      viewAbortRef.current?.abort();
      const controller = new AbortController();
      viewAbortRef.current = controller;

      setStreaming(true);
      setStreamText('');
      setStreamCards([]);
      setStatusLabel('正在恢复实时回复...');

      try {
        await api.attachConversationStream(
          convId,
          (ev) => {
            if (ev.type === 'idle') {
              // Run finished just before we re-attached -> fetch final persisted messages
              void api.getMessages(convId).then((res) => {
                if (activeConvIdRef.current === convId) {
                  setMessages(res.messages);
                  setStreaming(false);
                  setStreamText('');
                  setStreamCards([]);
                  setStatusLabel('');
                }
              });
              return;
            }
            handleStreamEvent(convId, ev);
          },
          controller.signal,
        );
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setStreaming(false);
          setStatusLabel('');
        }
      } finally {
        if (viewAbortRef.current === controller) {
          viewAbortRef.current = null;
        }
        if (!controller.signal.aborted && activeConvIdRef.current === convId) {
          setStreaming(false);
          setStatusLabel('');
        }
      }
    },
    [handleStreamEvent],
  );

  const loadMessages = useCallback(
    async (convId: string) => {
      viewAbortRef.current?.abort();
      viewAbortRef.current = null;
      setStreaming(false);
      setStreamText('');
      setStreamCards([]);
      setStatusLabel('');

      try {
        const { messages: list, activeRun } = await api.getMessages(convId);
        if (activeConvIdRef.current !== convId) return;
        setMessages(list);
        if (activeRun) {
          void attachToRunningStream(convId);
        }
      } catch {
        if (activeConvIdRef.current === convId) {
          setMessages([]);
        }
      }
    },
    [attachToRunningStream],
  );

  // Clean up local viewer stream on unmount (does NOT stop backend Agent!)
  useEffect(() => {
    return () => {
      viewAbortRef.current?.abort();
      viewAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations, refreshSignal]);

  useEffect(() => {
    if (skipNextLoadRef.current) {
      skipNextLoadRef.current = false;
      return;
    }
    if (activeConvId) {
      void loadMessages(activeConvId);
    } else {
      viewAbortRef.current?.abort();
      setMessages([]);
      setStreaming(false);
      setStreamText('');
      setStreamCards([]);
      setStatusLabel('');
    }
  }, [activeConvId, loadMessages]);

  const createNewChat = useCallback(async () => {
    const { conversation } = await api.createConversation('新对话');
    setConversations((prev) => [conversation, ...prev]);
    setMessages([]);
    selectConversation(conversation.id);
  }, [selectConversation]);

  const deleteConversation = useCallback(
    async (id: string) => {
      await api.stopConversation(id).catch(() => {});
      await api.deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConvId === id) {
        const next = conversations.find((c) => c.id !== id);
        selectConversation(next?.id ?? null, true);
      }
      pushToastRef.current('已删除会话', 'info');
    },
    [activeConvId, conversations, selectConversation],
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || streaming) return;

      let convId = activeConvId;
      if (!convId) {
        const { conversation } = await api.createConversation('新对话');
        setConversations((prev) => [conversation, ...prev]);
        skipNextLoadRef.current = true;
        selectConversation(conversation.id, true);
        convId = conversation.id;
        activeConvIdRef.current = convId;
      }

      const optimisticUser: ChatMessage = {
        id: `tmp_${Date.now()}`,
        conversation_id: convId,
        role: 'user',
        content: text,
        token_estimate: 0,
        created_at: Date.now(),
      };
      setMessages((prev) => [...prev, optimisticUser]);
      setStreaming(true);
      setStreamText('');
      setStreamCards([]);
      setStatusLabel('思考中...');
      setRunningRuns((prev) => ({
        ...prev,
        [convId]: { status: '思考中...', startedAt: Date.now() },
      }));

      viewAbortRef.current?.abort();
      const controller = new AbortController();
      viewAbortRef.current = controller;

      try {
        await api.streamMessage(
          convId,
          text,
          (ev) => handleStreamEvent(convId, ev),
          controller.signal,
        );
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          pushToastRef.current(err instanceof Error ? err.message : '发送失败', 'error');
        }
      } finally {
        if (viewAbortRef.current === controller) {
          viewAbortRef.current = null;
        }
        if (!controller.signal.aborted && activeConvIdRef.current === convId) {
          setStreaming(false);
          setStatusLabel('');
        }
      }
    },
    [activeConvId, streaming, selectConversation, handleStreamEvent],
  );

  const stopStreaming = useCallback(() => {
    if (activeConvId) {
      void api.stopConversation(activeConvId).catch(() => {});
      setRunningRuns((prev) => {
        if (!(activeConvId in prev)) return prev;
        const next = { ...prev };
        delete next[activeConvId];
        return next;
      });
    }
    viewAbortRef.current?.abort();
    viewAbortRef.current = null;
    setStreaming(false);
    setStatusLabel('');
  }, [activeConvId]);

  const consolidateCurrent = useCallback(async () => {
    if (!activeConvId || consolidating) return;
    setConsolidating(true);
    try {
      const { results } = await api.consolidateMemories(activeConvId);
      const r = results[0];
      if (r && r.added + r.updated + r.superseded > 0) {
        pushToastRef.current(
          `记忆整理完成：新增 ${r.added} 条，更新 ${r.updated} 条，演进替代 ${r.superseded} 条`,
          'success',
        );
      } else {
        pushToastRef.current('本会话暂无新的长期记忆需要沉淀', 'info');
      }
    } catch (err) {
      pushToastRef.current(err instanceof Error ? err.message : '记忆整理失败', 'error');
    } finally {
      setConsolidating(false);
    }
  }, [activeConvId, consolidating]);

  const undoActionCard = useCallback(async (card: ToolActionCard) => {
    if (!card.entityId) return;
    try {
      if (card.entityKind === 'event' || card.entityKind === 'task' || card.entityKind === 'note') {
        await api.deleteItem(card.entityId);
      } else if (card.entityKind === 'trigger') {
        await api.actOnTrigger(card.entityId, { action: 'cancel' });
      } else if (card.entityKind === 'memory') {
        await api.deleteMemory(card.entityId);
      }
      pushToastRef.current(`已撤销：${card.title}`, 'info');
      onGlanceRefreshRef.current();
    } catch (err) {
      pushToastRef.current(err instanceof Error ? err.message : '撤销失败', 'error');
    }
  }, []);

  return {
    conversations,
    runningRuns,
    activeConvId,
    activeConv,
    messages,
    streaming,
    streamText,
    streamCards,
    statusLabel,
    consolidating,
    selectConversation,
    createNewChat,
    deleteConversation,
    sendMessage,
    stopStreaming,
    consolidateCurrent,
    undoActionCard,
  };
}
