# Milo 个人助手 — 技术架构与设计方案

> **文档状态**：Draft v2.0  
> **最后更新**：2026-12-16  
> **关联文档**：[产品需求文档（PRD）](./requirements.md) · [工具系统、Web 联网与 MCP 集成方案](./tools-and-mcp-design.md)

---

## 1. 架构目标与核心决策

针对个人助手场景中常见的三大工程陷阱——**业务表与 Agent Tool 持续膨胀**、**主链路写记忆导致的延迟与脏数据**、**重型向量/图数据库带来的运维与 Embedding 成本**——本方案确立以下 5 项核心架构决策：

1. **单文件 SQLite 底座（Zero-Ops, Zero-Embedding-Required）**：全量业务状态、记忆数据与 FTS5 全文索引统一落在单个本地 SQLite 文件中；仅需配置任意一家支持的 Chat 模型接口（OpenAI 兼容 / Google Gemini / Anthropic Claude）即可完整运行，不强制依赖 Embedding 服务或外部数据库。
2. **极简能力原语模型（Anti-Bloat Primitives）**：不按业务名词持续建表，将数据层收敛为 **7 张稳定核心表**（`conversations`、`messages`、`user_profile`、`memories`、`items`、`item_links`、`triggers`），未来扩展新实体类型零表结构迁移。
3. **SAG-Mem 无 Embedding 多跳检索 + L1 常驻画像**：全量对话零模型成本写入 SQLite FTS5 保证细节不失真；常规对话靠 L1 画像 + 单跳快检实现低延迟；复杂跨会话回忆按需触发 **SAG2（Query Expansion → Search → Judge → Expand）** 多跳检索引擎。
4. **热冷路径分离（Sleep-Time Compute）+ 双时态记忆**：对话热路径专注低延迟响应与显式工具调用；记忆提炼、双时态冲突消解（`valid_from` / `valid_until` / `superseded_by`）、溯源分级与 L1 画像刷新下沉至后台冷路径异步执行。
5. **MCP / 插件扩展边界**：外部专业应用（Apple/Google Calendar、Notion、邮件、IM 推送等）一律通过标准 MCP 或通知插件接入，保持内核小而稳定。

---

## 2. 系统总体架构

### 2.1 部署与进程形态
采用 **本地单进程常驻服务（Milo Core Server）+ 本地 Web UI**：
- **后台常驻服务**（可配置 macOS `launchd` 开机自启）：统一承载 HTTP/SSE API、Agent 编排器、记忆引擎、Sleep-Time Worker、持久化调度引擎与通知分发器。即使关闭浏览器，提醒与后台整理依然正常运行。
- **Web 前端**：通过 HTTP + SSE 与本地服务通信，渲染流式对话、动作卡片、日程/任务视图、记忆与画像管理及系统设置。

### 2.2 分层模块图

```mermaid
flowchart TB
    subgraph Client["交互与触达层"]
        Web["Web UI (对话 / 日程任务 / 记忆画像 / 设置)"]
        OSNotif["macOS 原生通知 / 浏览器通知"]
        ExtClient["未来扩展端 (菜单栏 / CLI / IM Bot)"]
    end

    subgraph Server["Milo Core Server (本地常驻单进程)"]
        API["REST + SSE API 层"]

        subgraph HotPath["热路径 (实时对话, 低延迟)"]
            CtxBuilder["Context Builder (画像 + 快照 + 单跳快检)"]
            AgentLoop["Agent Orchestrator (Streaming + Tool Calling)"]
            SAG["SAG-Mem 多跳检索引擎 (Search-Judge-Expand)"]
        end

        subgraph ColdPath["冷路径 (Sleep-Time Compute)"]
            SleepWorker["Consolidation Worker (事实提炼 / 双时态冲突消解 / 画像刷新)"]
        end

        subgraph Engine["运行引擎与扩展"]
            ItemSvc["原语服务层 (Items + Links + Zod Schema 校验)"]
            Scheduler["持久化调度引擎 (Tick Scanner + RRULE + Catch-up)"]
            Notifier["通知分发器 (SSE / Web Push / macOS / Webhook)"]
            MCPSlot["MCP Client 扩展槽 (Phase 3)"]
        end
    end

    subgraph LLM["多厂商模型适配层 (OpenAI Compatible / Gemini / Claude)"]
        MainLLM["对话主模型 (Chat + Tool Use)"]
        LiteLLM["轻量模型 (可选, Judge 与 Sleep-Time 整理)"]
    end

    subgraph Storage["本地持久化层"]
        SQLite[("milo.db (SQLite + FTS5)")]
        MdSnap["Markdown 快照导出 (只读/备份)"]
    end

    Web <-->|"HTTP / SSE"| API
    ExtClient -.-> API
    API --> AgentLoop
    API --> ItemSvc
    AgentLoop --> CtxBuilder
    AgentLoop <--> MainLLM
    AgentLoop --> SAG
    AgentLoop --> ItemSvc
    AgentLoop --> Scheduler
    AgentLoop -.-> MCPSlot
    CtxBuilder --> SQLite
    SAG <--> SQLite
    SAG -.-> LiteLLM
    ItemSvc <--> SQLite
    AgentLoop -->|"会话空闲/结束信号"| SleepWorker
    SleepWorker <--> LiteLLM
    SleepWorker <--> SQLite
    Scheduler <--> SQLite
    Scheduler --> Notifier
    Scheduler -.->|"定期触发整理/简报"| SleepWorker
    Notifier --> Web
    Notifier --> OSNotif
    SQLite -.-> MdSnap
```

