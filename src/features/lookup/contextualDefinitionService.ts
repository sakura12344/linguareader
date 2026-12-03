import type { SQLiteDatabase } from 'expo-sqlite';
import type { DefinitionResult, ProviderRequestOptions } from '../../ai/types';
import { generateDefinition } from '../../ai/AIProviderManager.ts';
import type { WordContext } from './types';
import {
  listContextualDefinitionsBySentence,
  recordVocabularyEncounter,
  saveContextualDefinition,
  type ContextualDefinition,
} from '../../data/contextualDefinitionRepository.ts';

export type ContextualDefinitionServiceDependencies = {
  generateDefinition: (
    context: WordContext,
    options?: ProviderRequestOptions,
  ) => Promise<DefinitionResult>;
  hashSentence: (sentence: string) => Promise<string>;
};

async function hashSentence(sentence: string): Promise<string> {
  const Crypto = await import('expo-crypto');
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, sentence);
}

export function normalizeSentence(sentence: string): string {
  return sentence.normalize('NFKC').replace(/\s+/gu, ' ').trim();
}

function cachedResult(
  cached: ContextualDefinition,
  context: WordContext,
): DefinitionResult {
  const matchingCandidate = context.candidates?.find(
    (candidate) => candidate.text === cached.resolvedExpression,
  );
  const isPhrase = cached.resolvedExpression !== cached.selectedWord;
  return {
    word: cached.resolvedExpression,
    lookupText: cached.resolvedExpression,
    selectedCandidateId: matchingCandidate?.id ?? '',
    lookupType: isPhrase ? 'phrase' : 'word',
    sourceLanguage: '',
    partOfSpeech: cached.partOfSpeech,
    definition: cached.definition,
    englishDefinition: cached.englishDefinition,
    needsMoreContext: false,
    provider: cached.source,
    model: 'cache',
    latencyMs: 0,
    metrics: {
      apiRequestMs: null,
      localInferenceMs: null,
      fallback: false,
      fallbackReason: null,
    },
    apiWarning: null,
  };
}

function expressionContainsWord(expression: string, word: string): boolean {
  return expression
    .split(/[^\p{L}\p{M}'’\-]+/u)
    .some((token) => token.toLowerCase() === word.toLowerCase());
}

function isValidDefinition(result: DefinitionResult, context: WordContext): boolean {
  const expression = result.lookupText.trim();
  const candidates = context.candidates?.length
    ? context.candidates
    : [{ id: 'C01', text: context.word, cfi: context.cfi }];
  const candidate = candidates.find(({ id }) => id === result.selectedCandidateId);
  const expressionWords = expression.split(/[^\p{L}\p{M}'’\-]+/u);
  return Boolean(
    expression
    && expression === result.lookupText
    && result.word === expression
    && candidate?.text === expression
    && expressionWords.some((word) => word.toLowerCase() === context.word.toLowerCase())
    && (result.lookupType === 'word') === (expression === context.word)
    && result.partOfSpeech.trim()
    && result.definition.trim()
    && result.englishDefinition.trim()
    && (result.provider === 'deepseek' || result.provider === 'local')
  );
}

export class ContextualDefinitionService {
  private readonly dependencies: ContextualDefinitionServiceDependencies;

  constructor(
    dependencies: Partial<ContextualDefinitionServiceDependencies> = {},
  ) {
    this.dependencies = {
      generateDefinition: dependencies.generateDefinition ?? generateDefinition,
      hashSentence: dependencies.hashSentence ?? hashSentence,
    };
  }

  async getDefinition(
    database: SQLiteDatabase,
    context: WordContext,
    reliableSentence: boolean,
    options?: ProviderRequestOptions,
  ): Promise<DefinitionResult> {
    const sentenceText = normalizeSentence(context.sentence);
    let sentenceHash: string | null = null;
    let cachedDefinition: ContextualDefinition | undefined;
    if (reliableSentence && sentenceText) {
      try {
        sentenceHash = await this.dependencies.hashSentence(sentenceText);
      } catch (error) {
        console.error('[Contextual definitions] Sentence hashing failed; skipping cache.', error);
      }

      if (sentenceHash) {
        try {
          const cachedDefinitions = await listContextualDefinitionsBySentence(
            database,
            context.bookId,
            sentenceHash,
          );
          cachedDefinition = cachedDefinitions.find(
            (definition) => definition.selectedWord === context.word,
          ) ?? cachedDefinitions.find(
            (definition) => expressionContainsWord(definition.resolvedExpression, context.word),
          );
        } catch (error) {
          console.error(
            '[Contextual definitions] Cache lookup failed; generating a fresh definition.',
            error,
          );
        }
      }
    }

    if (cachedDefinition) {
      await recordVocabularyEncounter(database, cachedDefinition, sentenceText);
      return cachedResult(cachedDefinition, context);
    }

    const result = await this.dependencies.generateDefinition(context, options);
    if (!isValidDefinition(result, context)) {
      throw new Error('The AI returned an invalid contextual definition.');
    }

    if (sentenceHash && !options?.signal?.aborted) {
      try {
        await saveContextualDefinition(database, {
          bookId: context.bookId,
          chapterHref: context.chapterHref,
          sentenceHash,
          sentenceText,
          selectedWord: context.word,
          resolvedExpression: result.lookupText,
          partOfSpeech: result.partOfSpeech,
          definition: result.definition,
          englishDefinition: result.englishDefinition,
          source: result.provider,
        });
      } catch (error) {
        console.error('[Contextual definitions] Could not save definition cache.', error);
      }
      await recordVocabularyEncounter(database, {
        resolvedExpression: result.lookupText,
        partOfSpeech: result.partOfSpeech,
        definition: result.definition,
        englishDefinition: result.englishDefinition,
      }, sentenceText);
    }

    return result;
  }
}

export const contextualDefinitionService = new ContextualDefinitionService();
