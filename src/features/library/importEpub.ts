import { Directory, File, FileMode, Paths, type FileHandle } from 'expo-file-system';
import type { DocumentPickerAsset } from 'expo-document-picker';
import {
  createBook,
  hasBookSourceName,
  type NewBook,
} from '@/src/data/libraryRepository';
import type { SQLiteDatabase } from 'expo-sqlite';
import { isEpubFileName } from './isEpubFileName';
import { isEpubZipHeader } from './isEpubZipHeader';
import {
  getImportUriDiagnostics,
  isImportSourceAllowed,
  type ImportSourceAccess,
} from './importDiagnostics';
import {
  EpubImportError,
  mapDatabaseImportError,
  mapFileSystemError,
} from './importErrors';

function createBookId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function titleFromFileName(fileName: string): string {
  return fileName.replace(/\.epub$/i, '').trim() || 'Untitled book';
}

function logImportStage(stage: string, details?: Record<string, unknown>): void {
  if (__DEV__) {
    console.info(`[EPUB import] ${stage}`, details ?? {});
  }
}

function logImportFailure(stage: string, error: unknown): void {
  if (!__DEV__) return;

  const message = error instanceof Error ? error.message : String(error);
  console.error(`[EPUB import] ${stage} failed`, {
    name: error instanceof Error ? error.name : 'UnknownError',
    message: message.replace(/(?:file|content):\/\/\S+/gi, '<uri>'),
  });
}

export async function importEpub(
  database: SQLiteDatabase,
  asset: DocumentPickerAsset,
  sourceAccess: ImportSourceAccess,
): Promise<NewBook> {
  if (!isEpubFileName(asset.name)) {
    throw new EpubImportError('not_epub');
  }

  const sourceName = asset.name.trim();
  if (await hasBookSourceName(database, sourceName)) {
    throw new EpubImportError('duplicate_name');
  }

  const uriDiagnostics = getImportUriDiagnostics(asset.uri, Paths.cache.uri);
  logImportStage('picker source received', {
    sourceAccess,
    ...uriDiagnostics,
    size: asset.size ?? null,
    mimeType: asset.mimeType ?? null,
  });
  if (!isImportSourceAllowed(uriDiagnostics, sourceAccess)) {
    throw new EpubImportError('cache_unavailable');
  }

  const source = new File(asset.uri);
  let handle: FileHandle | undefined;
  try {
    handle = source.open(FileMode.ReadOnly);
    logImportStage('source opened with read access', {
      exists: source.exists,
      size: source.size ?? null,
      sourceAccess,
    });
    if (!source.exists) throw new EpubImportError('file_not_found');
    const header = handle.readBytesSync(4);
    if (!isEpubZipHeader(header)) {
      throw new EpubImportError('invalid_epub');
    }
  } catch (error) {
    logImportFailure('source validation/read', error);
    throw mapFileSystemError(error, 'read');
  } finally {
    handle?.close();
  }

  const bookId = createBookId();
  const bookDirectory = new Directory(Paths.document, 'Books', bookId);
  const destination = new File(bookDirectory, 'original.epub');
  try {
    logImportStage('persistent copy started', {
      destinationDirectory: bookDirectory.uri,
    });
    bookDirectory.create({ intermediates: true });
    await source.copy(destination);
    logImportStage('persistent copy completed', {
      exists: destination.exists,
      size: destination.size ?? null,
    });
  } catch (error) {
    logImportFailure('persistent copy', error);
    if (destination.exists) destination.delete();
    throw mapFileSystemError(error, 'copy');
  }

  try {
    const book: NewBook = {
      id: bookId,
      fileUri: destination.uri,
      sourceName,
      title: titleFromFileName(asset.name),
      author: 'Unknown author',
    };
    await createBook(database, book);
    logImportStage('database record saved', { bookId });
    return book;
  } catch (error) {
    logImportFailure('database save', error);
    if (destination.exists) destination.delete();
    throw mapDatabaseImportError(error);
  }
}
