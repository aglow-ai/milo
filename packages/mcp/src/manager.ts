import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  estimateTokens,
  type McpServerConfig,
  type McpServerRuntimeStatus,
} from '@milo/shared';
import { buildIsolatedChildEnv, sanitizeMcpToolName } from './env.js';

export interface McpDiscoveredTool {
  serverId: string;
  serverName: string;
  name: string;
  llmName: string;
  description: string;
  inputSchema: Record<string, unknown>;
  enabled: boolean;
}

export interface McpToolCallResult {
  text: string;
  isError: boolean;
  truncated: boolean;
}

interface ServerRuntimeEntry {
  config: McpServerConfig;
  fingerprint: string;
  client: Client | null;
  transport: StdioClientTransport | StreamableHTTPClientTransport | null;
  status: McpServerRuntimeStatus['status'];
  lastError?: string;
  tools: McpDiscoveredTool[];
}

const MAX_TOOL_OUTPUT_TOKENS = 2500;
const MAX_TOOL_OUTPUT_CHARS = 8500;

function computeConnectionFingerprint(config: McpServerConfig): string {
  return JSON.stringify({
    transport: config.transport,
    command: config.command ?? '',
    args: config.args ?? [],
    env: config.env ?? {},
    url: config.url ?? '',
    headers: config.headers ?? {},
    timeoutMs: config.timeoutMs,
  });
}

function normalizeJsonSchema(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    if (obj.type === 'object') {
      return {
        ...obj,
        properties:
          obj.properties && typeof obj.properties === 'object' ? obj.properties : {},
      };
    }
    return {
      type: 'object',
      properties:
        obj.properties && typeof obj.properties === 'object' ? obj.properties : {},
      ...(Array.isArray(obj.required) ? { required: obj.required } : {}),
    };
  }
  return { type: 'object', properties: {} };
}

function formatMcpContent(rawResult: unknown): { text: string; isError: boolean; truncated: boolean } {
  const result = (rawResult ?? {}) as {
    isError?: boolean;
    content?: Array<Record<string, unknown>>;
    structuredContent?: unknown;
  };
  const isError = Boolean(result.isError);
  const parts: string[] = [];

  if (Array.isArray(result.content)) {
    for (const block of result.content) {
      if (!block || typeof block !== 'object') continue;
      if (block.type === 'text' && typeof block.text === 'string') {
        parts.push(block.text);
      } else if (block.type === 'resource' && block.resource && typeof block.resource === 'object') {
        const res = block.resource as Record<string, unknown>;
        if (typeof res.text === 'string') {
          parts.push(res.text);
        } else if (typeof res.uri === 'string') {
          parts.push(`[Resource: ${res.uri}]`);
        }
      } else if (block.type === 'image') {
        const mime = typeof block.mimeType === 'string' ? block.mimeType : 'image/*';
        parts.push(`[Image content (${mime}) omitted]`);
      } else {
        parts.push(JSON.stringify(block));
      }
    }
  } else if (result.structuredContent !== undefined) {
    parts.push(JSON.stringify(result.structuredContent, null, 2));
  } else if (typeof rawResult === 'string') {
    parts.push(rawResult);
  } else {
    parts.push(JSON.stringify(rawResult));
  }

  let text = parts.join('\n\n').trim() || '(MCP 工具返回了空结果)';
  let truncated = false;

  if (text.length > MAX_TOOL_OUTPUT_CHARS || estimateTokens(text) > MAX_TOOL_OUTPUT_TOKENS) {
    truncated = true;
    // Trim conservatively to stay within ~2,500 tokens
    let sliceLen = Math.min(text.length, MAX_TOOL_OUTPUT_CHARS);
    while (sliceLen > 400 && estimateTokens(text.slice(0, sliceLen)) > MAX_TOOL_OUTPUT_TOKENS) {
      sliceLen = Math.floor(sliceLen * 0.8);
    }
    text = `${text.slice(0, sliceLen).trimEnd()}\n\n...[MCP 输出过长，已截断以保护上下文预算]`;
  }

  return { text, isError, truncated };
}

