import { z } from 'zod';

export const WebSearchProviderSchema = z.enum(['openai', 'tavily', 'brave', 'searxng', 'auto']);
export type WebSearchProvider = z.infer<typeof WebSearchProviderSchema>;

export const WebFetchModeSchema = z.enum(['auto', 'local', 'openai']);
export type WebFetchMode = z.infer<typeof WebFetchModeSchema>;

export const WebToolsSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  searchProvider: WebSearchProviderSchema.default('openai'),
  fetchMode: WebFetchModeSchema.default('auto'),
  // Independent OpenAI config dedicated to web_search & web_fetch
  openaiApiKey: z.string().default(''),
  openaiBaseUrl: z.string().default('https://api.openai.com/v1'),
  openaiModel: z.string().default('gpt-6.3-astra'),
  // Optional third-party search providers
  tavilyApiKey: z.string().default(''),
  braveApiKey: z.string().default(''),
  searxngBaseUrl: z.string().default(''),
  // Fetch options
  allowJinaReader: z.boolean().default(false),
  timeoutMs: z.number().int().min(3000).max(60000).default(15000),
  disabledTools: z.array(z.string()).default([]),
});
export type WebToolsSettings = z.infer<typeof WebToolsSettingsSchema>;

export const McpTransportSchema = z.enum(['stdio', 'http']);
export type McpTransport = z.infer<typeof McpTransportSchema>;

export const McpServerConfigSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(100),
  enabled: z.boolean().default(true),
  transport: McpTransportSchema,
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  env: z.record(z.string()).optional(),
  url: z.string().optional(),
  headers: z.record(z.string()).optional(),
  disabledTools: z.array(z.string()).default([]),
  timeoutMs: z.number().int().min(3000).max(120000).default(30000),
});
export type McpServerConfig = z.infer<typeof McpServerConfigSchema>;

export const ToolsSettingsSchema = z.object({
  web: WebToolsSettingsSchema.default({}),
  mcpServers: z.array(McpServerConfigSchema).default([]),
  disabledCoreTools: z.array(z.string()).default([]),
});
export type ToolsSettings = z.infer<typeof ToolsSettingsSchema>;

export const DEFAULT_WEB_TOOLS_SETTINGS: WebToolsSettings = {
  enabled: true,
  searchProvider: 'openai',
  fetchMode: 'auto',
  openaiApiKey: '',
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiModel: 'gpt-6.3-astra',
  tavilyApiKey: '',
  braveApiKey: '',
  searxngBaseUrl: '',
  allowJinaReader: false,
  timeoutMs: 15000,
  disabledTools: [],
};

export const DEFAULT_TOOLS_SETTINGS: ToolsSettings = {
  web: DEFAULT_WEB_TOOLS_SETTINGS,
  mcpServers: [],
  disabledCoreTools: [],
};

export interface ToolSummaryInfo {
  id: string;
  llmName: string;
  packId: string;
  source: 'core' | 'builtin_pack' | 'mcp';
  description: string;
  enabled: boolean;
  trustLevel: 'internal' | 'external';
  riskLevel: 'read' | 'write' | 'destructive';
}

export interface McpServerRuntimeStatus {
  id: string;
  name: string;
  enabled: boolean;
  transport: McpTransport;
  status: 'disconnected' | 'connecting' | 'connected' | 'error';
  lastError?: string;
  toolCount: number;
  tools: Array<{
    name: string;
    llmName: string;
    description: string;
    enabled: boolean;
  }>;
}
