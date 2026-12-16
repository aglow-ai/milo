import { describe, expect, it } from 'vitest';
import {
  SsrfBlockedError,
  assertSafePublicUrl,
  extractMarkdownFromHtml,
  isPrivateOrReservedIp,
  parseOpenAIResponsesSearchBody,
  sliceWithFocusQuery,
} from './index.js';

describe('@milo/web-tools', () => {
  it('blocks private/loopback IPs and non-http protocols against SSRF', async () => {
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('10.0.0.5')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.1')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);

    await expect(assertSafePublicUrl('http://127.0.0.1:3847/api/settings')).rejects.toThrow(
      SsrfBlockedError,
    );
    await expect(assertSafePublicUrl('http://localhost:3847')).rejects.toThrow(SsrfBlockedError);
    await expect(assertSafePublicUrl('file:///etc/passwd')).rejects.toThrow(SsrfBlockedError);
  });

  it('extracts clean markdown from noisy HTML using Readability + Turndown', () => {
    const html = `
      <html>
        <head><title>Milo 架构演进</title></head>
        <body>
          <nav><a href="/">首页</a><a href="/ads">广告位</a></nav>
          <article>
            <h1>Milo 架构演进</h1>
            <p>Milo 采用单文件 SQLite 结合 SAG-Mem 无 Embedding 多跳检索，并支持 Sleep-Time 后台双时态记忆整理。</p>
            <p>在工具治理层面，Milo 统一使用 ToolRegistry 管理内置工具与 MCP 服务器，并保持顶层工具前缀不可变以命中 KV-Cache。</p>
          </article>
          <footer>Copyright 2026</footer>
        </body>
      </html>
    `;
    const res = extractMarkdownFromHtml(html, 'https://example.com/milo');
    expect(res.title).toContain('Milo 架构演进');
    expect(res.markdown).toContain('SAG-Mem');
    expect(res.markdown).not.toContain('广告位');
  });

  it('focus-slices long markdown around query terms', () => {
    const longMd = [
      '## 简介\n' + '这是一段非常长的前言背景介绍文字。'.repeat(120),
      '## 定价方案\n个人版免费，专业版每月 20 美元，支持无限记忆导出。',
      '## 总结\n' + '这是一段很长的结尾总结内容。'.repeat(120),
    ].join('\n\n');

    const sliced = sliceWithFocusQuery(longMd, '定价方案 美元', 400);
    expect(sliced.truncated).toBe(true);
    expect(sliced.text).toContain('专业版每月 20 美元');
  });

  it('parses OpenAI /v1/responses output_text and url_citation annotations', () => {
    const fakeBody = {
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: '上海今天晴转多云，气温 12°C 到 18°C。',
              annotations: [
                {
                  type: 'url_citation',
                  title: '中国天气网 - 上海',
                  url: 'https://www.weather.com.cn/shanghai',
                  start_index: 0,
                  end_index: 16,
                },
              ],
            },
          ],
        },
      ],
    };

    const res = parseOpenAIResponsesSearchBody('上海天气', fakeBody, 5);
    expect(res.providerUsed).toBe('openai');
    expect(res.summary).toContain('12°C');
    expect(res.results).toHaveLength(1);
    expect(res.results[0].url).toBe('https://www.weather.com.cn/shanghai');
  });
});
