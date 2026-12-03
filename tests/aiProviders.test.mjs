import assert from 'node:assert/strict';
import test from 'node:test';
import { AIProviderManager } from '../src/ai/AIProviderManager.ts';
import {
  DeepSeekError,
  DeepSeekProvider,
} from '../src/ai/DeepSeekProvider.ts';

const context = {
  word: 'glanced',
  sentence: 'She glanced at the letter and smiled.',
  previousSentence: 'The room was quiet.',
  nextSentence: '',
  paragraphContext: '',
  candidates: [{ id: 'C01', text: 'glanced', cfi: 'cfi-1' }],
  bookId: 'book-1',
  chapterHref: 'chapter.xhtml',
  cfi: 'cfi-1',
};

const definitionJson = JSON.stringify({
  selectedCandidateId: 'C01',
  lookupText: 'glanced',
  lookupType: 'word',
  sourceLanguage: 'English',
  partOfSpeech: '动词',
  definition: '瞥了一眼；匆匆看了一下',
  englishDefinition: 'To look quickly or briefly at something.',
  needsMoreContext: false,
});

function response(content, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return {
        choices: [{
          message: {
            content,
            provider: 'untrusted-model',
            model: 'untrusted-model',
            latencyMs: -1,
          },
        }],
      };
    },
    async text() {
      return 'provider error';
    },
  };
}

function localResult() {
  return {
    word: 'glanced',
    lookupText: 'glanced',
    selectedCandidateId: 'C01',
    lookupType: 'word',
    sourceLanguage: 'English',
    partOfSpeech: '动词',
    definition: '瞥了一眼',
    englishDefinition: 'To look quickly or briefly at something.',
    needsMoreContext: false,
    provider: 'local',
    model: 'Qwen3.5-2B',
    latencyMs: 120,
    metrics: {
      apiRequestMs: null,
      localInferenceMs: 120,
      fallback: false,
      fallbackReason: null,
    },
    apiWarning: null,
  };
}

function managerFor({
  mode = 'AUTO',
  enabled = true,
  apiKey = 'test-key',
  local = async () => localResult(),
  createApiProvider,
  now = () => 10_000,
} = {}) {
  let localCalls = 0;
  let apiCalls = 0;
  const manager = new AIProviderManager({
    getConfig: async () => ({
      mode,
      deepSeekEnabled: enabled,
      timeoutMs: 10_000,
      privacyNoticeAcknowledged: true,
    }),
    getApiKey: async () => apiKey,
    localProvider: {
      generateDefinition: async (...args) => {
        localCalls += 1;
        return local(...args);
      },
    },
    createDeepSeekProvider: (key, timeoutMs) => {
      apiCalls += 1;
      return createApiProvider
        ? createApiProvider(key, timeoutMs)
        : new DeepSeekProvider(key, timeoutMs, async () => response(definitionJson));
    },
    now,
  });
  return {
    manager,
    localCalls: () => localCalls,
    apiCalls: () => apiCalls,
  };
}

test('DeepSeek uses the documented JSON chat request and supplies trusted metadata', async () => {
  let capturedUrl;
  let capturedInit;
  const provider = new DeepSeekProvider('secret-test-key', 1_000, async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return response(definitionJson);
  });

  const result = await provider.generateDefinition(context);
  const request = JSON.parse(capturedInit.body);
  assert.equal(capturedUrl, 'https://api.deepseek.com/chat/completions');
  assert.equal(capturedInit.headers.Authorization, 'Bearer secret-test-key');
  assert.equal(request.model, 'deepseek-flash');
  assert.deepEqual(request.thinking, { type: 'disabled' });
  assert.deepEqual(request.response_format, { type: 'json_object' });
  assert.equal(request.stream, false);
  assert.equal(result.word, 'glanced');
  assert.equal(result.provider, 'deepseek');
  assert.equal(result.model, 'deepseek-flash');
  assert.ok(result.latencyMs >= 0);
  assert.equal(result.metrics.localInferenceMs, null);
});

