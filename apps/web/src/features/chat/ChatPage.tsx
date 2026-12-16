import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Wand2,
} from 'lucide-react';
import type { Item, Trigger } from '@milo/shared';
import { useToast } from '../../components/Toast.js';
import { useAppShell } from '../../context/AppShellContext.js';
import { api } from '../../lib/api.js';
import { ChatComposer } from './ChatComposer.js';
import { ConversationSidebar } from './ConversationSidebar.js';
import { MessageFeed } from './MessageFeed.js';
import { TodayGlancePanel } from './TodayGlancePanel.js';
import { useChatSession } from './useChatSession.js';

export function ChatPage() {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { health, refreshSignal, openQuickCreate } = useAppShell();

  const [showLeftSidebar, setShowLeftSidebar] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [todayEvents, setTodayEvents] = useState<Item[]>([]);
  const [openTasks, setOpenTasks] = useState<Item[]>([]);
  const [upcomingTriggers, setUpcomingTriggers] = useState<Trigger[]>([]);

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

  useEffect(() => {
    void loadGlanceData();
  }, [loadGlanceData, refreshSignal]);

  const chat = useChatSession(refreshSignal, loadGlanceData);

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

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden">
      {showLeftSidebar && (
        <ConversationSidebar
          conversations={chat.conversations}
          runningRuns={chat.runningRuns}
          activeConvId={chat.activeConvId}
          onSelect={(id) => chat.selectConversation(id)}
          onNewChat={() => void chat.createNewChat()}
          onDelete={(id) => void chat.deleteConversation(id)}
        />
      )}

      <section className="flex min-w-0 flex-1 flex-col">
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
              {chat.activeConv?.title ?? '新对话'}
            </h1>
            {health?.primaryModel && health.hasConfiguredModel ? (
              <Link
                to="/settings"
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium transition hover:opacity-80 no-underline"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--emerald)' }} />
                {health.primaryModel.model}
              </Link>
            ) : (
              <Link
                to="/settings"
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium no-underline"
                style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--amber)' }} />
                未配置模型 API · 点击设置
              </Link>
            )}
          </div>

          <div className="flex items-center gap-2">
            {chat.activeConvId && chat.messages.length > 0 && (
              <button
                type="button"
                onClick={() => void chat.consolidateCurrent()}
                disabled={chat.consolidating || !health?.hasConfiguredModel}
                className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition hover:opacity-85 disabled:opacity-45 cursor-pointer"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
                title="立即触发 Sleep-Time 记忆整理，从本会话提炼长期偏好与事实"
              >
                <Wand2 className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                {chat.consolidating ? '整理中...' : '沉淀记忆'}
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

        <MessageFeed
          messages={chat.messages}
          streaming={chat.streaming}
          streamText={chat.streamText}
          streamCards={chat.streamCards}
          statusLabel={chat.statusLabel}
          onSelectPrompt={(text) => void chat.sendMessage(text)}
          onUndoCard={(card) => void chat.undoActionCard(card)}
          onNavigateTab={(tab) => navigate(`/${tab}`)}
        />

        <ChatComposer
          streaming={chat.streaming}
          onSend={(text) => void chat.sendMessage(text)}
          onStop={chat.stopStreaming}
        />
      </section>

      {showRightPanel && (
        <TodayGlancePanel
          events={todayEvents}
          tasks={openTasks}
          triggers={upcomingTriggers}
          onQuickCreate={() => openQuickCreate('event')}
          onToggleTask={(t) => void handleToggleTask(t)}
          onAckTrigger={(trg) => void handleQuickAckTrigger(trg)}
        />
      )}
    </div>
  );
}
