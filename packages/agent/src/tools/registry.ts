import { z } from 'zod';
import type { UnifiedToolDefinition } from '@milo/llm';
import type { McpDiscoveredTool, McpHostManager } from '@milo/mcp';
import {
  type AppSettings,
  type McpServerRuntimeStatus,
  type ToolSummaryInfo,
  type WebToolsSettings,
  generateId,
  truncateToTokenBudget,
} from '@milo/shared';
import { WebFetchEngine, WebSearchEngine } from '@milo/web-tools';
import {
  BUILTIN_TOOL_DEFINITIONS,
  type ToolContext,
  type ToolExecutionResult,
  executeBuiltinTool,
} from './builtin.js';

export const DIRECT_TOOL_LIMIT = 20;

const CORE_RISK_MAP: Record<string, 'read' | 'write' | 'destructive'> = {
  upsert_item: 'write',
  query_items: 'read',
  delete_item: 'destructive',
  link_items: 'write',
  schedule_trigger: 'write',
  manage_trigger: 'write',
  list_triggers: 'read',
  deep_recall: 'read',
  remember: 'write',
  forget: 'destructive',
};

const CORE_STATUS_LABELS: Record<string, string> = {
  upsert_item: '正在保存日程 / 任务...',
  query_items: '正在查询你的日程与待办...',
  delete_item: '正在取消事项...',
  link_items: '正在关联条目...',
  schedule_trigger: '正在设定提醒触发器...',
  manage_trigger: '正在更新提醒状态...',
  list_triggers: '正在查看提醒列表...',
  deep_recall: '正在执行 SAG-Mem 多跳回忆...',
  remember: '正在写入长期记忆...',
  forget: '正在遗忘相关记忆...',
  web_search: '正在联网搜索最新信息...',
  web_fetch: '正在读取网页正文...',
  search_tools: '正在检索已启用的外部工具...',
  call_tool: '正在调用外部扩展工具...',
};

export const WEB_TOOL_DEFINITIONS: UnifiedToolDefinition[] = [
  {
    name: 'web_search',
    description:
      '联网搜索实时信息、新闻、技术文档、天气、价格或任何知识截止日期之后的事实。返回摘要与带来源 URL 的引用列表。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '简洁明确的搜索关键词或问题' },
        max_results: { type: 'integer', description: '最多返回条数（1-8，默认 5）' },
        recency_days: { type: 'integer', description: '可选，限定最近多少天内的结果（如 7 或 30）' },
      },
      required: ['query'],
    },
  },
  {
    name: 'web_fetch',
    description:
      '抓取并提取指定网页 URL 的核心正文（自动转为干净 Markdown 并保护上下文预算）。当用户发送链接或需要深入阅读搜索结果中的某一页时使用。',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '需要读取的完整 http/https 网址' },
        focus_query: { type: 'string', description: '可选，当网页很长时指定希望聚焦提取的主题或问题' },
      },
      required: ['url'],
    },
  },
];

const SEARCH_TOOLS_DEF: UnifiedToolDefinition = {
  name: 'search_tools',
  description:
    '按关键词搜索当前已连接的外部 MCP 扩展工具，返回工具名称、说明及完整参数 Schema。查到目标工具后请使用 call_tool 调用。',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: '要查找的能力或服务关键词，如 github、notion、issue、database' },
      limit: { type: 'integer', description: '最多返回工具数（默认 6，最大 15）' },
    },
    required: ['query'],
  },
};

const CALL_TOOL_DEF: UnifiedToolDefinition = {
  name: 'call_tool',
  description:
    '调用通过 search_tools 检索到的外部 MCP 扩展工具。name 必须为完整的工具标识（如 mcp__github__create_issue）。',
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: '完整工具名（llmName）' },
      arguments: { type: 'object', description: '传给目标工具的 JSON 参数对象' },
    },
    required: ['name', 'arguments'],
  },
};

