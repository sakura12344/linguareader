import assert from 'node:assert/strict';
import test from 'node:test';
import { getCompletionText } from '../src/features/local-llm/completionText.ts';

test('prefers filtered completion content when present', () => {
  assert.equal(
    getCompletionText({ content: ' {"partOfSpeech":"动词"} ', text: 'unfiltered response' }),
    '{"partOfSpeech":"动词"}',
  );
});

test('falls back to the original text when filtered content is unavailable', () => {
  assert.equal(getCompletionText({ content: undefined, text: '  {"definition":"瞥了一眼"}  ' }), '{"definition":"瞥了一眼"}');
  assert.equal(getCompletionText({ content: '', text: '{"definition":"瞥了一眼"}' }), '{"definition":"瞥了一眼"}');
});

test('rejects absent or non-text completion fields with an explicit error', () => {
  assert.throws(() => getCompletionText(undefined), /no completion result/);
  assert.throws(() => getCompletionText({ content: undefined, text: null }), /no text/);
});
