import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createWordContextFromMessage,
  findWordAtOffset,
  parseWordTapMessage,
} from '../src/features/lookup/contextService.ts';

function message(paragraphText, word, wordOffset = paragraphText.indexOf(word)) {
  return {
    type: 'lingua.wordTap',
    word,
    paragraphText,
    wordOffset,
    chapterHref: 'text/chapter.xhtml',
    cfi: 'epubcfi(/6/4!/4/2/1:0)',
  };
}

test('extracts the clicked sentence and adjacent sentences within one paragraph', () => {
  const paragraph = 'He entered the room quietly. Poirot glanced at the young woman and smiled. She looked somewhat surprised.';
  const result = createWordContextFromMessage(message(paragraph, 'glanced'), 'book-1');

  assert.equal(result?.status, 'ready');
  assert.deepEqual(result?.context, {
    word: 'glanced',
    sentence: 'Poirot glanced at the young woman and smiled.',
    candidates: [{ id: 'C01', text: 'glanced', cfi: 'epubcfi(/6/4!/4/2/1:0)' }],
    previousSentence: 'He entered the room quietly.',
    nextSentence: 'She looked somewhat surprised.',
    bookId: 'book-1',
    chapterHref: 'text/chapter.xhtml',
    cfi: 'epubcfi(/6/4!/4/2/1:0)',
  });
});

test('recognizes contractions, possessives, and hyphenated words without punctuation', () => {
  const text = `Don't tell Poirot's well-known mother-in-law. It's late.`;
  for (const word of ["Don't", "Poirot's", 'well-known', 'mother-in-law', "It's"]) {
    const offset = text.indexOf(word) + Math.floor(word.length / 2);
    assert.equal(findWordAtOffset(text, offset), word);
  }
  assert.equal(findWordAtOffset('glanced, then smiled.', 7), 'glanced');
  assert.equal(findWordAtOffset('glanced, then smiled.', 8), null);
});

test('keeps quoted dialogue, abbreviations, and decimal numbers in their sentences', () => {
  const paragraph = '“Wait!” he said. Dr. Poirot paid 3.14 pounds. She left.';
  const result = createWordContextFromMessage(
    message(paragraph, 'pounds', paragraph.indexOf('pounds') + 2),
    'book-2',
  );

  assert.equal(result?.status, 'ready');
  assert.equal(result?.context?.sentence, 'Dr. Poirot paid 3.14 pounds.');
  assert.equal(result?.context?.previousSentence, '“Wait!” he said.');
  assert.equal(result?.context?.nextSentence, 'She left.');
});

test('uses the paragraph as fallback when no sentence boundary is present', () => {
  const paragraph = 'A well-known detective enters the room';
  const result = createWordContextFromMessage(
    message(paragraph, 'detective'),
    'book-3',
  );

  assert.equal(result?.status, 'paragraph-fallback');
  assert.equal(result?.context?.sentence, paragraph);
  assert.equal(result?.context?.paragraphContext, paragraph);
});

test('validates bridge message shape, word offset, and identifiers', () => {
  const valid = message("Poirot didn't smile.", "didn't");
  assert.deepEqual(parseWordTapMessage(valid), valid);
  assert.equal(parseWordTapMessage({ ...valid, type: 'unknown' }), null);
  assert.equal(parseWordTapMessage({ ...valid, word: 'didn’t.' }), null);
  assert.equal(parseWordTapMessage({ ...valid, wordOffset: 0 }), null);
  assert.equal(parseWordTapMessage({ ...valid, cfi: '' }), null);
});

test('accepts only candidate text that matches a generated sentence range', () => {
  const paragraphText = 'Poirot said, mon ami, you must understand.';
  const word = 'mon';
  const wordOffset = paragraphText.indexOf(word);
  const candidateId = (start, end) => `C${String(start).padStart(5, '0')}_${String(end).padStart(5, '0')}`;
  const tapped = {
    ...message(paragraphText, word, wordOffset),
    candidates: [
      { id: candidateId(wordOffset, wordOffset + 3), text: 'mon', cfi: 'word-cfi' },
      { id: candidateId(wordOffset, wordOffset + 7), text: 'mon ami', cfi: 'phrase-cfi' },
      { id: 'C00000_00013', text: 'forged phrase', cfi: 'forged-cfi' },
    ],
  };
  const result = createWordContextFromMessage(tapped, 'book-4');
  assert.deepEqual(result?.context?.candidates, [
    { id: candidateId(wordOffset, wordOffset + 3), text: 'mon', cfi: 'word-cfi' },
    { id: candidateId(wordOffset, wordOffset + 7), text: 'mon ami', cfi: 'phrase-cfi' },
  ]);
});

test('matches DOM candidate IDs across abbreviation-aware native sentence extraction', () => {
  const paragraphText = 'Dr. Poirot said, mon ami, you must understand.';
  const start = paragraphText.indexOf('mon');
  const candidateId = (end) => `C${String(start).padStart(5, '0')}_${String(end).padStart(5, '0')}`;
  const result = createWordContextFromMessage({
    ...message(paragraphText, 'mon', start),
    candidates: [
      { id: candidateId(start + 3), text: 'mon', cfi: 'word-cfi' },
      { id: candidateId(paragraphText.indexOf('ami') + 3), text: 'mon ami', cfi: 'phrase-cfi' },
    ],
  }, 'book-5');
  assert.equal(result?.context?.sentence, paragraphText);
  assert.ok(result?.context?.candidates?.some(({ text }) => text === 'mon ami'));
});
