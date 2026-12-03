import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { listVocabulary } from '../src/data/contextualDefinitionRepository.ts';
import { deleteBook } from '../src/data/libraryRepository.ts';
import { initializeDatabase } from '../src/data/schema.ts';

test('initializes the local schema and cascades book deletion to dependent records', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(`
      CREATE TABLE books (
        id TEXT PRIMARY KEY NOT NULL,
        file_uri TEXT NOT NULL,
        title TEXT NOT NULL,
        author TEXT NOT NULL DEFAULT 'Unknown author',
        cover_uri TEXT,
        created_at INTEGER NOT NULL,
        last_read_at INTEGER
      );
      INSERT INTO books (id, file_uri, title, created_at)
      VALUES ('old-book', 'file:///books/old-book.epub', 'Old book', 1);
      CREATE TABLE reading_positions (
        book_id TEXT PRIMARY KEY NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        cfi TEXT NOT NULL DEFAULT '',
        chapter_href TEXT,
        progress REAL NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO reading_positions (book_id, cfi, progress, updated_at)
      VALUES ('old-book', 'epubcfi(/6/2)', 0.13, 1);
    `);

    const database = {
      execAsync: async (sql) => sqlite.exec(sql),
      getAllAsync: async (sql, ...parameters) => sqlite.prepare(sql).all(...parameters),
      runAsync: async (sql, ...parameters) => sqlite.prepare(sql).run(...parameters),
      withExclusiveTransactionAsync: async (callback) => callback(database),
    };
    await initializeDatabase(database);

    const tables = sqlite.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    ).all().map(({ name }) => name);
    assert.deepEqual(tables, [
      'books',
      'contextual_definitions',
      'definition_cache',
      'lookup_history',
      'reading_positions',
      'settings',
      'vocabulary',
    ]);
    assert.equal(sqlite.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    assert.equal(
      sqlite.prepare('SELECT source_name FROM books WHERE id = ?').get('old-book').source_name,
      'legacy-old-book.epub',
    );
    const positionColumns = sqlite.prepare('PRAGMA table_info(reading_positions)')
      .all().map(({ name }) => name);
    assert.ok(positionColumns.includes('current_page'));
    assert.ok(positionColumns.includes('total_pages'));
    const migratedPosition = sqlite.prepare(
      'SELECT current_page, total_pages FROM reading_positions WHERE book_id = ?',
    ).get('old-book');
    assert.equal(migratedPosition.current_page, 0);
    assert.equal(migratedPosition.total_pages, 0);

    sqlite.prepare(
      `INSERT INTO books (id, file_uri, source_name, title, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run('book-1', 'file:///books/book-1/original.epub', 'Reader.epub', 'Test book', Date.now());
    assert.throws(() => sqlite.prepare(
      `INSERT INTO books (id, file_uri, source_name, title, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run('book-2', 'file:///books/book-2/original.epub', 'reader.EPUB', 'Duplicate', Date.now()));
    sqlite.prepare(
      'INSERT INTO reading_positions (book_id, updated_at) VALUES (?, ?)',
    ).run('book-1', Date.now());
    sqlite.prepare(
      `INSERT INTO lookup_history
       (id, book_id, word, context, meaning, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('lookup-1', 'book-1', 'bank', 'She sat on the river bank.', '河岸', Date.now());
    sqlite.prepare(
      `INSERT INTO contextual_definitions (
        book_id, chapter_href, sentence_hash, sentence_text, selected_word,
        resolved_expression, part_of_speech, definition, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'book-1',
      'chapter.xhtml',
      'hash-1',
      'She sat on the river bank.',
      'bank',
      'bank',
      '名词',
      '河岸',
      'deepseek',
      Date.now(),
      Date.now(),
    );

    await deleteBook(database, 'book-1');
    assert.equal(sqlite.prepare('SELECT id FROM books WHERE id = ?').get('book-1'), undefined);
    assert.equal(
      sqlite.prepare('SELECT book_id FROM reading_positions WHERE book_id = ?').get('book-1'),
      undefined,
    );
    assert.equal(
      sqlite.prepare('SELECT book_id FROM lookup_history WHERE book_id = ?').get('book-1'),
      undefined,
    );
    assert.equal(
      sqlite.prepare('SELECT book_id FROM contextual_definitions WHERE book_id = ?').get('book-1'),
      undefined,
    );
  } finally {
    sqlite.close();
  }
});

test('migrates legacy contextual definitions into unique vocabulary entries without losing context', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(`
      CREATE TABLE books (
        id TEXT PRIMARY KEY NOT NULL,
        file_uri TEXT NOT NULL,
        title TEXT NOT NULL,
        author TEXT NOT NULL DEFAULT 'Unknown author',
        cover_uri TEXT,
        created_at INTEGER NOT NULL,
        last_read_at INTEGER
      );
      INSERT INTO books (id, file_uri, title, created_at)
      VALUES ('book-1', 'file:///books/book-1.epub', 'Test book', 1);
      CREATE TABLE contextual_definitions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        chapter_href TEXT NOT NULL,
        sentence_hash TEXT NOT NULL,
        sentence_text TEXT NOT NULL,
        selected_word TEXT NOT NULL,
        resolved_expression TEXT NOT NULL,
        part_of_speech TEXT NOT NULL,
        definition TEXT NOT NULL,
        source TEXT NOT NULL CHECK(source IN ('deepseek', 'local')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(book_id, sentence_hash, resolved_expression)
      );
      INSERT INTO contextual_definitions (
        book_id, chapter_href, sentence_hash, sentence_text, selected_word,
        resolved_expression, part_of_speech, definition, source, created_at, updated_at
      ) VALUES
        ('book-1', 'one.xhtml', 'hash-1', 'She ejaculated the answer.', 'ejaculated',
         'ejaculated', '动词', '突然说道', 'deepseek', 1, 10),
        ('book-1', 'two.xhtml', 'hash-2', 'He ejaculated suddenly.', 'ejaculated',
         'Ejaculated', '动词', '脱口而出', 'deepseek', 2, 20);
    `);

    const database = {
      execAsync: async (sql) => sqlite.exec(sql),
      getAllAsync: async (sql, ...parameters) => sqlite.prepare(sql).all(...parameters),
    };
    await initializeDatabase(database);

    let vocabulary = await listVocabulary(database);
    assert.equal(vocabulary.length, 1);
    assert.equal(vocabulary[0].normalizedExpression, 'ejaculated');
    assert.equal(vocabulary[0].encounterCount, 2);
    assert.equal(vocabulary[0].definition, '脱口而出');
    assert.equal(vocabulary[0].sentenceText, 'He ejaculated suddenly.');
    assert.equal(vocabulary[0].englishDefinition, '');
    assert.equal(
      sqlite.prepare('SELECT COUNT(*) AS count FROM contextual_definitions').get().count,
      2,
    );

    await initializeDatabase(database);
    vocabulary = await listVocabulary(database);
    assert.equal(vocabulary[0].encounterCount, 2);
  } finally {
    sqlite.close();
  }
});