---

## 3. 数据架构设计（SQLite 单文件）

### 3.1 ER 关系图

```mermaid
erDiagram
    conversations ||--o{ messages : contains
    items ||--o{ triggers : "triggers (optional)"
    items ||--o{ item_links : "connects"
    memories ||--o{ item_links : "connects"

    conversations {
        text id PK
        text title
        text summary
        text summary_upto_msg_id
        text last_consolidated_msg_id
        integer created_at
        integer updated_at
    }
    messages {
        text id PK
        text conversation_id FK
        text role
        text content
        text tool_calls_json
        text tool_call_id
        integer token_estimate
        integer created_at
    }
    user_profile {
        text section PK
        text content_json
        text trust_level
        integer version
        integer updated_at
    }
    memories {
        text id PK
        text category
        text content
        text provenance
        text source_message_id
        text trust_level
        real importance
        text status
        text superseded_by
        integer valid_from
        integer valid_until
        integer access_count
        integer last_accessed_at
        integer created_at
    }
    items {
        text id PK
        text type
        text title
        text content
        text status
        integer start_at
        integer end_at
        integer due_at
        integer priority
        text tags_json
        text props_json
        integer created_at
        integer updated_at
    }
    item_links {
        text id PK
        text from_kind
        text from_id
        text to_kind
        text to_id
        text relation
        integer created_at
    }
    triggers {
        text id PK
        text item_id FK
        text kind
        text title
        integer trigger_at
        text rrule
        text status
        integer snoozed_until
        text channels_json
        text payload_json
        integer last_fired_at
        integer created_at
    }
```

### 3.2 核心表结构 DDL 草案

> 时间戳统一存储 **Unix 毫秒时间戳（INTEGER）**，配合用户时区设置（存于 `settings` 表）在展示与 RRULE 展开时转换，彻底避免跨时区与字符串排序陷阱。

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- 1. 会话与消息（全量原文落盘，永不因摘要压缩丢细节）
CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '新对话',
  summary TEXT, -- 结构化滚动摘要（当前目标 / 已确认结论 / 关键实体与ID / 未决事项）
  summary_upto_msg_id TEXT, -- 滚动摘要已覆盖的最后一条消息水位线
  last_consolidated_msg_id TEXT, -- Sleep-Time 长期记忆已整理的水位线
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool', 'system')),
  content TEXT NOT NULL,
  content_tokens TEXT, -- 中文分词/Bigram 预处理文本，供 FTS5 索引
  tool_calls_json TEXT,
  tool_call_id TEXT,
  token_estimate INTEGER NOT NULL DEFAULT 0, -- 写入时预估的 Token 数，用于上下文预算快速裁剪
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_messages_conv_time ON messages(conversation_id, created_at);

-- 2. L1 核心用户画像（按主题分节存储，作为核心长期事实的结构化视图，不直接硬塞进 System Prompt）
CREATE TABLE user_profile (
  section TEXT PRIMARY KEY, -- identity / preferences / routines / relationships / goals
  content_json TEXT NOT NULL,
  trust_level TEXT NOT NULL DEFAULT 'inferred' CHECK (trust_level IN ('user_explicit', 'inferred')),
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

-- 3. L2 双时态原子记忆（支持生命周期、场景触发词 keywords、冲突替代与来源溯源）
CREATE TABLE memories (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL, -- preference / fact / habit / relationship / decision / context
  content TEXT NOT NULL,
  content_tokens TEXT, -- 正文 + keywords 合并分词，供 FTS5 索引
  keywords_json TEXT NOT NULL DEFAULT '[]', -- 3-6 个场景触发词/同义词，弥补口语提问字面盲区
  ttl_kind TEXT NOT NULL DEFAULT 'permanent' CHECK (ttl_kind IN ('permanent', 'episodic')), -- 永久事实 vs 阶段性上下文
  provenance TEXT NOT NULL, -- conversation / user_manual / external_tool
  source_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  trust_level TEXT NOT NULL CHECK (trust_level IN ('user_explicit', 'inferred', 'external')),
  importance REAL NOT NULL DEFAULT 0.5,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'superseded', 'deleted')),
  superseded_by TEXT REFERENCES memories(id) ON DELETE SET NULL,
  valid_from INTEGER NOT NULL,
  valid_until INTEGER, -- NULL 表示当前仍有效
  access_count INTEGER NOT NULL DEFAULT 0,
  last_accessed_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_memories_active ON memories(status, category, importance DESC);

-- 4. 统一事项与实体原语（Phase 1 内置 event / task / note，可扩展 habit / person / goal）
CREATE TABLE items (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL, -- event / task / note / (future: habit, person, goal...)
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  content_tokens TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'in_progress', 'done', 'cancelled', 'archived')),
  start_at INTEGER,
  end_at INTEGER,
  due_at INTEGER,
  priority INTEGER NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 3), -- 1=高, 2=中, 3=低
  tags_json TEXT NOT NULL DEFAULT '[]',
  props_json TEXT NOT NULL DEFAULT '{}', -- 各 type 专属扩展属性，由应用层 Schema 强校验
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_items_type_status ON items(type, status);
CREATE INDEX idx_items_time_range ON items(start_at, end_at);
CREATE INDEX idx_items_due ON items(due_at, status);

