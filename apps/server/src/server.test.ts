import { afterEach, describe, expect, it } from 'vitest';
import { type MiloServerContext, createMiloServer } from './bootstrap.js';

describe('@milo/server API integration', () => {
  let ctx: MiloServerContext;

  afterEach(() => ctx?.close());

  it('serves health, items CRUD, triggers actions, profile/memories and markdown export', async () => {
    ctx = createMiloServer({ dbPath: ':memory:', serveWebDist: false });

    // 1. Health
    const healthRes = await ctx.app.request('/api/health');
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean };
    expect(health.ok).toBe(true);

    // 2. Create and list items
    const createItem = await ctx.app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'task',
        title: '完成 Q4 总结报告',
        priority: 1,
        due_at: Date.now() + 86_400_000,
      }),
    });
    expect(createItem.status).toBe(201);
    const { item } = (await createItem.json()) as { item: { id: string; title: string } };

    const listItems = await ctx.app.request('/api/items?types=task');
    const itemsData = (await listItems.json()) as { items: Array<{ id: string }> };
    expect(itemsData.items.some((i) => i.id === item.id)).toBe(true);

    // 3. Create trigger & apply snooze action
    const createTrg = await ctx.app.request('/api/triggers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        item_id: item.id,
        title: '写 Q4 总结提醒',
        trigger_at: Date.now() + 3600_000,
      }),
    });
    expect(createTrg.status).toBe(201);
    const { trigger } = (await createTrg.json()) as { trigger: { id: string } };

    const snoozeRes = await ctx.app.request(`/api/triggers/${trigger.id}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'snooze', snooze_minutes: 15 }),
    });
    expect(snoozeRes.status).toBe(200);
    const snoozed = (await snoozeRes.json()) as { trigger: { status: string } };
    expect(snoozed.trigger.status).toBe('snoozed');

    // 4. Custom Profile Sections (create, rename) & Memory + Export Markdown
    await ctx.app.request('/api/profile/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: [{ key: '饮食', value: '控糖、不喝奶茶' }] }),
    });
    const customSecRes = await ctx.app.request(`/api/profile/${encodeURIComponent('健康与运动')}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: [{ key: '跑步', value: '每周三次 5km' }] }),
    });
    expect(customSecRes.status).toBe(200);
    const renameSecRes = await ctx.app.request(`/api/profile/${encodeURIComponent('健康与运动')}/rename`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nextSection: '健康管理' }),
    });
    expect(renameSecRes.status).toBe(200);
    const renamedSec = (await renameSecRes.json()) as { section: { section: string } };
    expect(renamedSec.section.section).toBe('健康管理');
    await ctx.app.request('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'habit', content: '每天早上 7:30 起床跑步', importance: 0.8 }),
    });
    await ctx.app.request('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'context', ttl_kind: 'episodic', content: '本周末计划整理书房', importance: 0.5 }),
    });

    const pagedMems = await ctx.app.request('/api/memories?status=active&limit=1&offset=0');
    expect(pagedMems.status).toBe(200);
    const pagedBody = (await pagedMems.json()) as {
      memories: unknown[];
      total: number;
      hasMore: boolean;
      counts: { active: number; permanent: number; episodic: number };
    };
    expect(pagedBody.memories).toHaveLength(1);
    expect(pagedBody.total).toBe(2);
    expect(pagedBody.hasMore).toBe(true);
    expect(pagedBody.counts.permanent).toBe(1);
    expect(pagedBody.counts.episodic).toBe(1);

    const exportRes = await ctx.app.request('/api/memories/export.md');
    expect(exportRes.status).toBe(200);
    const md = await exportRes.text();
    expect(md).toContain('控糖、不喝奶茶');
    expect(md).toContain('7:30 起床跑步');

    // 5. SSE conversation streaming must flush token and done events
    const convRes = await ctx.app.request('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '测试流式' }),
    });
    const { conversation } = (await convRes.json()) as { conversation: { id: string } };
    const sseRes = await ctx.app.request(`/api/conversations/${conversation.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '你好' }),
    });
    expect(sseRes.status).toBe(200);
    const sseBody = await sseRes.text();
    expect(sseBody).toContain('event: token');
    expect(sseBody).toContain('event: done');

    // 6. Tools overview & MCP CRUD (including mcpServers JSON import)
    const toolsRes = await ctx.app.request('/api/tools');
    expect(toolsRes.status).toBe(200);
    const toolsData = (await toolsRes.json()) as {
      core: unknown[];
      web: unknown[];
      webSettings: { searchProvider: string };
    };
    expect(toolsData.core).toHaveLength(10);
    expect(toolsData.web).toHaveLength(2);
    expect(toolsData.webSettings.searchProvider).toBe('openai');

    const importMcp = await ctx.app.request('/api/mcp/servers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawJson: JSON.stringify({
          mcpServers: {
            demo: {
              command: 'nonexistent-test-cmd',
              args: ['--version'],
              enabled: false,
            },
          },
        }),
      }),
    });
    expect(importMcp.status).toBe(201);
    const importedData = (await importMcp.json()) as {
      servers: Array<{ id: string; enabled: boolean }>;
    };
    expect(importedData.servers).toHaveLength(1);
    expect(importedData.servers[0]?.id).toBe('demo');

    const delMcp = await ctx.app.request('/api/mcp/servers/demo', { method: 'DELETE' });
    expect(delMcp.status).toBe(200);

    // 7. Reconnect stream replays recently-finished run & returns idle on quiet conversations
    const msgsWithRun = await ctx.app.request(`/api/conversations/${conversation.id}/messages`);
    expect(msgsWithRun.status).toBe(200);
    const msgsBody = (await msgsWithRun.json()) as { activeRun: unknown };
    expect(msgsBody.activeRun).toBeNull();

    const replayStream = await ctx.app.request(`/api/conversations/${conversation.id}/stream`);
    expect(replayStream.status).toBe(200);
    expect(await replayStream.text()).toContain('event: done');

    const quietConvRes = await ctx.app.request('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '空闲会话' }),
    });
    const { conversation: quietConv } = (await quietConvRes.json()) as { conversation: { id: string } };
    const idleStream = await ctx.app.request(`/api/conversations/${quietConv.id}/stream`);
    expect(idleStream.status).toBe(200);
    expect(await idleStream.text()).toContain('event: idle');

    const stopRes = await ctx.app.request(`/api/conversations/${conversation.id}/stop`, {
      method: 'POST',
    });
    expect(stopRes.status).toBe(200);
  });
});
