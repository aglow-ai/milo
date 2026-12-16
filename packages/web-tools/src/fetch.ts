import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import TurndownService from 'turndown';
import {
  type AppSettings,
  type WebToolsSettings,
  estimateTokens,
  truncateToTokenBudget,
} from '@milo/shared';
import { TtlCache } from './cache.js';
import {
  type OpenAIWebCredentials,
  parseOpenAIResponsesSearchBody,
  resolveOpenAIWebCredentials,
} from './search.js';
import { assertSafePublicUrl, safeFetchText } from './ssrf.js';

export interface WebFetchResult {
  url: string;
  finalUrl: string;
  title: string;
  domain: string;
  content: string;
  modeUsed: 'local' | 'openai' | 'jina';
  tokenEstimate: number;
  truncated: boolean;
  cached?: boolean;
}

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
});

export function extractMarkdownFromHtml(html: string, url: string): { title: string; markdown: string } {
  const { document } = parseHTML(html);
  const reader = new Readability(document as unknown as ConstructorParameters<typeof Readability>[0]);
  const article = reader.parse();

  if (article?.content) {
    const md = turndown.turndown(article.content).trim();
    return {
      title: article.title?.trim() || document.title?.trim() || url,
      markdown: md,
    };
  }

  // Fallback: strip scripts/styles and grab readable body text
  for (const el of document.querySelectorAll('script,style,noscript,nav,footer,aside')) {
    el.remove();
  }
  const fallbackText = (document.body?.textContent ?? '')
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    title: document.title?.trim() || url,
    markdown: fallbackText,
  };
}

