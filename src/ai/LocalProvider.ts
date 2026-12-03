import type { WordContext } from '@/src/features/lookup/types';
import {
  downloadTestModel as downloadLocalModel,
  getModelSnapshot,
  getWordDefinition,
  loadModel as loadLocalModel,
  refreshModelStatus,
  subscribeToModelStatus,
  unloadModel as unloadLocalModel,
  uninstallModel as uninstallLocalModel,
  type ModelSnapshot,
} from '@/src/features/local-llm/modelService';
import type { AIProvider, DefinitionResult, ProviderRequestOptions } from './types';
import { RequestCancelledError } from './DeepSeekProvider';

const MODEL = 'Qwen3.5-2B';

export class LocalProvider implements AIProvider {
  async generateDefinition(
    context: WordContext,
    options: ProviderRequestOptions = {},
  ): Promise<DefinitionResult> {
    if (options.signal?.aborted) throw new RequestCancelledError();
    const result = await getWordDefinition(context);
    if (options.signal?.aborted) throw new RequestCancelledError();
    const latencyMs = result.metrics.inferenceMs;
    return {
      ...result.definition,
      provider: 'local',
      model: MODEL,
      latencyMs,
      metrics: {
        apiRequestMs: null,
        localInferenceMs: result.metrics.inferenceMs,
        fallback: false,
        fallbackReason: null,
        firstTokenMs: result.metrics.firstTokenMs,
        inferenceMs: result.metrics.inferenceMs,
        promptTokens: result.metrics.promptTokens,
        generatedTokens: result.metrics.generatedTokens,
        tokensPerSecond: result.metrics.tokensPerSecond,
        gpuEnabled: result.metrics.gpuEnabled,
        gpuReason: result.metrics.gpuReason,
      },
      apiWarning: null,
    };
  }
}

export const getLocalModelSnapshot = getModelSnapshot;
export const refreshLocalModelStatus = refreshModelStatus;
export const subscribeToLocalModelStatus = subscribeToModelStatus;
export const downloadLocalModelForSetup = downloadLocalModel;
export const loadLocalModelForSetup = loadLocalModel;
export const unloadLocalModelForSetup = unloadLocalModel;
export const uninstallLocalModelForSetup = uninstallLocalModel;

export type { ModelSnapshot };
