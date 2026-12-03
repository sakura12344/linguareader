import { Directory, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import { deleteBook } from '@/src/data/libraryRepository';

export async function deleteImportedBook(
  database: SQLiteDatabase,
  bookId: string,
): Promise<void> {
  await deleteBook(database, bookId);

  try {
    const bookDirectory = new Directory(Paths.document, 'Books', bookId);
    if (bookDirectory.exists) bookDirectory.delete();
  } catch (error) {
    if (__DEV__) {
      console.error('[EPUB deletion] book record removed but file cleanup failed', {
        bookId,
        error,
      });
    }
    throw new Error('书籍已从书架删除，但 EPUB 文件清理失败。请检查设备存储空间。');
  }
}
