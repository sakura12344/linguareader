import type { AIConfig } from './types';

export const DEFAULT_AI_CONFIG: AIConfig = {
  mode: 'AUTO',
  deepSeekEnabled: false,
  timeoutMs: 10_000,
  privacyNoticeAcknowledged: false,
};

const unsupportedError = new Error(
  'AI settings and API keys require SecureStore on iOS or Android.',
);

export async function getAIConfig(): Promise<AIConfig> {
  return DEFAULT_AI_CONFIG;
}

export async function saveAIConfig(_config: AIConfig): Promise<void> {
  throw unsupportedError;
}

export async function getDeepSeekApiKey(): Promise<string | null> {
  return null;
}

export async function saveDeepSeekApiKey(_value: string): Promise<void> {
  throw unsupportedError;
}