-- 5. 轻量关系图边（任意实体与记忆之间的关联）
CREATE TABLE item_links (
  id TEXT PRIMARY KEY,
  from_kind TEXT NOT NULL CHECK (from_kind IN ('item', 'memory')),
  from_id TEXT NOT NULL,
  to_kind TEXT NOT NULL CHECK (to_kind IN ('item', 'memory')),
  to_id TEXT NOT NULL,
  relation TEXT NOT NULL, -- belongs_to / mentions / depends_on / related_to
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_links_from ON item_links(from_kind, from_id);
CREATE INDEX idx_links_to ON item_links(to_kind, to_id);

-- 6. 统一持久化调度与提醒触发器
CREATE TABLE triggers (
  id TEXT PRIMARY KEY,
  item_id TEXT REFERENCES items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('reminder', 'briefing', 'sleep_consolidate')),
  title TEXT NOT NULL,
  trigger_at INTEGER NOT NULL,
  rrule TEXT, -- RFC 5545 重复规则，如 FREQ=WEEKLY;BYDAY=MO
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'triggered', 'acknowledged', 'snoozed', 'dismissed', 'cancelled')),
  snoozed_until INTEGER,
  channels_json TEXT NOT NULL DEFAULT '["in_app","macos"]',
  payload_json TEXT NOT NULL DEFAULT '{}',
  last_fired_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_triggers_due ON triggers(status, trigger_at);

-- 7. 系统配置（KV 存储，含模型配置、时区、DND 时段等）
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- FTS5 全文检索虚拟表（SAG-Mem 与全局搜索底座）
CREATE VIRTUAL TABLE messages_fts USING fts5(
  message_id UNINDEXED,
  conversation_id UNINDEXED,
  content_tokens,
  tokenize = 'unicode61'
);

CREATE VIRTUAL TABLE memories_fts USING fts5(
  memory_id UNINDEXED,
  content_tokens,
  tokenize = 'unicode61'
);

CREATE VIRTUAL TABLE items_fts USING fts5(
  item_id UNINDEXED,
  type UNINDEXED,
  content_tokens,
  tokenize = 'unicode61'
);
```

### 3.3 `items.props_json` 类型契约示例
通过后端 Schema 注册表（如 Zod / Pydantic）强制校验 `props_json`，避免非结构化垃圾数据：
- `event`: `{ all_day?: boolean, location?: string, rrule?: string, attendees?: string[] }`
- `task`: `{ completed_at?: number, estimate_minutes?: number, checklist?: { text: string, done: boolean }[] }`
- `note`: `{ source_url?: string, pinned?: boolean }`

---

## 4. 记忆引擎详细设计

### 4.1 中文 FTS5 分词策略
SQLite FTS5 内置 `unicode61` 对中文按整段切分，召回率极差。写入 `*_fts` 前通过统一分词预处理函数生成 `content_tokens`：
- **中文片段**：使用轻量分词（TypeScript 可采用 `Intl.Segmenter('zh-CN', { granularity: 'word' })` 叠加 2-gram 切词，零原生编译依赖；Python 可用 `jieba` 搜索引擎模式）。
- **英文与数字**：保留原词小写并按非字母数字切分。
- 查询时对检索词使用完全一致的预处理，确保 BM25 精准命中。

### 4.2 热路径与 SAG2 多跳深度回忆

```mermaid
sequenceDiagram
    actor User as 用户
    participant Agent as Agent 编排器
    participant SAG as SAG-Mem 检索引擎
    participant DB as SQLite (FTS5 + Core)
    participant LLM as 多厂商 LLM 适配层
    participant Sleep as Sleep-Time Worker

    User->>Agent: 发送消息
    par 热路径上下文组装 (< 50ms，不污染顶部 System Prompt)
        Agent->>DB: 读取今明两日日程/高优待办快照 + 极简「记忆主题目录 (Topic Map)」
        Agent->>DB: 基于近 2 轮语境 + 场景触发词 keywords 检索 Top-K 活跃记忆（BM25×重要度×时间衰减）
    end
    Agent->>LLM: 流式请求 (100% 静态 System Prompt + Tools + 历史 + 动态尾部 <current_context>)

    alt 模型看到 Topic Map 或需跨会话深挖细节
        LLM-->>Agent: Tool Call: deep_recall(query, time_hint?)
        loop 最多 3 跳 (Search → Judge → Expand)
            Agent->>SAG: Query Expansion (生成同义词/实体关联查询词)
            SAG->>DB: 并行查 memories_fts + messages_fts + items_fts (BM25)
            SAG->>LLM: 轻量 Judge 筛选有效证据 + 决定是否需要下一跳新线索
        end
        SAG-->>Agent: 返回精炼证据链 (附带日期与会话出处)
    end

    opt 日程/任务/提醒或显式记忆操作
        LLM-->>Agent: Tool Call: upsert_item / schedule_trigger / remember
        Agent->>DB: 校验并持久化，返回结构化动作结果
    end

    LLM-->>User: SSE 流式回复 + 结构化确认卡片

    Note over Agent,Sleep: 回合后静默异步沉淀 (回复完成 ~4 秒防抖触发，零阻塞、无需用户说“请记住”)
    Agent-->>Sleep: 调度异步增量整理任务
    Sleep->>DB: 拉取未整理消息片段 + 相关活跃 memories
    Sleep->>LLM: 批量提炼候选事实 (含 keywords + ttl_kind) + 单次批量消歧 (ADD/UPDATE/SUPERSEDE/NOOP)
    Sleep->>DB: 写入双时态变更、按需刷新/精炼 L1 核心画像
