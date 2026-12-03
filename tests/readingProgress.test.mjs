import assert from 'node:assert/strict';
import test from 'node:test';
import { getReadingProgress } from '../src/features/reader/readingProgress.ts';

test('converts EPUB character locations to a one-based estimated position', () => {
  assert.deepEqual(
    getReadingProgress(1230, { start: { location: 1 } }, 0),
    { estimatedPosition: 2, totalEstimatedPositions: 1231, progress: 2 / 1231 },
  );
});

test('clamps the page count and keeps unknown totals unavailable', () => {
  assert.deepEqual(
    getReadingProgress(9, { start: { location: 99 } }, 1300),
    { estimatedPosition: 10, totalEstimatedPositions: 10, progress: 1 },
  );
  assert.deepEqual(
    getReadingProgress(0, { start: { location: 0 } }, 13),
    { estimatedPosition: 0, totalEstimatedPositions: 0, progress: 0.13 },
  );
  assert.deepEqual(
    getReadingProgress(9, { start: { location: -1 } }, 13),
    { estimatedPosition: 0, totalEstimatedPositions: 10, progress: 0.13 },
  );
});
