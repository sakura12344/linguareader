import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { AIConfig, AIProviderMode } from './types';

const CONFIG_KEY = 'linguareader.ai.config.v1';
const API_KEY = 'linguareader.deepseek.api-key.v1';

export const DEFAULT_AI_CONFIG: AIConfig = {
  mode: 'AUTO',
  deepSeekEnabled: false,
  timeoutMs: 10_000,
  privacyNoticeAcknowledged: false,
};

function assertNativeSecureStore(): void {
  if (Platform.OS === 'web') {
    throw new Error('AI settings and API keys require the iOS or Android app.');
  }
}

export class SecureStoreUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecureStoreUnavailableError';
  }
}

async function getSecureStore() {
  assertNativeSecureStore();
  const nativeModule = requireOptionalNativeModule<{ getValueWithKeyAsync?: unknown }>(
    'ExpoSecureStore',
  );
  if (!nativeModule || typeof nativeModule.getValueWithKeyAsync !== 'function') {
    throw new SecureStoreUnavailableError(
      'SecureStore is not included in this development build. Rebuild the app after installing expo-secure-store to manage API Keys.',
    );
  }
  return import('expo-secure-store');
}

function isProviderMode(value: unknown): value is AIProviderMode {
  return value === 'AUTO' || value === 'LOCAL_ONLY' || value === 'API_ONLY';
}

function parseConfig(raw: string): AIConfig {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('Saved AI settings are invalid. Reopen AI settings and save them again.');
  }
  if (
    typeof value !== 'object'
    || value === null
    || Array.isArray(value)
    || !('mode' in value)
    || !isProviderMode(value.mode)
    || !('deepSeekEnabled' in value)
    || typeof value.deepSeekEnabled !== 'boolean'
    || !('timeoutMs' in value)
    || typeof value.timeoutMs !== 'number'
    || !Number.isFinite(value.timeoutMs)
    || value.timeoutMs < 1_000
    || value.timeoutMs > 60_000
    || !('privacyNoticeAcknowledged' in value)
    || typeof value.privacyNoticeAcknowledged !== 'boolean'
  ) {
    throw new Error('Saved AI settings are invalid. Reopen AI settings and save them again.');
  }
  return {
    mode: value.mode,
    deepSeekEnabled: value.deepSeekEnabled,
    timeoutMs: value.timeoutMs,
    privacyNoticeAcknowledged: value.privacyNoticeAcknowledged,
  };
}

export async function getAIConfig(): Promise<AIConfig> {
  let secureStore: Awaited<ReturnType<typeof getSecureStore>>;
  try {
    secureStore = await getSecureStore();
  } catch (error) {
    if (!(error instanceof SecureStoreUnavailableError)) throw error;
    return { ...DEFAULT_AI_CONFIG, secureStoreWarning: error.message };
  }
  const raw = await secureStore.getItemAsync(CONFIG_KEY);
  return raw === null ? DEFAULT_AI_CONFIG : parseConfig(raw);
}

export async function saveAIConfig(config: AIConfig): Promise<void> {
  const secureStore = await getSecureStore();
  if (
    !isProviderMode(config.mode)
    || !Number.isFinite(config.timeoutMs)
    || config.timeoutMs < 1_000
    || config.timeoutMs > 60_000
  ) {
    throw new Error('AI settings are invalid. Timeout must be between 1 and 60 seconds.');
  }
  await secureStore.setItemAsync(CONFIG_KEY, JSON.stringify({
    mode: config.mode,
    deepSeekEnabled: config.deepSeekEnabled,
    timeoutMs: config.timeoutMs,
    privacyNoticeAcknowledged: config.privacyNoticeAcknowledged,
  }));
}

export async function getDeepSeekApiKey(): Promise<string | null> {
  const secureStore = await getSecureStore();
  const key = await secureStore.getItemAsync(API_KEY);
  return key?.trim() || null;
}

export async function saveDeepSeekApiKey(value: string): Promise<void> {
  const secureStore = await getSecureStore();
  const key = value.trim();
  if (!key) {
    await secureStore.deleteItemAsync(API_KEY);
    return;
  }
  await secureStore.setItemAsync(API_KEY, key);
}
