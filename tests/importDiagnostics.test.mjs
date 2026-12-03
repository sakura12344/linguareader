import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getImportUriDiagnostics,
  isImportSourceAllowed,
} from '../src/features/library/importDiagnostics.ts';

test('recognizes DocumentPicker files inside the Expo cache and redacts the filename', () => {
  assert.deepEqual(
    getImportUriDiagnostics(
      'file:///data/user/0/host.exp.exponent/cache/DocumentPicker/book.epub',
      'file:///data/user/0/host.exp.exponent/cache/',
    ),
    {
      scheme: 'file',
      underCacheDirectory: true,
      parentUri: 'file:///data/user/0/host.exp.exponent/cache/DocumentPicker/<redacted>/',
    },
  );
  assert.equal(
    isImportSourceAllowed(
      getImportUriDiagnostics(
        'file:///data/user/0/host.exp.exponent/cache/DocumentPicker/book.epub',
        'file:///data/user/0/host.exp.exponent/cache/',
      ),
      'app-cache',
    ),
    true,
  );
});

test('allows content URIs only when the picker read grant is expected', () => {
  const result = getImportUriDiagnostics(
    'content://provider/document/secret-id',
    'file:///data/user/0/host.exp.exponent/cache/',
  );

  assert.equal(result.scheme, 'content');
  assert.equal(result.underCacheDirectory, false);
  assert.equal(result.parentUri, 'content://provider/document/<redacted>/');
  assert.equal(isImportSourceAllowed(result, 'saf-grant'), true);
  assert.equal(isImportSourceAllowed(result, 'app-cache'), false);
});
