import type { LLMProviderType } from '@milo/shared';

export type LLMErrorCode =
  | 'context_length_exceeded'
  | 'rate_limited'
  | 'auth_failed'
  | 'invalid_request'
  | 'network_error'
  | 'not_configured'
  | 'unknown';

export class LLMError extends Error {
  constructor(
    public readonly code: LLMErrorCode,
    message: string,
    public readonly provider?: LLMProviderType,
    public readonly statusCode?: number,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'LLMError';
  }
}

export function normalizeLLMError(provider: LLMProviderType, err: unknown): LLMError {
  if (err instanceof LLMError) return err;

  const anyErr = err as {
    status?: number;
    statusCode?: number;
    code?: string;
    message?: string;
    error?: { message?: string; code?: string; type?: string };
  };

  const status = anyErr?.status ?? anyErr?.statusCode;
  const rawMessage =
    anyErr?.error?.message ?? anyErr?.message ?? (typeof err === 'string' ? err : 'Unknown LLM error');
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes('context_length') ||
    lower.includes('maximum context length') ||
    lower.includes('prompt is too long') ||
    lower.includes('token limit') ||
    lower.includes('exceeds the maximum number of tokens') ||
    lower.includes('too many tokens')
  ) {
    return new LLMError('context_length_exceeded', rawMessage, provider, status, err);
  }

  if (status === 401 || status === 403 || lower.includes('api key') || lower.includes('authentication')) {
    return new LLMError('auth_failed', rawMessage, provider, status, err);
  }

  if (status === 429 || lower.includes('rate limit') || lower.includes('quota')) {
    return new LLMError('rate_limited', rawMessage, provider, status, err);
  }

  if (status === 400 || status === 422) {
    return new LLMError('invalid_request', rawMessage, provider, status, err);
  }

  if (
    lower.includes('fetch failed') ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('timeout') ||
    lower.includes('network')
  ) {
    return new LLMError('network_error', rawMessage, provider, status, err);
  }

  return new LLMError('unknown', rawMessage, provider, status, err);
}