```

#### SAG2 多跳检索（`deep_recall`）控制参数
为兼顾精准度与响应耗时，多跳闭环设置硬边界：
- **最大跳数**：默认 `max_hops = 2`（复杂查询上限 3 跳），每跳 BM25 召回 Top 12 候选片段。
- **早停机制**：Judge 判断当前已收集证据足以回答查询，或新一跳无新增未访问候选 ID 时立即终止。
- **结果去重与窗口补全**：命中某条历史消息时，顺带拉取其前后各 1 条对话（Window ±1）作为完整语境返回给主模型。
- **可选平滑升级**：若用户后续在设置中配置了 Embedding 接口，仅需在首跳召回中叠加余弦相似度 RRF 融合，多跳框架无需改动。

### 4.3 回合后静默沉淀（Turn-End & Sleep-Time Compute）与防污染规则
系统不再要求用户在对话中显式说“请记住”，也不在热路径中同步打断回复，而是在**每轮助手回复完成 4 秒后（防抖合并连续对话）**自动在后台异步触发，同时保留空闲兜底与压缩前 Pre-Compaction Flush：
1. **增量读取**：仅处理 `messages.created_at > last_consolidated_msg_id` 的新增对话，避免重复扫描。
2. **结构化事实提炼（1 次 Lite 调用）**：提炼具有长期或阶段价值的原子事实，同时生成：
   - `keywords`（3–6 个场景触发词/同义词，解决口语化提问字面不重合问题）；
   - `ttl_kind`（`permanent` 永久稳定事实 vs `episodic` 阶段性计划/短期上下文，后者自动按 ~21 天衰减淡出热召回）；
   - 可选 `profile_update`（仅核心身份/长期硬偏好同步更新 L1 结构化视图）。
3. **单次批量双时态冲突消解（至多 1 次 Lite 调用）**：将全部候选事实对应的相似旧记忆一次性汇总给轻量模型做批量 `ADD / UPDATE / SUPERSEDE / NOOP` 决策，将后台调用次数从 $N+1$ 压降至 **≤ 2 次**。
4. **可信度护栏与 L1 自动精炼**：
   - 仅 `trust_level IN ('user_explicit', 'inferred')` 允许写入 L1；`external` 外部内容严禁改写画像；
   - L1 仅作为结构化核心视图与按需检索来源，**绝不直接注入 `systemPrompt` 顶部**；当 L1 超过预算 80% 时后台自动合并去重。

---

## 5. Agent 编排与工具层设计

### 5.1 Context Builder 与长上下文管理机制

个人助手的上下文膨胀不仅来自多轮闲聊，更常源于**大段工具返回结果**与**不断变肥的常驻记忆**。为兼顾响应速度、Token 成本、Prefix Cache 命中率与“压缩不失忆”，Context 管理按 **5 层防线** 设计：

#### 1. 显式分桶预算与 KV-Cache 友好拼装顺序
不为单次请求无限制堆满模型上限（避免 Context Rot 与高昂费用），而是设置可配置的**工作上下文预算**（如默认 `max_context_tokens = min(model_limit * 0.75, 24000)`），并**彻底分离“100% 静态系统指令”与“动态个人记忆”**，最大化命中模型侧 Prompt Prefix Caching：

```mermaid
flowchart LR
    P1["1. 100% 静态前缀: 人设 + 行为规则 + 工具定义 (不含任何记忆)"]
    P2["2. 会话摘要区: 结构化滚动摘要 (仅长会话触发)"]
    P3["3. 活跃历史区: 近N轮对话 + 旧工具折叠 (Append-Only)"]
    P4["4. 动态尾注区: 时间 + 近窗日程 + 记忆目录(Topic Map) + 本轮话题相关记忆"]
    P5["5. 本轮交互区: 用户输入 + Tool Loop + 输出预留"]

    P1 --> P2 --> P3 --> P4 --> P5
