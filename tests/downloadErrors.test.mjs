import assert from 'node:assert/strict';
import test from 'node:test';
import { downloadFailure } from '../src/features/local-llm/downloadErrors.ts';

test('reports insufficient device storage even when another model source had a network error', () => {
  const error = downloadFailure(new Error(
    'All model download sources failed. huggingface.co: failed to connect | hf-mirror.com: ENOSPC (No space left on device)',
  ));

  assert.match(error.message, /存储空间不足/);
  assert.match(error.message, /1\.5 GB/);
});

test('keeps network failures distinct from device storage failures', () => {
  const error = downloadFailure(new Error('hf-mirror.com: failed to connect'));

  assert.match(error.message, /无法连接 Hugging Face/);
});
