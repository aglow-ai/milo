import { z } from 'zod';

export const BuiltinItemTypeSchema = z.enum(['event', 'task', 'note']);
export type BuiltinItemType = z.infer<typeof BuiltinItemTypeSchema>;

export const ItemTypeSchema = z.string().min(1).max(32);
export type ItemType = z.infer<typeof ItemTypeSchema>;

export const ItemStatusSchema = z.enum([
  'active',
  'in_progress',
  'done',
  'cancelled',
  'archived',
]);
export type ItemStatus = z.infer<typeof ItemStatusSchema>;

export const ItemPrioritySchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type ItemPriority = z.infer<typeof ItemPrioritySchema>;

export const EventPropsSchema = z
  .object({
    all_day: z.boolean().optional(),
    location: z.string().max(200).optional(),
    rrule: z.string().max(200).optional(),
    attendees: z.array(z.string().max(100)).optional(),
  })
  .strict();

export const TaskPropsSchema = z
  .object({
    completed_at: z.number().int().optional(),
    estimate_minutes: z.number().int().positive().optional(),
    checklist: z
      .array(
        z.object({
          text: z.string().min(1).max(200),
          done: z.boolean(),
        }),
      )
      .optional(),
  })
  .strict();

export const NotePropsSchema = z
  .object({
    source_url: z.string().max(1000).optional(),
    pinned: z.boolean().optional(),
    auto_archived_from_chat: z.boolean().optional(),
  })
  .strict();

export const GenericPropsSchema = z.record(z.unknown());

export const ITEM_PROPS_REGISTRY: Record<string, z.ZodTypeAny> = {
  event: EventPropsSchema,
  task: TaskPropsSchema,
  note: NotePropsSchema,
};

export function validateItemProps(type: string, props: unknown): Record<string, unknown> {
  const schema = ITEM_PROPS_REGISTRY[type] ?? GenericPropsSchema;
  return schema.parse(props ?? {}) as Record<string, unknown>;
}

export const ItemSchema = z.object({
  id: z.string(),
  type: ItemTypeSchema,
  title: z.string().min(1).max(300),
  content: z.string().default(''),
  status: ItemStatusSchema.default('active'),
  start_at: z.number().int().nullable().default(null),
  end_at: z.number().int().nullable().default(null),
  due_at: z.number().int().nullable().default(null),
  priority: ItemPrioritySchema.default(2),
  tags: z.array(z.string()).default([]),
  props: z.record(z.unknown()).default({}),
  created_at: z.number().int(),
  updated_at: z.number().int(),
});
export type Item = z.infer<typeof ItemSchema>;

export const UpsertItemInputSchema = z.object({
  id: z.string().optional(),
  type: ItemTypeSchema,
  title: z.string().min(1).max(300),
  content: z.string().optional(),
  status: ItemStatusSchema.optional(),
  start_at: z.number().int().nullable().optional(),
  end_at: z.number().int().nullable().optional(),
  due_at: z.number().int().nullable().optional(),
  priority: ItemPrioritySchema.optional(),
  tags: z.array(z.string()).optional(),
  props: z.record(z.unknown()).optional(),
});
export type UpsertItemInput = z.infer<typeof UpsertItemInputSchema>;

export const LinkKindSchema = z.enum(['item', 'memory']);
export type LinkKind = z.infer<typeof LinkKindSchema>;

export const ItemLinkSchema = z.object({
  id: z.string(),
  from_kind: LinkKindSchema,
  from_id: z.string(),
  to_kind: LinkKindSchema,
  to_id: z.string(),
  relation: z.string().min(1).max(64),
  created_at: z.number().int(),
});
export type ItemLink = z.infer<typeof ItemLinkSchema>;
