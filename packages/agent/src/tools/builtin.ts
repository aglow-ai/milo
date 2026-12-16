import { z } from 'zod';
import type { MiloDb } from '@milo/db';
import type { UnifiedToolDefinition } from '@milo/llm';
import type { ProfileManager, SagRecallEngine } from '@milo/memory';
import type { SchedulerEngine } from '@milo/scheduler';
import {
  type AppSettings,
  ItemPrioritySchema,
  ItemStatusSchema,
  LinkKindSchema,
  MemoryCategorySchema,
  MemoryTtlKindSchema,
  NotificationChannelTypeSchema,
  type ToolActionCard,
  formatLocalDateTime,
  generateId,
  parseIsoToMs,
  truncateToTokenBudget,
} from '@milo/shared';

export interface ToolExecutionResult {
  output: string;
  card?: ToolActionCard;
  changedScope?: 'items' | 'triggers' | 'memories' | 'profile';
}

export interface ToolContext {
  conversationId: string;
  db: MiloDb;
  profileManager: ProfileManager;
  sagRecall: SagRecallEngine;
  scheduler: SchedulerEngine;
  settings: AppSettings;
}

export const BUILTIN_TOOL_DEFINITIONS: UnifiedToolDefinition[] = [
  {
    name: 'upsert_item',
    description:
      '创建或更新用户的日程(event)、任务(task)或速记(note)。传 id 则更新已有条目，不传 id 则创建新条目。',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '已有条目 ID（更新时传入）' },
        type: { type: 'string', enum: ['event', 'task', 'note'], description: '条目类型' },
        title: { type: 'string', description: '标题' },
        content: { type: 'string', description: '详细备注或正文' },
        status: {
          type: 'string',
          enum: ['active', 'in_progress', 'done', 'cancelled', 'archived'],
        },
        start_at: { type: 'string', description: '开始时间（ISO-8601 带时区，如 2026-12-17T15:00:00+08:00）' },
        end_at: { type: 'string', description: '结束时间（ISO-8601 带时区）' },
        due_at: { type: 'string', description: '截止时间（任务用，ISO-8601 带时区）' },
        priority: { type: 'integer', enum: [1, 2, 3], description: '优先级：1=高, 2=中, 3=低' },
        tags: { type: 'array', items: { type: 'string' } },
        props: {
          type: 'object',
          description: '扩展属性（event 支持 location/all_day/rrule/attendees；task 支持 estimate_minutes）',
        },
      },
      required: ['type', 'title'],
    },
  },
  {
    name: 'query_items',
    description: '查询用户的日程、任务或速记。支持按类型、状态、时间范围与关键词筛选。',
    parameters: {
      type: 'object',
      properties: {
        types: { type: 'array', items: { type: 'string' } },
        status: {
          type: 'string',
          enum: ['active', 'in_progress', 'done', 'cancelled', 'archived', 'all'],
        },
        from_time: { type: 'string', description: '起始时间 ISO-8601' },
        to_time: { type: 'string', description: '结束时间 ISO-8601' },
        keyword: { type: 'string', description: '关键词搜索' },
        limit: { type: 'integer', description: '最多返回条数，默认 15' },
      },
    },
  },
  {
    name: 'delete_item',
    description: '取消或删除指定日程/任务/速记，同时自动取消关联的未触发提醒。',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '要取消/删除的条目 ID' },
        reason: { type: 'string', description: '取消原因' },
      },
      required: ['id'],
    },
  },
  {
    name: 'link_items',
    description: '在两个事项或记忆之间建立语义关联（如任务关联某日程、记忆关联某项目）。',
    parameters: {
      type: 'object',
      properties: {
        from_kind: { type: 'string', enum: ['item', 'memory'] },
        from_id: { type: 'string' },
        to_kind: { type: 'string', enum: ['item', 'memory'] },
        to_id: { type: 'string' },
        relation: { type: 'string', description: '关系类型，如 belongs_to / mentions / related_to' },
      },
      required: ['from_kind', 'from_id', 'to_kind', 'to_id', 'relation'],
    },
  },
  {
    name: 'schedule_trigger',
    description:
      '创建一个准时提醒（可绑定到某个日程/任务 item_id，也可独立存在）。支持一次性与 RFC 5545 rrule 周期重复（如 FREQ=DAILY 或 FREQ=WEEKLY;BYDAY=MO）。',
    parameters: {
      type: 'object',
      properties: {
        item_id: { type: 'string', description: '关联的日程或任务 ID（可选）' },
        title: { type: 'string', description: '提醒文案' },
        trigger_at: { type: 'string', description: '触发时间（ISO-8601 带时区）' },
        rrule: { type: 'string', description: '可选重复规则，如 FREQ=DAILY 或 FREQ=WEEKLY;BYDAY=MO,WE,FR' },
        channels: {
          type: 'array',
          items: { type: 'string', enum: ['in_app', 'browser', 'macos', 'webhook'] },
        },
      },
      required: ['title', 'trigger_at'],
    },
  },
  {
    name: 'manage_trigger',
    description: '对已有提醒执行确认(ack)、推迟(snooze)、忽略(dismiss)或取消(cancel)。',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '提醒 ID' },
        action: { type: 'string', enum: ['ack', 'snooze', 'dismiss', 'cancel'] },
        snooze_minutes: { type: 'integer', description: '推迟分钟数（action=snooze 时有效，默认 10）' },
      },
      required: ['id', 'action'],
    },
  },
  {
    name: 'list_triggers',
    description: '列出用户的待触发、已触发或推迟中的提醒。',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['pending', 'triggered', 'snoozed', 'acknowledged', 'all'] },
        from_time: { type: 'string' },
        to_time: { type: 'string' },
      },
    },
  },
  {
    name: 'deep_recall',
    description:
      '启动 SAG-Mem 多跳深度回忆引擎，跨历史会话、长期记忆与历史速记检索具体细节或串联多段线索。当用户询问过去聊过的事、人名、店名、决定或上下文未出现的信息时必须调用。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '需要回忆的核心问题或关键词' },
        time_hint: { type: 'string', description: '可选的时间线索（如“上个月”“上周”）' },
        max_hops: { type: 'integer', description: '最大检索跳数（1-3，默认 2）' },
      },
      required: ['query'],
    },
  },
  {
    name: 'remember',
    description:
      '仅当用户明确要求“帮我记住/更新某条信息”时同步调用，以高可信度(user_explicit)立即写入记忆。普通聊天中自然流露的个人信息会自动在后台静默沉淀，无需调用此工具打断回复。',
    parameters: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['preference', 'fact', 'habit', 'relationship', 'decision', 'context'],
        },
        content: { type: 'string', description: '简洁清晰的记忆事实' },
        keywords: {
          type: 'array',
          items: { type: 'string' },
          description: '3~6 个场景触发词/同义词，便于未来口语提问召回',
        },
        ttl_kind: {
          type: 'string',
          enum: ['permanent', 'episodic'],
          description: 'permanent=长期属性，episodic=阶段性短期上下文',
        },
        importance: { type: 'number', description: '重要度 0.1-1.0，默认 0.85' },
        profile_section: {
          type: 'string',
          enum: ['identity', 'preferences', 'routines', 'relationships', 'goals'],
          description: '若属于核心画像，同时写入核心画像分节',
        },
        profile_key: { type: 'string', description: '画像条目键名（如“饮食偏好”）' },
      },
      required: ['category', 'content'],
    },
  },
  {
    name: 'forget',
    description: '当用户明确要求“忘掉/删除某条记忆”时，查找并令匹配的记忆失效删除。',
    parameters: {
      type: 'object',
      properties: {
        query_or_id: { type: 'string', description: '记忆 ID 或要遗忘的内容关键词' },
      },
      required: ['query_or_id'],
    },
  },
];

