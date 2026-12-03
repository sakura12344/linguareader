import type { WordContext } from '@/src/features/lookup/types';
import type { WordDefinition } from '@/src/features/local-llm/definitionParser';

export type AIProviderId = 'deepseek' | 'local';
export type AIProviderMode = 'AUTO' | 'LOCAL_ONLY' | 'API_ONLY';

export type AIConfig = {
  mode: AIProviderMode;
  deepSeekEnabled: boolean;
  timeoutMs: number;
  privacyNoticeAcknowledged: boolean;
  secureStoreWarning?: string;
};

export type AIPerformanceMetrics = {
  apiRequestMs: number | null;
  localInferenceMs: number | null;
  fallback: boolean;
  fallbackReason: string | null;
  firstTokenMs?: number | null;
  inferenceMs?: number;
  promptTokens?: number;
  generatedTokens?: number;
  tokensPerSecond?: number;
  gpuEnabled?: boolean;
  gpuReason?: string;
};

export type DefinitionResult = WordDefinition & {
  provider: AIProviderId;
  model: string;
  latencyMs: number;
  metrics: AIPerformanceMetrics;
  apiWarning: string | null;
};

export type ProviderRequestOptions = {
  signal?: AbortSignal;
};

export interface AIProvider {
  generateDefinition(
    context: WordContext,
    options?: ProviderRequestOptions,
  ): Promise<DefinitionResult>;
}
