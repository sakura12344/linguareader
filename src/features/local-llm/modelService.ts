import { initLlama, type LlamaContext } from 'llama.rn';
import { TurboModuleRegistry } from 'react-native';
import type { WordContext } from '@/src/features/lookup/types';
import { getCompletionText } from './completionText';
import { buildDefinitionPrompt } from './definitionPrompt';
import { parseDefinition, type WordDefinition } from './definitionParser';
import { downloadFailure } from './downloadErrors';
import { LOCAL_MODEL } from './modelCatalog';
import {
  downloadModel,
  deleteInstalledModel,
  inspectInstalledModel,
  ModelRepositoryError,
  verifyInstalledModel,
} from './modelRepository';

export type ModelStatus =
  | 'NOT_INSTALLED'
  | 'NOT_LOADED'
  | 'LOADING'
  | 'READY'
  | 'GENERATING'
  | 'ERROR';

export type ModelSnapshot = {
  status: ModelStatus;
  hasLoadedContext?: boolean;
  needsDevelopmentBuild?: boolean;
  error?: string;
  isMemoryError?: boolean;
  loadingProgress?: number;
  loadTimeMs?: number;
};

export type InferenceMetrics = {
  firstTokenMs: number | null;
  inferenceMs: number;
  promptTokens: number;
  generatedTokens: number;
  tokensPerSecond: number;
  gpuEnabled: boolean;
  gpuReason: string;
};

export type DefinitionResult = {
  definition: WordDefinition;
  metrics: InferenceMetrics;
};

const JSON_SCHEMA = {
  type: 'object',
  properties: {
    partOfSpeech: {
      type: 'string',
      enum: ['名词', '动词', '形容词', '副词', '代词', '介词', '连词', '数词', '感叹词', '助动词', '限定词', '短语动词', '名词短语', '动词短语', '介词短语', '称呼语', '固定表达', '其他'],
    },
    selectedCandidateId: { type: 'string' },
    lookupText: { type: 'string' },
    lookupType: { type: 'string', enum: ['word', 'phrase'] },
    sourceLanguage: { type: 'string' },
    definition: { type: 'string' },
    englishDefinition: { type: 'string' },
    needsMoreContext: { type: 'boolean' },
  },
  required: [
    'selectedCandidateId',
    'lookupText',
    'lookupType',
    'sourceLanguage',
    'partOfSpeech',
    'definition',
    'englishDefinition',
    'needsMoreContext',
  ],
  additionalProperties: false,
};

class LlamaNativeModuleUnavailableError extends Error {}

const listeners = new Set<(snapshot: ModelSnapshot) => void>();
let snapshot: ModelSnapshot = { status: 'NOT_INSTALLED' };
let llamaContext: LlamaContext | null = null;
let loadingPromise: Promise<LlamaContext> | null = null;
let downloadPromise: Promise<Awaited<ReturnType<typeof downloadModel>>> | null = null;
let requestQueue: Promise<void> = Promise.resolve();

const nativeModuleUnavailableMessage =
  '当前 App 未包含 llama.rn 原生模块。请安装包含本地推理模块的 Android Development Build（不是 Expo Go）。如果模型之前是在 Expo Go 中下载的，新 App 可能需要重新下载。';

function updateSnapshot(next: ModelSnapshot): void {
  snapshot = next;
  listeners.forEach((listener) => listener(snapshot));
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function requireLlamaNativeModule(): void {
  if (!TurboModuleRegistry.get('RNLlama')) {
    throw new LlamaNativeModuleUnavailableError(nativeModuleUnavailableMessage);
  }
}

function isMemoryFailure(error: unknown): boolean {
  return /out of memory|oom|bad_alloc|failed to allocate|cannot allocate memory|memory allocation|not enough memory/i
    .test(errorText(error));
}

function excerptAroundWord(text: string | undefined, word: string, maxLength: number): string {
  if (!text) return '';
  if (text.length <= maxLength) return text;

  const index = text.toLowerCase().indexOf(word.toLowerCase());
  const start = index < 0
    ? 0
    : Math.max(0, Math.min(index - Math.floor(maxLength / 2), text.length - maxLength));
  const prefix = start > 0 ? '... ' : '';
  const end = Math.min(text.length, start + maxLength);
  const suffix = end < text.length ? ' ...' : '';
  return `${prefix}${text.slice(start, end)}${suffix}`;
}

function reportFailure(error: unknown): never {
  const detail = errorText(error);
  const needsDevelopmentBuild = error instanceof LlamaNativeModuleUnavailableError
    || /cannot read property ['"]?install['"]? of null|cannot read properties of null.*install|jsi bindings not installed/i
      .test(detail);
  const memoryError = isMemoryFailure(error);
  const message = needsDevelopmentBuild
    ? nativeModuleUnavailableMessage
    : memoryError
      ? '内存不足，无法加载或运行本地模型。请关闭其他应用后重试。'
      : detail;
  updateSnapshot({
    status: 'ERROR',
    hasLoadedContext: Boolean(llamaContext),
    needsDevelopmentBuild,
    isMemoryError: memoryError,
    error: message,
  });
  throw needsDevelopmentBuild ? new Error(message) : error instanceof Error ? error : new Error(detail);
}

async function ensureLoaded(): Promise<LlamaContext> {
  if (llamaContext) return llamaContext;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    updateSnapshot({ status: 'LOADING', loadingProgress: 0 });
    try {
      requireLlamaNativeModule();
      const installed = await verifyInstalledModel();
      const startedAt = Date.now();
      const context = await initLlama({
        model: installed.path,
        n_ctx: LOCAL_MODEL.contextSize,
        n_batch: 128,
        n_ubatch: 128,
        n_parallel: 1,
        n_gpu_layers: 0,
      }, (progress) => {
        updateSnapshot({
          status: 'LOADING',
          loadingProgress: Math.max(0, Math.min(1, progress / 100)),
        });
      });

      llamaContext = context;
      updateSnapshot({
        status: 'READY',
        hasLoadedContext: true,
        loadTimeMs: Date.now() - startedAt,
      });
      return context;
    } catch (error) {
      reportFailure(error);
    }
  })().finally(() => {
    loadingPromise = null;
  });
  return loadingPromise;
}

