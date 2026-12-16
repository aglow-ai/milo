import { createHash } from 'node:crypto';
import type { McpServerConfig } from '@milo/shared';

const ALLOWED_HOST_ENV_KEYS = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'NODE_ENV',
  'TERM',
] as const;

/**
 * Builds a minimal, isolated environment for stdio MCP child processes.
 * Never inherits Milo's LLM API keys or arbitrary host secrets from process.env.
 */
export function buildIsolatedChildEnv(
  customEnv?: Record<string, string>,
  hostEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const result: Record<string, string> = {};

  for (const key of ALLOWED_HOST_ENV_KEYS) {
    const val = hostEnv[key];
    if (typeof val === 'string' && val.length > 0) {
      result[key] = val;
    }
  }

  if (customEnv) {
    for (const [key, value] of Object.entries(customEnv)) {
      const trimmedKey = key.trim();
      if (!trimmedKey) continue;
      result[trimmedKey] = String(value);
    }
  }

  return result;
}

function cleanSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'tool';
}

/**
 * Normalizes an MCP (serverId, toolName) pair into an LLM-safe function name:
 * `mcp__<server>__<tool>` matching `^[a-zA-Z0-9_-]{1,64}$`.
 */
export function sanitizeMcpToolName(serverId: string, toolName: string): string {
  const s = cleanSegment(serverId);
  const t = cleanSegment(toolName);
  const full = `mcp__${s}__${t}`;
  if (full.length <= 64) return full;

  const hash = createHash('sha256').update(`${serverId}::${toolName}`).digest('hex').slice(0, 6);
  const prefix = `mcp__${s.slice(0, 18)}__`;
  const maxToolLen = Math.max(4, 64 - prefix.length - 1 - hash.length);
  return `${prefix}${t.slice(0, maxToolLen)}_${hash}`;
}

export function slugifyServerId(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `mcp-${createHash('sha256').update(name).digest('hex').slice(0, 8)}`;
}

function normalizeRawServerEntry(
  fallbackId: string,
  raw: Record<string, unknown>,
): McpServerConfig {
  const name =
    typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : fallbackId;
  const id =
    typeof raw.id === 'string' && raw.id.trim()
      ? slugifyServerId(raw.id)
      : slugifyServerId(fallbackId || name);

  const hasUrl = typeof raw.url === 'string' && raw.url.trim().length > 0;
  const transport =
    raw.transport === 'http' || (raw.transport !== 'stdio' && hasUrl && !raw.command)
      ? 'http'
      : 'stdio';

  const args = Array.isArray(raw.args)
    ? raw.args.map((item) => String(item))
    : undefined;

  const env =
    raw.env && typeof raw.env === 'object' && !Array.isArray(raw.env)
      ? Object.fromEntries(
          Object.entries(raw.env as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
        )
      : undefined;

  const headers =
    raw.headers && typeof raw.headers === 'object' && !Array.isArray(raw.headers)
      ? Object.fromEntries(
          Object.entries(raw.headers as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
        )
      : undefined;

  const disabledTools = Array.isArray(raw.disabledTools)
    ? raw.disabledTools.map((t) => String(t))
    : [];

  const timeoutMs =
    typeof raw.timeoutMs === 'number' && raw.timeoutMs >= 3000 && raw.timeoutMs <= 120000
      ? Math.round(raw.timeoutMs)
      : 30000;

  return {
    id,
    name,
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    transport,
    command: typeof raw.command === 'string' && raw.command.trim() ? raw.command.trim() : undefined,
    args,
    env,
    url: hasUrl ? String(raw.url).trim() : undefined,
    headers,
    disabledTools,
    timeoutMs,
  };
}

/**
 * Parses standard Claude Desktop / Cursor `{ "mcpServers": { ... } }` JSON,
 * a single server object, or an array of server configs.
 */
export function parseMcpConfigJson(input: unknown): McpServerConfig[] {
  const parsed = typeof input === 'string' ? JSON.parse(input) : input;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('MCP 配置必须是有效的 JSON 对象或数组');
  }

  if (Array.isArray(parsed)) {
    return parsed.map((entry, idx) => {
      if (!entry || typeof entry !== 'object') {
        throw new Error(`第 ${idx + 1} 项不是有效的 MCP 配置对象`);
      }
      return normalizeRawServerEntry(`mcp-${idx + 1}`, entry as Record<string, unknown>);
    });
  }

  const record = parsed as Record<string, unknown>;
  if (record.mcpServers && typeof record.mcpServers === 'object' && !Array.isArray(record.mcpServers)) {
    const entries = Object.entries(record.mcpServers as Record<string, unknown>);
    if (entries.length === 0) {
      throw new Error('mcpServers 中未包含任何服务器配置');
    }
    return entries.map(([key, value]) => {
      if (!value || typeof value !== 'object') {
        throw new Error(`服务器 "${key}" 的配置无效`);
      }
      return normalizeRawServerEntry(key, value as Record<string, unknown>);
    });
  }

  // Single server config object
  if (typeof record.command === 'string' || typeof record.url === 'string') {
    const fallback = typeof record.name === 'string' ? record.name : 'mcp-server';
    return [normalizeRawServerEntry(fallback, record)];
  }

  throw new Error('未能识别的 MCP JSON 格式，支持 { "mcpServers": { ... } } 或单个服务器对象');
}
