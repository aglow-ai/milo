import type { AppSettings, WebToolsSettings } from '@milo/shared';
import { TtlCache } from './cache.js';

export interface WebSearchCitation {
  title: string;
  url: string;
  snippet: string;
  publishedAt?: string;
}

export interface WebSearchResult {
  query: string;
  providerUsed: 'openai' | 'tavily' | 'brave' | 'searxng';
  summary?: string;
  results: WebSearchCitation[];
  cached?: boolean;
}

export interface OpenAIWebCredentials {
  apiKey: string;
  baseUrl: string;
  model: string;
}

/**
 * Resolves independent OpenAI web credentials first; falls back to the main OpenAI provider
 * or process.env.OPENAI_API_KEY so zero-config works smoothly while independent config always wins.
 */
export function resolveOpenAIWebCredentials(
  web: WebToolsSettings,
  appSettings?: AppSettings,
): OpenAIWebCredentials | null {
  const mainOpenAI = appSettings?.providers.find((p) => p.type === 'openai');
  const apiKey =
    web.openaiApiKey.trim() ||
    mainOpenAI?.apiKey.trim() ||
    process.env.OPENAI_API_KEY?.trim() ||
    '';

  const baseUrl = (
    web.openaiBaseUrl.trim() ||
    mainOpenAI?.baseURL?.trim() ||
    'https://api.openai.com/v1'
  ).replace(/\/+$/, '');

  const model = web.openaiModel.trim() || mainOpenAI?.defaultModel || 'gpt-6.3-astra';

  if (!apiKey) return null;
  return { apiKey, baseUrl, model };
}

/**
 * Extracts text and url_citation annotations from an OpenAI /v1/responses JSON body.
 */
export function parseOpenAIResponsesSearchBody(
  query: string,
  body: Record<string, unknown>,
  maxResults: number,
): WebSearchResult {
  const outputTextParts: string[] = [];
  const citationsByUrl = new Map<string, WebSearchCitation>();

  if (typeof body.output_text === 'string' && body.output_text.trim()) {
    outputTextParts.push(body.output_text.trim());
  }

  const outputs = Array.isArray(body.output) ? body.output : [];
  for (const item of outputs as Array<Record<string, unknown>>) {
    if (item.type === 'message' && Array.isArray(item.content)) {
      for (const block of item.content as Array<Record<string, unknown>>) {
        if (typeof block.text === 'string' && block.text.trim()) {
          if (outputTextParts.length === 0) {
            outputTextParts.push(block.text.trim());
          }
        }
        if (Array.isArray(block.annotations)) {
          for (const ann of block.annotations as Array<Record<string, unknown>>) {
            if (ann.type === 'url_citation' && typeof ann.url === 'string') {
              if (!citationsByUrl.has(ann.url)) {
                const start = typeof ann.start_index === 'number' ? ann.start_index : 0;
                const end = typeof ann.end_index === 'number' ? ann.end_index : 0;
                const fullText = typeof block.text === 'string' ? block.text : '';
                const snippet =
                  end > start && fullText
                    ? fullText.slice(Math.max(0, start - 80), Math.min(fullText.length, end + 100)).trim()
                    : '';
                citationsByUrl.set(ann.url, {
                  title: (typeof ann.title === 'string' && ann.title.trim()) || ann.url,
                  url: ann.url,
                  snippet,
                });
              }
            }
          }
        }
      }
    }
  }

  return {
    query,
    providerUsed: 'openai',
    summary: outputTextParts.join('\n').trim(),
    results: [...citationsByUrl.values()].slice(0, maxResults),
  };
}

export class WebSearchEngine {
  private readonly cache = new TtlCache<WebSearchResult>(10 * 60 * 1000, 80);

  async search(
    params: { query: string; maxResults?: number; recencyDays?: number },
    web: WebToolsSettings,
    appSettings?: AppSettings,
  ): Promise<WebSearchResult> {
    const query = params.query.trim();
    if (!query) throw new Error('搜索关键词不能为空');
    const maxResults = Math.min(8, Math.max(1, params.maxResults ?? 5));
    const cacheKey = `${web.searchProvider}:${query}:${maxResults}:${params.recencyDays ?? ''}`;
    const hit = this.cache.get(cacheKey);
    if (hit) return { ...hit, cached: true };

    const tavilyKey = web.tavilyApiKey.trim() || process.env.TAVILY_API_KEY?.trim() || '';
    const braveKey = web.braveApiKey.trim() || process.env.BRAVE_API_KEY?.trim() || '';
    const searxngUrl = web.searxngBaseUrl.trim() || process.env.SEARXNG_BASE_URL?.trim() || '';
    const openaiCreds = resolveOpenAIWebCredentials(web, appSettings);

    const mode = web.searchProvider;
    let res: WebSearchResult;

    if (mode === 'openai') {
      if (!openaiCreds) {
        throw new Error('未配置 OpenAI 联网搜索 API Key，请前往「设置 → 工具与 MCP」配置。');
      }
      res = await this.searchOpenAI(
        query,
        maxResults,
        params.recencyDays,
        openaiCreds,
        Math.max(web.timeoutMs, 45_000),
      );
    } else if (mode === 'tavily') {
      if (!tavilyKey) throw new Error('未配置 Tavily API Key，请前往「设置 → 工具与 MCP」配置。');
      res = await this.searchTavily(query, maxResults, params.recencyDays, tavilyKey, web.timeoutMs);
    } else if (mode === 'brave') {
      if (!braveKey) throw new Error('未配置 Brave Search API Key，请前往「设置 → 工具与 MCP」配置。');
      res = await this.searchBrave(query, maxResults, params.recencyDays, braveKey, web.timeoutMs);
    } else if (mode === 'searxng') {
      if (!searxngUrl) throw new Error('未配置 SearXNG 地址，请前往「设置 → 工具与 MCP」配置。');
      res = await this.searchSearxng(query, maxResults, searxngUrl, web.timeoutMs);
    } else {
      // auto mode: prefer configured dedicated search provider, else OpenAI /v1/responses web_search_preview
      if (tavilyKey) {
        res = await this.searchTavily(query, maxResults, params.recencyDays, tavilyKey, web.timeoutMs);
      } else if (braveKey) {
        res = await this.searchBrave(query, maxResults, params.recencyDays, braveKey, web.timeoutMs);
      } else if (searxngUrl) {
        res = await this.searchSearxng(query, maxResults, searxngUrl, web.timeoutMs);
      } else if (openaiCreds) {
        res = await this.searchOpenAI(
          query,
          maxResults,
          params.recencyDays,
          openaiCreds,
          Math.max(web.timeoutMs, 45_000),
        );
      } else {
        throw new Error('尚未配置任何可用的联网搜索凭据，请前往「设置 → 工具与 MCP」配置 OpenAI / Tavily / Brave / SearXNG。');
      }
    }

    this.cache.set(cacheKey, res);
    return res;
  }

