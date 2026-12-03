import type { WordContext } from '@/src/features/lookup/types';
import type { DefinitionResult, ModelSnapshot } from './modelService';

const snapshot: ModelSnapshot = { status: 'NOT_INSTALLED' };

export function getModelSnapshot(): ModelSnapshot {
  return snapshot;
}

export function subscribeToModelStatus(
  _listener: (next: ModelSnapshot) => void,
): () => void {
  return () => undefined;
}

export async function refreshModelStatus(): Promise<ModelSnapshot> {
  return snapshot;
}

export async function downloadTestModel(
  _onProgress: (progress: number) => void,
): Promise<void> {
  throw new Error('Local model downloads are available only in Android and iOS development builds.');
}

export async function loadModel(): Promise<void> {
  throw new Error('Local inference is available only in Android and iOS development builds.');
}

export async function getWordDefinition(
  _wordContext: WordContext,
): Promise<DefinitionResult> {
  throw new Error('Local inference is available only in Android and iOS development builds.');
}

export function unloadModel(): Promise<void> {
  return Promise.resolve();
}

export async function uninstallModel(): Promise<void> {
  throw new Error('Local model files are available only in Android and iOS development builds.');
}
