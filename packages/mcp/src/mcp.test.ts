import { describe, expect, it } from 'vitest';
import {
  McpHostManager,
  buildIsolatedChildEnv,
  parseMcpConfigJson,
  sanitizeMcpToolName,
} from './index.js';

describe('@milo/mcp', () => {
  it('isolates child env and never leaks host LLM API keys', () => {
    const fakeHostEnv = {
      PATH: '/usr/bin:/bin',
      HOME: '/Users/demo',
      OPENAI_API_KEY: 'sk-secret-do-not-leak',
      ANTHROPIC_API_KEY: 'sk-ant-secret',
      CUSTOM_HOST_SECRET: 'top-secret',
    };

    const env = buildIsolatedChildEnv({ GITHUB_TOKEN: 'ghp_explicit' }, fakeHostEnv);
    expect(env.PATH).toBe('/usr/bin:/bin');
    expect(env.HOME).toBe('/Users/demo');
    expect(env.GITHUB_TOKEN).toBe('ghp_explicit');
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.CUSTOM_HOST_SECRET).toBeUndefined();
  });

  it('sanitizes MCP tool names into <=64 char LLM-safe identifiers', () => {
    expect(sanitizeMcpToolName('github-main', 'create_issue')).toBe('mcp__github-main__create_issue');
    expect(sanitizeMcpToolName('my server!', 'search.files/all')).toBe('mcp__my_server__search_files_all');

    const longName = sanitizeMcpToolName(
      'very_long_server_identifier_name_here',
      'extremely_long_tool_name_that_exceeds_sixty_four_characters_total',
    );
    expect(longName.length).toBeLessThanOrEqual(64);
    expect(/^[a-zA-Z0-9_-]{1,64}$/.test(longName)).toBe(true);
  });

  it('parses Claude Desktop / Cursor mcpServers JSON format', () => {
    const parsed = parseMcpConfigJson({
      mcpServers: {
        filesystem: {
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-filesystem', '/tmp'],
          env: { READ_ONLY: 'true' },
        },
        remoteDocs: {
          url: 'https://mcp.example.com/mcp',
          headers: { Authorization: 'Bearer token123' },
        },
      },
    });

    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.transport).toBe('stdio');
    expect(parsed[0]?.command).toBe('npx');
    expect(parsed[0]?.env).toEqual({ READ_ONLY: 'true' });
    expect(parsed[1]?.transport).toBe('http');
    expect(parsed[1]?.url).toBe('https://mcp.example.com/mcp');
  });

  it('isolates connection failures for broken MCP servers without throwing', async () => {
    const manager = new McpHostManager();
    await manager.syncServers([
      {
        id: 'broken-stdio',
        name: 'Broken Stdio',
        enabled: true,
        transport: 'stdio',
        command: 'nonexistent-binary-milo-test-xyz',
        args: [],
        disabledTools: [],
        timeoutMs: 3000,
      },
      {
        id: 'disabled-srv',
        name: 'Disabled Server',
        enabled: false,
        transport: 'http',
        url: 'https://example.com/mcp',
        disabledTools: [],
        timeoutMs: 3000,
      },
    ]);

    const statuses = manager.getStatuses();
    expect(statuses).toHaveLength(2);
    const broken = statuses.find((s) => s.id === 'broken-stdio');
    const disabled = statuses.find((s) => s.id === 'disabled-srv');
    expect(broken?.status).toBe('error');
    expect(broken?.lastError).toBeTruthy();
    expect(disabled?.status).toBe('disconnected');

    await manager.closeAll();
  });
});
