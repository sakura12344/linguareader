import type { WordContext } from '@/src/features/lookup/types';
import { DeepSeekError, DeepSeekProvider, RequestCancelledError } from './DeepSeekProvider.ts';
import type {
  AIConfig,
  AIProvider,
  DefinitionResult,
  ProviderRequestOptions,
} from './types';

const API_COOLDOWN_MS = 30_000;

export type ManagerDependencies = {
  getConfig: () => Promise<AIConfig>;
  getApiKey: () => Promise<string | null>;
  localProvider: AIProvider;
  createDeepSeekProvider: (apiKey: string, timeoutMs: number) => AIProvider;
  now: () => number;
};

const defaultDependencies: ManagerDependencies = {
  getConfig: async () => (await import('./AIConfig')).getAIConfig(),
  getApiKey: async () => (await import('./AIConfig')).getDeepSeekApiKey(),
  localProvider: { generateDefinition: async (context, options) => {
    const { LocalProvider } = await import('./LocalProvider');
    return new LocalProvider().generateDefinition(context, options);
  } },
  createDeepSeekProvider: (apiKey, timeoutMs) => new DeepSeekProvider(apiKey, timeoutMs),
  now: Date.now,
};

function logPerformance(result: DefinitionResult): void {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return;

  console.info('[AI] Definition performance', {
    provider: result.provider,
    model: result.model,
    apiRequestMs: result.metrics.apiRequestMs,
    localInferenceMs: result.metrics.localInferenceMs,
    fallback: result.metrics.fallback,
    fallbackReason: result.metrics.fallbackReason,
  });
}

export class AIProviderManager {
  private consecutiveApiFailures = 0;
  private apiCooldownUntil = 0;
  private readonly dependencies: ManagerDependencies;

  constructor(dependencies: ManagerDependencies = defaultDependencies) {
    this.dependencies = dependencies;
  }

  async generateDefinition(
    context: WordContext,
    options: ProviderRequestOptions = {},
  ): Promise<DefinitionResult> {
    const config = await this.dependencies.getConfig();
    if (options.signal?.aborted) throw new RequestCancelledError();
    if (config.secureStoreWarning) {
      return this.generateLocal(
        context,
        options,
        config.secureStoreWarning,
        true,
        null,
        config.secureStoreWarning,
      );
    }

    if (config.mode === 'LOCAL_ONLY') {
      const result = await this.dependencies.localProvider.generateDefinition(context, options);
      logPerformance(result);
      return result;
    }

    if (!config.deepSeekEnabled) {
      if (config.mode === 'API_ONLY') {
        throw new Error('DeepSeek is disabled. Enable it in AI settings before using API-only mode.');
      }
      return this.generateLocal(context, options, 'DeepSeek is disabled by the user.', true);
    }

    const apiKey = await this.dependencies.getApiKey();
    if (!apiKey) {
      if (config.mode === 'API_ONLY') {
        throw new Error('DeepSeek API Key is not configured. Add it in AI settings.');
      }
      return this.generateLocal(context, options, 'DeepSeek API Key is not configured.', true);
    }

    if (config.mode === 'AUTO' && this.dependencies.now() < this.apiCooldownUntil) {
      const remainingMs = this.apiCooldownUntil - this.dependencies.now();
      return this.generateLocal(
        context,
        options,
        `DeepSeek is cooling down after repeated failures (${remainingMs} ms remaining).`,
        true,
      );
    }

    const apiProvider = this.dependencies.createDeepSeekProvider(apiKey, config.timeoutMs);
    try {
      const result = await apiProvider.generateDefinition(context, options);
      this.consecutiveApiFailures = 0;
      this.apiCooldownUntil = 0;
      logPerformance(result);
      return result;
    } catch (error) {
      if (options.signal?.aborted || error instanceof RequestCancelledError) {
        throw new RequestCancelledError();
      }
      if (config.mode === 'API_ONLY') throw error;

      this.consecutiveApiFailures += 1;
      if (this.consecutiveApiFailures >= 2) {
        this.apiCooldownUntil = this.dependencies.now() + API_COOLDOWN_MS;
        this.consecutiveApiFailures = 0;
      }
      const apiRequestMs = error instanceof DeepSeekError ? error.elapsedMs : null;
      const fallbackReason = error instanceof Error ? error.message : String(error);
      return this.generateLocal(
        context,
        options,
        fallbackReason,
        true,
        apiRequestMs,
        error instanceof DeepSeekError ? error.userMessage ?? null : null,
      );
    }
  }

  private async generateLocal(
    context: WordContext,
    options: ProviderRequestOptions,
    fallbackReason: string,
    fallback: boolean,
    apiRequestMs: number | null = null,
    apiWarning: string | null = null,
  ): Promise<DefinitionResult> {
    if (options.signal?.aborted) throw new RequestCancelledError();
    try {
      const localResult = await this.dependencies.localProvider.generateDefinition(context, options);
      const result: DefinitionResult = {
        ...localResult,
        metrics: {
          ...localResult.metrics,
          apiRequestMs,
          fallback,
          fallbackReason: fallback ? fallbackReason : null,
        },
        apiWarning,
      };
      logPerformance(result);
      return result;
    } catch (localError) {
      const message = localError instanceof Error ? localError.message : String(localError);
      throw new Error(
        fallback
          ? `DeepSeek failed (${fallbackReason}); local model fallback also failed (${message}).`
          : message,
      );
    }
  }
}

export const aiProviderManager = new AIProviderManager();

export function generateDefinition(
  context: WordContext,
  options?: ProviderRequestOptions,
): Promise<DefinitionResult> {
  return aiProviderManager.generateDefinition(context, options);
}
