import type { WordContext } from '@/src/features/lookup/types';
import { SYSTEM_INSTRUCTION, type DefinitionPromptContext } from '../features/local-llm/definitionPrompt.ts';
import { parseProviderDefinition } from './DefinitionParser.ts';
import type { AIProvider, DefinitionResult, ProviderRequestOptions } from './types';

const API_URL = 'https://api.deepseek.com/chat/completions';
const MODEL = 'deepseek-flash';

export class RequestCancelledError extends Error {
  constructor() {
    super('The AI request was cancelled.');
    this.name = 'RequestCancelledError';
  }
}

export class DeepSeekError extends Error {
  readonly elapsedMs: number;
  readonly status?: number;
  readonly userMessage?: string;

  constructor(
    message: string,
    elapsedMs: number,
    status?: number,
    userMessage?: string,
  ) {
    super(message);
    this.name = 'DeepSeekError';
    this.elapsedMs = elapsedMs;
    this.status = status;
    this.userMessage = userMessage;
  }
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

function toPromptContext(context: WordContext): DefinitionPromptContext {
  return {
    clickedWord: context.word,
    sentence: excerptAroundWord(context.sentence, context.word, 1_500),
    previousSentence: excerptAroundWord(context.previousSentence, context.word, 400),
    nextSentence: excerptAroundWord(context.nextSentence, context.word, 400),
    paragraphContext: context.paragraphContext === context.sentence
      ? ''
      : excerptAroundWord(context.paragraphContext, context.word, 800),
    candidates: (context.candidates?.length ? context.candidates : [{
      id: 'C01',
      text: context.word,
      cfi: context.cfi,
    }]).map(({ id, text }) => ({ id, text })),
  };
}

function responseMessage(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null || !('choices' in payload)) return '';
  const choices = payload.choices;
  if (!Array.isArray(choices) || choices.length === 0) return '';
  const choice = choices[0];
  if (typeof choice !== 'object' || choice === null || !('message' in choice)) return '';
  const message = choice.message;
  if (typeof message !== 'object' || message === null || !('content' in message)) return '';
  return typeof message.content === 'string' ? message.content : '';
}

function developmentLog(status: number, body: string): void {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    console.error('[DeepSeek] Request rejected', { status, response: body.slice(0, 1_000) });
  }
}

export class DeepSeekProvider implements AIProvider {
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchRequest: typeof fetch;

  constructor(
    apiKey: string,
    timeoutMs = 10_000,
    fetchRequest: typeof fetch = fetch,
  ) {
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
    this.fetchRequest = fetchRequest;
  }

  async generateDefinition(
    context: WordContext,
    options: ProviderRequestOptions = {},
  ): Promise<DefinitionResult> {
    if (options.signal?.aborted) throw new RequestCancelledError();
    const startedAt = Date.now();
    const controller = new AbortController();
    let timedOut = false;
    const cancelRequest = () => controller.abort();
    options.signal?.addEventListener('abort', cancelRequest, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    try {
      const requestContext = toPromptContext(context);
      let response: Response;
      try {
        response = await this.fetchRequest(API_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: MODEL,
            messages: [
              { role: 'system', content: SYSTEM_INSTRUCTION },
              { role: 'user', content: JSON.stringify(requestContext) },
            ],
            thinking: { type: 'disabled' },
            response_format: { type: 'json_object' },
            max_tokens: 512,
            stream: false,
          }),
          signal: controller.signal,
        });
      } catch (error) {
        if (options.signal?.aborted) throw new RequestCancelledError();
        const elapsedMs = Date.now() - startedAt;
        if (timedOut) {
          throw new DeepSeekError(
            `DeepSeek request timed out after ${this.timeoutMs} ms.`,
            elapsedMs,
          );
        }
        throw new DeepSeekError(
          `DeepSeek network request failed: ${error instanceof Error ? error.message : String(error)}`,
          elapsedMs,
        );
      }

      const elapsedMs = Date.now() - startedAt;
      if (!response.ok) {
        const body = await response.text();
        if (response.status === 400 || response.status === 422) {
          developmentLog(response.status, body);
        }
        const userMessage = response.status === 401
          ? 'DeepSeek API Key 无效，请在 AI 设置中检查密钥。'
          : response.status === 402
            ? 'DeepSeek API 余额不足，请为账户充值后重试。'
            : null;
        throw new DeepSeekError(
          `DeepSeek returned HTTP ${response.status}.`,
          elapsedMs,
          response.status,
          userMessage ?? undefined,
        );
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new DeepSeekError('DeepSeek returned invalid JSON.', Date.now() - startedAt);
      }
      const content = responseMessage(payload);
      if (!content.trim()) {
        throw new DeepSeekError('DeepSeek returned empty definition content.', Date.now() - startedAt);
      }

      let definition;
      try {
        definition = parseProviderDefinition(content, context);
      } catch (error) {
        throw new DeepSeekError(
          `DeepSeek returned an invalid definition: ${error instanceof Error ? error.message : String(error)}`,
          Date.now() - startedAt,
        );
      }

      const latencyMs = Date.now() - startedAt;
      return {
        ...definition,
        provider: 'deepseek',
        model: MODEL,
        latencyMs,
        metrics: {
          apiRequestMs: latencyMs,
          localInferenceMs: null,
          fallback: false,
          fallbackReason: null,
        },
        apiWarning: null,
      };
    } catch (error) {
      if (options.signal?.aborted || error instanceof RequestCancelledError) {
        throw new RequestCancelledError();
      }
      if (error instanceof DeepSeekError) throw error;
      const elapsedMs = Date.now() - startedAt;
      throw new DeepSeekError(
        timedOut
          ? `DeepSeek request timed out after ${this.timeoutMs} ms.`
          : `DeepSeek response failed: ${error instanceof Error ? error.message : String(error)}`,
        elapsedMs,
      );
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', cancelRequest);
    }
  }
}

export async function testDeepSeekConnection(
  apiKey: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<DefinitionResult> {
  return new DeepSeekProvider(apiKey, timeoutMs).generateDefinition({
    word: 'test',
    sentence: 'This is a test of the dictionary connection.',
    previousSentence: '',
    nextSentence: '',
    paragraphContext: '',
    candidates: [{ id: 'C01', text: 'test', cfi: '' }],
    bookId: 'connection-test',
    chapterHref: '',
    cfi: '',
  }, { signal });
}
