import assert from 'node:assert/strict';
import test from 'node:test';
import { generatePhraseCandidateRanges } from '../src/features/lookup/phraseCandidateGenerator.ts';

function candidatesFor(sentence, word) {
  const start = sentence.indexOf(word);
  return generatePhraseCandidateRanges(sentence, word, start).map(({ text }) => text);
}

test('generates contiguous candidates up to five tokens and includes the clicked word', () => {
  const candidates = candidatesFor('Poirot smiled and said, mon ami, you must understand.', 'mon');
  assert.equal(candidates[0], 'mon');
  assert.ok(candidates.includes('said, mon ami'));
  assert.ok(candidates.includes('mon ami'));
});

test('supports non-English tokens, contractions, and hyphenated words', () => {
  assert.ok(candidatesFor("Je vous en prie, s'il vous plaît.", "s'il").includes("s'il vous plaît"));
  assert.deepEqual(candidatesFor('A mother-in-law arrived.', 'mother-in-law').slice(0, 1), ['mother-in-law']);
  assert.ok(candidatesFor('look forward to the visit', 'forward').includes('look forward to'));
});

test('supports the requested phrase examples when clicking each word position', () => {
  const phrases = [
    'mon ami',
    "s'il vous plaît",
    'look forward to',
    'give up',
    'take care of',
    'by and large',
    'look up the word',
    'the old book',
    'a beautiful woman',
    'mother-in-law',
  ];

  for (const phrase of phrases) {
    const words = phrase.match(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*(?:-[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*)*/gu);
    for (const word of words) {
      assert.ok(
        candidatesFor(phrase, word).includes(phrase),
        `Expected ${phrase} to be generated when clicking ${word}`,
      );
    }
  }
});

test('does not cross sentence punctuation or generate candidates for an unrelated click offset', () => {
  const sentence = 'He looked up. The old book fell.';
  const offset = sentence.indexOf('up');
  const generated = generatePhraseCandidateRanges(sentence.slice(0, sentence.indexOf('.') + 1), 'up', offset);
  assert.ok(generated.every(({ text }) => !text.includes('.')));
  assert.deepEqual(generatePhraseCandidateRanges('mon ami', 'mon', 20), []);
});