export function getModelSnapshot(): ModelSnapshot {
  return snapshot;
}

export function subscribeToModelStatus(
  listener: (next: ModelSnapshot) => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function refreshModelStatus(): Promise<ModelSnapshot> {
  if (snapshot.status === 'LOADING' || snapshot.status === 'GENERATING') return snapshot;
  try {
    const installed = await inspectInstalledModel();
    const next = llamaContext
      ? { ...snapshot, status: 'READY' as const, hasLoadedContext: true }
      : { status: installed ? 'NOT_LOADED' as const : 'NOT_INSTALLED' as const };
    updateSnapshot(next);
  } catch (error) {
    if (!(error instanceof ModelRepositoryError)) return reportFailure(error);
    updateSnapshot({ status: 'ERROR', error: error.message });
  }
  return snapshot;
}

export function downloadTestModel(
  onProgress: (progress: number) => void,
): Promise<void> {
  if (downloadPromise) return downloadPromise.then(() => undefined);
  updateSnapshot({ status: 'NOT_INSTALLED', hasLoadedContext: false });
  downloadPromise = downloadModel(onProgress).finally(() => {
    downloadPromise = null;
  });
  return downloadPromise.then(() => {
    updateSnapshot({ status: 'NOT_LOADED', hasLoadedContext: false });
  }, (error) => reportFailure(downloadFailure(error)));
}

export function loadModel(): Promise<void> {
  return enqueue(async () => {
    await ensureLoaded();
  });
}

function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const result = requestQueue.then(operation);
  requestQueue = result.then(() => undefined, () => undefined);
  return result;
}

export function getWordDefinition(wordContext: WordContext): Promise<DefinitionResult> {
  return enqueue(async () => {
    const context = await ensureLoaded();
    updateSnapshot({ status: 'GENERATING', loadTimeMs: snapshot.loadTimeMs });

    const promptContext = {
      clickedWord: wordContext.word,
      sentence: excerptAroundWord(wordContext.sentence, wordContext.word, 1_500),
      previousSentence: excerptAroundWord(wordContext.previousSentence, wordContext.word, 400),
      nextSentence: excerptAroundWord(wordContext.nextSentence, wordContext.word, 400),
      paragraphContext: wordContext.paragraphContext === wordContext.sentence
        ? ''
        : excerptAroundWord(wordContext.paragraphContext, wordContext.word, 800),
      candidates: (wordContext.candidates ?? [{
        id: 'C01',
        text: wordContext.word,
        cfi: wordContext.cfi,
      }]).map(({ id, text }) => ({ id, text })),
    };
    const startedAt = Date.now();
    let firstTokenMs: number | null = null;
    try {
      const result = await context.completion({
        prompt: buildDefinitionPrompt(promptContext),
        n_predict: LOCAL_MODEL.maxOutputTokens,
        temperature: 0.1,
        response_format: {
          type: 'json_schema',
          json_schema: { strict: true, schema: JSON_SCHEMA },
        },
      }, () => {
        if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt;
      });

      if (result.context_full || result.truncated) {
        throw new Error('The model ran out of context before completing the definition.');
      }

      const raw = getCompletionText(result);
      const definition = parseDefinition(raw, wordContext.word, wordContext.candidates ?? [{
        id: 'C01',
        text: wordContext.word,
        cfi: wordContext.cfi,
      }]);
      updateSnapshot({ status: 'READY', hasLoadedContext: true, loadTimeMs: snapshot.loadTimeMs });
      return {
        definition,
        metrics: {
          firstTokenMs,
          inferenceMs: Date.now() - startedAt,
          promptTokens: result.timings.prompt_n,
          generatedTokens: result.timings.predicted_n,
          tokensPerSecond: result.timings.predicted_per_second,
          gpuEnabled: context.gpu,
          gpuReason: context.reasonNoGPU,
        },
      };
    } catch (error) {
      let failure: unknown = error;
      if (isMemoryFailure(error) && llamaContext === context) {
        try {
          await context.release();
          llamaContext = null;
        } catch (releaseError) {
          failure = new Error(`${errorText(error)}; model cleanup failed: ${errorText(releaseError)}`);
        }
      }
      reportFailure(failure);
    }
  });
}

export function unloadModel(): Promise<void> {
  return enqueue(async () => {
    const context = llamaContext;
    try {
      if (context) await context.release();
      llamaContext = null;
      updateSnapshot({ status: 'NOT_LOADED', hasLoadedContext: false });
    } catch (error) {
      reportFailure(error);
    }
  });
}

export function uninstallModel(): Promise<void> {
  return enqueue(async () => {
    if (downloadPromise) {
      throw new Error('Wait for the local model download to finish before uninstalling it.');
    }
    if (loadingPromise) await loadingPromise;

    const context = llamaContext;
    if (context) await context.release();
    llamaContext = null;
    deleteInstalledModel();
    updateSnapshot({ status: 'NOT_INSTALLED', hasLoadedContext: false });
  });
}
