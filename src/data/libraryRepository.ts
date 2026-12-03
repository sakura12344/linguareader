import type { SQLiteDatabase } from 'expo-sqlite';

export type LibraryBook = {
  id: string;
  fileUri: string;
  title: string;
  author: string;
  coverUri: string | null;
  createdAt: number;
  lastReadAt: number | null;
  progress: number;
  currentPage: number;
  totalPages: number;
};

export type ReadingPosition = {
  cfi: string;
  chapterHref: string | null;
  progress: number;
  currentPage: number;
  totalPages: number;
};

export type NewBook = Pick<LibraryBook, 'id' | 'fileUri' | 'title' | 'author'> & {
  sourceName: string;
};

const bookColumns = `
  books.id,
  books.file_uri AS fileUri,
  books.title,
  books.author,
  books.cover_uri AS coverUri,
  books.created_at AS createdAt,
  books.last_read_at AS lastReadAt,
  COALESCE(reading_positions.progress, 0) AS progress,
  COALESCE(reading_positions.current_page, 0) AS currentPage,
  COALESCE(reading_positions.total_pages, 0) AS totalPages
`;

export async function listBooks(database: SQLiteDatabase): Promise<LibraryBook[]> {
  return database.getAllAsync<LibraryBook>(
    `SELECT ${bookColumns}
     FROM books
     LEFT JOIN reading_positions ON reading_positions.book_id = books.id
     ORDER BY COALESCE(books.last_read_at, books.created_at) DESC`,
  );
}

export async function getBook(
  database: SQLiteDatabase,
  id: string,
): Promise<(LibraryBook & { position: ReadingPosition | null }) | null> {
  const book = await database.getFirstAsync<LibraryBook>(
    `SELECT ${bookColumns}
     FROM books
     LEFT JOIN reading_positions ON reading_positions.book_id = books.id
     WHERE books.id = ?`,
    id,
  );
  if (!book) return null;

  const position = await database.getFirstAsync<ReadingPosition>(
    `SELECT cfi, chapter_href AS chapterHref, progress,
            current_page AS currentPage, total_pages AS totalPages
     FROM reading_positions WHERE book_id = ?`,
    id,
  );
  return { ...book, position };
}

export async function createBook(database: SQLiteDatabase, book: NewBook): Promise<void> {
  const now = Date.now();
  await database.withExclusiveTransactionAsync(async (transaction) => {
    await transaction.runAsync(
      `INSERT INTO books (id, file_uri, source_name, title, author, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      book.id,
      book.fileUri,
      book.sourceName,
      book.title,
      book.author,
      now,
    );
    await transaction.runAsync(
      `INSERT INTO reading_positions (book_id, updated_at) VALUES (?, ?)`,
      book.id,
      now,
    );
  });
}

export async function deleteBook(database: SQLiteDatabase, id: string): Promise<void> {
  await database.withExclusiveTransactionAsync(async (transaction) => {
    await transaction.runAsync('DELETE FROM books WHERE id = ?', id);
  });
}

export async function hasBookSourceName(
  database: SQLiteDatabase,
  sourceName: string,
): Promise<boolean> {
  const match = await database.getFirstAsync<{ id: string }>(
    'SELECT id FROM books WHERE source_name = ? COLLATE NOCASE',
    sourceName,
  );
  return match !== null;
}

export async function updateBookMetadata(
  database: SQLiteDatabase,
  id: string,
  metadata: { title: string; author: string; coverUri: string | null },
): Promise<void> {
  await database.runAsync(
    `UPDATE books SET title = ?, author = ?, cover_uri = ? WHERE id = ?`,
    metadata.title,
    metadata.author,
    metadata.coverUri,
    id,
  );
}

export async function saveReadingPosition(
  database: SQLiteDatabase,
  bookId: string,
  position: ReadingPosition,
): Promise<void> {
  const now = Date.now();
  await database.runAsync(
    `INSERT INTO reading_positions
       (book_id, cfi, chapter_href, progress, current_page, total_pages, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(book_id) DO UPDATE SET
       cfi = excluded.cfi,
       chapter_href = excluded.chapter_href,
       progress = excluded.progress,
       current_page = excluded.current_page,
       total_pages = excluded.total_pages,
       updated_at = excluded.updated_at`,
    bookId,
    position.cfi,
    position.chapterHref,
    Math.min(1, Math.max(0, position.progress)),
    Math.max(0, Math.floor(position.currentPage)),
    Math.max(0, Math.floor(position.totalPages)),
    now,
  );
  await database.runAsync('UPDATE books SET last_read_at = ? WHERE id = ?', now, bookId);
}

export async function getSetting(database: SQLiteDatabase, key: string): Promise<string | null> {
  const setting = await database.getFirstAsync<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?',
    key,
  );
  return setting?.value ?? null;
}

export async function setSetting(
  database: SQLiteDatabase,
  key: string,
  value: string,
): Promise<void> {
  await database.runAsync(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    key,
    value,
  );
}
