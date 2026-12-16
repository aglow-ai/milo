import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowUp,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  ChatMessage,
  Conversation,
  Item,
  ToolActionCard,
  Trigger,
} from '@milo/shared';
import { ToolActionCardView } from '../components/ToolActionCardView.js';
import { useToast } from '../components/Toast.js';
import { type HealthInfo, api } from '../lib/api.js';
import {
  formatDateTimeShort,
  formatRelativeTime,
  getTimeOfDayGreeting,
} from '../lib/format.js';

interface ChatPageProps {
  health: HealthInfo | null;
  refreshSignal: number;
  routeConversationId: string | null;
  onSelectConversation: (id: string | null, replace?: boolean) => void;
  onNavigate: (tab: 'chat' | 'schedule' | 'memory' | 'settings') => void;
  onOpenQuickCreate: (kind: 'event' | 'task' | 'reminder' | 'note' | 'memory') => void;
}

const STARTER_PROMPTS = [
  {
    title: '安排日程与提前提醒',
    desc: '下周三下午 3 点和产品对需求，提前 15 分钟提醒我',
    icon: Calendar,
  },
  {
    title: '沉淀长期个人偏好',
    desc: '记住：我最近在控糖，晚上也不喝咖啡了，以后推荐饮食注意避开甜饮',
    icon: Sparkles,
  },
  {
    title: '梳理今日重点安排',
    desc: '帮我看看今明两天的日程安排和最优先的待办任务',
    icon: CheckCircle2,
  },
  {
    title: '跨会话深度回忆',
    desc: '帮我回忆一下我之前跟你提过的个人习惯、决定或推荐过的地点',
    icon: Search,
  },
];

