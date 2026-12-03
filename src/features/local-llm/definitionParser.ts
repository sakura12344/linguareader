import type { PhraseCandidate } from '../lookup/types';

export type WordDefinition = {
  word: string;
  lookupText: string;
  selectedCandidateId: string;
  lookupType: 'word' | 'phrase';
  sourceLanguage: string;
  partOfSpeech: string;
  definition: string;
  englishDefinition: string;
  needsMoreContext: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseDefinition(
  raw: string,
  clickedWord: string,
  candidates: PhraseCandidate[],
): WordDefinition {
  if (!clickedWord.trim()) throw new Error('The queried word is missing.');

  const json = raw
    .replace(/<\|im_start\|>\s*assistant\s*/i, '')
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
    .replace(/<\|im_end\|>/g, '')
    .trim();

  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Error('The local model returned invalid JSON.');
  }

  if (
    !isRecord(value)
    || typeof value.selectedCandidateId !== 'string'
    || (value.lookupType !== 'word' && value.lookupType !== 'phrase')
    || typeof value.lookupText !== 'string'
    || typeof value.sourceLanguage !== 'string'
    || typeof value.partOfSpeech !== 'string'
    || typeof value.definition !== 'string'
    || typeof value.englishDefinition !== 'string'
    || typeof value.needsMoreContext !== 'boolean'
  ) {
    throw new Error('The local model response is missing required fields.');
  }

  const selectedCandidate = candidates.find(({ id }) => id === value.selectedCandidateId);
  if (
    !selectedCandidate
    || value.lookupText !== selectedCandidate.text
    || !selectedCandidate.text
      .split(/[^\p{L}\p{M}'’\-]+/u)
      .some((token) => token === clickedWord)
    || (value.lookupType === 'word' && selectedCandidate.text !== clickedWord)
    || (value.lookupType === 'phrase' && selectedCandidate.text === clickedWord)
  ) {
    throw new Error('The local model selected an invalid phrase candidate.');
  }

  const partOfSpeech = value.partOfSpeech.trim();
  const definition = value.definition.trim();
  const englishDefinition = value.englishDefinition.trim();
  const sourceLanguage = value.sourceLanguage.trim();
  if (
    !partOfSpeech
    || !definition
    || definition.length > 160
    || !englishDefinition
    || englishDefinition.length > 200
    || !sourceLanguage
    || sourceLanguage.length > 40
  ) {
    throw new Error('The local model response contains invalid fields.');
  }

  return {
    word: selectedCandidate.text,
    lookupText: selectedCandidate.text,
    selectedCandidateId: selectedCandidate.id,
    lookupType: value.lookupType,
    sourceLanguage,
    partOfSpeech,
    definition,
    englishDefinition,
    needsMoreContext: value.needsMoreContext,
  };
}
