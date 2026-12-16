import type { z } from 'zod';
import { LLMError } from './errors.js';
import type { LLMProvider, UnifiedChatRequest } from './types.js';

function extractJsonString(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();

  const firstBrace = trimmed.indexOf('{');
  const firstBracket = trimmed.indexOf('[');
  const start =
    firstBrace === -1
      ? firstBracket
      : firstBracket === -1
        ? firstBrace
        : Math.min(firstBrace, firstBracket);
  if (start === -1) return trimmed;

  const isArray = trimmed[start] === '[';
  const end = trimmed.lastIndexOf(isArray ? ']' : '}');
  return end > start ? trimmed.slice(start, end + 1) : trimmed;
}

/**
 * Generates and Zod-validates structured JSON across OpenAI / Gemini / Claude.
 * Retries once with explicit error feedback if the first response fails schema parsing.
 */
export async function generateStructured<T>(
  provider: LLMProvider,
  request: UnifiedChatRequest,
  schema: z.ZodType<T>,
): Promise<T> {
  const jsonSystemSuffix =
    '\n\nCRITICAL: You MUST respond with valid JSON ONLY. No markdown explanations, no prose outside the JSON object.';
  const baseReq: UnifiedChatRequest = {
    ...request,
    systemPrompt: (request.systemPrompt ?? '') + jsonSystemSuffix,
    responseFormat: { type: 'json' },
    temperature: request.temperature ?? 0.1,
  };

  let lastError: unknown;
  let attemptMessages = [...baseReq.messages];

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await provider.chatComplete({
      ...baseReq,
      messages: attemptMessages,
    });

    const candidate = extractJsonString(res.text);
    try {
      const parsed = JSON.parse(candidate);
      return schema.parse(parsed);
    } catch (err) {
      lastError = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      attemptMessages = [
        ...attemptMessages,
        { role: 'assistant', content: res.text || '{}' },
        {
          role: 'user',
          content: `上一次输出未通过 JSON Schema 校验（${errMsg}）。请严格修复并仅返回合法 JSON。`,
        },
      ];
    }
  }

  throw new LLMError(
    'invalid_request',
    `Structured JSON generation failed after retry: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    provider.type,
    undefined,
    lastError,
  );
}