export function ChatPage({
  health,
  refreshSignal,
  routeConversationId,
  onSelectConversation,
  onNavigate,
  onOpenQuickCreate,
}: ChatPageProps) {
  const { pushToast } = useToast();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const activeConvId = routeConversationId;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [searchConv, setSearchConv] = useState('');
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [streamCards, setStreamCards] = useState<ToolActionCard[]>([]);
  const [statusLabel, setStatusLabel] = useState('');
  const [consolidating, setConsolidating] = useState(false);

  const [showLeftSidebar, setShowLeftSidebar] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);

  // Right glance panel data
  const [todayEvents, setTodayEvents] = useState<Item[]>([]);
  const [openTasks, setOpenTasks] = useState<Item[]>([]);
  const [upcomingTriggers, setUpcomingTriggers] = useState<Trigger[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const skipNextLoadRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadConversations = useCallback(async () => {
    try {
      const { conversations: list } = await api.listConversations();
      setConversations(list);
      if (routeConversationId && !list.some((c) => c.id === routeConversationId)) {
        onSelectConversation(list[0]?.id ?? null, true);
      } else if (!routeConversationId && list.length > 0) {
        onSelectConversation(list[0].id, true);
      }
    } catch {
      // handled silently on startup
    }
  }, [routeConversationId, onSelectConversation]);

  const loadGlanceData = useCallback(async () => {
    try {
      const [evRes, taskRes, trgRes] = await Promise.all([
        api.listItems({ types: 'event', status: 'active,in_progress' }),
        api.listItems({ types: 'task', status: 'active,in_progress' }),
        api.listTriggers('pending,triggered,snoozed'),
      ]);
      setTodayEvents(evRes.items.slice(0, 6));
      setOpenTasks(taskRes.items.slice(0, 6));
      setUpcomingTriggers(trgRes.triggers.slice(0, 5));
    } catch {
      // ignore transient network error
    }
  }, []);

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
    void loadGlanceData();
  }, [loadConversations, loadGlanceData, refreshSignal]);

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

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamText, streamCards, statusLabel]);

  const filteredConversations = useMemo(() => {
    const q = searchConv.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, searchConv]);

  const activeConv = conversations.find((c) => c.id === activeConvId) ?? null;

  async function handleNewChat() {
    if (streaming) return;
    const { conversation } = await api.createConversation('新对话');
    setConversations((prev) => [conversation, ...prev]);
    onSelectConversation(conversation.id);
    setMessages([]);
    textareaRef.current?.focus();
  }

  async function handleDeleteConversation(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    await api.deleteConversation(id);
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConvId === id) {
      const next = conversations.find((c) => c.id !== id);
      onSelectConversation(next?.id ?? null, true);
    }
    pushToast('已删除会话', 'info');
  }

  async function handleSend(overrideText?: string) {
    const text = (overrideText ?? input).trim();
    if (!text || streaming) return;

    let convId = activeConvId;
    if (!convId) {
      const { conversation } = await api.createConversation('新对话');
      setConversations((prev) => [conversation, ...prev]);
      skipNextLoadRef.current = true;
      onSelectConversation(conversation.id, true);
      convId = conversation.id;
    }

    if (!overrideText) {
      setInput('');
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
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
            void loadGlanceData();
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
            void loadGlanceData();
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
  }

  function handleStop() {
    abortRef.current?.abort();
    setStreaming(false);
    setStatusLabel('');
  }

  async function handleConsolidateCurrent() {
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
  }

  async function handleUndoActionCard(card: ToolActionCard) {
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
      void loadGlanceData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '撤销失败', 'error');
    }
  }

  async function handleToggleTask(task: Item) {
    const nextStatus = task.status === 'done' ? 'active' : 'done';
    await api.updateItem(task.id, { status: nextStatus });
    void loadGlanceData();
    pushToast(nextStatus === 'done' ? `已完成：${task.title}` : '已重新打开任务', 'success');
  }

  async function handleQuickAckTrigger(trg: Trigger) {
    await api.actOnTrigger(trg.id, { action: 'ack' });
    void loadGlanceData();
    pushToast('已确认提醒', 'success');
  }

  function handleComposerKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSend();
    }
  }

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden">
      {/* Left Conversation History Panel */}
      {showLeftSidebar && (
        <aside
          className="hidden md:flex w-[252px] shrink-0 flex-col border-r"
          style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="p-3 space-y-2.5">
            <button
              type="button"
              onClick={handleNewChat}
              className="flex w-full items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-[13.5px] font-semibold text-white transition hover:opacity-95 cursor-pointer"
              style={{ background: 'var(--accent)', boxShadow: 'var(--shadow-card)' }}
            >
              <MessageSquarePlus className="w-4 h-4" />
              新建对话
            </button>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="text"
                value={searchConv}
                onChange={(e) => setSearchConv(e.target.value)}
                placeholder="搜索历史对话..."
                className="w-full rounded-xl border py-1.5 pl-8 pr-3 text-[12.5px] outline-none"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-0.5">
            {filteredConversations.length === 0 ? (
              <p className="px-3 py-8 text-center text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                暂无历史会话
              </p>
            ) : (
              filteredConversations.map((conv) => {
                const active = conv.id === activeConvId;
                return (
                  <div
                    key={conv.id}
                    onClick={() => onSelectConversation(conv.id)}
                    className="group flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 cursor-pointer transition"
                    style={{
                      background: active ? 'var(--bg-surface)' : 'transparent',
                      boxShadow: active ? 'var(--shadow-card)' : 'none',
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-[13px] font-medium"
                        style={{ color: active ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                      >
                        {conv.title}
                      </p>
                      <p className="mt-0.5 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {formatRelativeTime(conv.updated_at)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteConversation(conv.id, e)}
                      className="opacity-0 group-hover:opacity-70 hover:!opacity-100 rounded-lg p-1 transition cursor-pointer"
                      style={{ color: 'var(--crimson)' }}
                      aria-label="删除会话"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>
      )}

      {/* Center Conversation Canvas */}
      <section className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header
          className="flex h-14 shrink-0 items-center justify-between border-b px-4"
          style={{ background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setShowLeftSidebar((v) => !v)}
              className="hidden md:flex rounded-lg p-1.5 transition hover:opacity-80 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              title="切换会话列表"
            >
              {showLeftSidebar ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
            </button>
            <h1 className="truncate text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              {activeConv?.title ?? '新对话'}
            </h1>
            {health?.primaryModel && health.hasConfiguredModel ? (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium transition hover:opacity-80 cursor-pointer"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--emerald)' }} />
                {health.primaryModel.model}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium cursor-pointer"
                style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--amber)' }} />
                未配置模型 API · 点击设置
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {activeConvId && messages.length > 0 && (
              <button
                type="button"
                onClick={handleConsolidateCurrent}
                disabled={consolidating || !health?.hasConfiguredModel}
                className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition hover:opacity-85 disabled:opacity-45 cursor-pointer"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
                title="立即触发 Sleep-Time 记忆整理，从本会话提炼长期偏好与事实"
              >
                <Wand2 className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                {consolidating ? '整理中...' : '沉淀记忆'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowRightPanel((v) => !v)}
              className="flex rounded-lg p-1.5 transition hover:opacity-80 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              title="切换今日一览"
            >
              {showRightPanel ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Message Feed */}
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
          <div className="mx-auto max-w-[780px] space-y-6">
            {messages.length === 0 && !streaming ? (
              <div className="pt-8 pb-6 text-center animate-fade-up">
                <div
                  className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl text-white font-bold text-xl"
                  style={{ background: 'var(--accent)', boxShadow: '0 8px 24px var(--accent-ring)' }}
                >
                  M
                </div>
                <h2
                  className="mt-5 text-[24px] font-semibold tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {getTimeOfDayGreeting()}，我是 Milo
                </h2>
                <p className="mt-2 text-[14px]" style={{ color: 'var(--text-secondary)' }}>
                  随时像跟真人助理说话一样告诉我你的日程、待办和偏好——我会记住，并在恰当的时候提醒你。
                </p>

                <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 text-left">
                  {STARTER_PROMPTS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => void handleSend(item.desc)}
                        className="group rounded-2xl border p-4 text-left transition hover:-translate-y-0.5 cursor-pointer"
                        style={{
                          background: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          boxShadow: 'var(--shadow-card)',
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <Icon className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                          <span className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {item.title}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          “{item.desc}”
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  return (
                    <div
                      key={msg.id}
                      className={`flex gap-3.5 ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      {!isUser && (
                        <div
                          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[13px] font-bold text-white"
                          style={{ background: 'var(--accent)' }}
                        >
                          M
                        </div>
                      )}
                      <div className={`min-w-0 ${isUser ? 'max-w-[78%]' : 'flex-1 max-w-[92%]'}`}>
                        {msg.tool_actions && msg.tool_actions.length > 0 && (
                          <div className="mb-2.5 space-y-2">
                            {msg.tool_actions.map((card) => (
                              <ToolActionCardView
                                key={card.id}
                                card={card}
                                onUndo={handleUndoActionCard}
                                onNavigate={(tab) => onNavigate(tab)}
                              />
                            ))}
                          </div>
                        )}
                        <div
                          className={`rounded-2xl px-4 py-3 ${
                            isUser ? 'rounded-tr-md' : 'rounded-tl-md border'
                          }`}
                          style={{
                            background: isUser ? 'var(--accent-soft)' : 'var(--bg-surface)',
                            borderColor: isUser ? 'transparent' : 'var(--border-subtle)',
                            boxShadow: isUser ? 'none' : 'var(--shadow-card)',
                          }}
                        >
                          {isUser ? (
                            <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                              {msg.content}
                            </p>
                          ) : (
                            <div className="milo-prose">
                              <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                            </div>
                          )}
                        </div>
                        <p
                          className={`mt-1 text-[11px] tabular-nums ${isUser ? 'text-right' : 'text-left'}`}
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {formatRelativeTime(msg.created_at)}
                        </p>
                      </div>
                    </div>
                  );
                })}

                {/* Active Streaming Assistant Message */}
                {streaming && (
                  <div className="flex gap-3.5 justify-start animate-fade-up">
                    <div
                      className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[13px] font-bold text-white"
                      style={{ background: 'var(--accent)' }}
                    >
                      M
                    </div>
                    <div className="min-w-0 flex-1 max-w-[92%] space-y-2.5">
                      {streamCards.map((card) => (
                        <ToolActionCardView
                          key={card.id}
                          card={card}
                          onUndo={handleUndoActionCard}
                          onNavigate={(tab) => onNavigate(tab)}
                        />
                      ))}
                      {statusLabel && (
                        <div
                          className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[12px] font-medium"
                          style={{
                            background: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <span
                            className="h-2 w-2 rounded-full animate-pulse"
                            style={{ background: 'var(--accent)' }}
                          />
                          {statusLabel}
                        </div>
                      )}
                      {streamText && (
                        <div
                          className="rounded-2xl rounded-tl-md border px-4 py-3"
                          style={{
                            background: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                            boxShadow: 'var(--shadow-card)',
                          }}
                        >
                          <div className="milo-prose">
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamText}</ReactMarkdown>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Floating Composer */}
        <div className="shrink-0 px-4 pb-4 pt-2 sm:px-8">
          <div className="mx-auto max-w-[780px]">
            <div
              className="rounded-2xl border p-2.5 transition focus-within:ring-2"
              style={{
                background: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                boxShadow: 'var(--shadow-card)',
                ['--tw-ring-color' as string]: 'var(--accent-ring)',
              }}
            >
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 180)}px`;
                }}
                onKeyDown={handleComposerKeyDown}
                placeholder="告诉 Milo 你的日程、待办，或者想让它记住的事..."
                className="w-full resize-none bg-transparent px-2 py-1.5 text-[14.5px] leading-relaxed outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              <div className="mt-1.5 flex items-center justify-between px-1">
                <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  Enter 发送 · Shift+Enter 换行 · 超长粘贴自动归档索引
                </span>
                {streaming ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-medium text-white cursor-pointer"
                    style={{ background: 'var(--crimson)' }}
                  >
                    <Square className="w-3 h-3 fill-current" />
                    停止
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleSend()}
                    disabled={!input.trim()}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-white transition disabled:opacity-35 cursor-pointer"
                    style={{ background: 'var(--accent)' }}
                    aria-label="发送消息"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Right Contextual Today Glance Panel */}
      {showRightPanel && (
        <aside
          className="hidden md:flex w-[280px] xl:w-[300px] shrink-0 flex-col border-l overflow-y-auto p-4 space-y-5"
          style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                今日一览
              </p>
              <p className="text-[15px] font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                {new Date().toLocaleDateString('zh-CN', {
                  month: 'long',
                  day: 'numeric',
                  weekday: 'short',
                })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenQuickCreate('event')}
              className="rounded-lg border px-2.5 py-1 text-[12px] font-medium transition hover:opacity-80 cursor-pointer"
              style={{
                background: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              + 记录
            </button>
          </div>

          {/* Upcoming Schedule */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                <Calendar className="w-3.5 h-3.5" style={{ color: 'var(--indigo)' }} />
                近期日程 ({todayEvents.length})
              </span>
              <button
                type="button"
                onClick={() => onNavigate('schedule')}
                className="text-[11.5px] hover:underline cursor-pointer"
                style={{ color: 'var(--accent)' }}
              >
                全部
              </button>
            </div>
            {todayEvents.length === 0 ? (
              <div
                className="rounded-xl border border-dashed p-3 text-center text-[12px]"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
              >
                暂无近期日程
              </div>
            ) : (
              <div className="space-y-1.5">
                {todayEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-xl border px-3 py-2"
                    style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                  >
                    <p className="truncate text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                      {ev.title}
                    </p>
                    <p className="mt-0.5 text-[11.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {formatDateTimeShort(ev.start_at)}
                      {(ev.props as { location?: string })?.location
                        ? ` · ${(ev.props as { location?: string }).location}`
                        : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Urgent Tasks */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                <CheckCircle2 className="w-3.5 h-3.5" style={{ color: 'var(--emerald)' }} />
                待办任务 ({openTasks.length})
              </span>
            </div>
            {openTasks.length === 0 ? (
              <div
                className="rounded-xl border border-dashed p-3 text-center text-[12px]"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
              >
                待办已全部清空
              </div>
            ) : (
              <div className="space-y-1.5">
                {openTasks.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-start gap-2.5 rounded-xl border px-3 py-2"
                    style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                  >
                    <button
                      type="button"
                      onClick={() => void handleToggleTask(t)}
                      className="mt-0.5 shrink-0 cursor-pointer"
                      style={{
                        color:
                          t.priority === 1
                            ? 'var(--crimson)'
                            : t.priority === 2
                              ? 'var(--amber)'
                              : 'var(--text-muted)',
                      }}
                      aria-label="完成任务"
                    >
                      <Circle className="w-4 h-4" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium leading-snug" style={{ color: 'var(--text-primary)' }}>
                        {t.title}
                      </p>
                      {t.due_at && (
                        <p className="mt-0.5 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          截止 {formatDateTimeShort(t.due_at)}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Active Reminders */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                <Bell className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                近期提醒 ({upcomingTriggers.length})
              </span>
            </div>
            {upcomingTriggers.length === 0 ? (
              <div
                className="rounded-xl border border-dashed p-3 text-center text-[12px]"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
              >
                暂无待触发提醒
              </div>
            ) : (
              <div className="space-y-1.5">
                {upcomingTriggers.map((trg) => (
                  <div
                    key={trg.id}
                    className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
                    style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                        {trg.title}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        <Clock className="w-3 h-3" />
                        {formatDateTimeShort(trg.snoozed_until ?? trg.trigger_at)}
                      </p>
                    </div>
                    {trg.status === 'triggered' && (
                      <button
                        type="button"
                        onClick={() => void handleQuickAckTrigger(trg)}
                        className="rounded-lg p-1.5 text-white cursor-pointer"
                        style={{ background: 'var(--accent)' }}
                        title="知道了"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
