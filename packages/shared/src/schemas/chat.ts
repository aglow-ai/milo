import { z } from 'zod';
import { TriggerSchema } from './triggers.js';

export const ConversationSchema = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string().nullable().default(null),
  summary_upto_msg_id: z.string().nullable().default(null),
  last_consolidated_msg_id: z.string().nullable().default(null),
  created_at: z.number().int(),
  updated_at: z.number().int(),
});
export type Conversation = z.infer<typeof ConversationSchema>;

export const MessageRoleSchema = z.enum(['user', 'assistant', 'tool', 'system']);
export type MessageRole = z.infer<typeof MessageRoleSchema>;

export const ToolActionCardSchema = z.object({
  id: z.string(),
  tool: z.string(),
  action: z.enum([
    'created',
    'updated',
    'deleted',
    'linked',
    'scheduled',
    'remembered',
    'forgotten',
    'recalled',
    'queried',
    'searched',
    'fetched',
    'executed',
  ]),
  entityKind: z.enum([
    'event',
    'task',
    'note',
    'trigger',
    'memory',
    'link',
    'recall',
    'web_search',
    'web_fetch',
    'mcp',
  ]),
  entityId: z.string().optional(),
  title: z.string(),
  subtitle: z.string().optional(),
  meta: z.record(z.unknown()).optional(),
});
export type ToolActionCard = z.infer<typeof ToolActionCardSchema>;

export const ChatMessageSchema = z.object({
  id: z.string(),
  conversation_id: z.string(),
  role: MessageRoleSchema,
  content: z.string(),
  tool_calls: z.array(z.unknown()).optional(),
  tool_actions: z.array(ToolActionCardSchema).optional(),
  tool_call_id: z.string().nullable().optional(),
  token_estimate: z.number().int().default(0),
  created_at: z.number().int(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export type ChatStreamEvent =
  | { type: 'status'; message: string }
  | { type: 'token'; text: string }
  | { type: 'tool_action'; card: ToolActionCard }
  | { type: 'conversation_updated'; conversation: Conversation }
  | { type: 'done'; message: ChatMessage }
  | { type: 'error'; code: string; message: string };

export const ReminderFiredEventSchema = z.object({
  type: z.literal('reminder_fired'),
  trigger: TriggerSchema,
  catchupCount: z.number().int().optional(),
});

export type GlobalStreamEvent =
  | { type: 'connected'; serverTime: number }
  | { type: 'reminder_fired'; trigger: z.infer<typeof TriggerSchema>; catchupCount?: number }
  | { type: 'reminder_catchup'; triggers: Array<z.infer<typeof TriggerSchema>> }
  | { type: 'memory_consolidated'; conversationId: string; added: number; updated: number; superseded: number }
  | { type: 'data_changed'; scope: 'items' | 'triggers' | 'memories' | 'profile' | 'conversations' };
