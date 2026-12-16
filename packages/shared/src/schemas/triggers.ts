import { z } from 'zod';

export const TriggerKindSchema = z.enum(['reminder', 'briefing', 'sleep_consolidate']);
export type TriggerKind = z.infer<typeof TriggerKindSchema>;

export const TriggerStatusSchema = z.enum([
  'pending',
  'triggered',
  'acknowledged',
  'snoozed',
  'dismissed',
  'cancelled',
]);
export type TriggerStatus = z.infer<typeof TriggerStatusSchema>;

export const NotificationChannelTypeSchema = z.enum(['in_app', 'browser', 'macos', 'webhook']);
export type NotificationChannelType = z.infer<typeof NotificationChannelTypeSchema>;

export const TriggerSchema = z.object({
  id: z.string(),
  item_id: z.string().nullable().default(null),
  kind: TriggerKindSchema.default('reminder'),
  title: z.string().min(1).max(300),
  trigger_at: z.number().int(),
  rrule: z.string().nullable().default(null),
  status: TriggerStatusSchema.default('pending'),
  snoozed_until: z.number().int().nullable().default(null),
  channels: z.array(NotificationChannelTypeSchema).default(['in_app', 'browser', 'macos']),
  payload: z.record(z.unknown()).default({}),
  last_fired_at: z.number().int().nullable().default(null),
  created_at: z.number().int(),
});
export type Trigger = z.infer<typeof TriggerSchema>;

export const CreateTriggerInputSchema = z.object({
  item_id: z.string().nullable().optional(),
  kind: TriggerKindSchema.optional(),
  title: z.string().min(1).max(300),
  trigger_at: z.number().int(),
  rrule: z.string().nullable().optional(),
  channels: z.array(NotificationChannelTypeSchema).optional(),
  payload: z.record(z.unknown()).optional(),
});
export type CreateTriggerInput = z.infer<typeof CreateTriggerInputSchema>;

export const TriggerActionSchema = z.object({
  action: z.enum(['ack', 'snooze', 'dismiss', 'cancel']),
  snooze_minutes: z.number().int().min(1).max(10080).optional(),
});
export type TriggerAction = z.infer<typeof TriggerActionSchema>;
