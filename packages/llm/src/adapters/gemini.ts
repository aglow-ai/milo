import { GoogleGenAI, type Content, type Part } from '@google/genai';
import type { ProviderConfig } from '@milo/shared';
import { normalizeLLMError } from '../errors.js';
import type {
  LLMProvider,
  UnifiedChatRequest,
  UnifiedChatResponse,
  UnifiedStreamEvent,
  UnifiedToolCall,
} from '../types.js';

export class GeminiAdapter implements LLMProvider {
  public readonly type = 'gemini' as const;
  public readonly id: string;
  private readonly client: GoogleGenAI;

  constructor(private readonly config: ProviderConfig) {
    this.id = config.id;
    const baseUrl = config.baseURL?.trim();
    this.client = new GoogleGenAI({
      apiKey: config.apiKey?.trim(),
      ...(baseUrl ? { httpOptions: { baseUrl } } : {}),
    });
  }

  private mapContents(request: UnifiedChatRequest): Content[] {
    const contents: Content[] = [];
    const callNameById = new Map<string, string>();

    for (const msg of request.messages) {
      if (msg.role === 'system') continue;

      if (msg.role === 'user') {
        contents.push({
          role: 'user',
          parts: [{ text: msg.content }],
        });
      } else if (msg.role === 'assistant') {
        const parts: Part[] = [];
        if (msg.content) {
          parts.push({ text: msg.content });
        }
        if (msg.toolCalls) {
          for (const tc of msg.toolCalls) {
            callNameById.set(tc.id, tc.name);
            let args: Record<string, unknown> = {};
            try {
              args = JSON.parse(tc.arguments || '{}') as Record<string, unknown>;
            } catch {
              args = {};
            }
            const fcPart: Part & { thoughtSignature?: string } = {
              functionCall: {
                id: tc.id,
                name: tc.name,
                args,
              },
            };
            if (tc.thoughtSignature) {
              fcPart.thoughtSignature = tc.thoughtSignature;
            }
            parts.push(fcPart);
          }
        }
        if (parts.length > 0) {
          contents.push({ role: 'model', parts });
        }
      } else if (msg.role === 'tool') {
        const toolName =
          msg.toolName ?? (msg.toolCallId ? callNameById.get(msg.toolCallId) : undefined) ?? 'tool';
        let responseObj: Record<string, unknown>;
        try {
          const parsed = JSON.parse(msg.content);
          responseObj = typeof parsed === 'object' && parsed !== null ? parsed : { result: parsed };
        } catch {
          responseObj = { result: msg.content };
        }
        contents.push({
          role: 'user',
          parts: [
            {
              functionResponse: {
                id: msg.toolCallId,
                name: toolName,
                response: responseObj,
              },
            },
          ],
        });
      }
    }

    return contents;
  }

  async *chatStream(request: UnifiedChatRequest): AsyncIterable<UnifiedStreamEvent> {
    try {
      const extraSystems = request.messages
        .filter((m) => m.role === 'system')
        .map((m) => m.content);
      const systemInstruction = [request.systemPrompt, ...extraSystems].filter(Boolean).join('\n\n');

      // Minimal @google/genai config: only attach fields actually needed;
      // keep Gemini's native default temperature & thinking budget undisturbed.
      const config: Record<string, unknown> = {};
      if (systemInstruction) {
        config.systemInstruction = systemInstruction;
      }
      if (request.tools && request.tools.length > 0) {
        config.tools = [
          {
            functionDeclarations: request.tools.map((t) => ({
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            })),
          },
        ];
      }
      if (request.temperature !== undefined) {
        config.temperature = request.temperature;
      }
      if (request.maxTokens !== undefined) {
        config.maxOutputTokens = request.maxTokens;
      }
      if (request.responseFormat?.type === 'json') {
        config.responseMimeType = 'application/json';
      }

      const stream = await this.client.models.generateContentStream({
        model: request.model,
        contents: this.mapContents(request),
        ...(Object.keys(config).length > 0 ? { config: config as never } : {}),
      });

      let callSeq = 0;
      let finishReason: string | undefined;

      for await (const chunk of stream) {
        if (request.signal?.aborted) break;

        const candidate = chunk.candidates?.[0];
        if (candidate?.finishReason) {
          finishReason = String(candidate.finishReason);
        }

        const parts = candidate?.content?.parts ?? [];
        for (const part of parts as Array<Part & { thought?: boolean; thoughtSignature?: string }>) {
          // Skip internal thinking parts on Gemini 3/4 reasoning models
          if (part.thought) continue;

          if (part.text) {
            yield { type: 'text_delta', text: part.text };
          }
          if (part.functionCall?.name) {
            callSeq++;
            const tc: UnifiedToolCall = {
              id: part.functionCall.id ?? `gemini_call_${callSeq}_${Date.now()}`,
              name: part.functionCall.name,
              arguments: JSON.stringify(part.functionCall.args ?? {}),
              thoughtSignature: part.thoughtSignature,
            };
            yield { type: 'tool_call_done', toolCall: tc };
          }
        }

        if (chunk.usageMetadata) {
          yield {
            type: 'usage',
            usage: {
              inputTokens: chunk.usageMetadata.promptTokenCount,
              outputTokens: chunk.usageMetadata.candidatesTokenCount,
              cachedInputTokens: chunk.usageMetadata.cachedContentTokenCount,
            },
          };
        }
      }

      yield { type: 'done', finishReason };
    } catch (err) {
      throw normalizeLLMError('gemini', err);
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
      const norm = normalizeLLMError('gemini', err);
      return { ok: false, latencyMs: Date.now() - start, error: norm.message };
    }
  }
}