```

> **Prefix Cache 核心原则**：
> - `systemPrompt` 中**严禁放入任何动态或可变的用户记忆/画像**，确保后台随时无感沉淀新记忆时，正在进行的会话 Prefix Cache **0 失效**；
> - 每轮动态尾部 `<current_context>` 结合**最近 2 轮语境 + 最新输入**按话题召回 Top-K 相关记忆（自动去重），并附带一行极轻的 **Memory Topic Map**（~50 tokens），让模型既不串台、也不会漏查已知维度。

#### 2. 工具结果封顶与跨轮折叠（Observation Masking）
- **单次返回硬封顶**：任何工具输出超过阈值（如 `2,000 tokens`）时，在工具执行层截断并附带 `truncated: true` 与 `total_count`，引导模型按需缩小条件或分页查询。
- **跨轮自动折叠**：距离当前轮次超过 2 轮的历史 `role: 'tool'` 大段 JSON 返回值，在 Context Builder 组装请求时自动替换为极简占位摘要（如 `[已折叠: query_items 返回 12 条记录，摘要已由后续回复吸收]`）；完整原文仍持久化在 `messages` 表中，随时可回溯。

#### 3. 无损优先的增量滑动压缩（Pre-Compaction Flush）
当 `summary_upto_msg_id` 之后的活跃消息累计 `token_estimate` 超过历史桶预算的 **75%**（软阈值）时，触发增量压缩：
1. **先沉淀再滑出（Pre-Compaction Flush）**：先对即将滑出活跃窗口的旧消息执行一次增量事实提炼，将其中高价值偏好、决定、实体写入双时态 `memories` 表，防止信息在摘要中丢失。
2. **结构化滚动摘要**：使用固定模板更新 `conversations.summary`（包含 **当前主题 / 已确认结论 / 关键实体与 ID / 未决事项**），推进 `summary_upto_msg_id` 水位线，并始终保留**最近 6–10 轮原始消息**在活跃窗口内维持流畅手感。
3. **底层 100% 无损 + SAG-Mem 回溯**：被滑出活跃窗口的历史消息**永不删除**，原文全量保留在 `messages` + `messages_fts` 中；后续任意时刻追问细节时，Agent 可通过 `deep_recall` 精准捞回原始对话。

#### 4. 常驻内容防膨胀护栏
- **L1 核心画像硬封顶（≤ 1,000 tokens）**：Sleep-Time 刷新画像超限时，强制合并同义条目并将低频细节降级保留在 L2 `memories`，不让常驻 Prompt 持续膨胀。
- **近窗快照收敛**：动态尾注仅注入「今明两日日程 + Top 5 紧急/即将到期任务 + 未确认提醒」，其余长尾数据由模型按需调用 `query_items`。

#### 5. 极端长上下文兜底
- **超长用户输入自动转存**：若用户一次性粘贴超大文本（如超过 `4,000 tokens` 的文档或会议纪要），后端自动将其落盘为 `item(type='note')` 并写入 `items_fts`，对话窗口内仅保留前段预览与 `item_id`，由 Agent 按需分段检索处理。
- **发送前预估 + 400 超限自愈**：写入消息时缓存本地 `token_estimate`（留 15% 安全冗余）；若上游仍返回 `context_length_exceeded`，编排器自动执行一轮激进降级（折叠全部历史工具输出并收窄活跃窗口）后重试一次，避免直接中断对话。

### 5.2 精简内置工具规格（10 个核心原语工具）

| 分组 | 工具名 | 核心参数 | 行为说明 |
| :--- | :--- | :--- | :--- |
| **事项原语** | `upsert_item` | `id?, type, title, content?, status?, start_at?, end_at?, due_at?, priority?, tags?, props?` | 创建或更新 `event / task / note`，内置 Schema 校验 |
| | `query_items` | `types?, status?, from_time?, to_time?, keyword?, limit?` | 按时间范围、状态、关键词统一查询日程/任务/速记 |
| | `delete_item` | `id, reason?` | 软删除或取消指定事项，并级联取消其未触发提醒 |
| | `link_items` | `from_kind, from_id, to_kind, to_id, relation` | 建立事项与事项/记忆之间的关系 |
| **调度原语** | `schedule_trigger` | `item_id?, title, trigger_at, rrule?, channels?` | 创建一次性或周期性提醒触发器 |
| | `manage_trigger` | `id, action(ack\|snooze\|dismiss\|cancel), snooze_minutes?` | 确认、推迟（Snooze）或取消提醒 |
| | `list_triggers` | `status?, from_time?, to_time?` | 查看即将触发或已错过的提醒列表 |
| **记忆原语** | `deep_recall` | `query, time_hint?, max_hops?` | 触发 SAG2 多跳检索引擎深挖历史对话与记忆 |
| | `remember` | `category, content, importance?` | 用户显式要求记住时直接以 `user_explicit` 写入 |
| | `forget` | `query_or_id` | 检索并令指定错误/敏感记忆失效或删除 |

> **LLM 调用保护**：Tool Calling 循环设置最大步数上限（如 `max_steps = 6`），单工具执行异常时返回结构化错误信息交由模型优雅降级回复，防止死循环。

### 5.3 多厂商模型适配层（`@milo/llm`）

为避免绑定单一模型协议，上层（`@milo/agent`、`@milo/memory`）完全面向统一的内部抽象 `LLMProvider` 编程，底层通过独立 Adapter 屏蔽 **OpenAI 兼容协议、Google Gemini、Anthropic Claude** 的协议差异。

#### 1. 统一抽象契约
- `chatStream(req: UnifiedChatRequest): AsyncIterable<UnifiedStreamEvent>`：统一产出 `text_delta`、`tool_call_delta`、`tool_call_done`、`usage`、`done` 事件。
- `generateStructured<T>(req: UnifiedChatRequest, schema: ZodSchema<T>): Promise<T>`：供 SAG2 Judge、Query Expansion、Sleep-Time 事实提炼与冲突消解调用，内部自动完成各家结构化输出适配与 Zod 校验（解析失败时最多带错误提示重试 1 次）。
- **统一错误归一化（`LLMError`）**：将三家不同的 HTTP/SDK 异常映射为统一错误码（`context_length_exceeded`、`rate_limited`、`auth_failed`、`invalid_request`、`network_error`），确保上层的 400 超限降级自愈和退避重试对所有厂商一致生效。

#### 2. 三大协议差异映射（Adapter 内部消化）

| 维度 | OpenAI 兼容（OpenAI / DeepSeek / OpenRouter / Ollama） | Google Gemini（`@google/genai`） | Anthropic Claude（`@anthropic-ai/sdk`） |
| :--- | :--- | :--- | :--- |
| **System 指令** | `messages` 首条 `role: 'system'` | 顶层 `systemInstruction` | 顶层独立 `system` 字段 |
| **工具调用与结果** | `tool_calls` + `role: 'tool'` | `functionCall` / `functionResponse` parts（保留思考签名透传） | `tool_use` / `tool_result` content blocks（保证 `user`/`assistant` 严格交替） |
| **结构化 JSON 输出** | `response_format` (`json_schema` / `json_object`) | `responseMimeType: 'application/json'` + `responseSchema` | 原生 Structured Outputs 或强制单 Tool Calling（`tool_choice`）兜底 |
| **Prefix Cache 优化** | 依赖稳定前缀自动命中 | 隐式自动前缀缓存（超长上下文可选显式 Cache） | Adapter 在稳定前缀块与历史断点自动注入 `cache_control: { type: 'ephemeral' }` |
| **自定义端点** | 支持任意 `baseURL` + `apiKey` | 支持官方 API Key / 自定义代理 `baseURL` | 支持官方 API Key / 自定义代理 `baseURL` |

#### 3. 跨厂商双槽位路由（Model Router）
系统支持在设置中维护多组 Provider 配置，并将模型能力按职责拆分为两个可**跨厂商混搭**的逻辑槽位：
- **`primary_model`**：负责主对话、复杂推理与 Tool Calling（如 Claude Sonnet / Gemini Pro / GPT / DeepSeek）。
- **`lite_model`**（可选，未配置时回退至 `primary_model`）：负责 SAG2 Judge、Query Expansion、会话标题生成与 Sleep-Time 后台整理（如 Gemini Flash / Claude Haiku / DeepSeek / 本地 Ollama），显著降低日常运行成本与后台延迟。

---

## 6. 调度与提醒引擎设计

### 6.1 提醒状态机

```mermaid
stateDiagram-v2
    [*] --> pending : 创建提醒
    pending --> triggered : 到达 trigger_at
    triggered --> acknowledged : 用户点击「知道了」
    triggered --> snoozed : 用户点击 Snooze (+10m/+1h)
    triggered --> dismissed : 用户忽略
    snoozed --> triggered : 到达 snoozed_until
    pending --> cancelled : 关联事项删除或用户取消
    acknowledged --> [*]
    dismissed --> [*]
    cancelled --> [*]