export function sliceWithFocusQuery(
  markdown: string,
  focusQuery: string | undefined,
  maxTokens = 2500,
): { text: string; truncated: boolean } {
  if (estimateTokens(markdown) <= maxTokens) {
    return { text: markdown, truncated: false };
  }

  if (!focusQuery || !focusQuery.trim()) {
    return truncateToTokenBudget(markdown, maxTokens, '\n...(网页正文较长已截断，可传入 focus_query 聚焦特定段落)');
  }

  const terms = focusQuery
    .toLowerCase()
    .split(/[\s,，。；;]+/)
    .filter((t) => t.length >= 2);
  const paragraphs = markdown.split(/\n{2,}/).filter((p) => p.trim().length > 0);

  const scored = paragraphs.map((p, idx) => {
    const lower = p.toLowerCase();
    let score = idx === 0 ? 1 : 0; // slightly prefer intro
    for (const term of terms) {
      if (lower.includes(term)) score += 3;
    }
    return { idx, p, score };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const selected: Array<{ idx: number; p: string }> = [];
  let used = 0;
  for (const item of scored) {
    const t = estimateTokens(item.p);
    if (used + t > maxTokens - 60 && selected.length > 0) continue;
    selected.push({ idx: item.idx, p: item.p });
    used += t;
  }

  selected.sort((a, b) => a.idx - b.idx);
  return {
    text: selected.map((s) => s.p).join('\n\n') + '\n...(已按 focus_query 抽取相关段落)',
    truncated: true,
  };
}

export class WebFetchEngine {
  private readonly cache = new TtlCache<WebFetchResult>(15 * 60 * 1000, 100);

  async fetchPage(
    params: { url: string; focusQuery?: string },
    web: WebToolsSettings,
    appSettings?: AppSettings,
  ): Promise<WebFetchResult> {
    // Always enforce SSRF check first even before OpenAI or Jina fetch!
    const parsedUrl = await assertSafePublicUrl(params.url);
    const domain = parsedUrl.hostname;
    const cacheKey = `${web.fetchMode}:${parsedUrl.toString()}:${params.focusQuery ?? ''}`;
    const hit = this.cache.get(cacheKey);
    if (hit) return { ...hit, cached: true };

    const openaiCreds = resolveOpenAIWebCredentials(web, appSettings);
    let result: WebFetchResult;

    if (web.fetchMode === 'openai') {
      if (!openaiCreds) {
        throw new Error('web_fetch 已设为 OpenAI 模式，但未配置 OpenAI API Key。');
      }
      result = await this.fetchViaOpenAI(parsedUrl.toString(), domain, params.focusQuery, openaiCreds, web.timeoutMs);
    } else {
      // 'local' or 'auto'
      try {
        const localRes = await this.fetchLocally(parsedUrl.toString(), domain, params.focusQuery, web.timeoutMs);
        if (web.fetchMode === 'auto' && localRes.content.length < 120) {
          if (openaiCreds) {
            result = await this.fetchViaOpenAI(
              parsedUrl.toString(),
              domain,
              params.focusQuery,
              openaiCreds,
              web.timeoutMs,
            );
          } else if (web.allowJinaReader) {
            result = await this.fetchViaJina(parsedUrl.toString(), domain, params.focusQuery, web.timeoutMs);
          } else {
            result = localRes;
          }
        } else {
          result = localRes;
        }
      } catch (localErr) {
        if (web.fetchMode === 'auto' && openaiCreds) {
          result = await this.fetchViaOpenAI(
            parsedUrl.toString(),
            domain,
            params.focusQuery,
            openaiCreds,
            web.timeoutMs,
          );
        } else if (web.fetchMode === 'auto' && web.allowJinaReader) {
          result = await this.fetchViaJina(parsedUrl.toString(), domain, params.focusQuery, web.timeoutMs);
        } else {
          throw localErr;
        }
      }
    }

    this.cache.set(cacheKey, result);
    return result;
  }

  private async fetchLocally(
    url: string,
    domain: string,
    focusQuery: string | undefined,
    timeoutMs: number,
  ): Promise<WebFetchResult> {
    const raw = await safeFetchText(url, { timeoutMs, maxBytes: 2 * 1024 * 1024 });
    const ct = raw.contentType.toLowerCase();

    let title = url;
    let bodyMd = raw.bodyText;

    if (ct.includes('text/html') || ct.includes('application/xhtml')) {
      const extracted = extractMarkdownFromHtml(raw.bodyText, raw.finalUrl);
      title = extracted.title;
      bodyMd = extracted.markdown;
    }

    const sliced = sliceWithFocusQuery(bodyMd, focusQuery, 2500);
    return {
      url,
      finalUrl: raw.finalUrl,
      title,
      domain,
      content: sliced.text,
      modeUsed: 'local',
      tokenEstimate: estimateTokens(sliced.text),
      truncated: sliced.truncated,
    };
  }

  private async fetchViaOpenAI(
    url: string,
    domain: string,
    focusQuery: string | undefined,
    creds: OpenAIWebCredentials,
    timeoutMs: number,
  ): Promise<WebFetchResult> {
    const prompt = focusQuery
      ? `请访问并阅读该网页内容：${url}\n重点关注与「${focusQuery}」相关的信息，提取准确标题、核心事实与关键细节（用简洁 Markdown 输出，不要编造未在页面出现的内容）。`
      : `请访问并阅读该网页内容：${url}\n提取网页准确标题与核心正文要点（用简洁 Markdown 输出，不要编造未在页面出现的内容）。`;

    const res = await fetch(`${creds.baseUrl}/responses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: creds.model,
        tools: [{ type: 'web_search_preview' }],
        input: prompt,
      }),
      signal: AbortSignal.timeout(Math.max(timeoutMs, 35_000)),
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new Error(errBody?.error?.message ?? `OpenAI 网页读取失败 (HTTP ${res.status})`);
    }

    const data = (await res.json()) as Record<string, unknown>;
    const parsed = parseOpenAIResponsesSearchBody(url, data, 3);
    const title = parsed.results[0]?.title || domain;
    const text = parsed.summary || '（未能从该页面提取到正文）';
    const sliced = truncateToTokenBudget(text, 2500);

    return {
      url,
      finalUrl: url,
      title,
      domain,
      content: sliced.text,
      modeUsed: 'openai',
      tokenEstimate: estimateTokens(sliced.text),
      truncated: sliced.truncated,
    };
  }

  private async fetchViaJina(
    url: string,
    domain: string,
    focusQuery: string | undefined,
    timeoutMs: number,
  ): Promise<WebFetchResult> {
    const res = await fetch(`https://r.jina.ai/${url}`, {
      headers: { Accept: 'text/markdown' },
      signal: AbortSignal.timeout(Math.max(timeoutMs, 20_000)),
    });
    if (!res.ok) {
      throw new Error(`Jina Reader 抓取失败 (HTTP ${res.status})`);
    }
    const md = await res.text();
    const titleMatch = md.match(/^Title:\s*(.+)$/m);
    const title = titleMatch?.[1]?.trim() || domain;
    const sliced = sliceWithFocusQuery(md, focusQuery, 2500);
    return {
      url,
      finalUrl: url,
      title,
      domain,
      content: sliced.text,
      modeUsed: 'jina',
      tokenEstimate: estimateTokens(sliced.text),
      truncated: sliced.truncated,
    };
  }
}
