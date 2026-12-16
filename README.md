# Milo — Local-First Personal Memory & Schedule Assistant

Milo 是一个**本地优先（Local-First）、持续演化的个人数字助理**，旨在解决两件事：
1. **越来越了解你**：L1 核心画像常驻上下文 + SAG-Mem 无 Embedding 多跳检索 + Sleep-Time 双时态记忆整理。
2. **管住时间与提醒**：极简原语统一管理日程、任务、速记与持久化提醒（支持应用内浮窗、浏览器通知、macOS 原生系统通知与离线补偿）。

## 核心特性

- **单文件 SQLite 底座**：全量数据与中文 FTS5 全文索引落在单个 `data/milo.db`，零外部数据库运维、不强制依赖 Embedding 服务。
- **多厂商模型原生适配**：支持 **OpenAI 兼容接口（OpenAI / DeepSeek / OpenRouter / 本地 Ollama）**、**Google Gemini**、**Anthropic Claude**，支持主对话模型（Primary）与后台轻量模型（Lite）跨厂商混搭。
- **现代分层记忆系统**：
  - **L1 核心画像**：可查可改，Token 预算封顶（默认 ≤ 1000 tokens），带可信度护栏防止低可信来源污染。
  - **SAG-Mem 多跳回忆**：原文全量入 FTS5 零写入损耗，按需触发 `Query Expansion → BM25 Search → Judge → Expand` 串联跨会话线索。
  - **Sleep-Time 后台整理**：热冷路径分离，后台异步提炼双时态事实（`ADD / UPDATE / SUPERSEDE / NOOP`），支持一键导出可读 Markdown 快照。
- **五层长上下文防线**：分桶预算、KV-Cache 友好拼装、历史工具结果折叠（Observation Masking）、Pre-Compaction Flush 滑动摘要与超长文本自动归档。
- **可靠日程与提醒**：持久化 `triggers` 调度、RFC 5545 重复规则（RRULE）、快捷 Snooze、免打扰时段（DND）与休眠离线补偿（Catch-up）。

## 快速启动

```bash
# 1. 安装依赖
pnpm install

# 2. 开发模式（同时启动后端常驻服务 :3847 与前端 Vite :5173）
pnpm dev

# 或：单进程生产模式构建与运行（访问 http://127.0.0.1:3847）
pnpm build
pnpm start
```

打开页面后，进入左侧 **「设置」** 配置任一家模型 API Key（OpenAI 兼容 / Gemini / Claude）即可开始使用。

## Monorepo 分包架构

- `packages/shared` — 共享领域类型、Zod Schema 契约、SSE 事件、Token 与时间工具
- `packages/db` — SQLite WAL、版本迁移、中文分词 + Bigram、FTS5 索引与核心表仓储
- `packages/llm` — OpenAI / Gemini / Claude 原生协议适配器、跨厂商槽位路由与统一错误归一化
- `packages/memory` — L1 画像管理、SAG-Mem 多跳检索、Sleep-Time 双时态整理与 Markdown 导出
- `packages/scheduler` — 持久化触发器调度、RRULE、离线补偿与多通道通知分发（macOS / SSE / Webhook）
- `packages/agent` — 五层 Context Builder、10 个内置原语工具与流式编排器
- `apps/server` — 薄 Hono HTTP/SSE 常驻网关与静态产物托管
- `apps/web` — React + Vite + Tailwind CSS 生产级 Web UI

详见 [产品需求文档](./docs/requirements.md) 与 [技术架构方案](./docs/technical-design.md)。