```

### 6.2 可靠性与幂等机制
- **轻量持久化轮询**：调度器每 15 秒扫描一次 `triggers` 表中 `(status = 'pending' AND trigger_at <= now)` 或 `(status = 'snoozed' AND snoozed_until <= now)` 的记录。
- **事务级防重**：扫描命中后先在 SQLite 事务内原子更新 `status = 'triggered'` 与 `last_fired_at = now`，再派发通知，保证同一提醒不会被重复触发。
- **周期重复展开（RRULE）**：若命中记录带有 `rrule`（如每周一 09:00），在触发当前实例的同时自动计算并写入下一次 `trigger_at` 实例。
- **离线补偿（Catch-up）**：服务启动或检测到相邻两次 Tick 间隔超过阈值（如电脑休眠恢复 > 2 分钟）时，查询所有过期未确认提醒；若过期条目 > 1 条，聚合发送一条汇总通知并推送到前端待处理队列，避免瞬间弹出几十条弹窗。

### 6.3 多通道通知分发器
抽象统一 `NotificationChannel` 接口：
1. **In-App SSE Channel**：通过持久 SSE 连接实时推送给打开的 Web 界面，弹出带「知道了 / 推迟 10 分钟 / 推迟 1 小时」按钮的提醒卡片。
2. **Browser Notification Channel**：前端收到 SSE 提醒事件且页面在后台标签时，调用 Web Notification API。
3. **macOS Native Channel**：后端调用 `osascript`（或可选 `terminal-notifier`）发送原生系统通知，**关闭浏览器仍可准时送达**。
4. **Webhook / IM Channel（Phase 3）**：可扩展飞书、钉钉、Telegram、Bark 推送插件。

---

## 7. API 与前后端通信概要

| 类别 | 端点示例 | 说明 |
| :--- | :--- | :--- |
| **对话** | `GET /api/conversations`、`POST /api/conversations` | 会话列表与新建 |
| | `POST /api/conversations/:id/messages` (SSE) | 流式发送消息，依次推送 `token`、`tool_action`、`done` 事件 |
| **事项与看板** | `GET/POST /api/items`、`PATCH/DELETE /api/items/:id` | 统一查询与管理日程、任务、速记 |
| **提醒与实时推送** | `GET /api/triggers`、`POST /api/triggers/:id/action` | 查询提醒、执行确认 / Snooze / 取消 |
| | `GET /api/events/stream` (SSE) | 全局实时事件流（提醒触发、后台记忆更新通知） |
| **记忆与画像** | `GET/PATCH /api/profile` | 查看与手动编辑 L1 核心画像 |
| | `GET/POST/PATCH/DELETE /api/memories`、`GET /api/memories/export.md` | 管理双时态记忆、手动触发整理与导出 Markdown |
| **系统设置** | `GET/PATCH /api/settings`、`POST /api/settings/test-llm`、`POST /api/settings/test-notify` | 模型连通性校验与通知测试 |

---

## 8. 技术栈选型与工程目录规划

当前开发环境已具备 **Node.js v22.22 + pnpm** 与 **Python 3.13 + uv**。

### 8.1 方案对比

| 维度 | 方案 A：全栈 TypeScript（推荐） | 方案 B：Python FastAPI + React |
| :--- | :--- | :--- |
| **后端框架** | Node.js 22 + Hono / Fastify + TypeScript | FastAPI + Python 3.13 (`uv`) |
| **前端框架** | React + Vite + Tailwind CSS | React + Vite + Tailwind CSS |
| **SQLite 与校验** | `better-sqlite3` + FTS5 + Zod + `Intl.Segmenter` 中文切词 | `sqlite3`/SQLAlchemy + FTS5 + Pydantic + `jieba` |
| **AI 与 MCP SDK** | `openai` + `@google/genai` + `@anthropic-ai/sdk` + `@modelcontextprotocol/sdk` | `openai` + `google-genai` + `anthropic` + `mcp` |
| **综合评价** | 前后端同语言共享类型契约，单仓库开发、联调、构建与常驻运行最顺滑 | 若后续计划深度定制 Python NLP/本地重排模型（如自训 JEV）则更顺手 |

### 8.2 Monorepo 分包架构与依赖边界（以方案 A 为例）

将核心子系统下沉至 `packages/`，使 `apps/server` 保持为极薄的 HTTP/SSE 网关与进程装配壳。这样每个核心引擎均可**独立单测、零循环依赖**，且未来扩展 CLI、macOS 菜单栏、IM Bot 或独立 MCP Memory Server 时可直接复用 `packages/*`。

#### 分层包职责（6 个核心包 + 薄应用壳）

| 层级 | 包名 | 核心职责 | 允许依赖 |
| :--- | :--- | :--- | :--- |
| **L0 契约层** | `@milo/shared` | 领域类型、Zod Schema（`items.props_json` 契约、SSE 事件协议、错误码）、时间/时区与 Token 估算工具 | 无 |
| **L1 设施层** | `@milo/db` | SQLite（WAL）连接与 Migration、中文分词预处理（`Intl.Segmenter` + Bigram）、FTS5 检索封装、核心表 Repository | `shared` |
| | `@milo/llm` | 多厂商模型适配（OpenAI 兼容 / Google Gemini / Anthropic Claude）、跨厂商 `primary`/`lite` 路由、统一流式/Tool/结构化输出与错误归一化 | `shared` |
| **L2 引擎层** | `@milo/memory` | L1 核心画像管理（含 `trust_level` 护栏）、SAG-Mem 多跳检索（Search–Judge–Expand）、Sleep-Time 双时态整理与 Markdown 导出 | `shared`, `db`, `llm` |
| | `@milo/scheduler` | `triggers` 持久化轮询（Tick + 事务防重锁）、RRULE 展开、Catch-up 离线补偿、`NotificationChannel` 分发器（macOS / SSE / Webhook） | `shared`, `db` |
| | `@milo/agent` | Context Builder（分桶预算 / KV-Cache 排序 / Observation Masking / Pre-Compaction Flush）、10 个内置原语工具、Tool Loop 与 MCP 扩展槽 | `shared`, `db`, `llm`, `memory`, `scheduler` |
| **L3 应用壳** | `apps/server` | 薄常驻网关：依赖装配（Bootstrap）、REST + SSE 路由、进程信号与后台定时器启停、托管 Web 静态产物 | `packages/*` |
| | `apps/web` | React + Vite 前端界面（对话 / 日程与任务 / 记忆画像 / 设置） | `shared` |

#### 包依赖关系（严格无环 DAG）

```mermaid
flowchart TD
    server["apps/server (薄 HTTP+SSE 网关)"]
    web["apps/web (React Web UI)"]
    agent["@milo/agent (Context管理 / 工具 / Tool Loop)"]
    memory["@milo/memory (L1画像 / SAG-Mem / Sleep-Time)"]
    scheduler["@milo/scheduler (Tick / RRULE / Catch-up / 通知)"]
    db["@milo/db (SQLite / 迁移 / 中文分词 / FTS5)"]
    llm["@milo/llm (OpenAI / Gemini / Claude 多厂商适配)"]
    shared["@milo/shared (类型 / Zod Schema / 协议契约)"]

    server --> agent
    server --> memory
    server --> scheduler
    server --> db
    web --> shared
    agent --> memory
    agent --> scheduler
    agent --> db
    agent --> llm
    memory --> db
    memory --> llm
    scheduler --> db
    db --> shared
    llm --> shared
```

#### 目录结构规划

```text
Milo/
├── docs/
│   ├── requirements.md          # 产品需求文档 (PRD)
│   └── technical-design.md      # 技术架构与详细设计
├── packages/
│   ├── shared/                  # @milo/shared: 类型、Zod Schema、SSE 协议、Token/时间工具
│   │   └── src/
│   │       ├── schemas/         # items props / trigger / memory / api contracts
│   │       └── utils/           # token-estimator / time / errors
│   ├── db/                      # @milo/db: SQLite 引擎、迁移、分词与仓储
│   │   └── src/
│   │       ├── migrations/      # SQLite DDL 版本迁移脚本
│   │       ├── fts/             # 中文分词 + Bigram + BM25 查询构造
│   │       └── repos/           # conversations / messages / items / links / triggers / memories / profile
│   ├── llm/                     # @milo/llm: 多厂商模型适配层
│   │   └── src/
│   │       ├── types.ts         # UnifiedChatRequest / UnifiedStreamEvent / LLMProvider 接口
│   │       ├── errors.ts        # 跨厂商统一错误归一化 (LLMError)
│   │       ├── router.ts        # primary / lite 跨厂商槽位路由
│   │       ├── structured.ts    # 统一结构化 JSON 输出与 Zod 校验重试
│   │       └── adapters/        # openai.ts / gemini.ts / anthropic.ts 原生协议适配器
│   ├── memory/                  # @milo/memory: 独立记忆与 SAG-Mem 引擎（可复用于 MCP Server）
│   │   └── src/
│   │       ├── profile.ts       # L1 核心画像读取、1000t 封顶与 trust_level 护栏
│   │       ├── sag-recall.ts    # Query Expansion + Search-Judge-Expand 多跳检索
│   │       ├── sleep-worker.ts  # Sleep-Time 双时态提炼与 ADD/UPDATE/SUPERSEDE 消解
│   │       └── exporter.ts      # 可读 Markdown 快照导出
│   ├── scheduler/               # @milo/scheduler: 统一调度与多通道提醒
│   │   └── src/
│   │       ├── engine.ts        # Tick 轮询、事务防重、RRULE 展开、Catch-up 离线补偿
│   │       └── channels/        # NotificationChannel 接口 + macOS / EventBus / Webhook 实现
│   └── agent/                   # @milo/agent: Agent 编排与 Context 管理
│       └── src/
│           ├── context/         # 分桶预算、Prefix Cache 排序、Observation Masking、Pre-Compaction Flush
│           ├── tools/           # 10 个内置原语工具定义与执行器
│           ├── mcp/             # MCP Client 扩展槽 (Phase 3)
│           └── orchestrator.ts  # 流式对话与 Tool Calling 执行环
├── apps/
│   ├── server/                  # 薄常驻服务壳：DI 装配、HTTP/SSE 路由、进程生命周期
│   │   └── src/
│   │       ├── bootstrap.ts
│   │       └── routes/
│   └── web/                     # React + Vite 前端界面
│       └── src/
│           ├── pages/           # Chat / Schedule & Tasks / Memory / Settings
│           └── components/      # 流式消息、动作确认卡片、提醒弹窗
└── data/                        # 运行时本地数据（已 gitignore）
    └── milo.db                  # 单文件 SQLite 数据库
```

---

## 9. 关键技术风险与应对

| 风险点 | 潜在问题 | 缓解策略 |
| :--- | :--- | :--- |
| **中文 BM25 同义词漏召回** | 用户问"戒咖啡"而历史原文是"喝美式睡不着" | 索引期使用中文分词 + Bigram；`deep_recall` 首跳强制执行轻量 Query Expansion 扩展同义词与实体词；Phase 2 预留可选 Embedding 混合开关 |
| **相对时间解析偏差** | 模型把"下周三"算错日期或时区偏移 | System Prompt 注入精确本地日期、星期与本周/下周日历锚点；工具入参强制 ISO-8601 带时区格式并由后端二次合法性校验 |
| **后台记忆整理漂移或幻觉** | Sleep-Time Worker 过度推断用户意图 | 严格提示词约束（仅提炼有明确依据的事实）；记录 `source_message_id` 溯源；界面提供一键撤销/删除；外部低可信数据禁止改写 L1 画像 |
| **休眠唤醒提醒风暴** | 电脑合盖两天后打开瞬间弹出大量提醒 | Catch-up 检测到多条过期提醒时自动聚合为一条「错过提醒汇总」，避免系统通知刷屏 |
| **长会话与工具返回撑爆上下文** | 上下文超限报错、费用飙升或压缩后丢失细节 | 采用分桶预算 + KV-Cache 友好拼装 + 历史工具结果折叠 + Pre-Compaction Flush 滑动摘要 + 原文全量入 FTS5 支持 `deep_recall` 无损回溯 |

---

## 10. 实施前待确认技术项

1. **技术栈拍板**：采用 **方案 A（全栈 TypeScript）** 还是 **方案 B（Python FastAPI + React）**？
2. **后台常驻方式**：Phase 1 先提供一键前台/后台启动脚本，还是同时提供 macOS `launchd` 开机自启安装脚本？
3. **默认测试模型**：你在开发验收阶段最先用于联调的是哪几家模型（如 Claude / Gemini / OpenAI / DeepSeek / 本地 Ollama）？便于我们在开发时优先验证对应 Adapter 的流式 Tool Calling 与 Prompt Caching 表现。
