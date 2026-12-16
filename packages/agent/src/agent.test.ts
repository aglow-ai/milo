import { afterEach, describe, expect, it, vi } from 'vitest';
import { type MiloDb, createMiloDb } from '@milo/db';
import type { LLMProvider, ModelRouter, UnifiedStreamEvent } from '@milo/llm';
import type { McpDiscoveredTool, McpHostManager } from '@milo/mcp';
import { SchedulerEngine } from '@milo/scheduler';
import { type AppSettings, type ChatStreamEvent, DEFAULT_APP_SETTINGS } from '@milo/shared';
import type { WebSearchEngine } from '@milo/web-tools';
import { AgentOrchestrator, ToolRegistry } from './index.js';

describe('@milo/agent', () => {
  let db: MiloDb;

  afterEach(() => db?.close());

  it('executes streaming tool calls (upsert_item + schedule_trigger) and emits structured action cards', async () => {
    db = createMiloDb(':memory:');
    const scheduler = new SchedulerEngine(db, () => DEFAULT_APP_SETTINGS);

    let turnCall = 0;
    const mockProvider: LLMProvider = {
      type: 'openai',
      id: 'mock',
      async *chatStream(): AsyncIterable<UnifiedStreamEvent> {
        turnCall++;
        if (turnCall === 1) {
          yield {
            type: 'tool_call_done',
            toolCall: {
              id: 'tc_1',
              name: 'upsert_item',
              arguments: JSON.stringify({
                type: 'event',
                title: '和产品对需求',
                start_at: '2026-12-23T15:00:00+08:00',
              }),
            },
          };
          yield {
            type: 'tool_call_done',
            toolCall: {
              id: 'tc_2',
              name: 'schedule_trigger',
              arguments: JSON.stringify({
                title: '15分钟后：和产品对需求',
                trigger_at: '2026-12-23T14:45:00+08:00',
              }),
            },
          };
          yield { type: 'done' };
        } else {
          yield { type: 'text_delta', text: '好的，已经帮你记下下周三下午 3 点的需求评审，并设好了 14:45 提醒。' };
          yield { type: 'done' };
        }
      },
      async chatComplete() {
        return { text: '下周三需求评审', toolCalls: [] };
      },
      async testConnection() {
        return { ok: true, latencyMs: 1 };
      },
    };

    const router = {
      hasConfiguredModel: () => true,
      getPrimary: () => ({
        provider: mockProvider,
        model: 'mock-gpt',
        providerConfig: DEFAULT_APP_SETTINGS.providers[0],
      }),
      getLite: () => ({
        provider: mockProvider,
        model: 'mock-gpt-mini',
        providerConfig: DEFAULT_APP_SETTINGS.providers[0],
      }),
    } as unknown as ModelRouter;

    const orchestrator = new AgentOrchestrator(db, router, scheduler, () => DEFAULT_APP_SETTINGS);
    const conv = db.conversations.create();

    const events: ChatStreamEvent[] = [];
    const saved = await orchestrator.runTurn(conv.id, '下周三下午 3 点提醒我和产品对需求', {
      onEvent: (ev) => events.push(ev),
    });

    expect(saved).not.toBeNull();
    orchestrator.sleepConsolidator.cancelAllTimers();
    expect(events.filter((e) => e.type === 'tool_action')).toHaveLength(2);
    expect(db.items.query({ types: ['event'] })).toHaveLength(1);
    expect(db.triggers.list({ status: 'pending' })).toHaveLength(1);
  });

  it('auto-archives oversized pasted text (> 4000 tokens) into a searchable note item', () => {
    db = createMiloDb(':memory:');
    const scheduler = new SchedulerEngine(db, () => DEFAULT_APP_SETTINGS);
    const router = { hasConfiguredModel: () => false } as unknown as ModelRouter;
    const orchestrator = new AgentOrchestrator(db, router, scheduler, () => DEFAULT_APP_SETTINGS);

    const hugeText = '这是一段很长的会议纪要内容，讨论架构演进和季度目标。'.repeat(400);
    const res = orchestrator.contextBuilder.preprocessUserInput(hugeText);
    expect(res.archivedNoteId).toBeDefined();
    expect(res.content).toContain('自动归档为速记');
    expect(db.items.query({ types: ['note'] })).toHaveLength(1);
  });

  it('respects two-level tool toggles and wraps web_search output in untrusted_external_content', async () => {
    db = createMiloDb(':memory:');
    const scheduler = new SchedulerEngine(db, () => DEFAULT_APP_SETTINGS);
    const settings: AppSettings = {
      ...DEFAULT_APP_SETTINGS,
      tools: {
        ...DEFAULT_APP_SETTINGS.tools,
        disabledCoreTools: ['forget'],
        web: {
          ...DEFAULT_APP_SETTINGS.tools.web,
          enabled: true,
          disabledTools: ['web_fetch'],
        },
      },
    };

    const mockSearch = {
      search: vi.fn().mockResolvedValue({
        query: 'SQLite FTS5',
        providerUsed: 'openai',
        summary: 'SQLite FTS5 supports full-text search.',
        results: [{ title: 'SQLite Docs', url: 'https://sqlite.org/fts5.html', snippet: 'FTS5 overview' }],
      }),
    } as unknown as WebSearchEngine;

    const registry = new ToolRegistry(() => settings, { webSearchEngine: mockSearch });
    const defs = registry.getActiveDefinitions();
    const names = defs.map((d) => d.name);

    expect(names).not.toContain('forget');
    expect(names).toContain('web_search');
    expect(names).not.toContain('web_fetch');

    const res = await registry.executeTool('web_search', JSON.stringify({ query: 'SQLite FTS5' }), {
      conversationId: 'conv_1',
      db,
      profileManager: {} as never,
      sagRecall: {} as never,
      scheduler,
      settings,
    });

    expect(res.output).toContain('<untrusted_external_content source="web_search" origin="openai">');
    expect(res.output).toContain('https://sqlite.org/fts5.html');
    expect(res.card?.entityKind).toBe('web_search');
    expect((res.card?.meta?.citations as Array<{ url: string }>)?.[0]?.url).toBe('https://sqlite.org/fts5.html');
  });

  it('uses KV-cache-safe search_tools + call_tool when active tools exceed directToolLimit', async () => {
    db = createMiloDb(':memory:');
    const scheduler = new SchedulerEngine(db, () => DEFAULT_APP_SETTINGS);

    const fakeMcpTools: McpDiscoveredTool[] = Array.from({ length: 12 }, (_, idx) => ({
      serverId: 'github',
      serverName: 'GitHub',
      name: idx === 3 ? 'create_issue' : `tool_${idx}`,
      llmName: idx === 3 ? 'mcp__github__create_issue' : `mcp__github__tool_${idx}`,
      description: idx === 3 ? 'Create a new GitHub issue in a repository' : `Helper tool ${idx}`,
      inputSchema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] },
      enabled: true,
    }));

    const callToolSpy = vi.fn().mockResolvedValue({
      text: 'Issue #42 created successfully',
      isError: false,
      truncated: false,
    });

    const mockMcpManager = {
      getDiscoveredTools: () => fakeMcpTools,
      getStatuses: () => [
        {
          id: 'github',
          name: 'GitHub',
          enabled: true,
          transport: 'stdio' as const,
          status: 'connected' as const,
          toolCount: fakeMcpTools.length,
          tools: fakeMcpTools.map((t) => ({
            name: t.name,
            llmName: t.llmName,
            description: t.description,
            enabled: true,
          })),
        },
      ],
      callTool: callToolSpy,
    } as unknown as McpHostManager;

    const registry = new ToolRegistry(() => DEFAULT_APP_SETTINGS, {
      mcpManager: mockMcpManager,
      directToolLimit: 15,
    });

    // 10 core + 2 web + 12 MCP = 24 > 15 -> must return static core + web + search_tools + call_tool
    const defs = registry.getActiveDefinitions();
    const names = defs.map((d) => d.name);
    expect(names).toContain('search_tools');
    expect(names).toContain('call_tool');
    expect(names).not.toContain('mcp__github__create_issue');

    const ctx = {
      conversationId: 'conv_1',
      db,
      profileManager: {} as never,
      sagRecall: {} as never,
      scheduler,
      settings: DEFAULT_APP_SETTINGS,
    };

    const searchRes = await registry.executeTool('search_tools', JSON.stringify({ query: 'github issue' }), ctx);
    const searchPayload = JSON.parse(searchRes.output) as {
      tools: Array<{ name: string }>;
    };
    expect(searchPayload.tools[0]?.name).toBe('mcp__github__create_issue');

    // Top-level definitions remain 100% immutable after search_tools (Prefix Cache safe!)
    expect(registry.getActiveDefinitions().map((d) => d.name)).toEqual(names);

    const execRes = await registry.executeTool(
      'call_tool',
      JSON.stringify({ name: 'mcp__github__create_issue', arguments: { title: 'Bug report' } }),
      ctx,
    );
    expect(callToolSpy).toHaveBeenCalledWith('github', 'create_issue', { title: 'Bug report' });
    expect(execRes.output).toContain('<untrusted_external_content source="mcp" origin="github/create_issue">');
    expect(execRes.output).toContain('Issue #42 created successfully');
    expect(execRes.card?.entityKind).toBe('mcp');
  });

  it('keeps systemPrompt 100% immutable when profile/memories change and injects contextual memory at the tail', () => {
    db = createMiloDb(':memory:');
    const scheduler = new SchedulerEngine(db, () => DEFAULT_APP_SETTINGS);
    const router = { hasConfiguredModel: () => false } as unknown as ModelRouter;
    const orchestrator = new AgentOrchestrator(db, router, scheduler, () => DEFAULT_APP_SETTINGS);
    const conv = db.conversations.create('元旦旅行');

    const before = orchestrator.contextBuilder.build({
      conversationId: conv.id,
      latestUserText: '元旦想去周边游玩有什么推荐',
    });

    // Mutate both L1 profile and L2 memories mid-session
    orchestrator.profileManager.mergeEntries(
      'identity',
      [{ key: '居住地', value: '用户居住在上海。' }],
      'user_explicit',
    );
    db.memories.create({
      category: 'preference',
      content: '带父母出游时尽量避免泡温泉，偏好轻松行程',
      keywords: ['父母', '旅游', '周边', '温泉', '行程'],
      ttl_kind: 'permanent',
      trust_level: 'inferred',
      importance: 0.9,
    });

    const after = orchestrator.contextBuilder.build({
      conversationId: conv.id,
      latestUserText: '元旦想去周边游玩有什么推荐',
    });

    // System prompt MUST stay byte-for-byte identical (zero Prefix Cache invalidation!)
    expect(after.systemPrompt).toBe(before.systemPrompt);
    expect(after.systemPrompt).not.toContain('上海');
    expect(after.systemPrompt).not.toContain('泡温泉');

    // Dynamic tail (<current_context>) carries both Topic Map and relevant memories!
    const lastUserContent = after.messages[after.messages.length - 1]?.content ?? '';
    expect(lastUserContent).toContain('可用用户记忆目录');
    expect(lastUserContent).toContain('上海');
    expect(lastUserContent).toContain('泡温泉');
  });
});
