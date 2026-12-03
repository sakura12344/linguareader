import type { PhraseCandidate, WordContext } from '../features/lookup/types';
import { parseDefinition } from '../features/local-llm/definitionParser.ts';
import type { WordDefinition } from '../features/local-llm/definitionParser.ts';

export function parseProviderDefinition(
  raw: string,
  context: WordContext,
): WordDefinition {
  const candidates: PhraseCandidate[] = context.candidates?.length
    ? context.candidates
    : [{ id: 'C01', text: context.word, cfi: context.cfi }];
  return parseDefinition(raw, context.word, candidates);
}
