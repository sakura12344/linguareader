export type EpubImportErrorCode =
  | 'not_epub'
  | 'duplicate_name'
  | 'picker_failed'
  | 'cache_unavailable'
  | 'file_not_found'
  | 'read_permission'
  | 'read_failed'
  | 'invalid_epub'
  | 'copy_failed'
  | 'database_failed';

const messages: Record<EpubImportErrorCode, string> = {
  not_epub: '所选文件不是 EPUB 文件，请选择 .epub 格式的书籍。',
  duplicate_name: '书架中已存在同名 EPUB 文件，请重命名后再导入。',
  picker_failed: '系统文件选择或复制到应用缓存失败，请重新选择文件后重试。',
  cache_unavailable: '系统文件选择器没有提供可识别的缓存副本，无法安全读取该文件。请更新或重启 Expo Go 后重试。',
  file_not_found: '未找到所选文件，请重新选择 EPUB 文件。',
  read_permission: '无法读取所选文件的临时访问授权，请重新选择该文件后重试。',
  read_failed: '读取 EPUB 文件失败，请重新选择该文件后重试。',
  invalid_epub: 'EPUB 文件损坏或格式无效，无法导入。',
  copy_failed: '无法将 EPUB 保存到书库，请检查设备存储空间后重试。',
  database_failed: '保存书籍信息失败，请稍后重试。',
};

export class EpubImportError extends Error {
  readonly code: EpubImportErrorCode;

  constructor(code: EpubImportErrorCode) {
    super(messages[code]);
    this.name = 'EpubImportError';
    this.code = code;
  }
}

export function getEpubImportErrorMessage(error: unknown): string {
  if (error instanceof EpubImportError) return error.message;
  return '导入 EPUB 失败，请重试。';
}

export function mapFileSystemError(
  error: unknown,
  operation: 'read' | 'copy',
): EpubImportError {
  if (error instanceof EpubImportError) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (/not found|no such file|does not exist|ENOENT/i.test(message)) {
    return new EpubImportError('file_not_found');
  }
  if (/permission|access denied|not readable|\bREAD\b/i.test(message)) {
    return new EpubImportError(operation === 'read' ? 'read_permission' : 'copy_failed');
  }
  return new EpubImportError(operation === 'read' ? 'read_failed' : 'copy_failed');
}

export function mapDatabaseImportError(error: unknown): EpubImportError {
  const message = error instanceof Error ? error.message : String(error);
  if (/books_source_name_unique|UNIQUE constraint failed: books\.source_name/i.test(message)) {
    return new EpubImportError('duplicate_name');
  }
  return new EpubImportError('database_failed');
}
