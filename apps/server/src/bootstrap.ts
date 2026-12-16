import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { AgentOrchestrator } from '@milo/agent';
import { type MiloDb, createMiloDb } from '@milo/db';
import { ModelRouter } from '@milo/llm';
import { McpHostManager, parseMcpConfigJson } from '@milo/mcp';
import { exportMemoryMarkdown } from '@milo/memory';
import { SchedulerEngine } from '@milo/scheduler';
import {
  AppSettingsSchema,
  CreateMemoryInputSchema,
  CreateTriggerInputSchema,
  ItemStatusSchema,
  McpServerConfigSchema,
  MemoryCategorySchema,
  MemoryTtlKindSchema,
  MiloError,
  ProfileEntrySchema,
  ProfileSectionKeySchema,
  ProviderConfigSchema,
  TriggerActionSchema,
  UpsertItemInputSchema,
  WebToolsSettingsSchema,
  parseIsoToMs,
} from '@milo/shared';
import { ActiveRunManager } from './active-runs.js';
import { EventHub } from './event-hub.js';

export interface MiloServerContext {
  app: Hono;
  db: MiloDb;
  router: ModelRouter;
  scheduler: SchedulerEngine;
  mcpManager: McpHostManager;
  orchestrator: AgentOrchestrator;
  activeRuns: ActiveRunManager;
  eventHub: EventHub;
  close(): void;
}

