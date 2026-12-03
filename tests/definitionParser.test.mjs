import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDefinition } from '../src/features/local-llm/definitionParser.ts';

const candidates = [
  { id: 'C00000_00003', text: 'mon', cfi: 'word-cfi' },
  { id: 'C00000_00007', text: 'mon ami', cfi: 'phrase-cfi' },
];

test('parses a contextual definition while preserving the original query word', () => {
  assert.deepEqual(
    parseDefinition(
      '{"selectedCandidateId":"C00000_00003","lookupText":"mon","lookupType":"word","sourceLanguage":"French","partOfSpeech":"形容词","definition":"我的。","englishDefinition":"A possessive adjective meaning my.","needsMoreContext":false}',
      'mon',
      candidates,
    ),
    {
      word: 'mon',
      lookupText: 'mon',
      selectedCandidateId: 'C00000_00003',
      lookupType: 'word',
      sourceLanguage: 'French',
      partOfSpeech: '形容词',
      definition: '我的。',
      englishDefinition: 'A possessive adjective meaning my.',
      needsMoreContext: false,
    },
  );
});

test('parses JSON wrapped in the Qwen assistant and empty thinking markers', () => {
  assert.deepEqual(
    parseDefinition(
      '<|im_start|>\nassistant\n<think>\n\n</think>\n\n{"selectedCandidateId":"C00000_00007","lookupText":"mon ami","lookupType":"phrase","sourceLanguage":"French","partOfSpeech":"名词短语","definition":"我的朋友；朋友（称呼语）。","englishDefinition":"My friend, used as a form of address.","needsMoreContext":false}',
      'mon',
      candidates,
    ),
    {
      word: 'mon ami',
      lookupText: 'mon ami',
      selectedCandidateId: 'C00000_00007',
      lookupType: 'phrase',
      sourceLanguage: 'French',
      partOfSpeech: '名词短语',
      definition: '我的朋友；朋友（称呼语）。',
      englishDefinition: 'My friend, used as a form of address.',
      needsMoreContext: false,
    },
  );
});

test('discards non-empty or unterminated thinking before parsing the final JSON', () => {
  assert.deepEqual(
    parseDefinition(
      '<|im_start|>assistant\n<think>This is internal reasoning.</think>\n{"selectedCandidateId":"C00000_00003","lookupText":"mon","lookupType":"word","sourceLanguage":"French","partOfSpeech":"形容词","definition":"我的。","englishDefinition":"A possessive adjective meaning my.","needsMoreContext":false}',
      'mon',
      candidates,
    ),
    {
      word: 'mon',
      lookupText: 'mon',
      selectedCandidateId: 'C00000_00003',
      lookupType: 'word',
      sourceLanguage: 'French',
      partOfSpeech: '形容词',
      definition: '我的。',
      englishDefinition: 'A possessive adjective meaning my.',
      needsMoreContext: false,
    },
  );
  assert.throws(
    () => parseDefinition('<think>This thought was truncated before any JSON.', 'mon', candidates),
    /invalid JSON/,
  );
});

test('rejects malformed or incomplete model output instead of producing a fallback definition', () => {
  assert.throws(() => parseDefinition('not json', 'mon', candidates), /invalid JSON/);
  assert.throws(
    () => parseDefinition('{"partOfSpeech":"动词"}', 'mon', candidates),
    /missing required fields/,
  );
  assert.throws(
    () => parseDefinition(
      '{"selectedCandidateId":"C00000_00003","lookupText":"mon","lookupType":"word","sourceLanguage":"French","partOfSpeech":" ","definition":"meaning","englishDefinition":"meaning","needsMoreContext":false}',
      'mon',
      candidates,
    ),
    /invalid fields/,
  );
});

test('rejects candidate ids and text that do not exactly match the DOM-derived candidates', () => {
  const phrase = '{"selectedCandidateId":"C99","lookupText":"mon ami","lookupType":"phrase","sourceLanguage":"French","partOfSpeech":"名词短语","definition":"朋友。","englishDefinition":"A friend.","needsMoreContext":false}';
  assert.throws(() => parseDefinition(phrase, 'mon', candidates), /invalid phrase candidate/);

  const alteredText = phrase.replace('"C99"', '"C02"').replace('"mon ami"', '"mon ami!"');
  assert.throws(() => parseDefinition(alteredText, 'mon', candidates), /invalid phrase candidate/);
});