export async function executeBuiltinTool(
  name: string,
  rawArgs: string,
  ctx: ToolContext,
): Promise<ToolExecutionResult> {
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(rawArgs || '{}') as Record<string, unknown>;
  } catch {
    return { output: JSON.stringify({ error: '工具参数不是合法 JSON' }) };
  }

  const tz = ctx.settings.timezone || 'Asia/Shanghai';

  try {
    switch (name) {
      case 'upsert_item': {
        const parsed = z
          .object({
            id: z.string().optional(),
            type: z.string().min(1),
            title: z.string().min(1),
            content: z.string().optional(),
            status: ItemStatusSchema.optional(),
            start_at: z.union([z.string(), z.number(), z.null()]).optional(),
            end_at: z.union([z.string(), z.number(), z.null()]).optional(),
            due_at: z.union([z.string(), z.number(), z.null()]).optional(),
            priority: ItemPrioritySchema.optional(),
            tags: z.array(z.string()).optional(),
            props: z.record(z.unknown()).optional(),
          })
          .parse(args);

        const startAt = parsed.start_at !== undefined ? parseIsoToMs(parsed.start_at, tz) : undefined;
        const endAt = parsed.end_at !== undefined ? parseIsoToMs(parsed.end_at, tz) : undefined;
        const dueAt = parsed.due_at !== undefined ? parseIsoToMs(parsed.due_at, tz) : undefined;

        const { item, created } = ctx.db.items.upsert({
          id: parsed.id,
          type: parsed.type,
          title: parsed.title,
          content: parsed.content,
          status: parsed.status,
          start_at: startAt,
          end_at: endAt,
          due_at: dueAt,
          priority: parsed.priority,
          tags: parsed.tags,
          props: parsed.props,
        });

        const timeText = item.start_at
          ? formatLocalDateTime(item.start_at, tz)
          : item.due_at
            ? `截止 ${formatLocalDateTime(item.due_at, tz)}`
            : undefined;

        return {
          output: JSON.stringify({ ok: true, created, item }),
          changedScope: 'items',
          card: {
            id: generateId('card'),
            tool: name,
            action: created ? 'created' : 'updated',
            entityKind: item.type === 'event' ? 'event' : item.type === 'task' ? 'task' : 'note',
            entityId: item.id,
            title: item.title,
            subtitle: timeText,
            meta: { priority: item.priority, status: item.status, type: item.type },
          },
        };
      }

      case 'query_items': {
        const parsed = z
          .object({
            types: z.array(z.string()).optional(),
            status: z.union([ItemStatusSchema, z.literal('all')]).optional(),
            from_time: z.string().optional(),
            to_time: z.string().optional(),
            keyword: z.string().optional(),
            limit: z.number().int().min(1).max(50).optional(),
          })
          .parse(args);

        const items = ctx.db.items.query({
          types: parsed.types,
          status: parsed.status,
          fromTime: parseIsoToMs(parsed.from_time, tz) ?? undefined,
          toTime: parseIsoToMs(parsed.to_time, tz) ?? undefined,
          keyword: parsed.keyword,
          limit: parsed.limit ?? 15,
        });

        const formatted = items.map((i) => ({
          id: i.id,
          type: i.type,
          title: i.title,
          status: i.status,
          priority: i.priority,
          start_at: i.start_at ? formatLocalDateTime(i.start_at, tz) : null,
          end_at: i.end_at ? formatLocalDateTime(i.end_at, tz) : null,
          due_at: i.due_at ? formatLocalDateTime(i.due_at, tz) : null,
          content: i.content ? i.content.slice(0, 300) : '',
          props: i.props,
        }));

        const { text, truncated } = truncateToTokenBudget(
          JSON.stringify({ count: formatted.length, items: formatted }),
          2000,
        );
        return {
          output: truncated ? JSON.stringify({ truncated: true, count: formatted.length, preview: text }) : text,
        };
      }

      case 'delete_item': {
        const parsed = z.object({ id: z.string(), reason: z.string().optional() }).parse(args);
        const existing = ctx.db.items.getById(parsed.id);
        if (!existing) {
          return { output: JSON.stringify({ ok: false, error: `未找到条目 ${parsed.id}` }) };
        }
        ctx.db.items.delete(parsed.id, false);
        return {
          output: JSON.stringify({ ok: true, id: parsed.id, title: existing.title }),
          changedScope: 'items',
          card: {
            id: generateId('card'),
            tool: name,
            action: 'deleted',
            entityKind: existing.type === 'event' ? 'event' : existing.type === 'task' ? 'task' : 'note',
            entityId: existing.id,
            title: existing.title,
            subtitle: parsed.reason ? `已取消：${parsed.reason}` : '已取消并同步停用关联提醒',
          },
        };
      }

      case 'link_items': {
        const parsed = z
          .object({
            from_kind: LinkKindSchema,
            from_id: z.string(),
            to_kind: LinkKindSchema,
            to_id: z.string(),
            relation: z.string().min(1),
          })
          .parse(args);
        const link = ctx.db.items.createLink(parsed);
        return {
          output: JSON.stringify({ ok: true, link }),
          changedScope: 'items',
          card: {
            id: generateId('card'),
            tool: name,
            action: 'linked',
            entityKind: 'link',
            entityId: link.id,
            title: `已建立关联 (${parsed.relation})`,
            subtitle: `${parsed.from_id} → ${parsed.to_id}`,
          },
        };
      }

      case 'schedule_trigger': {
        const parsed = z
          .object({
            item_id: z.string().nullable().optional(),
            title: z.string().min(1),
            trigger_at: z.union([z.string(), z.number()]),
            rrule: z.string().nullable().optional(),
            channels: z.array(NotificationChannelTypeSchema).optional(),
          })
          .parse(args);

        const triggerMs = parseIsoToMs(parsed.trigger_at, tz);
        if (!triggerMs) {
          return { output: JSON.stringify({ ok: false, error: '无法解析触发时间 trigger_at，请使用 ISO-8601 格式' }) };
        }

        const trigger = ctx.db.triggers.create({
          item_id: parsed.item_id ?? null,
          title: parsed.title,
          trigger_at: triggerMs,
          rrule: parsed.rrule ?? null,
          channels: parsed.channels ?? ['in_app', 'browser', 'macos'],
        });

        return {
          output: JSON.stringify({
            ok: true,
            trigger: { ...trigger, trigger_at_local: formatLocalDateTime(trigger.trigger_at, tz) },
          }),
          changedScope: 'triggers',
          card: {
            id: generateId('card'),
            tool: name,
            action: 'scheduled',
            entityKind: 'trigger',
            entityId: trigger.id,
            title: trigger.title,
            subtitle: `${formatLocalDateTime(trigger.trigger_at, tz)}${trigger.rrule ? ` · 重复 (${trigger.rrule})` : ''}`,
          },
        };
      }

      case 'manage_trigger': {
        const parsed = z
          .object({
            id: z.string(),
            action: z.enum(['ack', 'snooze', 'dismiss', 'cancel']),
            snooze_minutes: z.number().int().min(1).max(10080).optional(),
          })
          .parse(args);
        const updated = ctx.scheduler.applyAction(parsed.id, {
          action: parsed.action,
          snooze_minutes: parsed.snooze_minutes,
        });
        if (!updated) {
          return { output: JSON.stringify({ ok: false, error: `未找到提醒 ${parsed.id}` }) };
        }
        return {
          output: JSON.stringify({ ok: true, trigger: updated }),
          changedScope: 'triggers',
          card: {
            id: generateId('card'),
            tool: name,
            action: 'updated',
            entityKind: 'trigger',
            entityId: updated.id,
            title: updated.title,
            subtitle:
              parsed.action === 'snooze'
                ? `已推迟 ${parsed.snooze_minutes ?? 10} 分钟`
                : `状态已更新为 ${updated.status}`,
          },
        };
      }

      case 'list_triggers': {
        const parsed = z
          .object({
            status: z.enum(['pending', 'triggered', 'snoozed', 'acknowledged', 'all']).optional(),
            from_time: z.string().optional(),
            to_time: z.string().optional(),
          })
          .parse(args);
        const triggers = ctx.db.triggers.list({
          status: parsed.status ?? ['pending', 'triggered', 'snoozed'],
          fromTime: parseIsoToMs(parsed.from_time, tz) ?? undefined,
          toTime: parseIsoToMs(parsed.to_time, tz) ?? undefined,
          limit: 20,
        });
        return {
          output: JSON.stringify({
            count: triggers.length,
            triggers: triggers.map((t) => ({
              id: t.id,
              title: t.title,
              status: t.status,
              trigger_at: formatLocalDateTime(t.snoozed_until ?? t.trigger_at, tz),
              rrule: t.rrule,
            })),
          }),
        };
      }

      case 'deep_recall': {
        const parsed = z
          .object({
            query: z.string().min(1),
            time_hint: z.string().optional(),
            max_hops: z.number().int().min(1).max(3).optional(),
          })
          .parse(args);
        const res = await ctx.sagRecall.deepRecall({
          query: parsed.query,
          timeHint: parsed.time_hint,
          maxHops: parsed.max_hops ?? 2,
          timezone: tz,
        });
        const { text } = truncateToTokenBudget(JSON.stringify(res), 2000);
        return {
          output: text,
          card: {
            id: generateId('card'),
            tool: name,
            action: 'recalled',
            entityKind: 'recall',
            title: `深度回忆：${parsed.query}`,
            subtitle: `执行 ${res.hopsUsed} 跳检索，命中 ${res.evidence.length} 条历史证据`,
          },
        };
      }

      case 'remember': {
        const parsed = z
          .object({
            category: MemoryCategorySchema,
            content: z.string().min(2),
            keywords: z.array(z.string().min(1).max(32)).max(12).optional(),
            ttl_kind: MemoryTtlKindSchema.optional(),
            importance: z.number().min(0.1).max(1).optional(),
            profile_section: z
              .enum(['identity', 'preferences', 'routines', 'relationships', 'goals'])
              .optional(),
            profile_key: z.string().optional(),
          })
          .parse(args);

        const mem = ctx.db.memories.create({
          category: parsed.category,
          content: parsed.content,
          keywords: parsed.keywords,
          ttl_kind: parsed.ttl_kind,
          provenance: 'conversation',
          trust_level: 'user_explicit',
          importance: parsed.importance ?? 0.85,
        });

        if (parsed.profile_section) {
          ctx.profileManager.mergeEntries(
            parsed.profile_section,
            [{ key: parsed.profile_key || parsed.category, value: parsed.content }],
            'user_explicit',
          );
        }

        return {
          output: JSON.stringify({ ok: true, memory: mem }),
          changedScope: 'memories',
          card: {
            id: generateId('card'),
            tool: name,
            action: 'remembered',
            entityKind: 'memory',
            entityId: mem.id,
            title: '已记入长期记忆',
            subtitle: mem.content,
            meta: { category: mem.category },
          },
        };
      }

      case 'forget': {
        const parsed = z.object({ query_or_id: z.string().min(1) }).parse(args);
        const byId = ctx.db.memories.getById(parsed.query_or_id);
        const deletedIds: string[] = [];
        if (byId) {
          ctx.db.memories.softDelete(byId.id);
          deletedIds.push(byId.id);
        } else {
          const hits = ctx.db.memories.searchFts(parsed.query_or_id, { limit: 3 });
          for (const h of hits) {
            ctx.db.memories.softDelete(h.memory.id);
            deletedIds.push(h.memory.id);
          }
        }
        return {
          output: JSON.stringify({ ok: true, deleted_count: deletedIds.length, deleted_ids: deletedIds }),
          changedScope: 'memories',
          card: {
            id: generateId('card'),
            tool: name,
            action: 'forgotten',
            entityKind: 'memory',
            title: deletedIds.length > 0 ? `已遗忘 ${deletedIds.length} 条相关记忆` : '未找到匹配的记忆',
            subtitle: parsed.query_or_id,
          },
        };
      }

      default:
        return { output: JSON.stringify({ error: `未知工具：${name}` }) };
    }
  } catch (err) {
    return {
      output: JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      }),
    };
  }
}
