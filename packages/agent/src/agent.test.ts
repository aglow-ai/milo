import { afterEach, describe, expect, it } from 'vitest';
import { type MiloDb, createMiloDb } from '@milo/db';
import type { LLMProvider, ModelRouter, UnifiedStreamEvent } from '@milo/llm';
import { SchedulerEngine } from '@milo/scheduler';
import { type ChatStreamEvent, DEFAULT_APP_SETTINGS } from '@milo/shared';
import { AgentOrchestrator } from './index.js';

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
});
