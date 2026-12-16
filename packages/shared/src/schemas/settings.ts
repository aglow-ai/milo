import { z } from 'zod';
import { DEFAULT_TOOLS_SETTINGS, ToolsSettingsSchema } from './tools.js';

export const LLMProviderTypeSchema = z.enum(['openai', 'gemini', 'anthropic']);
export type LLMProviderType = z.infer<typeof LLMProviderTypeSchema>;

export const ProviderConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(100),
  type: LLMProviderTypeSchema,
  apiKey: z.string().default(''),
  baseURL: z.string().optional(),
  defaultModel: z.string().min(1),
  enabled: z.boolean().default(true),
});
export type ProviderConfig = z.infer<typeof ProviderConfigSchema>;

export const ModelSlotSchema = z.object({
  providerId: z.string(),
  model: z.string().min(1),
});
export type ModelSlot = z.infer<typeof ModelSlotSchema>;

export const NotificationSettingsSchema = z.object({
  inApp: z.boolean().default(true),
  browser: z.boolean().default(true),
  macos: z.boolean().default(true),
  webhookUrl: z.string().default(''),
  dndEnabled: z.boolean().default(false),
  dndStart: z.string().default('23:00'),
  dndEnd: z.string().default('07:30'),
});
export type NotificationSettings = z.infer<typeof NotificationSettingsSchema>;

export const ContextBudgetSettingsSchema = z.object({
  maxContextTokens: z.number().int().min(4096).max(200000).default(24000),
  maxProfileTokens: z.number().int().min(200).max(2000).default(1000),
  recentTurnsToKeep: z.number().int().min(4).max(30).default(8),
  sleepIdleMinutes: z.number().int().min(1).max(60).default(3),
});
export type ContextBudgetSettings = z.infer<typeof ContextBudgetSettingsSchema>;

export const AppSettingsSchema = z.object({
  timezone: z.string().default('Asia/Shanghai'),
  providers: z.array(ProviderConfigSchema).default([]),
  primarySlot: ModelSlotSchema.nullable().default(null),
  liteSlot: ModelSlotSchema.nullable().default(null),
  notifications: NotificationSettingsSchema.default({}),
  contextBudget: ContextBudgetSettingsSchema.default({}),
  tools: ToolsSettingsSchema.default(DEFAULT_TOOLS_SETTINGS),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  timezone: 'Asia/Shanghai',
  providers: [
    {
      id: 'openai-default',
      name: 'OpenAI 兼容接口',
      type: 'openai',
      apiKey: '',
      baseURL: 'https://api.openai.com/v1',
      defaultModel: 'gpt-6.3-astra',
      enabled: true,
    },
    {
      id: 'gemini-default',
      name: 'Google Gemini',
      type: 'gemini',
      apiKey: '',
      baseURL: '',
      defaultModel: 'gemini-3.8-flash',
      enabled: false,
    },
    {
      id: 'anthropic-default',
      name: 'Anthropic Claude',
      type: 'anthropic',
      apiKey: '',
      baseURL: '',
      defaultModel: 'claude-sonnet-5-5',
      enabled: false,
    },
  ],
  primarySlot: {
    providerId: 'openai-default',
    model: 'gpt-6.3-astra',
  },
  liteSlot: null,
  notifications: {
    inApp: true,
    browser: true,
    macos: true,
    webhookUrl: '',
    dndEnabled: false,
    dndStart: '23:00',
    dndEnd: '07:30',
  },
  contextBudget: {
    maxContextTokens: 24000,
    maxProfileTokens: 1000,
    recentTurnsToKeep: 8,
    sleepIdleMinutes: 3,
  },
  tools: DEFAULT_TOOLS_SETTINGS,
};
