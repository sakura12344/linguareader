import assert from 'node:assert/strict';
import test from 'node:test';
import { isEpubZipHeader } from '../src/features/library/isEpubZipHeader.ts';

test('accepts a ZIP local-file header and rejects invalid or truncated input', () => {
  assert.equal(isEpubZipHeader(new Uint8Array([0x50, 0x4b, 0x03, 0x04])), true);
  assert.equal(isEpubZipHeader(new Uint8Array([0x50, 0x4b, 0x05, 0x06])), false);
  assert.equal(isEpubZipHeader(new Uint8Array([0x50, 0x4b])), false);
});