test('DeepSeek exposes the AI-selected phrase as the final lookup text', async () => {
  const phraseContext = {
    ...context,
    word: 'mon',
    sentence: 'Poirot smiled and said, mon ami, you must understand.',
    candidates: [
      { id: 'C00024_00027', text: 'mon', cfi: 'word-cfi' },
      { id: 'C00024_00031', text: 'mon ami', cfi: 'phrase-cfi' },
    ],
  };
  const phraseResponse = JSON.stringify({
    selectedCandidateId: 'C00024_00031',
    lookupText: 'mon ami',
    lookupType: 'phrase',
    sourceLanguage: 'French',
    partOfSpeech: '名词短语',
    definition: '我的朋友；朋友（称呼语）。',
    englishDefinition: 'My friend, used as a form of address.',
    needsMoreContext: false,
  });
  const provider = new DeepSeekProvider('test-key', 1_000, async () => response(phraseResponse));

  const result = await provider.generateDefinition(phraseContext);

  assert.equal(result.lookupText, 'mon ami');
  assert.equal(result.word, 'mon ami');
  assert.equal(result.lookupType, 'phrase');
});

test('invalid API definition JSON is rejected for automatic local fallback', async () => {
  const provider = new DeepSeekProvider('test-key', 1_000, async () => response('not json'));
  await assert.rejects(provider.generateDefinition(context), DeepSeekError);
});

test('empty API content is rejected and request timeout is enforced', async () => {
  const emptyProvider = new DeepSeekProvider('test-key', 1_000, async () => response('   '));
  await assert.rejects(emptyProvider.generateDefinition(context), /empty definition content/);

  const timeoutProvider = new DeepSeekProvider('test-key', 5, async (_url, init) => (
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    })
  ));
  await assert.rejects(timeoutProvider.generateDefinition(context), /timed out after 5 ms/);
});

test('AUTO falls back locally without an API key', async () => {
  const harness = managerFor({ apiKey: null });
  const result = await harness.manager.generateDefinition(context);
  assert.equal(result.provider, 'local');
  assert.equal(result.metrics.fallback, true);
  assert.match(result.metrics.fallbackReason, /API Key is not configured/);
  assert.equal(harness.apiCalls(), 0);
  assert.equal(harness.localCalls(), 1);
});

test('missing SecureStore keeps local lookup available and reports the development-build issue', async () => {
  let localCalls = 0;
  const manager = new AIProviderManager({
    getConfig: async () => ({
      mode: 'AUTO',
      deepSeekEnabled: false,
      timeoutMs: 10_000,
      privacyNoticeAcknowledged: false,
      secureStoreWarning: 'SecureStore is not included in this development build.',
    }),
    getApiKey: async () => null,
    localProvider: {
      generateDefinition: async () => {
        localCalls += 1;
        return localResult();
      },
    },
    createDeepSeekProvider: () => {
      throw new Error('API must not be used without secure configuration');
    },
    now: Date.now,
  });

  const result = await manager.generateDefinition(context);
  assert.equal(result.provider, 'local');
  assert.equal(result.apiWarning, 'SecureStore is not included in this development build.');
  assert.equal(localCalls, 1);
});

test('AUTO falls back locally for HTTP 429 and carries request latency', async () => {
  const harness = managerFor({
    createApiProvider: () => ({
      async generateDefinition() {
        throw new DeepSeekError('DeepSeek returned HTTP 429.', 83, 429);
      },
    }),
  });
  const result = await harness.manager.generateDefinition(context);
  assert.equal(result.provider, 'local');
  assert.equal(result.metrics.fallback, true);
  assert.equal(result.metrics.apiRequestMs, 83);
  assert.match(result.metrics.fallbackReason, /429/);
  assert.equal(harness.localCalls(), 1);
});

