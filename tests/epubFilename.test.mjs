import assert from 'node:assert/strict';
import test from 'node:test';
import { isEpubFileName } from '../src/features/library/isEpubFileName.ts';

test('accepts EPUB extensions without regard to case or surrounding whitespace', () => {
  assert.equal(isEpubFileName('Pride-and-Prejudice.EPUB'), true);
  assert.equal(isEpubFileName('  book.epub  '), true);
});

test('rejects other extensions and names that only contain epub in the middle', () => {
  assert.equal(isEpubFileName('book.pdf'), false);
  assert.equal(isEpubFileName('book.epub.zip'), false);
  assert.equal(isEpubFileName('ebook'), false);
});
