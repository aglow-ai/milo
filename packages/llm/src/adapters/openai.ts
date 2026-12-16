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
  private readonly baseURL: string;
  private readonly apiKey: string;
  private readonly isOfficialOpenAI: boolean;

  constructor(private readonly config: ProviderConfig) {
    this.id = config.id;
    const trimmedUrl = config.baseURL?.trim() || 'https://api.openai.com/v1';
    this.baseURL = trimmedUrl.replace(/\/+$/, '');
    this.apiKey = config.apiKey?.trim() || 'ollama';
    this.isOfficialOpenAI =
      !config.baseURL?.trim() || /^https:\/\/api\.openai\.com(\/|$)/i.test(this.baseURL);

    this.client = new OpenAI({
      apiKey: this.apiKey,
      baseURL: this.baseURL,
      timeout: 90_000,
    });
  }

  private mapChatMessages(request: UnifiedChatRequest): ChatCompletionMessageParam[] {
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

  private mapChatTools(request: UnifiedChatRequest): ChatCompletionTool[] | undefined {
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

  private mapResponsesInput(request: UnifiedChatRequest): unknown[] {
    const input: unknown[] = [];
    for (const msg of request.messages) {
      if (msg.role === 'system') continue;
      if (msg.role === 'user') {
        input.push({ role: 'user', content: msg.content });
      } else if (msg.role === 'assistant') {
        if (msg.content) {
          input.push({ role: 'assistant', content: msg.content });
        }
        if (msg.toolCalls && msg.toolCalls.length > 0) {
          for (const tc of msg.toolCalls) {
            input.push({
              type: 'function_call',
              call_id: tc.id,
              name: tc.name,
              arguments: tc.arguments || '{}',
            });
          }
        }
      } else if (msg.role === 'tool') {
        input.push({
          type: 'function_call_output',
          call_id: msg.toolCallId ?? 'tool_call',
          output: msg.content,
        });
      }
    }
    return input;
  }

  /**
   * Native OpenAI /v1/responses streaming adapter (required by GPT-6+ with function tools).
   */
  private async *streamResponsesApi(request: UnifiedChatRequest): AsyncIterable<UnifiedStreamEvent> {
    const extraSystems = request.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content);
    const instructions = [request.systemPrompt, ...extraSystems].filter(Boolean).join('\n\n');

    const inputItems = this.mapResponsesInput(request) as Array<Record<string, unknown>>;
    if (request.responseFormat?.type === 'json') {
      // OpenAI /v1/responses strictly requires `input` messages (not just `instructions`) to contain the word "json"
      const hasJsonWord = inputItems.some(
        (item) => typeof item.content === 'string' && /json/i.test(item.content),
      );
      if (!hasJsonWord) {
        const lastUserIdx = [...inputItems]
          .reverse()
          .findIndex((item) => item.role === 'user' && typeof item.content === 'string');
        if (lastUserIdx >= 0) {
          const targetIdx = inputItems.length - 1 - lastUserIdx;
          const target = inputItems[targetIdx]!;
          inputItems[targetIdx] = {
            ...target,
            content: `${String(target.content)}\n\n请仅输出合法 JSON 对象。`,
          };
        } else {
          inputItems.push({ role: 'user', content: '请仅输出合法 JSON 对象。' });
        }
      }
    }

    const body: Record<string, unknown> = {
      model: request.model,
      input: inputItems,
      stream: true,
    };
    if (instructions) {
      body.instructions = instructions;
    }
    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        type: 'function',
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      }));
    }
    if (request.maxTokens !== undefined) {
      body.max_output_tokens = request.maxTokens;
    }
    if (request.temperature !== undefined) {
      body.temperature = request.temperature;
    }
    if (request.responseFormat?.type === 'json') {
      body.text = { format: { type: 'json_object' } };
    }

    const res = await fetch(`${this.baseURL}/responses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: request.signal,
    });

    if (!res.ok || !res.body) {
      const errJson = (await res.json().catch(() => null)) as {
        error?: { message?: string };
        message?: string;
      } | null;
      const errMsg = errJson?.error?.message ?? errJson?.message ?? `OpenAI Responses API error (${res.status})`;
      throw normalizeLLMError('openai', { status: res.status, message: errMsg });
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const emittedCallIds = new Set<string>();

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        let eventName = '';
        const dataLines: string[] = [];
        for (const line of frame.split('\n')) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trim());
          }
        }
        if (dataLines.length === 0) continue;
        const rawData = dataLines.join('\n');
        if (rawData === '[DONE]') continue;

        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(rawData) as Record<string, unknown>;
        } catch {
          continue;
        }

        const evType = (parsed.type as string | undefined) || eventName;

        if (evType === 'response.output_text.delta') {
          const delta = parsed.delta as string | undefined;
          if (delta) {
            yield { type: 'text_delta', text: delta };
          }
        } else if (evType === 'response.output_item.done') {
          const item = parsed.item as
            | { type?: string; call_id?: string; id?: string; name?: string; arguments?: string }
            | undefined;
          if (item?.type === 'function_call' && item.name) {
            const callId = item.call_id || item.id || `call_${Date.now()}`;
            if (!emittedCallIds.has(callId)) {
              emittedCallIds.add(callId);
              yield {
                type: 'tool_call_done',
                toolCall: {
                  id: callId,
                  name: item.name,
                  arguments: item.arguments || '{}',
                },
              };
            }
          }
        } else if (evType === 'response.completed' || evType === 'response.done') {
          const resp = parsed.response as
            | {
                usage?: {
                  input_tokens?: number;
                  output_tokens?: number;
                  input_tokens_details?: { cached_tokens?: number };
                };
              }
            | undefined;
          if (resp?.usage) {
            yield {
              type: 'usage',
              usage: {
                inputTokens: resp.usage.input_tokens,
                outputTokens: resp.usage.output_tokens,
                cachedInputTokens: resp.usage.input_tokens_details?.cached_tokens,
              },
            };
          }
        } else if (evType === 'error' || evType === 'response.failed') {
          const errObj = (parsed.error ?? (parsed.response as { error?: unknown } | undefined)?.error) as
            | { message?: string }
            | undefined;
          throw normalizeLLMError('openai', {
            status: 400,
            message: errObj?.message || 'OpenAI Responses stream failed',
          });
        }
      }
    }

    yield { type: 'done' };
  }

  /**
   * Standard /v1/chat/completions streaming adapter (for DeepSeek, OpenRouter, Ollama, and other compatible providers).
   */
  private async *streamChatCompletions(request: UnifiedChatRequest): AsyncIterable<UnifiedStreamEvent> {
    const messages = this.mapChatMessages(request);
    const tools = this.mapChatTools(request);

    const payload: ChatCompletionCreateParamsStreaming = {
      model: request.model,
      messages,
      stream: true,
    };
    if (tools) payload.tools = tools;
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
      stream = await this.client.chat.completions.create(payload, { signal: request.signal });
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
      // If a proxy/model requires /v1/responses, switch seamlessly!
      if (msg.includes('/v1/responses') || msg.includes('reasoning_effort')) {
        yield* this.streamResponsesApi(request);
        return;
      }
      if (
        msg.includes('max_completion_tokens') ||
        msg.includes('temperature') ||
        msg.includes('response_format')
      ) {
        const fallback: ChatCompletionCreateParamsStreaming = {
          model: request.model,
          messages,
          stream: true,
        };
        if (tools) fallback.tools = tools;
        if (request.maxTokens !== undefined && msg.includes('max_completion_tokens')) {
          fallback.max_tokens = request.maxTokens;
        }
        stream = await this.client.chat.completions.create(fallback, { signal: request.signal });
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
  }

  async *chatStream(request: UnifiedChatRequest): AsyncIterable<UnifiedStreamEvent> {
    try {
      // Official OpenAI API uses the modern /v1/responses API by default;
      // OpenAI-compatible third-party endpoints (DeepSeek, OpenRouter, Ollama) use /v1/chat/completions.
      if (this.isOfficialOpenAI) {
        yield* this.streamResponsesApi(request);
      } else {
        yield* this.streamChatCompletions(request);
      }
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
