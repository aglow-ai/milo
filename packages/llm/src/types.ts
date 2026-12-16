import type { LLMProviderType } from '@milo/shared';

export interface UnifiedToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface UnifiedToolCall {
  id: string;
  name: string;
  arguments: string;
  thoughtSignature?: string;
}

export interface UnifiedMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: UnifiedToolCall[];
  toolCallId?: string;
  toolName?: string;
  cacheHint?: boolean;
}

export interface UnifiedChatRequest {
  model: string;
  systemPrompt?: string;
  messages: UnifiedMessage[];
  tools?: UnifiedToolDefinition[];
  temperature?: number;
  maxTokens?: number;
  responseFormat?: {
    type: 'text' | 'json';
    schema?: Record<string, unknown>;
  };
  signal?: AbortSignal;
}

export interface UnifiedUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
}

export type UnifiedStreamEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_call_done'; toolCall: UnifiedToolCall }
  | { type: 'usage'; usage: UnifiedUsage }
  | { type: 'done'; finishReason?: string };

export interface UnifiedChatResponse {
  text: string;
  toolCalls: UnifiedToolCall[];
  usage?: UnifiedUsage;
  finishReason?: string;
}

export interface LLMProvider {
  readonly type: LLMProviderType;
  readonly id: string;
  chatStream(request: UnifiedChatRequest): AsyncIterable<UnifiedStreamEvent>;
  chatComplete(request: UnifiedChatRequest): Promise<UnifiedChatResponse>;
  testConnection(model: string): Promise<{ ok: boolean; latencyMs: number; reply?: string; error?: string }>;
}
