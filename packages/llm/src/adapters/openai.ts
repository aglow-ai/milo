import OpenAI from 'openai';
import type {
  ChatCompletionCreateParamsStreaming,
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from 'openai/resources/chat/completions.js';
import type { ProviderConfig } from '@milo/shared';
import { normalizeLLMError } from '../errors.js';
import type {
  LLMProvider,
  UnifiedChatRequest,
  UnifiedChatResponse,
  UnifiedStreamEvent,
  UnifiedToolCall,
} from '../types.js';

export class OpenAIAdapter implements LLMProvider {
  public readonly type = 'openai' as const;
  public readonly id: string;
  private readonly client: OpenAI;

  constructor(private readonly config: ProviderConfig) {
    this.id = config.id;
    const baseURL = config.baseURL?.trim() || undefined;
    this.client = new OpenAI({
      apiKey: config.apiKey?.trim() || 'ollama',
      ...(baseURL ? { baseURL } : {}),
      timeout: 90_000,
    });
  }

  private mapMessages(request: UnifiedChatRequest): ChatCompletionMessageParam[] {
    const out: ChatCompletionMessageParam[] = [];
    if (request.systemPrompt) {
      out.push({ role: 'system', content: request.systemPrompt });
    }
    for (const msg of request.messages) {
      if (msg.role === 'system') {
        out.push({ role: 'system', content: msg.content });
      } else if (msg.role === 'user') {
        out.push({ role: 'user', content: msg.content });
      } else if (msg.role === 'assistant') {
        if (msg.toolCalls && msg.toolCalls.length > 0) {
          out.push({
            role: 'assistant',
            content: msg.content || null,
            tool_calls: msg.toolCalls.map((tc) => ({
              id: tc.id,
              type: 'function' as const,
              function: {
                name: tc.name,
                arguments: tc.arguments,
              },
            })),
          });
        } else {
          out.push({ role: 'assistant', content: msg.content });
        }
      } else if (msg.role === 'tool') {
        out.push({
          role: 'tool',
          tool_call_id: msg.toolCallId ?? 'tool_call',
          content: msg.content,
        });
      }
    }
    return out;
  }

  private mapTools(request: UnifiedChatRequest): ChatCompletionTool[] | undefined {
    if (!request.tools || request.tools.length === 0) return undefined;
    return request.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
  }

  async *chatStream(request: UnifiedChatRequest): AsyncIterable<UnifiedStreamEvent> {
    try {
      const messages = this.mapMessages(request);
      const tools = this.mapTools(request);

      // Minimal modern OpenAI payload:
      // - Never force temperature (rejected by o-series / GPT-5+ / GPT-6+ reasoning models)
      // - Use max_completion_tokens (max_tokens is deprecated); fall back only if a legacy proxy rejects it
      // - GPT-6+ models require reasoning_effort: 'none' when using function tools in /v1/chat/completions
      type OpenAIStreamPayload = Omit<ChatCompletionCreateParamsStreaming, 'reasoning_effort'> & {
        reasoning_effort?: string;
      };
      const payload: OpenAIStreamPayload = {
        model: request.model,
        messages,
        stream: true,
      };
      if (tools) {
        payload.tools = tools;
        if (/^gpt-6/i.test(request.model)) {
          payload.reasoning_effort = 'none';
        }
      }
      if (request.maxTokens !== undefined) {
        payload.max_completion_tokens = request.maxTokens;
      }
      if (request.temperature !== undefined) {
        payload.temperature = request.temperature;
      }
      if (request.responseFormat?.type === 'json') {
        payload.response_format = { type: 'json_object' };
      }

      let stream;
      try {
        stream = await this.client.chat.completions.create(
          payload as unknown as ChatCompletionCreateParamsStreaming,
          { signal: request.signal },
        );
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
        if (
          msg.includes('reasoning_effort') ||
          msg.includes('max_completion_tokens') ||
          msg.includes('temperature') ||
          msg.includes('response_format')
        ) {
          const fallback: OpenAIStreamPayload = {
            model: request.model,
            messages,
            stream: true,
          };
          if (tools) {
            fallback.tools = tools;
            if (msg.includes('reasoning_effort')) {
              fallback.reasoning_effort = 'none';
            }
          }
          if (request.maxTokens !== undefined && msg.includes('max_completion_tokens')) {
            fallback.max_tokens = request.maxTokens;
          }
          stream = await this.client.chat.completions.create(
            fallback as unknown as ChatCompletionCreateParamsStreaming,
            { signal: request.signal },
          );
        } else {
          throw firstErr;
        }
      }

      const pendingToolCalls = new Map<number, { id: string; name: string; arguments: string }>();
      let finishReason: string | undefined;

      for await (const chunk of stream) {
        const choice = chunk.choices?.[0];
        if (!choice) continue;

        if (choice.finish_reason) {
          finishReason = choice.finish_reason;
        }

        const delta = choice.delta;
        if (delta?.content) {
          yield { type: 'text_delta', text: delta.content };
        }

        if (delta?.tool_calls) {
          for (const tc of delta.tool_calls) {
            const idx = tc.index ?? 0;
            const existing = pendingToolCalls.get(idx) ?? {
              id: tc.id ?? `call_${idx}_${Date.now()}`,
              name: '',
              arguments: '',
            };
            if (tc.id) existing.id = tc.id;
            if (tc.function?.name) existing.name += tc.function.name;
            if (tc.function?.arguments) existing.arguments += tc.function.arguments;
            pendingToolCalls.set(idx, existing);
          }
        }

        if (chunk.usage) {
          yield {
            type: 'usage',
            usage: {
              inputTokens: chunk.usage.prompt_tokens,
              outputTokens: chunk.usage.completion_tokens,
            },
          };
        }
      }

      const sortedIndices = [...pendingToolCalls.keys()].sort((a, b) => a - b);
      for (const idx of sortedIndices) {
        const tc = pendingToolCalls.get(idx)!;
        if (tc.name) {
          yield { type: 'tool_call_done', toolCall: tc };
        }
      }

      yield { type: 'done', finishReason };
    } catch (err) {
      throw normalizeLLMError('openai', err);
    }
  }

  async chatComplete(request: UnifiedChatRequest): Promise<UnifiedChatResponse> {
    let text = '';
    const toolCalls: UnifiedToolCall[] = [];
    let usage: UnifiedChatResponse['usage'];
    let finishReason: string | undefined;

    for await (const ev of this.chatStream(request)) {
      if (ev.type === 'text_delta') text += ev.text;
      else if (ev.type === 'tool_call_done') toolCalls.push(ev.toolCall);
      else if (ev.type === 'usage') usage = ev.usage;
      else if (ev.type === 'done') finishReason = ev.finishReason;
    }

    return { text, toolCalls, usage, finishReason };
  }

  async testConnection(model: string) {
    const start = Date.now();
    try {
      const res = await this.chatComplete({
        model,
        messages: [{ role: 'user', content: 'Reply with OK only.' }],
      });
      return { ok: true, latencyMs: Date.now() - start, reply: res.text.trim() };
    } catch (err) {
      const norm = normalizeLLMError('openai', err);
      return { ok: false, latencyMs: Date.now() - start, error: norm.message };
    }
  }
}