export function wrapUntrustedExternalContent(
  content: string,
  source: string,
  origin: string,
): string {
  const safeOrigin = origin.replace(/["<>]/g, '');
  return `<untrusted_external_content source="${source}" origin="${safeOrigin}">\n${content}\n</untrusted_external_content>`;
}

function scoreToolMatch(tool: McpDiscoveredTool, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const terms = q.split(/[\s,，/._-]+/).filter(Boolean);
  const haystack = `${tool.serverId} ${tool.serverName} ${tool.name} ${tool.llmName} ${tool.description}`.toLowerCase();
  let score = 0;
  if (haystack.includes(q)) score += 6;
  for (const term of terms) {
    if (tool.name.toLowerCase().includes(term)) score += 4;
    else if (tool.serverName.toLowerCase().includes(term) || tool.serverId.toLowerCase().includes(term)) score += 3;
    else if (tool.description.toLowerCase().includes(term)) score += 2;
  }
  return score;
}

export interface ToolRegistryOptions {
  mcpManager?: McpHostManager;
  webSearchEngine?: WebSearchEngine;
  webFetchEngine?: WebFetchEngine;
  directToolLimit?: number;
}

export class ToolRegistry {
  public readonly webSearch: WebSearchEngine;
  public readonly webFetch: WebFetchEngine;
  public readonly mcpManager?: McpHostManager;
  private readonly directToolLimit: number;

  constructor(
    private readonly getSettings: () => AppSettings,
    options?: ToolRegistryOptions,
  ) {
    this.mcpManager = options?.mcpManager;
    this.webSearch = options?.webSearchEngine ?? new WebSearchEngine();
    this.webFetch = options?.webFetchEngine ?? new WebFetchEngine();
    this.directToolLimit = options?.directToolLimit ?? DIRECT_TOOL_LIMIT;
  }

  getStatusLabel(toolName: string): string {
    if (CORE_STATUS_LABELS[toolName]) return CORE_STATUS_LABELS[toolName];
    const mcp = this.findMcpToolByLlmName(toolName);
    if (mcp) {
      return `正在调用 ${mcp.serverName} · ${mcp.name}...`;
    }
    return `正在执行 ${toolName}...`;
  }

  /**
   * Returns a stable, KV-Cache-friendly tool list for the current turn.
   * When active tools <= directToolLimit (default 20), all enabled tools are injected directly.
   * When active tools > directToolLimit, top-level definitions remain immutable (core + web +
   * static search_tools & call_tool meta-tools) so Prompt Prefix Cache is never invalidated.
   */
  getActiveDefinitions(): UnifiedToolDefinition[] {
    const settings = this.getSettings();
    const core = this.getEnabledCoreDefinitions(settings);
    const web = this.getEnabledWebDefinitions(settings);
    const mcpTools = this.mcpManager?.getDiscoveredTools({ onlyEnabled: true }) ?? [];

    const total = core.length + web.length + mcpTools.length;
    if (total <= this.directToolLimit) {
      const mcpDefs: UnifiedToolDefinition[] = mcpTools
        .slice()
        .sort((a, b) => a.llmName.localeCompare(b.llmName))
        .map((t) => ({
          name: t.llmName,
          description: `[MCP:${t.serverName}] ${t.description}`,
          parameters: t.inputSchema,
        }));
      return [...core, ...web, ...mcpDefs];
    }

    // Over threshold: keep top-level tools immutable & delegate MCP discovery to search_tools + call_tool
    return [...core, ...web, SEARCH_TOOLS_DEF, CALL_TOOL_DEF];
  }

  listSummary(): {
    core: ToolSummaryInfo[];
    web: ToolSummaryInfo[];
    mcp: ToolSummaryInfo[];
    mcpServers: McpServerRuntimeStatus[];
    totalEnabled: number;
    directToolLimit: number;
    usesSearchToolsFallback: boolean;
  } {
    const settings = this.getSettings();
    const disabledCore = new Set(settings.tools.disabledCoreTools ?? []);
    const webSettings = settings.tools.web;
    const disabledWeb = new Set(webSettings.disabledTools ?? []);

    const core: ToolSummaryInfo[] = BUILTIN_TOOL_DEFINITIONS.map((def) => ({
      id: `core:${def.name}`,
      llmName: def.name,
      packId: 'core',
      source: 'core',
      description: def.description,
      enabled: !disabledCore.has(def.name),
      trustLevel: 'internal',
      riskLevel: CORE_RISK_MAP[def.name] ?? 'read',
    }));

    const web: ToolSummaryInfo[] = WEB_TOOL_DEFINITIONS.map((def) => ({
      id: `web:${def.name}`,
      llmName: def.name,
      packId: 'web',
      source: 'builtin_pack',
      description: def.description,
      enabled: webSettings.enabled && !disabledWeb.has(def.name),
      trustLevel: 'external',
      riskLevel: 'read',
    }));

    const mcpServers = this.mcpManager?.getStatuses() ?? [];
    const discovered = this.mcpManager?.getDiscoveredTools({ onlyEnabled: false }) ?? [];
    const connectedIds = new Set(
      mcpServers.filter((s) => s.enabled && s.status === 'connected').map((s) => s.id),
    );

    const mcp: ToolSummaryInfo[] = discovered.map((t) => ({
      id: `mcp:${t.serverId}:${t.name}`,
      llmName: t.llmName,
      packId: `mcp:${t.serverId}`,
      source: 'mcp',
      description: t.description,
      enabled: connectedIds.has(t.serverId) && t.enabled,
      trustLevel: 'external',
      riskLevel: 'write',
    }));

    const totalEnabled =
      core.filter((t) => t.enabled).length +
      web.filter((t) => t.enabled).length +
      mcp.filter((t) => t.enabled).length;

    return {
      core,
      web,
      mcp,
      mcpServers,
      totalEnabled,
      directToolLimit: this.directToolLimit,
      usesSearchToolsFallback: totalEnabled > this.directToolLimit,
    };
  }

  async testWebSearch(web: WebToolsSettings, query: string): Promise<{
    ok: boolean;
    latencyMs: number;
    providerUsed?: string;
    summary?: string;
    results?: Array<{ title: string; url: string; snippet: string; publishedAt?: string }>;
    error?: string;
  }> {
    const start = Date.now();
    try {
      const freshEngine = new WebSearchEngine();
      const res = await freshEngine.search(
        { query: query.trim() || 'latest AI news', maxResults: 4 },
        web,
        this.getSettings(),
      );
      return {
        ok: true,
        latencyMs: Date.now() - start,
        providerUsed: res.providerUsed,
        summary: res.summary,
        results: res.results,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async executeTool(
    name: string,
    rawArgs: string,
    ctx: ToolContext,
  ): Promise<ToolExecutionResult> {
    const settings = ctx.settings;

    // 1. Static meta-tools for KV-Cache-safe large toolsets
    if (name === 'search_tools') {
      return this.executeSearchTools(rawArgs);
    }
    if (name === 'call_tool') {
      return this.executeCallTool(rawArgs, ctx);
    }

    // 2. Core primitive tools
    if (BUILTIN_TOOL_DEFINITIONS.some((d) => d.name === name)) {
      if ((settings.tools.disabledCoreTools ?? []).includes(name)) {
        return { output: JSON.stringify({ ok: false, error: `工具 ${name} 已被用户禁用` }) };
      }
      return executeBuiltinTool(name, rawArgs, ctx);
    }

    // 3. Built-in Web Pack (web_search, web_fetch)
    if (name === 'web_search') {
      return this.executeWebSearch(rawArgs, settings);
    }
    if (name === 'web_fetch') {
      return this.executeWebFetch(rawArgs, settings);
    }

    // 4. External MCP tools
    const mcpTool = this.findMcpToolByLlmName(name);
    if (mcpTool) {
      return this.executeMcpTool(mcpTool, rawArgs);
    }

    return { output: JSON.stringify({ ok: false, error: `未知或未启用的工具：${name}` }) };
  }

  private getEnabledCoreDefinitions(settings: AppSettings): UnifiedToolDefinition[] {
    const disabled = new Set(settings.tools.disabledCoreTools ?? []);
    return BUILTIN_TOOL_DEFINITIONS.filter((d) => !disabled.has(d.name));
  }

  private getEnabledWebDefinitions(settings: AppSettings): UnifiedToolDefinition[] {
    const web = settings.tools.web;
    if (!web?.enabled) return [];
    const disabled = new Set(web.disabledTools ?? []);
    return WEB_TOOL_DEFINITIONS.filter((d) => !disabled.has(d.name));
  }

  private findMcpToolByLlmName(llmName: string): McpDiscoveredTool | undefined {
    const tools = this.mcpManager?.getDiscoveredTools({ onlyEnabled: false }) ?? [];
    return tools.find((t) => t.llmName === llmName);
  }

  private executeSearchTools(rawArgs: string): ToolExecutionResult {
    let args: Record<string, unknown>;
    try {
      args = JSON.parse(rawArgs || '{}') as Record<string, unknown>;
    } catch {
      return { output: JSON.stringify({ ok: false, error: 'search_tools 参数不是合法 JSON' }) };
    }

    const parsed = z
      .object({
        query: z.string().default(''),
        limit: z.number().int().min(1).max(15).default(6),
      })
      .safeParse(args);

    if (!parsed.success) {
      return { output: JSON.stringify({ ok: false, error: 'search_tools 参数无效' }) };
    }

    const enabledMcp = this.mcpManager?.getDiscoveredTools({ onlyEnabled: true }) ?? [];
    const ranked = enabledMcp
      .map((tool) => ({ tool, score: scoreToolMatch(tool, parsed.data.query) }))
      .filter((item) => !parsed.data.query.trim() || item.score > 0)
      .sort((a, b) => b.score - a.score || a.tool.llmName.localeCompare(b.tool.llmName))
      .slice(0, parsed.data.limit);

    const payload = {
      ok: true,
      matchedCount: ranked.length,
      totalAvailableMcpTools: enabledMcp.length,
      tools: ranked.map(({ tool }) => ({
        name: tool.llmName,
        server: tool.serverName,
        description: tool.description,
        parameters: tool.inputSchema,
      })),
    };

    const { text } = truncateToTokenBudget(JSON.stringify(payload), 2200);
    return { output: text };
  }

  private async executeCallTool(rawArgs: string, ctx: ToolContext): Promise<ToolExecutionResult> {
    let args: Record<string, unknown>;
    try {
      args = JSON.parse(rawArgs || '{}') as Record<string, unknown>;
    } catch {
      return { output: JSON.stringify({ ok: false, error: 'call_tool 参数不是合法 JSON' }) };
    }

    const parsed = z
      .object({
        name: z.string().min(1),
        arguments: z.record(z.unknown()).default({}),
      })
      .safeParse(args);

    if (!parsed.success) {
      return { output: JSON.stringify({ ok: false, error: 'call_tool 需要提供 name 和 arguments 对象' }) };
    }

    if (parsed.data.name === 'call_tool' || parsed.data.name === 'search_tools') {
      return { output: JSON.stringify({ ok: false, error: '不允许递归调用元工具' }) };
    }

    return this.executeTool(parsed.data.name, JSON.stringify(parsed.data.arguments), ctx);
  }

  private async executeWebSearch(rawArgs: string, settings: AppSettings): Promise<ToolExecutionResult> {
    const web = settings.tools.web;
    if (!web?.enabled || (web.disabledTools ?? []).includes('web_search')) {
      return { output: JSON.stringify({ ok: false, error: 'web_search 当前已禁用，可在「设置 → 工具与 MCP」中开启' }) };
    }

    let args: Record<string, unknown>;
    try {
      args = JSON.parse(rawArgs || '{}') as Record<string, unknown>;
    } catch {
      return { output: JSON.stringify({ ok: false, error: 'web_search 参数不是合法 JSON' }) };
    }

    const parsed = z
      .object({
        query: z.string().min(1),
        max_results: z.number().int().min(1).max(8).optional(),
        recency_days: z.number().int().min(1).max(3650).optional(),
      })
      .safeParse(args);

    if (!parsed.success) {
      return { output: JSON.stringify({ ok: false, error: 'web_search 缺少有效的 query 参数' }) };
    }

    try {
      const res = await this.webSearch.search(
        {
          query: parsed.data.query,
          maxResults: parsed.data.max_results ?? 5,
          recencyDays: parsed.data.recency_days,
        },
        web,
        settings,
      );

      const lines: string[] = [];
      if (res.summary) {
        lines.push(`摘要：\n${res.summary}`);
      }
      if (res.results.length > 0) {
        lines.push(
          '参考来源：\n' +
            res.results
              .map(
                (r, idx) =>
                  `${idx + 1}. ${r.title}\n   URL: ${r.url}${r.snippet ? `\n   摘录: ${r.snippet}` : ''}`,
              )
              .join('\n'),
        );
      }

      const rawBody = truncateToTokenBudget(lines.join('\n\n') || '未找到相关结果。', 2200).text;
      const wrapped = wrapUntrustedExternalContent(rawBody, 'web_search', res.providerUsed);

      const providerNames: Record<string, string> = {
        openai: 'OpenAI Web Search',
        tavily: 'Tavily',
        brave: 'Brave Search',
        searxng: 'SearXNG',
      };

      return {
        output: wrapped,
        card: {
          id: generateId('card'),
          tool: 'web_search',
          action: 'searched',
          entityKind: 'web_search',
          title: parsed.data.query,
          subtitle: `${providerNames[res.providerUsed] ?? res.providerUsed} · ${res.results.length} 条引用${res.cached ? '（缓存）' : ''}`,
          meta: {
            providerUsed: res.providerUsed,
            cached: Boolean(res.cached),
            citations: res.results,
          },
        },
      };
    } catch (err) {
      return {
        output: JSON.stringify({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      };
    }
  }

  private async executeWebFetch(rawArgs: string, settings: AppSettings): Promise<ToolExecutionResult> {
    const web = settings.tools.web;
    if (!web?.enabled || (web.disabledTools ?? []).includes('web_fetch')) {
      return { output: JSON.stringify({ ok: false, error: 'web_fetch 当前已禁用，可在「设置 → 工具与 MCP」中开启' }) };
    }

    let args: Record<string, unknown>;
    try {
      args = JSON.parse(rawArgs || '{}') as Record<string, unknown>;
    } catch {
      return { output: JSON.stringify({ ok: false, error: 'web_fetch 参数不是合法 JSON' }) };
    }

    const parsed = z
      .object({
        url: z.string().url(),
        focus_query: z.string().optional(),
      })
      .safeParse(args);

    if (!parsed.success) {
      return { output: JSON.stringify({ ok: false, error: 'web_fetch 需要合法的 http/https URL' }) };
    }

    try {
      const res = await this.webFetch.fetchPage(
        {
          url: parsed.data.url,
          focusQuery: parsed.data.focus_query,
        },
        web,
        settings,
      );

      const header = `标题：${res.title}\n网址：${res.finalUrl}\n模式：${res.modeUsed}\n\n`;
      const wrapped = wrapUntrustedExternalContent(
        `${header}${res.content}`,
        'web_fetch',
        res.finalUrl,
      );

      return {
        output: wrapped,
        card: {
          id: generateId('card'),
          tool: 'web_fetch',
          action: 'fetched',
          entityKind: 'web_fetch',
          title: res.title,
          subtitle: `${res.domain} · 约 ${res.tokenEstimate} tokens${res.cached ? '（缓存）' : ''}`,
          meta: {
            url: res.finalUrl,
            domain: res.domain,
            modeUsed: res.modeUsed,
            truncated: res.truncated,
            contentPreview: res.content.slice(0, 1500),
          },
        },
      };
    } catch (err) {
      return {
        output: JSON.stringify({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
      };
    }
  }

  private async executeMcpTool(
    tool: McpDiscoveredTool,
    rawArgs: string,
  ): Promise<ToolExecutionResult> {
    if (!this.mcpManager) {
      return { output: JSON.stringify({ ok: false, error: 'MCP Host 管理器未初始化' }) };
    }
    if (!tool.enabled) {
      return { output: JSON.stringify({ ok: false, error: `MCP 工具 ${tool.llmName} 当前已禁用` }) };
    }

    let args: Record<string, unknown>;
    try {
      args = JSON.parse(rawArgs || '{}') as Record<string, unknown>;
    } catch {
      return { output: JSON.stringify({ ok: false, error: 'MCP 工具参数不是合法 JSON' }) };
    }

    const res = await this.mcpManager.callTool(tool.serverId, tool.name, args);
    const wrapped = wrapUntrustedExternalContent(
      res.text,
      'mcp',
      `${tool.serverId}/${tool.name}`,
    );

    return {
      output: wrapped,
      card: {
        id: generateId('card'),
        tool: tool.llmName,
        action: 'executed',
        entityKind: 'mcp',
        title: `${tool.serverName} / ${tool.name}`,
        subtitle: res.isError
          ? '调用返回错误'
          : res.truncated
            ? '已执行（长输出已截断）'
            : '外部工具已执行',
        meta: {
          serverId: tool.serverId,
          serverName: tool.serverName,
          toolName: tool.name,
          isError: res.isError,
        },
      },
    };
  }
}
