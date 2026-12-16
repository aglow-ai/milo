import type { MiloDb } from '@milo/db';
import {
  LLMError,
  type ModelRouter,
  type UnifiedMessage,
  type UnifiedToolCall,
} from '@milo/llm';
import type { McpHostManager } from '@milo/mcp';
import { ProfileManager, SagRecallEngine, SleepConsolidator } from '@milo/memory';
import type { SchedulerEngine } from '@milo/scheduler';
import {
  type AppSettings,
  type ChatMessage,
  type ChatStreamEvent,
  type ToolActionCard,
} from '@milo/shared';
import { ContextBuilder } from './context/builder.js';
import { ToolRegistry } from './tools/registry.js';

export interface RunTurnOptions {
  signal?: AbortSignal;
  onEvent: (event: ChatStreamEvent) => void;
  onDataChanged?: (scope: 'items' | 'triggers' | 'memories' | 'profile') => void;
}

const MAX_TOOL_STEPS = 8;

export class AgentOrchestrator {
  public readonly profileManager: ProfileManager;
  public readonly sagRecall: SagRecallEngine;
  public readonly sleepConsolidator: SleepConsolidator;
  public readonly contextBuilder: ContextBuilder;
  public readonly toolRegistry: ToolRegistry;

  constructor(
    private readonly db: MiloDb,
    private readonly router: ModelRouter,
    private readonly scheduler: SchedulerEngine,
    private readonly getSettings: () => AppSettings,
    options?: { mcpManager?: McpHostManager; toolRegistry?: ToolRegistry },
  ) {
    this.profileManager = new ProfileManager(db);
    this.sagRecall = new SagRecallEngine(db, router);
    this.sleepConsolidator = new SleepConsolidator(db, router);
    this.toolRegistry =
      options?.toolRegistry ??
      new ToolRegistry(getSettings, { mcpManager: options?.mcpManager });
    this.contextBuilder = new ContextBuilder(
      db,
      router,
      this.profileManager,
      this.sagRecall,
      this.sleepConsolidator,
      getSettings,
    );
  }

