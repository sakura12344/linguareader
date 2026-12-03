import type { SQLiteDatabase } from 'expo-sqlite';

export async function initializeDatabase(database: SQLiteDatabase): Promise<void> {
  await database.execAsync(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY NOT NULL,
      file_uri TEXT NOT NULL,
      source_name TEXT NOT NULL DEFAULT '' COLLATE NOCASE,
      title TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT 'Unknown author',
      cover_uri TEXT,
      created_at INTEGER NOT NULL,
      last_read_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS reading_positions (
      book_id TEXT PRIMARY KEY NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      cfi TEXT NOT NULL DEFAULT '',
      chapter_href TEXT,
      progress REAL NOT NULL DEFAULT 0 CHECK(progress >= 0 AND progress <= 1),
      current_page INTEGER NOT NULL DEFAULT 0,
      total_pages INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lookup_history (
      id TEXT PRIMARY KEY NOT NULL,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      word TEXT NOT NULL,
      context TEXT NOT NULL,
      part_of_speech TEXT,
      meaning TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS definition_cache (
      context_key TEXT PRIMARY KEY NOT NULL,
      word TEXT NOT NULL,
      context TEXT NOT NULL,
      part_of_speech TEXT NOT NULL,
      meaning TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contextual_definitions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      chapter_href TEXT NOT NULL,
      sentence_hash TEXT NOT NULL,
      sentence_text TEXT NOT NULL,
      selected_word TEXT NOT NULL,
      resolved_expression TEXT NOT NULL,
      part_of_speech TEXT NOT NULL,
      definition TEXT NOT NULL,
      english_definition TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL CHECK(source IN ('deepseek', 'local')),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(book_id, sentence_hash, resolved_expression)
    );

    CREATE TABLE IF NOT EXISTS vocabulary (
      normalized_expression TEXT PRIMARY KEY NOT NULL,
      expression TEXT NOT NULL,
      part_of_speech TEXT NOT NULL,
      definition TEXT NOT NULL,
      english_definition TEXT NOT NULL DEFAULT '',
      sentence_text TEXT NOT NULL,
      encounter_count INTEGER NOT NULL DEFAULT 1 CHECK(encounter_count >= 1),
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS contextual_definitions_lookup_idx
      ON contextual_definitions(book_id, sentence_hash, selected_word, updated_at);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
  `);

  const bookColumns = await database.getAllAsync<{ name: string }>('PRAGMA table_info(books)');
  if (!bookColumns.some((column) => column.name === 'source_name')) {
    await database.execAsync(
      "ALTER TABLE books ADD COLUMN source_name TEXT NOT NULL DEFAULT '' COLLATE NOCASE",
    );
  }
  const positionColumns = await database.getAllAsync<{ name: string }>(
    'PRAGMA table_info(reading_positions)',
  );
  if (!positionColumns.some((column) => column.name === 'current_page')) {
    await database.execAsync(
      'ALTER TABLE reading_positions ADD COLUMN current_page INTEGER NOT NULL DEFAULT 0',
    );
  }
  if (!positionColumns.some((column) => column.name === 'total_pages')) {
    await database.execAsync(
      'ALTER TABLE reading_positions ADD COLUMN total_pages INTEGER NOT NULL DEFAULT 0',
    );
  }
  const definitionColumns = await database.getAllAsync<{ name: string }>(
    'PRAGMA table_info(contextual_definitions)',
  );
  if (!definitionColumns.some((column) => column.name === 'english_definition')) {
    await database.execAsync(
      "ALTER TABLE contextual_definitions ADD COLUMN english_definition TEXT NOT NULL DEFAULT ''",
    );
  }
  await database.execAsync(`
    UPDATE books
    SET source_name = 'legacy-' || id || '.epub'
    WHERE source_name = '';

    CREATE UNIQUE INDEX IF NOT EXISTS books_source_name_unique
      ON books(source_name COLLATE NOCASE);
  `);

  const vocabularyCount = await database.getAllAsync<{ count: number }>(
    'SELECT COUNT(*) AS count FROM vocabulary',
  );
  if (vocabularyCount[0]?.count === 0) {
    await database.execAsync(`
      INSERT OR IGNORE INTO vocabulary (
        normalized_expression, expression, part_of_speech, definition,
        english_definition, sentence_text, encounter_count, updated_at
      )
      SELECT
        lower(trim(definition.resolved_expression)),
        definition.resolved_expression,
        definition.part_of_speech,
        definition.definition,
        definition.english_definition,
        definition.sentence_text,
        (
          SELECT COUNT(*)
          FROM contextual_definitions AS occurrence
          WHERE lower(trim(occurrence.resolved_expression))
            = lower(trim(definition.resolved_expression))
        ),
        definition.updated_at
      FROM contextual_definitions AS definition
      WHERE trim(definition.resolved_expression) <> ''
        AND definition.id = (
          SELECT latest.id
          FROM contextual_definitions AS latest
          WHERE lower(trim(latest.resolved_expression))
            = lower(trim(definition.resolved_expression))
          ORDER BY latest.updated_at DESC, latest.id DESC
          LIMIT 1
        );
    `);
  }
}