  private async searchOpenAI(
    query: string,
    maxResults: number,
    recencyDays: number | undefined,
    creds: OpenAIWebCredentials,
    timeoutMs: number,
  ): Promise<WebSearchResult> {
    const prompt = recencyDays
      ? `请联网搜索以下问题（优先最近 ${recencyDays} 天内的最新信息），并用简洁中文给出关键事实摘要和来源：${query}`
      : `请联网搜索以下问题，并用简洁中文给出关键事实摘要和来源：${query}`;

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
      signal: AbortSignal.timeout(Math.max(timeoutMs, 30_000)),
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new Error(
        errBody?.error?.message ?? `OpenAI 联网搜索失败 (HTTP ${res.status})`,
      );
    }

    const data = (await res.json()) as Record<string, unknown>;
    return parseOpenAIResponsesSearchBody(query, data, maxResults);
  }

  private async searchTavily(
    query: string,
    maxResults: number,
    recencyDays: number | undefined,
    apiKey: string,
    timeoutMs: number,
  ): Promise<WebSearchResult> {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        max_results: maxResults,
        include_answer: true,
        ...(recencyDays ? { days: recencyDays } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      throw new Error(`Tavily 搜索失败 (HTTP ${res.status})`);
    }
    const data = (await res.json()) as {
      answer?: string;
      results?: Array<{ title?: string; url?: string; content?: string; published_date?: string }>;
    };
    return {
      query,
      providerUsed: 'tavily',
      summary: data.answer,
      results: (data.results ?? []).slice(0, maxResults).map((r) => ({
        title: r.title || r.url || '未命名来源',
        url: r.url || '',
        snippet: (r.content || '').slice(0, 400),
        publishedAt: r.published_date,
      })),
    };
  }

  private async searchBrave(
    query: string,
    maxResults: number,
    recencyDays: number | undefined,
    apiKey: string,
    timeoutMs: number,
  ): Promise<WebSearchResult> {
    const sp = new URLSearchParams({ q: query, count: String(maxResults) });
    if (recencyDays) {
      sp.set('freshness', recencyDays <= 1 ? 'pd' : recencyDays <= 7 ? 'pw' : 'pm');
    }
    const res = await fetch(`https://api.search.brave.com/res/v1/web/search?${sp.toString()}`, {
      headers: {
        Accept: 'application/json',
        'X-Subscription-Token': apiKey,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`Brave Search 失败 (HTTP ${res.status})`);
    }
    const data = (await res.json()) as {
      web?: { results?: Array<{ title?: string; url?: string; description?: string; age?: string }> };
    };
    return {
      query,
      providerUsed: 'brave',
      results: (data.web?.results ?? []).slice(0, maxResults).map((r) => ({
        title: r.title || r.url || '未命名来源',
        url: r.url || '',
        snippet: (r.description || '').slice(0, 400),
        publishedAt: r.age,
      })),
    };
  }

  private async searchSearxng(
    query: string,
    maxResults: number,
    baseUrl: string,
    timeoutMs: number,
  ): Promise<WebSearchResult> {
    const clean = baseUrl.replace(/\/+$/, '');
    const res = await fetch(`${clean}/search?format=json&q=${encodeURIComponent(query)}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`SearXNG 搜索失败 (HTTP ${res.status})`);
    }
    const data = (await res.json()) as {
      results?: Array<{ title?: string; url?: string; content?: string; publishedDate?: string }>;
    };
    return {
      query,
      providerUsed: 'searxng',
      results: (data.results ?? []).slice(0, maxResults).map((r) => ({
        title: r.title || r.url || '未命名来源',
        url: r.url || '',
        snippet: (r.content || '').slice(0, 400),
        publishedAt: r.publishedDate,
      })),
    };
  }
}