  async runTurn(
    conversationId: string,
    rawUserText: string,
    options: RunTurnOptions,
  ): Promise<ChatMessage | null> {
    const conv = this.db.conversations.getById(conversationId);
    if (!conv) {
      options.onEvent({ type: 'error', code: 'NOT_FOUND', message: '会话不存在' });
      return null;
    }

    const { content: processedUserText } = this.contextBuilder.preprocessUserInput(rawUserText);

    // Save user message immediately so it is never lost
    this.db.conversations.addMessage({
      conversation_id: conversationId,
      role: 'user',
      content: processedUserText,
    });

    if (!this.router.hasConfiguredModel()) {
      const msg =
        '尚未配置可用的大模型 API Key。请前往左侧 **「设置」** 页面，配置 **OpenAI 兼容接口（如 OpenAI / DeepSeek / Ollama）、Google Gemini 或 Anthropic Claude** 后即可开始对话。';
      options.onEvent({ type: 'token', text: msg });
      const saved = this.db.conversations.addMessage({
        conversation_id: conversationId,
        role: 'assistant',
        content: msg,
      });
      options.onEvent({ type: 'done', message: saved });
      return saved;
    }

    // Trigger sliding compaction if active window is approaching budget
    await this.contextBuilder.maybeCompactConversation(conversationId);

    const slot = this.router.getPrimary();
    const settings = this.getSettings();
    const collectedCards: ToolActionCard[] = [];
    // Snapshot active tool definitions once per turn to keep Prompt Prefix Cache 100% stable across tool steps
    const activeTools = this.toolRegistry.getActiveDefinitions();

    let built = this.contextBuilder.build({
      conversationId,
      latestUserText: processedUserText,
    });

    const loopMessages: UnifiedMessage[] = [...built.messages];
    let finalAssistantText = '';
    let retriedAfterOverflow = false;

    try {
      for (let step = 0; step < MAX_TOOL_STEPS; step++) {
        let stepText = '';
        const stepToolCalls: UnifiedToolCall[] = [];

        try {
          for await (const ev of slot.provider.chatStream({
            model: slot.model,
            systemPrompt: built.systemPrompt,
            messages: loopMessages,
            tools: activeTools,
            signal: options.signal,
          })) {
            if (ev.type === 'text_delta') {
              stepText += ev.text;
              finalAssistantText += ev.text;
              options.onEvent({ type: 'token', text: ev.text });
            } else if (ev.type === 'tool_call_done') {
              stepToolCalls.push(ev.toolCall);
            }
          }
        } catch (err) {
          if (
            err instanceof LLMError &&
            err.code === 'context_length_exceeded' &&
            !retriedAfterOverflow &&
            step === 0
          ) {
            retriedAfterOverflow = true;
            options.onEvent({ type: 'status', message: '上下文接近上限，正在自动精简历史重试...' });
            built = this.contextBuilder.build({
              conversationId,
              latestUserText: processedUserText,
              aggressiveTrim: true,
            });
            loopMessages.length = 0;
            loopMessages.push(...built.messages);
            step--;
            continue;
          }
          throw err;
        }

        if (stepToolCalls.length === 0) {
          break;
        }

        // Persist intermediate assistant tool_calls message
        this.db.conversations.addMessage({
          conversation_id: conversationId,
          role: 'assistant',
          content: stepText,
          tool_calls: stepToolCalls,
        });
        loopMessages.push({
          role: 'assistant',
          content: stepText,
          toolCalls: stepToolCalls,
        });

        for (const tc of stepToolCalls) {
          options.onEvent({
            type: 'status',
            message: this.toolRegistry.getStatusLabel(tc.name),
          });

          const res = await this.toolRegistry.executeTool(tc.name, tc.arguments, {
            conversationId,
            db: this.db,
            profileManager: this.profileManager,
            sagRecall: this.sagRecall,
            scheduler: this.scheduler,
            settings,
          });

          if (res.card) {
            collectedCards.push(res.card);
            options.onEvent({ type: 'tool_action', card: res.card });
          }
          if (res.changedScope) {
            options.onEvent({ type: 'status', message: '' });
            options.onDataChanged?.(res.changedScope);
          }

          this.db.conversations.addMessage({
            conversation_id: conversationId,
            role: 'tool',
            content: res.output,
            tool_call_id: tc.id,
          });
          loopMessages.push({
            role: 'tool',
            toolCallId: tc.id,
            toolName: tc.name,
            content: res.output,
          });
        }
      }

      const savedAssistant = this.db.conversations.addMessage({
        conversation_id: conversationId,
        role: 'assistant',
        content: finalAssistantText.trim() || '已完成操作。',
        tool_actions: collectedCards,
      });

      options.onEvent({ type: 'done', message: savedAssistant });

      // Generate concise conversation title on first turn before stream closes
      if (conv.title === '新对话') {
        await this.generateConversationTitle(conversationId, rawUserText, options.onEvent);
      }

      // Silently schedule post-turn memory extraction in the background (zero latency impact, no "please remember" needed)
      this.sleepConsolidator.schedulePostTurn(conversationId);

      return savedAssistant;
    } catch (err) {
      const isAborted =
        options.signal?.aborted ||
        (err instanceof Error &&
          (err.name === 'AbortError' ||
            err.message.toLowerCase().includes('aborted')));

      if (isAborted) {
        // Persist any partial output generated before explicit stop so user never loses work
        if (finalAssistantText.trim() || collectedCards.length > 0) {
          const partialContent = finalAssistantText.trim()
            ? `${finalAssistantText.trim()}\n\n*(已手动停止生成)*`
            : '*(已手动停止生成)*';
          const savedPartial = this.db.conversations.addMessage({
            conversation_id: conversationId,
            role: 'assistant',
            content: partialContent,
            tool_actions: collectedCards,
          });
          options.onEvent({ type: 'done', message: savedPartial });
          return savedPartial;
        }
        options.onEvent({ type: 'error', code: 'ABORTED', message: '已停止生成' });
        return null;
      }

      console.error('[Milo Agent Error]', err);
      const code = err instanceof LLMError ? err.code : 'AGENT_ERROR';
      const message = err instanceof Error ? err.message : String(err);
      options.onEvent({ type: 'error', code, message });
      return null;
    }
  }

  private async generateConversationTitle(
    conversationId: string,
    firstUserText: string,
    onEvent: (event: ChatStreamEvent) => void,
  ): Promise<void> {
    try {
      const slot = this.router.getLite();
      const res = await slot.provider.chatComplete({
        model: slot.model,
        systemPrompt: '根据用户的第一条消息生成一个极简中文会话标题（不超过 14 个字，不要引号和标点）。',
        messages: [{ role: 'user', content: firstUserText.slice(0, 200) }],
      });
      const title = res.text.trim().replace(/^["'「『]|["'」』]$/g, '').slice(0, 24);
      if (title) {
        const updated = this.db.conversations.updateTitle(conversationId, title);
        if (updated) {
          onEvent({ type: 'conversation_updated', conversation: updated });
        }
      }
    } catch {
      const fallback = firstUserText.trim().slice(0, 18);
      if (fallback) {
        const updated = this.db.conversations.updateTitle(conversationId, fallback);
        if (updated) {
          onEvent({ type: 'conversation_updated', conversation: updated });
        }
      }
    }
  }
}