export class McpHostManager {
  private readonly servers = new Map<string, ServerRuntimeEntry>();

  async syncServers(configs: McpServerConfig[]): Promise<void> {
    const nextIds = new Set(configs.map((c) => c.id));

    // Close removed servers
    for (const [id] of this.servers) {
      if (!nextIds.has(id)) {
        await this.disconnectEntry(id);
        this.servers.delete(id);
      }
    }

    // Reconcile each configured server in parallel (fault-isolated per server)
    await Promise.all(
      configs.map(async (config) => {
        const existing = this.servers.get(config.id);
        const fingerprint = computeConnectionFingerprint(config);

        if (!config.enabled) {
          if (existing) {
            await this.disconnectEntry(config.id);
            existing.config = config;
            existing.fingerprint = fingerprint;
            existing.status = 'disconnected';
            existing.lastError = undefined;
            existing.tools = existing.tools.map((t) => ({ ...t, enabled: false }));
          } else {
            this.servers.set(config.id, {
              config,
              fingerprint,
              client: null,
              transport: null,
              status: 'disconnected',
              tools: [],
            });
          }
          return;
        }

        // Already connected with identical transport config -> only update metadata/disabledTools
        if (existing && existing.status === 'connected' && existing.fingerprint === fingerprint) {
          existing.config = config;
          const disabledSet = new Set(config.disabledTools ?? []);
          existing.tools = existing.tools.map((t) => ({
            ...t,
            serverName: config.name,
            enabled: !disabledSet.has(t.name) && !disabledSet.has(t.llmName),
          }));
          return;
        }

        // Connect or reconnect
        if (existing) {
          await this.disconnectEntry(config.id);
        }

        const entry: ServerRuntimeEntry = {
          config,
          fingerprint,
          client: null,
          transport: null,
          status: 'connecting',
          tools: [],
        };
        this.servers.set(config.id, entry);
        await this.connectEntry(entry);
      }),
    );
  }

  async reconnect(serverId: string): Promise<McpServerRuntimeStatus | null> {
    const entry = this.servers.get(serverId);
    if (!entry) return null;

    await this.disconnectEntry(serverId);
    if (!entry.config.enabled) {
      entry.status = 'disconnected';
      entry.lastError = undefined;
      return this.toRuntimeStatus(entry);
    }

    entry.status = 'connecting';
    entry.lastError = undefined;
    await this.connectEntry(entry);
    return this.toRuntimeStatus(entry);
  }

  getStatuses(): McpServerRuntimeStatus[] {
    return Array.from(this.servers.values()).map((entry) => this.toRuntimeStatus(entry));
  }

  getStatus(serverId: string): McpServerRuntimeStatus | null {
    const entry = this.servers.get(serverId);
    return entry ? this.toRuntimeStatus(entry) : null;
  }

  getDiscoveredTools(options?: { onlyEnabled?: boolean }): McpDiscoveredTool[] {
    const onlyEnabled = options?.onlyEnabled ?? false;
    const out: McpDiscoveredTool[] = [];

    for (const entry of this.servers.values()) {
      if (onlyEnabled && (!entry.config.enabled || entry.status !== 'connected')) {
        continue;
      }
      for (const tool of entry.tools) {
        if (onlyEnabled && !tool.enabled) continue;
        out.push(tool);
      }
    }
    return out;
  }

