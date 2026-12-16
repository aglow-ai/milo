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

    // 4. Profile & Memory + Export Markdown
    await ctx.app.request('/api/profile/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: [{ key: '饮食', value: '控糖、不喝奶茶' }] }),
    });
    await ctx.app.request('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'habit', content: '每天早上 7:30 起床跑步', importance: 0.8 }),
    });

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
  });
});
