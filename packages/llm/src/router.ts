import type { AppSettings, ProviderConfig } from '@milo/shared';
import { AnthropicAdapter } from './adapters/anthropic.js';
import { GeminiAdapter } from './adapters/gemini.js';
import { OpenAIAdapter } from './adapters/openai.js';
import { LLMError } from './errors.js';
import type { LLMProvider } from './types.js';

export function createProviderAdapter(config: ProviderConfig): LLMProvider {
  switch (config.type) {
    case 'openai':
      return new OpenAIAdapter(config);
    case 'gemini':
      return new GeminiAdapter(config);
    case 'anthropic':
      return new AnthropicAdapter(config);
  }
}

export interface ResolvedModelSlot {
  provider: LLMProvider;
  model: string;
  providerConfig: ProviderConfig;
}

export class ModelRouter {
  private readonly providerCache = new Map<string, LLMProvider>();

  constructor(private getSettings: () => AppSettings) {}

  private getOrCreateAdapter(config: ProviderConfig): LLMProvider {
    const cacheKey = `${config.id}:${config.type}:${config.baseURL ?? ''}:${config.apiKey}`;
    let adapter = this.providerCache.get(cacheKey);
    if (!adapter) {
      adapter = createProviderAdapter(config);
      this.providerCache.set(cacheKey, adapter);
    }
    return adapter;
  }

  private resolveSlot(slot: AppSettings['primarySlot'], settings: AppSettings): ResolvedModelSlot | null {
    if (!slot) return null;
    const config = settings.providers.find((p) => p.id === slot.providerId);
    if (!config) return null;
    if (!config.apiKey && !config.baseURL?.includes('localhost') && !config.baseURL?.includes('127.0.0.1')) {
      return null;
    }
    return {
      provider: this.getOrCreateAdapter(config),
      model: slot.model || config.defaultModel,
      providerConfig: config,
    };
  }

  hasConfiguredModel(): boolean {
    const settings = this.getSettings();
    return this.resolveSlot(settings.primarySlot, settings) !== null;
  }

  getPrimary(): ResolvedModelSlot {
    const settings = this.getSettings();
    const resolved = this.resolveSlot(settings.primarySlot, settings);
    if (!resolved) {
      throw new LLMError(
        'not_configured',
        '尚未配置可用的大模型 API Key。请前往「设置」页面配置 OpenAI 兼容、Google Gemini 或 Anthropic Claude 接口。',
      );
    }
    return resolved;
  }

  getLite(): ResolvedModelSlot {
    const settings = this.getSettings();
    const lite = this.resolveSlot(settings.liteSlot, settings);
    if (lite) return lite;
    return this.getPrimary();
  }

  async testProvider(config: ProviderConfig, model?: string) {
    const adapter = createProviderAdapter(config);
    return adapter.testConnection(model || config.defaultModel);
  }
}
