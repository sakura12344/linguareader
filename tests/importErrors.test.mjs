import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getEpubImportErrorMessage,
  mapDatabaseImportError,
  mapFileSystemError,
} from '../src/features/library/importErrors.ts';

test('maps read permissions separately from persistent-copy failures', () => {
  const readPermissionError = mapFileSystemError(
    new Error("Missing 'READ' permission for accessing the file."),
    'read',
  );
  assert.match(getEpubImportErrorMessage(readPermissionError), /无法读取所选文件/);

  const copyPermissionError = mapFileSystemError(
    new Error("Missing 'READ' permission for accessing the file."),
    'copy',
  );
  assert.match(getEpubImportErrorMessage(copyPermissionError), /无法将 EPUB 保存到书库/);

  const missingError = mapFileSystemError(new Error('File not found'), 'read');
  assert.match(getEpubImportErrorMessage(missingError), /未找到所选文件/);

  const copyError = mapFileSystemError(new Error('I/O failure'), 'copy');
  assert.match(getEpubImportErrorMessage(copyError), /无法将 EPUB 保存到书库/);
});

test('maps duplicate-name database constraints without exposing native errors', () => {
  const error = mapDatabaseImportError(
    new Error('UNIQUE constraint failed: index books_source_name_unique'),
  );
  assert.match(getEpubImportErrorMessage(error), /已存在同名 EPUB 文件/);
});
