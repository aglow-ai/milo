import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { ChatMessage, Conversation, ToolActionCard } from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { api } from '../../lib/api.js';

export function useChatSession(refreshSignal: number, onGlanceRefresh: () => void) {
  const { conversationId } = useParams<{ conversationId?: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [streamCards, setStreamCards] = useState<ToolActionCard[]>([]);
  const [statusLabel, setStatusLabel] = useState('');
  const [consolidating, setConsolidating] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const skipNextLoadRef = useRef(false);

  const activeConvId = conversationId ?? null;
  const activeConv = conversations.find((c) => c.id === activeConvId) ?? null;

  const selectConversation = useCallback(
    (id: string | null, replace = false) => {
      navigate(id ? `/chat/${encodeURIComponent(id)}` : '/chat', { replace });
    },
    [navigate],
  );

  const loadConversations = useCallback(async () => {
    try {
      const { conversations: list } = await api.listConversations();
      setConversations(list);
      if (activeConvId && !list.some((c) => c.id === activeConvId)) {
        selectConversation(list[0]?.id ?? null, true);
      } else if (!activeConvId && list.length > 0) {
        selectConversation(list[0].id, true);
      }
    } catch {
      // handled silently on startup
    }
  }, [activeConvId, selectConversation]);

  const loadMessages = useCallback(async (convId: string) => {
    try {
      const { messages: list } = await api.getMessages(convId);
      setMessages(list);
    } catch {
      setMessages([]);
    }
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
      setMessages([]);
    }
  }, [activeConvId, loadMessages]);

  const createNewChat = useCallback(async () => {
    if (streaming) return;
    const { conversation } = await api.createConversation('新对话');
    setConversations((prev) => [conversation, ...prev]);
    setMessages([]);
    selectConversation(conversation.id);
  }, [streaming, selectConversation]);

  const deleteConversation = useCallback(
    async (id: string) => {
      await api.deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConvId === id) {
        const next = conversations.find((c) => c.id !== id);
        selectConversation(next?.id ?? null, true);
      }
      pushToast('已删除会话', 'info');
    },
    [activeConvId, conversations, selectConversation, pushToast],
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

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        await api.streamMessage(
          convId,
          text,
          (ev) => {
            if (ev.type === 'status') {
              setStatusLabel(ev.message);
            } else if (ev.type === 'token') {
              setStatusLabel('');
              setStreamText((prev) => prev + ev.text);
            } else if (ev.type === 'tool_action') {
              setStreamCards((prev) => [...prev, ev.card]);
              onGlanceRefresh();
            } else if (ev.type === 'conversation_updated') {
              setConversations((prev) =>
                prev.map((c) => (c.id === ev.conversation.id ? ev.conversation : c)),
              );
            } else if (ev.type === 'done') {
              setMessages((prev) => [...prev, ev.message]);
              setStreamText('');
              setStreamCards([]);
              setStatusLabel('');
              void loadConversations();
              onGlanceRefresh();
            } else if (ev.type === 'error') {
              pushToast(ev.message, 'error');
              setStatusLabel('');
            }
          },
          controller.signal,
        );
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          pushToast(err instanceof Error ? err.message : '发送失败', 'error');
        }
      } finally {
        setStreaming(false);
        setStatusLabel('');
        abortRef.current = null;
      }
    },
    [activeConvId, streaming, selectConversation, loadConversations, onGlanceRefresh, pushToast],
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
    setStreaming(false);
    setStatusLabel('');
  }, []);

  const consolidateCurrent = useCallback(async () => {
    if (!activeConvId || consolidating) return;
    setConsolidating(true);
    try {
      const { results } = await api.consolidateMemories(activeConvId);
      const r = results[0];
      if (r && r.added + r.updated + r.superseded > 0) {
        pushToast(
          `记忆整理完成：新增 ${r.added} 条，更新 ${r.updated} 条，演进替代 ${r.superseded} 条`,
          'success',
        );
      } else {
        pushToast('本会话暂无新的长期记忆需要沉淀', 'info');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '记忆整理失败', 'error');
    } finally {
      setConsolidating(false);
    }
  }, [activeConvId, consolidating, pushToast]);

  const undoActionCard = useCallback(
    async (card: ToolActionCard) => {
      if (!card.entityId) return;
      try {
        if (card.entityKind === 'event' || card.entityKind === 'task' || card.entityKind === 'note') {
          await api.deleteItem(card.entityId);
        } else if (card.entityKind === 'trigger') {
          await api.actOnTrigger(card.entityId, { action: 'cancel' });
        } else if (card.entityKind === 'memory') {
          await api.deleteMemory(card.entityId);
        }
        pushToast(`已撤销：${card.title}`, 'info');
        onGlanceRefresh();
      } catch (err) {
        pushToast(err instanceof Error ? err.message : '撤销失败', 'error');
      }
    },
    [onGlanceRefresh, pushToast],
  );

  return {
    conversations,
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
