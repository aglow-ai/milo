import type {
  AppSettings,
  ChatMessage,
  ChatStreamEvent,
  Conversation,
  CreateMemoryInput,
  CreateTriggerInput,
  Item,
  McpServerConfig,
  McpServerRuntimeStatus,
  Memory,
  ProfileEntry,
  ProfileSectionKey,
  ProviderConfig,
  ToolActionCard,
  ToolSummaryInfo,
  Trigger,
  TriggerAction,
  UpsertItemInput,
  UserProfileSection,
  WebToolsSettings,
} from '@milo/shared';

export interface RunningRunInfo {
  status: string;
  startedAt: number;
}

export interface ActiveRunSnapshot {
  conversationId: string;
  text: string;
  cards: ToolActionCard[];
  status: string;
  startedAt: number;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { message?: string }).message || `请求失败 (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export interface HealthInfo {
  ok: boolean;
  serverTime: number;
  timezone: string;
  hasConfiguredModel: boolean;
  primaryModel: {
    providerType: 'openai' | 'gemini' | 'anthropic';
    providerName: string;
    model: string;
  } | null;
}

export interface MemoryCounts {
  active: number;
  permanent: number;
  episodic: number;
  superseded: number;
}

export interface ToolsOverviewResponse {
  core: ToolSummaryInfo[];
  web: ToolSummaryInfo[];
  mcp: ToolSummaryInfo[];
  mcpServers: McpServerRuntimeStatus[];
  totalEnabled: number;
  directToolLimit: number;
  usesSearchToolsFallback: boolean;
  webSettings: WebToolsSettings;
  disabledCoreTools: string[];
  mcpConfigs: McpServerConfig[];
}

export interface WebSearchTestResult {
  ok: boolean;
  latencyMs: number;
  providerUsed?: string;
  summary?: string;
  results?: Array<{ title: string; url: string; snippet: string; publishedAt?: string }>;
  error?: string;
}

export const api = {
  // Health
  getHealth: () => requestJson<HealthInfo>('/api/health'),

  // Conversations
  listConversations: () =>
    requestJson<{
      conversations: Conversation[];
      runningRuns?: Record<string, RunningRunInfo>;
    }>('/api/conversations'),
  createConversation: (title?: string) =>
    requestJson<{ conversation: Conversation }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ title }),
    }),
  renameConversation: (id: string, title: string) =>
    requestJson<{ conversation: Conversation }>(`/api/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }),
  deleteConversation: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/conversations/${id}`, { method: 'DELETE' }),
  getMessages: (conversationId: string) =>
    requestJson<{
      conversation: Conversation;
      messages: ChatMessage[];
      activeRun: ActiveRunSnapshot | null;
    }>(`/api/conversations/${conversationId}/messages`),

  stopConversation: (conversationId: string) =>
    requestJson<{ ok: boolean; stopped: boolean }>(`/api/conversations/${conversationId}/stop`, {
      method: 'POST',
    }),

  async attachConversationStream(
    conversationId: string,
    onEvent: (event: ChatStreamEvent | { type: 'idle' }) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await fetch(`/api/conversations/${conversationId}/stream`, {
      method: 'GET',
      signal,
    });
    if (!res.ok || !res.body) {
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() ?? '';

      for (const chunk of chunks) {
        const dataLines = chunk
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim());
        if (dataLines.length === 0) continue;
        try {
          const parsed = JSON.parse(dataLines.join('\n')) as ChatStreamEvent | { type: 'idle' };
          onEvent(parsed);
        } catch {
          // Ignore malformed keepalive chunks
        }
      }
    }
  },

  async streamMessage(
    conversationId: string,
    content: string,
    onEvent: (event: ChatStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await fetch(`/api/conversations/${conversationId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
      signal,
    });
    if (!res.ok || !res.body) {
      const body = await res.json().catch(() => ({}));
      throw new Error((body as { message?: string }).message || `发送失败 (${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() ?? '';

      for (const chunk of chunks) {
        const dataLines = chunk
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim());
        if (dataLines.length === 0) continue;
        try {
          const parsed = JSON.parse(dataLines.join('\n')) as ChatStreamEvent;
          onEvent(parsed);
        } catch {
          // Ignore malformed keepalive chunks
        }
      }
    }
  },

  // Items
  listItems: (params?: { types?: string; status?: string; q?: string }) => {
    const sp = new URLSearchParams();
    if (params?.types) sp.set('types', params.types);
    if (params?.status) sp.set('status', params.status);
    if (params?.q) sp.set('q', params.q);
    const qs = sp.toString();
    return requestJson<{ items: Item[] }>(`/api/items${qs ? `?${qs}` : ''}`);
  },
  createItem: (input: UpsertItemInput) =>
    requestJson<{ item: Item; created: boolean }>('/api/items', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateItem: (id: string, patch: Partial<UpsertItemInput>) =>
    requestJson<{ item: Item }>(`/api/items/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteItem: (id: string, hard = false) =>
    requestJson<{ ok: boolean }>(`/api/items/${id}${hard ? '?hard=true' : ''}`, {
      method: 'DELETE',
    }),

  // Triggers
  listTriggers: (status?: string) =>
    requestJson<{ triggers: Trigger[] }>(
      `/api/triggers${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  createTrigger: (input: CreateTriggerInput) =>
    requestJson<{ trigger: Trigger }>('/api/triggers', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  actOnTrigger: (id: string, action: TriggerAction) =>
    requestJson<{ trigger: Trigger }>(`/api/triggers/${id}/action`, {
      method: 'POST',
      body: JSON.stringify(action),
    }),
  deleteTrigger: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/triggers/${id}`, { method: 'DELETE' }),

  // Profile & Memories
  getProfile: () =>
    requestJson<{
      sections: UserProfileSection[];
      markdown: string;
      tokenEstimate: number;
      maxTokens: number;
    }>('/api/profile'),
  updateProfileSection: (section: ProfileSectionKey, entries: ProfileEntry[]) =>
    requestJson<{ section: UserProfileSection }>(`/api/profile/${encodeURIComponent(section)}`, {
      method: 'PATCH',
      body: JSON.stringify({ entries }),
    }),
  renameProfileSection: (section: ProfileSectionKey, nextSection: ProfileSectionKey) =>
    requestJson<{ section: UserProfileSection }>(
      `/api/profile/${encodeURIComponent(section)}/rename`,
      {
        method: 'POST',
        body: JSON.stringify({ nextSection }),
      },
    ),
  deleteProfileSection: (section: ProfileSectionKey) =>
    requestJson<{ ok: boolean }>(`/api/profile/${encodeURIComponent(section)}`, {
      method: 'DELETE',
    }),
  listMemories: (params?: {
    status?: string;
    category?: string;
    ttl_kind?: 'permanent' | 'episodic';
    q?: string;
    limit?: number;
    offset?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params?.status) sp.set('status', params.status);
    if (params?.category) sp.set('category', params.category);
    if (params?.ttl_kind) sp.set('ttl_kind', params.ttl_kind);
    if (params?.q) sp.set('q', params.q);
    if (params?.limit !== undefined) sp.set('limit', String(params.limit));
    if (params?.offset !== undefined) sp.set('offset', String(params.offset));
    const qs = sp.toString();
    return requestJson<{
      memories: Memory[];
      total: number;
      hasMore: boolean;
      counts: MemoryCounts;
    }>(`/api/memories${qs ? `?${qs}` : ''}`);
  },
  createMemory: (input: CreateMemoryInput) =>
    requestJson<{ memory: Memory }>('/api/memories', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateMemory: (
    id: string,
    patch: Partial<{ category: Memory['category']; content: string; importance: number }>,
  ) =>
    requestJson<{ memory: Memory }>(`/api/memories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteMemory: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/memories/${id}`, { method: 'DELETE' }),
  consolidateMemories: (conversationId?: string) =>
    requestJson<{
      results: Array<{
        conversationId: string;
        added: number;
        updated: number;
        superseded: number;
        profileUpdated: boolean;
      }>;
    }>('/api/memories/consolidate', {
      method: 'POST',
      body: JSON.stringify({ conversationId }),
    }),

  // Settings
  getSettings: () =>
    requestJson<{ settings: AppSettings; hasConfiguredModel: boolean }>('/api/settings'),
  updateSettings: (patch: Partial<AppSettings>) =>
    requestJson<{ settings: AppSettings; hasConfiguredModel: boolean }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  testLLM: (provider: ProviderConfig, model?: string) =>
    requestJson<{ ok: boolean; latencyMs: number; reply?: string; error?: string }>(
      '/api/settings/test-llm',
      {
        method: 'POST',
        body: JSON.stringify({ provider, model }),
      },
    ),
  testNotify: () =>
    requestJson<{ ok: boolean; channels: string[] }>('/api/settings/test-notify', {
      method: 'POST',
    }),

  // Tools & MCP
  getTools: () => requestJson<ToolsOverviewResponse>('/api/tools'),
  testWebSearch: (web: WebToolsSettings, query?: string) =>
    requestJson<WebSearchTestResult>('/api/tools/web/test', {
      method: 'POST',
      body: JSON.stringify({ web, query }),
    }),
  listMcpServers: () =>
    requestJson<{ servers: McpServerConfig[]; statuses: McpServerRuntimeStatus[] }>(
      '/api/mcp/servers',
    ),
  addMcpServer: (payload: McpServerConfig | { rawJson: string }) =>
    requestJson<{
      added: McpServerConfig[];
      servers: McpServerConfig[];
      statuses: McpServerRuntimeStatus[];
    }>('/api/mcp/servers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMcpServer: (id: string, patch: Partial<McpServerConfig>) =>
    requestJson<{
      server: McpServerConfig;
      status: McpServerRuntimeStatus | null;
      statuses: McpServerRuntimeStatus[];
    }>(`/api/mcp/servers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteMcpServer: (id: string) =>
    requestJson<{ ok: boolean; statuses: McpServerRuntimeStatus[] }>(
      `/api/mcp/servers/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),
  reconnectMcpServer: (id: string) =>
    requestJson<{
      status: McpServerRuntimeStatus | null;
      statuses: McpServerRuntimeStatus[];
    }>(`/api/mcp/servers/${encodeURIComponent(id)}/reconnect`, {
      method: 'POST',
    }),
};
