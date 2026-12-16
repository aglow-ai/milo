import Anthropic from '@anthropic-ai/sdk';
import type {
  ContentBlockParam,
  MessageCreateParamsStreaming,
  MessageParam,
  TextBlockParam,
  Tool,
} from '@anthropic-ai/sdk/resources/messages.js';
import type { ProviderConfig } from '@milo/shared';
import { normalizeLLMError } from '../errors.js';
import type {
  LLMProvider,
  UnifiedChatRequest,
  UnifiedChatResponse,
  UnifiedMessage,
  UnifiedStreamEvent,
  UnifiedToolCall,
} from '../types.js';

/**
 * Normalizes UnifiedMessages into Anthropic's strict alternating user/assistant MessageParam list.
 */
export function mapMessagesForAnthropic(messages: UnifiedMessage[]): MessageParam[] {
  const mapped: Array<{ role: 'user' | 'assistant'; blocks: ContentBlockParam[] }> = [];

  for (const msg of messages) {
    if (msg.role === 'system') continue;

    if (msg.role === 'user') {
      const block: TextBlockParam = { type: 'text', text: msg.content || ' ' };
      if (msg.cacheHint) {
        (block as TextBlockParam & { cache_control?: { type: 'ephemeral' } }).cache_control = {
          type: 'ephemeral',
        };
      }
      pushBlock(mapped, 'user', block);
    } else if (msg.role === 'tool') {
      pushBlock(mapped, 'user', {
        type: 'tool_result',
        tool_use_id: msg.toolCallId ?? 'tool_call',
        content: msg.content || '',
      });
    } else if (msg.role === 'assistant') {
      const blocks: ContentBlockParam[] = [];
      if (msg.content) {
        blocks.push({ type: 'text', text: msg.content });
      }
      if (msg.toolCalls) {
        for (const tc of msg.toolCalls) {
          let parsedInput: Record<string, unknown> = {};
          try {
            parsedInput = JSON.parse(tc.arguments || '{}') as Record<string, unknown>;
          } catch {
            parsedInput = {};
          }
          blocks.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.name,
            input: parsedInput,
          });
        }
      }
      if (blocks.length > 0) {
        for (const b of blocks) {
          pushBlock(mapped, 'assistant', b);
        }
      }
    }
  }

  return mapped.map((entry) => ({
    role: entry.role,
    content: entry.blocks,
  }));
}

function pushBlock(
  list: Array<{ role: 'user' | 'assistant'; blocks: ContentBlockParam[] }>,
  role: 'user' | 'assistant',
  block: ContentBlockParam,
): void {
  const last = list[list.length - 1];
  if (last && last.role === role) {
    last.blocks.push(block);
  } else {
    list.push({ role, blocks: [block] });
  }
}

export class AnthropicAdapter implements LLMProvider {
  public readonly type = 'anthropic' as const;
  public readonly id: string;
  private readonly client: Anthropic;

  constructor(private readonly config: ProviderConfig) {
    this.id = config.id;
    const baseURL = config.baseURL?.trim() || undefined;
    this.client = new Anthropic({
      apiKey: config.apiKey?.trim(),
      ...(baseURL ? { baseURL } : {}),
      timeout: 90_000,
    });
  }

  async *chatStream(request: UnifiedChatRequest): AsyncIterable<UnifiedStreamEvent> {
    try {
      const extraSystems = request.messages
        .filter((m) => m.role === 'system')
        .map((m) => m.content);
      const systemText = [request.systemPrompt, ...extraSystems].filter(Boolean).join('\n\n');

      // Minimal modern Anthropic payload: max_tokens is the only required numeric field;
      // omit temperature unless explicitly set, and only attach system/tools when present.
      const payload: Omit<MessageCreateParamsStreaming, 'stream'> = {
        model: request.model,
        max_tokens: request.maxTokens ?? 4096,
        messages: mapMessagesForAnthropic(request.messages),
      };

      if (systemText) {
        payload.system = [
          {
            type: 'text',
            text: systemText,
            cache_control: { type: 'ephemeral' },
          },
        ];
      }

      if (request.tools && request.tools.length > 0) {
        const tools: Tool[] = request.tools.map((t, idx) => ({
          name: t.name,
          description: t.description,
          input_schema: t.parameters as Tool['input_schema'],
          ...(idx === request.tools!.length - 1
            ? { cache_control: { type: 'ephemeral' as const } }
            : {}),
        }));
        payload.tools = tools;
      }

      if (request.temperature !== undefined) {
        payload.temperature = request.temperature;
      }

      const stream = this.client.messages.stream(payload, { signal: request.signal });

      let activeTool: { id: string; name: string; jsonBuf: string } | null = null;
      let finishReason: string | undefined;

      for await (const event of stream) {
        if (event.type === 'content_block_start') {
          if (event.content_block.type === 'tool_use') {
            activeTool = {
              id: event.content_block.id,
              name: event.content_block.name,
              jsonBuf: '',
            };
          }
        } else if (event.type === 'content_block_delta') {
          if (event.delta.type === 'text_delta') {
            yield { type: 'text_delta', text: event.delta.text };
          } else if (event.delta.type === 'input_json_delta' && activeTool) {
            activeTool.jsonBuf += event.delta.partial_json;
          }
        } else if (event.type === 'content_block_stop') {
          if (activeTool) {
            yield {
              type: 'tool_call_done',
              toolCall: {
                id: activeTool.id,
                name: activeTool.name,
                arguments: activeTool.jsonBuf || '{}',
              },
            };
            activeTool = null;
          }
        } else if (event.type === 'message_delta') {
          if (event.delta.stop_reason) {
            finishReason = event.delta.stop_reason;
          }
          if (event.usage) {
            yield {
              type: 'usage',
              usage: { outputTokens: event.usage.output_tokens },
            };
          }
        } else if (event.type === 'message_start' && event.message.usage) {
          const u = event.message.usage as {
            input_tokens?: number;
            cache_read_input_tokens?: number;
          };
          yield {
            type: 'usage',
            usage: {
              inputTokens: u.input_tokens,
              cachedInputTokens: u.cache_read_input_tokens,
            },
          };
        }
      }

      yield { type: 'done', finishReason };
    } catch (err) {
      throw normalizeLLMError('anthropic', err);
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
      else if (ev.type === 'usage') usage = { ...usage, ...ev.usage };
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
        maxTokens: 64,
      });
      return { ok: true, latencyMs: Date.now() - start, reply: res.text.trim() };
    } catch (err) {
      const norm = normalizeLLMError('anthropic', err);
      return { ok: false, latencyMs: Date.now() - start, error: norm.message };
    }
  }
}
