import assert from 'node:assert/strict';
import test from 'node:test';

const { buildDefinitionPrompt } = await import('../src/features/local-llm/definitionPrompt.ts');

test('builds a Qwen3.5 prompt with thinking closed before generation', () => {
  const context = {
    clickedWord: 'queer',
    sentence: '“That’s queer,” I ejaculated suddenly beneath my breath.',
    previousSentence: 'I was standing at the window.',
    nextSentence: 'What is, mon ami?',
    paragraphContext: '',
    candidates: [{ id: 'C01', text: 'queer' }],
  };
  const prompt = buildDefinitionPrompt(context);

  assert.ok(prompt.startsWith('<|im_start|>system\n'));
  assert.ok(prompt.includes('<|im_start|>user\n'));
  assert.ok(prompt.includes(JSON.stringify(context)));
  assert.ok(prompt.endsWith('<|im_start|>assistant\n<think>\n\n</think>\n\n'));
});

test('guides literary disambiguation of ejaculate without changing the queried word', () => {
  const prompt = buildDefinitionPrompt({
    clickedWord: 'ejaculated',
    sentence: '“That’s queer,” I ejaculated suddenly beneath my breath.',
    previousSentence: '',
    nextSentence: '',
    paragraphContext: '',
    candidates: [{ id: 'C01', text: 'ejaculated' }],
  });

  assert.ok(prompt.includes('ejaculate / ejaculated'));
  assert.ok(prompt.includes('突然说道'));
  assert.ok(prompt.includes('候选'));
  assert.ok(prompt.includes('法语物主形容词'));
  assert.ok(prompt.includes('a beautiful woman'));
  assert.ok(prompt.includes('looked up at the sky'));
});
