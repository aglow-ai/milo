import { z } from 'zod';

export const ProfileSectionKeySchema = z.enum([
  'identity',
  'preferences',
  'routines',
  'relationships',
  'goals',
]);
export type ProfileSectionKey = z.infer<typeof ProfileSectionKeySchema>;

export const PROFILE_SECTION_LABELS: Record<ProfileSectionKey, string> = {
  identity: '基本画像',
  preferences: '个人偏好',
  routines: '作息与习惯',
  relationships: '重要人物',
  goals: '当前目标',
};

export const TrustLevelSchema = z.enum(['user_explicit', 'inferred', 'external']);
export type TrustLevel = z.infer<typeof TrustLevelSchema>;

export const ProfileTrustLevelSchema = z.enum(['user_explicit', 'inferred']);
export type ProfileTrustLevel = z.infer<typeof ProfileTrustLevelSchema>;

export const MemoryCategorySchema = z.enum([
  'preference',
  'fact',
  'habit',
  'relationship',
  'decision',
  'context',
]);
export type MemoryCategory = z.infer<typeof MemoryCategorySchema>;

export const MemoryProvenanceSchema = z.enum([
  'conversation',
  'user_manual',
  'external_tool',
]);
export type MemoryProvenance = z.infer<typeof MemoryProvenanceSchema>;

export const MemoryStatusSchema = z.enum(['active', 'superseded', 'deleted']);
export type MemoryStatus = z.infer<typeof MemoryStatusSchema>;

export const MemoryTtlKindSchema = z.enum(['permanent', 'episodic']);
export type MemoryTtlKind = z.infer<typeof MemoryTtlKindSchema>;

export const ProfileEntrySchema = z.object({
  key: z.string().min(1).max(100),
  value: z.string().min(1).max(500),
  updated_at: z.number().int().optional(),
});
export type ProfileEntry = z.infer<typeof ProfileEntrySchema>;

export const UserProfileSectionSchema = z.object({
  section: ProfileSectionKeySchema,
  entries: z.array(ProfileEntrySchema),
  trust_level: ProfileTrustLevelSchema,
  version: z.number().int(),
  updated_at: z.number().int(),
});
export type UserProfileSection = z.infer<typeof UserProfileSectionSchema>;

export const MemorySchema = z.object({
  id: z.string(),
  category: MemoryCategorySchema,
  content: z.string().min(1).max(1000),
  keywords: z.array(z.string()).default([]),
  ttl_kind: MemoryTtlKindSchema.default('permanent'),
  provenance: MemoryProvenanceSchema,
  source_message_id: z.string().nullable().default(null),
  trust_level: TrustLevelSchema,
  importance: z.number().min(0).max(1).default(0.5),
  status: MemoryStatusSchema.default('active'),
  superseded_by: z.string().nullable().default(null),
  valid_from: z.number().int(),
  valid_until: z.number().int().nullable().default(null),
  access_count: z.number().int().default(0),
  last_accessed_at: z.number().int().nullable().default(null),
  created_at: z.number().int(),
});
export type Memory = z.infer<typeof MemorySchema>;

export const CreateMemoryInputSchema = z.object({
  category: MemoryCategorySchema,
  content: z.string().min(1).max(1000),
  keywords: z.array(z.string().min(1).max(40)).max(12).optional(),
  ttl_kind: MemoryTtlKindSchema.optional(),
  provenance: MemoryProvenanceSchema.optional(),
  source_message_id: z.string().nullable().optional(),
  trust_level: TrustLevelSchema.optional(),
  importance: z.number().min(0).max(1).optional(),
  valid_from: z.number().int().optional(),
});
export type CreateMemoryInput = z.infer<typeof CreateMemoryInputSchema>;