export function createMiloServer(options?: {
  dbPath?: string;
  serveWebDist?: boolean;
  syncMcpOnStart?: boolean;
}): MiloServerContext {
  const dbPath = options?.dbPath ?? resolve(process.cwd(), 'data/milo.db');
  const db = createMiloDb(dbPath);
  const getSettings = () => db.settings.getAppSettings();

  const router = new ModelRouter(getSettings);
  const scheduler = new SchedulerEngine(db, getSettings);
  const mcpManager = new McpHostManager();
  const orchestrator = new AgentOrchestrator(db, router, scheduler, getSettings, { mcpManager });
  const activeRuns = new ActiveRunManager();
  const eventHub = new EventHub();

  // Silently push UI updates when post-turn background memory extraction adds/updates memories
  orchestrator.sleepConsolidator.setOnConsolidated((r) => {
    eventHub.broadcast({ type: 'data_changed', scope: 'memories' });
    if (r.profileUpdated) {
      eventHub.broadcast({ type: 'data_changed', scope: 'profile' });
    }
  });

  if (options?.syncMcpOnStart !== false) {
    const initialServers = getSettings().tools.mcpServers;
    if (initialServers.length > 0) {
      void mcpManager.syncServers(initialServers).catch((err) => {
        console.error('[Milo MCP Startup Sync Error]', err);
      });
    }
  }

  // Wire scheduler events to SSE global event hub
  scheduler.on('reminder_fired', (trigger) => {
    eventHub.broadcast({ type: 'reminder_fired', trigger });
    eventHub.broadcast({ type: 'data_changed', scope: 'triggers' });
  });

  scheduler.on('reminder_catchup', (triggers) => {
    eventHub.broadcast({ type: 'reminder_catchup', triggers });
    eventHub.broadcast({ type: 'data_changed', scope: 'triggers' });
  });

  scheduler.on('sleep_tick', () => {
    const idleMinutes = getSettings().contextBudget.sleepIdleMinutes;
    void orchestrator.sleepConsolidator
      .consolidateIdleConversations(idleMinutes)
      .then((results) => {
        for (const r of results) {
          if (r.added + r.updated + r.superseded > 0 || r.profileUpdated) {
            eventHub.broadcast({
              type: 'memory_consolidated',
              conversationId: r.conversationId,
              added: r.added,
              updated: r.updated,
              superseded: r.superseded,
            });
            eventHub.broadcast({ type: 'data_changed', scope: 'memories' });
            if (r.profileUpdated) {
              eventHub.broadcast({ type: 'data_changed', scope: 'profile' });
            }
          }
        }
      })
      .catch((err) => {
        console.error('[Milo SleepTick Error]', err);
      });
  });

  const app = new Hono();

  app.use(
    '/api/*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  app.onError((err, c) => {
    if (err instanceof MiloError) {
      return c.json({ error: err.code, message: err.message, details: err.details }, err.statusCode as 400);
    }
    if (err instanceof z.ZodError) {
      return c.json({ error: 'VALIDATION_ERROR', message: '请求参数校验失败', details: err.flatten() }, 400);
    }
    return c.json(
      { error: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : '服务器内部错误' },
      500,
    );
  });

  // Health & Overview
  app.get('/api/health', (c) => {
    const settings = getSettings();
    const activeProvider = settings.providers.find((p) => p.id === settings.primarySlot?.providerId);
    return c.json({
      ok: true,
      serverTime: Date.now(),
      timezone: settings.timezone,
      hasConfiguredModel: router.hasConfiguredModel(),
      primaryModel: settings.primarySlot
        ? {
            providerType: activeProvider?.type ?? 'openai',
            providerName: activeProvider?.name ?? '',
            model: settings.primarySlot.model,
          }
        : null,
    });
  });

  // Global SSE stream (live reminders + background updates)
  app.get('/api/events/stream', (c) => {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({
        event: 'connected',
        data: JSON.stringify({ type: 'connected', serverTime: Date.now() }),
      });

      const unsubscribe = eventHub.subscribe((ev) => {
        void stream.writeSSE({
          event: ev.type,
          data: JSON.stringify(ev),
        });
      });

      const ping = setInterval(() => {
        void stream.writeSSE({ event: 'ping', data: String(Date.now()) });
      }, 25_000);

      await new Promise<void>((resolvePromise) => {
        stream.onAbort(() => {
          clearInterval(ping);
          unsubscribe();
          resolvePromise();
        });
      });
    });
  });

  // ==================== Conversations ====================
  app.get('/api/conversations', (c) => {
    const conversations = db.conversations.list(100);
    return c.json({ conversations, runningRuns: activeRuns.getRunningSummary() });
  });

  app.post('/api/conversations', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = z.object({ title: z.string().max(120).optional() }).parse(body);
    const conversation = db.conversations.create(parsed.title || '新对话');
    return c.json({ conversation }, 201);
  });

  app.patch('/api/conversations/:id', async (c) => {
    const id = c.req.param('id');
    const body = await c.req.json();
    const parsed = z.object({ title: z.string().min(1).max(120) }).parse(body);
    const updated = db.conversations.updateTitle(id, parsed.title);
    if (!updated) return c.json({ error: 'NOT_FOUND', message: '会话不存在' }, 404);
    return c.json({ conversation: updated });
  });

  app.delete('/api/conversations/:id', (c) => {
    const id = c.req.param('id');
    const ok = db.conversations.delete(id);
    if (!ok) return c.json({ error: 'NOT_FOUND', message: '会话不存在' }, 404);
    return c.json({ ok: true });
  });

  app.get('/api/conversations/:id/messages', (c) => {
    const id = c.req.param('id');
    const conv = db.conversations.getById(id);
    if (!conv) return c.json({ error: 'NOT_FOUND', message: '会话不存在' }, 404);
    const messages = db.conversations
      .listMessages(id)
      .filter((m) => m.role === 'user' || (m.role === 'assistant' && m.content.trim().length > 0));
    const activeRun = activeRuns.getSnapshot(id);
    return c.json({ conversation: conv, messages, activeRun });
  });

  app.post('/api/conversations/:id/messages', async (c) => {
    const id = c.req.param('id');
    const body = await c.req.json();
    const parsed = z.object({ content: z.string().min(1).max(100_000) }).parse(body);

    const conv = db.conversations.getById(id);
    if (!conv) return c.json({ error: 'NOT_FOUND', message: '会话不存在' }, 404);
    if (activeRuns.isRunning(id)) {
      return c.json({ error: 'CONFLICT', message: '当前会话正在生成回复，请稍候' }, 409);
    }

    return streamSSE(
      c,
      async (stream) => {
        let writeChain = Promise.resolve();
        let resolveDone: (() => void) | null = null;
        let finished = false;
        const donePromise = new Promise<void>((res) => {
          resolveDone = res;
        });
        const finishStream = () => {
          if (!finished) {
            finished = true;
            resolveDone?.();
          }
        };

        const listener = (ev: { type: string }) => {
          writeChain = writeChain
            .then(async () => {
              if (!stream.closed && !stream.aborted) {
                await stream.writeSSE({
                  event: ev.type,
                  data: JSON.stringify(ev),
                });
              }
            })
            .catch(() => {});
        };

        // Start decoupled background run: HTTP disconnect only unsubscribes viewer, never aborts Agent!
        const unsubscribe = activeRuns.startRun({
          conversationId: id,
          content: parsed.content,
          orchestrator,
          initialSubscriber: listener,
          onDataChanged: (scope) => {
            eventHub.broadcast({ type: 'data_changed', scope });
          },
          onRunFinished: () => {
            eventHub.broadcast({ type: 'data_changed', scope: 'conversations' });
            finishStream();
          },
        });
        eventHub.broadcast({ type: 'data_changed', scope: 'conversations' });

        stream.onAbort(() => {
          unsubscribe();
          finishStream();
        });

        await donePromise;
        unsubscribe();
        await writeChain;
      },
      async (err, stream) => {
        console.error('[Milo SSE Stream Error]', err);
        if (!stream.closed && !stream.aborted) {
          await stream.writeSSE({
            event: 'error',
            data: JSON.stringify({
              type: 'error',
              code: 'SSE_ERROR',
              message: err instanceof Error ? err.message : String(err),
            }),
          });
        }
      },
    );
  });

  // Re-attach to an ongoing background Agent turn (e.g. after switching pages or refreshing)
  app.get('/api/conversations/:id/stream', (c) => {
    const id = c.req.param('id');
    const conv = db.conversations.getById(id);
    if (!conv) return c.json({ error: 'NOT_FOUND', message: '会话不存在' }, 404);

    return streamSSE(c, async (stream) => {
      let writeChain = Promise.resolve();
      let resolveDone: (() => void) | null = null;
      let finished = false;
      const donePromise = new Promise<void>((res) => {
        resolveDone = res;
      });
      const finishStream = () => {
        if (!finished) {
          finished = true;
          resolveDone?.();
        }
      };

      const listener = (ev: { type: string }) => {
        writeChain = writeChain
          .then(async () => {
            if (!stream.closed && !stream.aborted) {
              await stream.writeSSE({
                event: ev.type,
                data: JSON.stringify(ev),
              });
            }
          })
          .catch(() => {});
      };

      const sub = activeRuns.subscribe(id, listener, {
        replaySnapshot: true,
        onFinished: finishStream,
      });
      if (!sub) {
        // No active run (likely finished right before reconnect) -> tell client to sync from DB
        await stream.writeSSE({
          event: 'idle',
          data: JSON.stringify({ type: 'idle' }),
        });
        return;
      }

      if (sub.alreadyFinished) {
        await writeChain;
        return;
      }

      stream.onAbort(() => {
        sub.unsubscribe();
        finishStream();
      });

      await donePromise;
      sub.unsubscribe();
      await writeChain;
    });
  });

  // Explicit user stop button (the ONLY way an in-flight Agent turn is aborted)
  app.post('/api/conversations/:id/stop', (c) => {
    const id = c.req.param('id');
    const stopped = activeRuns.stopRun(id);
    return c.json({ ok: true, stopped });
  });

  // ==================== Items (Events / Tasks / Notes) ====================
  app.get('/api/items', (c) => {
    const typesParam = c.req.query('types');
    const statusParam = c.req.query('status');
    const keyword = c.req.query('q');
    const fromStr = c.req.query('from');
    const toStr = c.req.query('to');
    const tz = getSettings().timezone;

    const items = db.items.query({
      types: typesParam ? typesParam.split(',').filter(Boolean) : undefined,
      status: statusParam
        ? (statusParam === 'all' ? 'all' : (statusParam.split(',') as Array<z.infer<typeof ItemStatusSchema>>))
        : undefined,
      keyword: keyword || undefined,
      fromTime: fromStr ? (parseIsoToMs(fromStr, tz) ?? undefined) : undefined,
      toTime: toStr ? (parseIsoToMs(toStr, tz) ?? undefined) : undefined,
      limit: 200,
    });
    return c.json({ items });
  });

  app.post('/api/items', async (c) => {
    const body = await c.req.json();
    const parsed = UpsertItemInputSchema.parse(body);
    const { item, created } = db.items.upsert(parsed);
    eventHub.broadcast({ type: 'data_changed', scope: 'items' });
    return c.json({ item, created }, created ? 201 : 200);
  });

  app.patch('/api/items/:id', async (c) => {
    const id = c.req.param('id');
    const existing = db.items.getById(id);
    if (!existing) return c.json({ error: 'NOT_FOUND', message: '条目不存在' }, 404);

    const body = await c.req.json();
    const parsed = UpsertItemInputSchema.partial().parse(body);
    const { item } = db.items.upsert({
      id,
      type: parsed.type ?? existing.type,
      title: parsed.title ?? existing.title,
      content: parsed.content,
      status: parsed.status,
      start_at: parsed.start_at,
      end_at: parsed.end_at,
      due_at: parsed.due_at,
      priority: parsed.priority,
      tags: parsed.tags,
      props: parsed.props,
    });
    eventHub.broadcast({ type: 'data_changed', scope: 'items' });
    return c.json({ item });
  });

  app.delete('/api/items/:id', (c) => {
    const id = c.req.param('id');
    const hard = c.req.query('hard') === 'true';
    const ok = db.items.delete(id, hard);
    if (!ok) return c.json({ error: 'NOT_FOUND', message: '条目不存在' }, 404);
    eventHub.broadcast({ type: 'data_changed', scope: 'items' });
    return c.json({ ok: true });
  });

  // ==================== Triggers / Reminders ====================
  app.get('/api/triggers', (c) => {
    const statusParam = c.req.query('status');
    const triggers = db.triggers.list({
      status: statusParam ? (statusParam === 'all' ? 'all' : (statusParam.split(',') as never)) : undefined,
      limit: 200,
    });
    return c.json({ triggers });
  });

  app.post('/api/triggers', async (c) => {
    const body = await c.req.json();
    const parsed = CreateTriggerInputSchema.parse(body);
    const trigger = db.triggers.create(parsed);
    eventHub.broadcast({ type: 'data_changed', scope: 'triggers' });
    return c.json({ trigger }, 201);
  });

  app.post('/api/triggers/:id/action', async (c) => {
    const id = c.req.param('id');
    const body = await c.req.json();
    const parsed = TriggerActionSchema.parse(body);
    const trigger = scheduler.applyAction(id, parsed);
    if (!trigger) return c.json({ error: 'NOT_FOUND', message: '提醒不存在' }, 404);
    eventHub.broadcast({ type: 'data_changed', scope: 'triggers' });
    return c.json({ trigger });
  });

  app.delete('/api/triggers/:id', (c) => {
    const id = c.req.param('id');
    const ok = db.triggers.delete(id);
    if (!ok) return c.json({ error: 'NOT_FOUND', message: '提醒不存在' }, 404);
    eventHub.broadcast({ type: 'data_changed', scope: 'triggers' });
    return c.json({ ok: true });
  });

  // ==================== Profile & Memories ====================
  app.get('/api/profile', (c) => {
    const maxTokens = getSettings().contextBudget.maxProfileTokens;
    const sections = orchestrator.profileManager.getAll();
    const { markdown, tokenEstimate } = orchestrator.profileManager.renderForPrompt(maxTokens);
    return c.json({ sections, markdown, tokenEstimate, maxTokens });
  });

  app.patch('/api/profile/:section', async (c) => {
    const section = ProfileSectionKeySchema.parse(decodeURIComponent(c.req.param('section')));
    const body = await c.req.json();
    const parsed = z.object({ entries: z.array(ProfileEntrySchema) }).parse(body);
    const updated = orchestrator.profileManager.replaceSection(section, parsed.entries, 'user_explicit');
    eventHub.broadcast({ type: 'data_changed', scope: 'profile' });
    return c.json({ section: updated });
  });

  app.post('/api/profile/:section/rename', async (c) => {
    const section = ProfileSectionKeySchema.parse(decodeURIComponent(c.req.param('section')));
    const body = await c.req.json();
    const parsed = z.object({ nextSection: ProfileSectionKeySchema }).parse(body);
    const updated = db.profile.renameSection(section, parsed.nextSection);
    if (!updated) return c.json({ error: 'NOT_FOUND', message: '画像分类不存在' }, 404);
    eventHub.broadcast({ type: 'data_changed', scope: 'profile' });
    return c.json({ section: updated });
  });

  app.delete('/api/profile/:section', (c) => {
    const section = ProfileSectionKeySchema.parse(decodeURIComponent(c.req.param('section')));
    db.profile.deleteSection(section);
    eventHub.broadcast({ type: 'data_changed', scope: 'profile' });
    return c.json({ ok: true });
  });

  app.get('/api/memories', (c) => {
    const status = (c.req.query('status') as 'active' | 'superseded' | 'all' | undefined) ?? 'active';
    const categoryParam = c.req.query('category');
    const category = categoryParam ? MemoryCategorySchema.parse(categoryParam) : undefined;
    const ttlParam = c.req.query('ttl_kind');
    const ttlKind = ttlParam ? MemoryTtlKindSchema.parse(ttlParam) : undefined;
    const query = c.req.query('q');
    const limitParam = Number(c.req.query('limit') ?? 20);
    const offsetParam = Number(c.req.query('offset') ?? 0);
    const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, Math.floor(limitParam))) : 20;
    const offset = Number.isFinite(offsetParam) ? Math.max(0, Math.floor(offsetParam)) : 0;

    const page = db.memories.listPage({
      status,
      category,
      ttlKind,
      query: query || undefined,
      limit,
      offset,
    });
    const counts = db.memories.getCounts();
    return c.json({
      memories: page.items,
      total: page.total,
      hasMore: page.hasMore,
      counts,
    });
  });

  app.post('/api/memories', async (c) => {
    const body = await c.req.json();
    const parsed = CreateMemoryInputSchema.parse(body);
    const memory = db.memories.create({
      ...parsed,
      provenance: parsed.provenance ?? 'user_manual',
      trust_level: parsed.trust_level ?? 'user_explicit',
    });
    eventHub.broadcast({ type: 'data_changed', scope: 'memories' });
    return c.json({ memory }, 201);
  });

  app.patch('/api/memories/:id', async (c) => {
    const id = c.req.param('id');
    const body = await c.req.json();
    const parsed = z
      .object({
        category: MemoryCategorySchema.optional(),
        content: z.string().min(1).max(1000).optional(),
        importance: z.number().min(0).max(1).optional(),
      })
      .parse(body);
    const memory = db.memories.update(id, { ...parsed, trust_level: 'user_explicit' });
    if (!memory) return c.json({ error: 'NOT_FOUND', message: '记忆不存在' }, 404);
    eventHub.broadcast({ type: 'data_changed', scope: 'memories' });
    return c.json({ memory });
  });

  app.delete('/api/memories/:id', (c) => {
    const id = c.req.param('id');
    const ok = db.memories.softDelete(id);
    if (!ok) return c.json({ error: 'NOT_FOUND', message: '记忆不存在' }, 404);
    eventHub.broadcast({ type: 'data_changed', scope: 'memories' });
    return c.json({ ok: true });
  });

  app.post('/api/memories/consolidate', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = z.object({ conversationId: z.string().optional() }).parse(body);

    if (parsed.conversationId) {
      const result = await orchestrator.sleepConsolidator.consolidateConversation(parsed.conversationId);
      eventHub.broadcast({ type: 'data_changed', scope: 'memories' });
      if (result.profileUpdated) eventHub.broadcast({ type: 'data_changed', scope: 'profile' });
      return c.json({ results: [result] });
    }

    const results = await orchestrator.sleepConsolidator.consolidateIdleConversations(0);
    eventHub.broadcast({ type: 'data_changed', scope: 'memories' });
    eventHub.broadcast({ type: 'data_changed', scope: 'profile' });
    return c.json({ results });
  });

  app.get('/api/memories/export.md', (c) => {
    const md = exportMemoryMarkdown(db, getSettings().timezone);
    c.header('Content-Type', 'text/markdown; charset=utf-8');
    c.header('Content-Disposition', 'attachment; filename="milo-memory-snapshot.md"');
    return c.body(md);
  });

  // ==================== Settings ====================
  app.get('/api/settings', (c) => {
    return c.json({
      settings: getSettings(),
      hasConfiguredModel: router.hasConfiguredModel(),
    });
  });

  app.patch('/api/settings', async (c) => {
    const body = await c.req.json();
    const parsed = AppSettingsSchema.partial().parse(body);
    const updated = db.settings.updateAppSettings(parsed);
    if (parsed.tools?.mcpServers) {
      void mcpManager.syncServers(updated.tools.mcpServers);
    }
    return c.json({
      settings: updated,
      hasConfiguredModel: router.hasConfiguredModel(),
    });
  });

  // ==================== Tools & MCP ====================
  app.get('/api/tools', (c) => {
    const settings = getSettings();
    const summary = orchestrator.toolRegistry.listSummary();
    return c.json({
      ...summary,
      webSettings: settings.tools.web,
      disabledCoreTools: settings.tools.disabledCoreTools,
      mcpConfigs: settings.tools.mcpServers,
    });
  });

  app.post('/api/tools/web/test', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = z
      .object({
        web: WebToolsSettingsSchema.optional(),
        query: z.string().max(300).optional(),
      })
      .parse(body);
    const webConfig = parsed.web ?? getSettings().tools.web;
    const result = await orchestrator.toolRegistry.testWebSearch(
      webConfig,
      parsed.query ?? 'today top technology news',
    );
    return c.json(result);
  });

  app.get('/api/mcp/servers', (c) => {
    const settings = getSettings();
    return c.json({
      servers: settings.tools.mcpServers,
      statuses: mcpManager.getStatuses(),
    });
  });

  app.post('/api/mcp/servers', async (c) => {
    const body = await c.req.json();
    let incoming;
    if (body && typeof body === 'object' && typeof (body as Record<string, unknown>).rawJson === 'string') {
      incoming = parseMcpConfigJson((body as Record<string, unknown>).rawJson as string);
    } else if (body && typeof body === 'object' && 'mcpServers' in (body as Record<string, unknown>)) {
      incoming = parseMcpConfigJson(body);
    } else {
      incoming = [McpServerConfigSchema.parse(body)];
    }

    const validated = incoming.map((item) => {
      const cfg = McpServerConfigSchema.parse(item);
      if (cfg.transport === 'stdio' && !cfg.command?.trim()) {
        throw new MiloError('VALIDATION_ERROR', `MCP 服务器 "${cfg.name}" 使用 stdio 传输但缺少 command`, 400);
      }
      if (cfg.transport === 'http' && !cfg.url?.trim()) {
        throw new MiloError('VALIDATION_ERROR', `MCP 服务器 "${cfg.name}" 使用 http 传输但缺少 url`, 400);
      }
      return cfg;
    });

    const settings = getSettings();
    const merged = [...settings.tools.mcpServers];
    for (const cfg of validated) {
      const idx = merged.findIndex((s) => s.id === cfg.id);
      if (idx >= 0) merged[idx] = cfg;
      else merged.push(cfg);
    }

    const updated = db.settings.updateAppSettings({
      tools: {
        ...settings.tools,
        mcpServers: merged,
      },
    });

    await mcpManager.syncServers(updated.tools.mcpServers);
    return c.json(
      {
        added: validated,
        servers: updated.tools.mcpServers,
        statuses: mcpManager.getStatuses(),
      },
      201,
    );
  });

  app.patch('/api/mcp/servers/:id', async (c) => {
    const id = c.req.param('id');
    const settings = getSettings();
    const existing = settings.tools.mcpServers.find((s) => s.id === id);
    if (!existing) {
      return c.json({ error: 'NOT_FOUND', message: 'MCP 服务器不存在' }, 404);
    }

    const body = await c.req.json();
    const patch = McpServerConfigSchema.partial().parse(body);
    const nextServer = McpServerConfigSchema.parse({
      ...existing,
      ...patch,
      id: existing.id,
    });

    const nextList = settings.tools.mcpServers.map((s) => (s.id === id ? nextServer : s));
    const updated = db.settings.updateAppSettings({
      tools: {
        ...settings.tools,
        mcpServers: nextList,
      },
    });

    await mcpManager.syncServers(updated.tools.mcpServers);
    return c.json({
      server: nextServer,
      status: mcpManager.getStatus(id),
      statuses: mcpManager.getStatuses(),
    });
  });

  app.delete('/api/mcp/servers/:id', async (c) => {
    const id = c.req.param('id');
    const settings = getSettings();
    const exists = settings.tools.mcpServers.some((s) => s.id === id);
    if (!exists) {
      return c.json({ error: 'NOT_FOUND', message: 'MCP 服务器不存在' }, 404);
    }

    const nextList = settings.tools.mcpServers.filter((s) => s.id !== id);
    const updated = db.settings.updateAppSettings({
      tools: {
        ...settings.tools,
        mcpServers: nextList,
      },
    });
    await mcpManager.syncServers(updated.tools.mcpServers);
    return c.json({ ok: true, statuses: mcpManager.getStatuses() });
  });

  app.post('/api/mcp/servers/:id/reconnect', async (c) => {
    const id = c.req.param('id');
    const settings = getSettings();
    const exists = settings.tools.mcpServers.some((s) => s.id === id);
    if (!exists) {
      return c.json({ error: 'NOT_FOUND', message: 'MCP 服务器不存在' }, 404);
    }
    await mcpManager.syncServers(settings.tools.mcpServers);
    const status = await mcpManager.reconnect(id);
    return c.json({ status, statuses: mcpManager.getStatuses() });
  });

  app.post('/api/settings/test-llm', async (c) => {
    const body = await c.req.json();
    const parsed = z
      .object({
        provider: ProviderConfigSchema,
        model: z.string().optional(),
      })
      .parse(body);
    const result = await router.testProvider(parsed.provider, parsed.model);
    return c.json(result);
  });

  app.post('/api/settings/test-notify', async (c) => {
    const res = await scheduler.sendTestNotification();
    const sampleTrigger = {
      id: `test_${Date.now()}`,
      item_id: null,
      kind: 'reminder' as const,
      title: '这是一条 Milo 测试提醒，通知通道运行正常！',
      trigger_at: Date.now(),
      rrule: null,
      status: 'triggered' as const,
      snoozed_until: null,
      channels: ['in_app', 'browser', 'macos'] as Array<'in_app' | 'browser' | 'macos'>,
      payload: { isTest: true },
      last_fired_at: Date.now(),
      created_at: Date.now(),
    };
    eventHub.broadcast({ type: 'reminder_fired', trigger: sampleTrigger });
    return c.json(res);
  });

  // Optional static Web UI serving for single-process production mode (with SPA deep-link fallback)
  if (options?.serveWebDist !== false) {
    const here = dirname(fileURLToPath(import.meta.url));
    const webDist = resolve(here, '../../web/dist');
    const indexHtmlPath = resolve(webDist, 'index.html');
    if (existsSync(indexHtmlPath)) {
      app.use('/assets/*', serveStatic({ root: webDist }));
      app.get('*', (c) => {
        if (c.req.path.startsWith('/api/')) {
          return c.json({ error: 'NOT_FOUND', message: 'API route not found' }, 404);
        }
        return c.html(readFileSync(indexHtmlPath, 'utf-8'));
      });
    }
  }

  return {
    app,
    db,
    router,
    scheduler,
    mcpManager,
    orchestrator,
    activeRuns,
    eventHub,
    close: () => {
      activeRuns.abortAll();
      orchestrator.sleepConsolidator.cancelAllTimers();
      scheduler.stop();
      void mcpManager.closeAll();
      db.close();
    },
  };
}