test('AUTO falls back locally on a network connection failure', async () => {
  const harness = managerFor({
    createApiProvider: () => new DeepSeekProvider('test-key', 1_000, async () => {
      throw new Error('network unavailable');
    }),
  });
  const result = await harness.manager.generateDefinition(context);
  assert.equal(result.provider, 'local');
  assert.equal(result.metrics.fallback, true);
  assert.match(result.metrics.fallbackReason, /network request failed/);
});

test('401 and 402 fall back locally with actionable messages', async () => {
  for (const [status, message] of [
    [401, /API Key 无效/],
    [402, /余额不足/],
  ]) {
    const harness = managerFor({
      createApiProvider: () => ({
        async generateDefinition() {
          throw new DeepSeekError(`HTTP ${status}`, 21, status, status === 401
            ? 'DeepSeek API Key 无效，请在 AI 设置中检查密钥。'
            : 'DeepSeek API 余额不足，请为账户充值后重试。');
        },
      }),
    });
    const result = await harness.manager.generateDefinition(context);
    assert.equal(result.provider, 'local');
    assert.match(result.apiWarning, message);
  }
});

test('LOCAL_ONLY never creates an API provider', async () => {
  const harness = managerFor({ mode: 'LOCAL_ONLY' });
  const result = await harness.manager.generateDefinition(context);
  assert.equal(result.provider, 'local');
  assert.equal(result.metrics.fallback, false);
  assert.equal(harness.apiCalls(), 0);
  assert.equal(harness.localCalls(), 1);
});

test('API_ONLY surfaces API errors and never calls the local provider', async () => {
  const harness = managerFor({
    mode: 'API_ONLY',
    createApiProvider: () => ({
      async generateDefinition() {
        throw new DeepSeekError('DeepSeek returned HTTP 401.', 10, 401);
      },
    }),
  });
  await assert.rejects(harness.manager.generateDefinition(context), /HTTP 401/);
  assert.equal(harness.localCalls(), 0);
});

test('cancellation during the API request never starts local inference', async () => {
  const controller = new AbortController();
  const harness = managerFor({
    createApiProvider: () => ({
      async generateDefinition(_context, options) {
        options.signal.addEventListener('abort', () => {}, { once: true });
        controller.abort();
        throw new DeepSeekError('cancelled', 1);
      },
    }),
  });
  await assert.rejects(
    harness.manager.generateDefinition(context, { signal: controller.signal }),
    /cancelled/i,
  );
  assert.equal(harness.localCalls(), 0);
});

test('DeepSeek and local provider results share the same dictionary and performance shape', async () => {
  const apiHarness = managerFor();
  const apiResult = await apiHarness.manager.generateDefinition(context);
  const localHarness = managerFor({ mode: 'LOCAL_ONLY' });
  const localDefinition = await localHarness.manager.generateDefinition(context);
  for (const key of [
    'word',
    'lookupText',
    'selectedCandidateId',
    'lookupType',
    'sourceLanguage',
    'partOfSpeech',
    'definition',
    'englishDefinition',
    'needsMoreContext',
    'provider',
    'model',
    'latencyMs',
    'metrics',
    'apiWarning',
  ]) {
    assert.ok(Object.hasOwn(apiResult, key), `DeepSeek result includes ${key}`);
    assert.ok(Object.hasOwn(localDefinition, key), `local result includes ${key}`);
  }
  assert.equal(apiResult.provider, 'deepseek');
  assert.equal(localDefinition.provider, 'local');
});

test('repeated API failures enter a short cooldown rather than waiting on every lookup', async () => {
  let now = 1_000;
  const harness = managerFor({
    now: () => now,
    createApiProvider: () => ({
      async generateDefinition() {
        throw new DeepSeekError('network failed', 1);
      },
    }),
  });
  await harness.manager.generateDefinition(context);
  await harness.manager.generateDefinition(context);
  assert.equal(harness.apiCalls(), 2);
  now += 1_000;
  const result = await harness.manager.generateDefinition(context);
  assert.equal(harness.apiCalls(), 2);
  assert.match(result.metrics.fallbackReason, /cooling down/);
});
