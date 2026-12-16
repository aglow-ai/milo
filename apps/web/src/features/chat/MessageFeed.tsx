import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowDown, Calendar, CheckCircle2, Search, Sparkles } from 'lucide-react';
import type { ChatMessage, ToolActionCard } from '@milo/shared';
import { ToolActionCardView } from '../../components/ToolActionCardView.js';
import { formatRelativeTime, getTimeOfDayGreeting } from '../../lib/format.js';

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

interface MessageFeedProps {
  messages: ChatMessage[];
  streaming: boolean;
  streamText: string;
  streamCards: ToolActionCard[];
  statusLabel: string;
  onSelectPrompt: (text: string) => void;
  onUndoCard: (card: ToolActionCard) => void;
  onNavigateTab: (tab: 'schedule' | 'memory') => void;
}

export function MessageFeed({
  messages,
  streaming,
  streamText,
  streamCards,
  statusLabel,
  onSelectPrompt,
  onUndoCard,
  onNavigateTab,
}: MessageFeedProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const autoScrollRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const prevMsgCountRef = useRef(0);
  const [showScrollBtn, setShowScrollBtn] = useState(false);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const scrolledUp = el.scrollTop < lastScrollTopRef.current - 2;
    lastScrollTopRef.current = el.scrollTop;

    if (scrolledUp && distanceFromBottom > 24) {
      autoScrollRef.current = false;
      setShowScrollBtn(true);
    } else if (distanceFromBottom <= 48) {
      autoScrollRef.current = true;
      setShowScrollBtn(false);
    } else if (!autoScrollRef.current && distanceFromBottom > 80) {
      setShowScrollBtn(true);
    }
  }, []);

  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (e.deltaY < 0) {
      autoScrollRef.current = false;
      const el = scrollRef.current;
      if (el && el.scrollHeight - el.scrollTop - el.clientHeight > 48) {
        setShowScrollBtn(true);
      }
    }
  }, []);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    autoScrollRef.current = true;
    setShowScrollBtn(false);
    if (smooth) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
    lastScrollTopRef.current = el.scrollTop;
  }, []);

  // Re-engage auto-scroll when user sends a new message or switches conversation
  useEffect(() => {
    const lastMsg = messages[messages.length - 1];
    const isNewUserMessage = messages.length > prevMsgCountRef.current && lastMsg?.role === 'user';
    const switchedConversation = prevMsgCountRef.current > 0 && messages.length === 0;
    prevMsgCountRef.current = messages.length;

    if (isNewUserMessage || switchedConversation) {
      scrollToBottom(isNewUserMessage);
    } else if (autoScrollRef.current) {
      scrollToBottom(false);
    }
  }, [messages, scrollToBottom]);

  // Follow streaming output ONLY while sticky auto-scroll is active (instant scrollTop avoids fighting wheel)
  useEffect(() => {
    if (!autoScrollRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    lastScrollTopRef.current = el.scrollTop;
  }, [streamText, streamCards, statusLabel]);

  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onWheel={handleWheel}
        className="flex-1 overflow-y-auto px-4 py-6 sm:px-8"
      >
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
                    onClick={() => onSelectPrompt(item.desc)}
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
                <div key={msg.id} className={`flex gap-3.5 ${isUser ? 'justify-end' : 'justify-start'}`}>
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
                            onUndo={onUndoCard}
                            onNavigate={onNavigateTab}
                          />
                        ))}
                      </div>
                    )}
                    <div
                      className={`rounded-2xl px-4 py-3 ${isUser ? 'rounded-tr-md' : 'rounded-tl-md border'}`}
                      style={{
                        background: isUser ? 'var(--accent-soft)' : 'var(--bg-surface)',
                        borderColor: isUser ? 'transparent' : 'var(--border-subtle)',
                        boxShadow: isUser ? 'none' : 'var(--shadow-card)',
                      }}
                    >
                      {isUser ? (
                        <p
                          className="whitespace-pre-wrap text-[14.5px] leading-relaxed"
                          style={{ color: 'var(--text-primary)' }}
                        >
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
                      onUndo={onUndoCard}
                      onNavigate={onNavigateTab}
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
        </div>
      </div>

      {showScrollBtn && (
        <button
          type="button"
          onClick={() => scrollToBottom(true)}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] font-medium transition hover:opacity-95 cursor-pointer"
          style={{
            background: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
            boxShadow: 'var(--shadow-float)',
          }}
        >
          <ArrowDown className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          {streaming ? '回到底部查看最新输出' : '回到底部'}
        </button>
      )}
    </div>
  );
}