  async callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    timeoutMs?: number,
  ): Promise<McpToolCallResult> {
    const entry = this.servers.get(serverId);
    if (!entry) {
      return {
        text: `未找到 MCP 服务器 "${serverId}"`,
        isError: true,
        truncated: false,
      };
    }

    if (!entry.config.enabled) {
      return {
        text: `MCP 服务器 "${entry.config.name}" 当前已停用`,
        isError: true,
        truncated: false,
      };
    }

    if (entry.status !== 'connected' || !entry.client) {
      // Try one lazy reconnect
      await this.connectEntry(entry);
      if (entry.status !== 'connected' || !entry.client) {
        return {
          text: `MCP 服务器 "${entry.config.name}" 未连接：${entry.lastError ?? '连接失败'}`,
          isError: true,
          truncated: false,
        };
      }
    }

    const effectiveTimeout = timeoutMs ?? entry.config.timeoutMs ?? 30000;
    try {
      const raw = await entry.client.callTool(
        {
          name: toolName,
          arguments: args,
        },
        undefined,
        { timeout: effectiveTimeout },
      );
      return formatMcpContent(raw);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        text: `MCP 工具 ${entry.config.name}/${toolName} 执行失败：${msg}`,
        isError: true,
        truncated: false,
      };
    }
  }

  async closeAll(): Promise<void> {
    const ids = Array.from(this.servers.keys());
    await Promise.all(ids.map((id) => this.disconnectEntry(id)));
  }

  private async connectEntry(entry: ServerRuntimeEntry): Promise<void> {
    const { config } = entry;
    let transport: StdioClientTransport | StreamableHTTPClientTransport | null = null;
    let client: Client | null = null;

    try {
      if (config.transport === 'stdio') {
        if (!config.command || !config.command.trim()) {
          throw new Error('stdio 模式缺少 command 配置');
        }
        transport = new StdioClientTransport({
          command: config.command.trim(),
          args: config.args ?? [],
          env: buildIsolatedChildEnv(config.env),
          stderr: 'pipe',
        });
      } else {
        if (!config.url || !config.url.trim()) {
          throw new Error('http 模式缺少 url 配置');
        }
        const endpoint = new URL(config.url.trim());
        transport = new StreamableHTTPClientTransport(endpoint, {
          requestInit:
            config.headers && Object.keys(config.headers).length > 0
              ? { headers: config.headers }
              : undefined,
        });
      }

      client = new Client(
        {
          name: 'milo-assistant',
          version: '0.1.0',
        },
        {
          capabilities: {},
        },
      );

      await client.connect(transport, { timeout: config.timeoutMs });

      const listed = await client.listTools(undefined, { timeout: config.timeoutMs });
      const disabledSet = new Set(config.disabledTools ?? []);

      entry.client = client;
      entry.transport = transport;
      entry.status = 'connected';
      entry.lastError = undefined;
      entry.tools = (listed.tools ?? []).map((t) => {
        const llmName = sanitizeMcpToolName(config.id, t.name);
        return {
          serverId: config.id,
          serverName: config.name,
          name: t.name,
          llmName,
          description: t.description?.trim() || `MCP 工具 ${config.name}/${t.name}`,
          inputSchema: normalizeJsonSchema(t.inputSchema),
          enabled: !disabledSet.has(t.name) && !disabledSet.has(llmName),
        };
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      entry.status = 'error';
      entry.lastError = msg;
      entry.tools = [];
      try {
        await client?.close();
      } catch {
        // ignore close errors
      }
      try {
        await transport?.close();
      } catch {
        // ignore close errors
      }
      entry.client = null;
      entry.transport = null;
    }
  }

  private async disconnectEntry(serverId: string): Promise<void> {
    const entry = this.servers.get(serverId);
    if (!entry) return;

    const client = entry.client;
    const transport = entry.transport;
    entry.client = null;
    entry.transport = null;

    if (client) {
      try {
        await client.close();
      } catch {
        // ignore
      }
    }
    if (transport) {
      try {
        await transport.close();
      } catch {
        // ignore
      }
    }
  }

  private toRuntimeStatus(entry: ServerRuntimeEntry): McpServerRuntimeStatus {
    return {
      id: entry.config.id,
      name: entry.config.name,
      enabled: entry.config.enabled,
      transport: entry.config.transport,
      status: entry.status,
      lastError: entry.lastError,
      toolCount: entry.tools.length,
      tools: entry.tools.map((t) => ({
        name: t.name,
        llmName: t.llmName,
        description: t.description,
        enabled: t.enabled,
      })),
    };
  }
}
