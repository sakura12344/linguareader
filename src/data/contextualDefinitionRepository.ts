import type { SQLiteDatabase } from 'expo-sqlite';

export type ContextualDefinition = {
  id: number;
  bookId: string;
  chapterHref: string;
  sentenceHash: string;
  sentenceText: string;
  selectedWord: string;
  resolvedExpression: string;
  partOfSpeech: string;
  definition: string;
  englishDefinition: string;
  source: 'deepseek' | 'local';
  createdAt: number;
  updatedAt: number;
};

export type NewContextualDefinition = Omit<ContextualDefinition, 'id' | 'createdAt' | 'updatedAt'>;

export type ContextualDefinitionListItem = ContextualDefinition & {
  bookTitle: string;
};

export type VocabularyEntry = {
  normalizedExpression: string;
  expression: string;
  partOfSpeech: string;
  definition: string;
  englishDefinition: string;
  sentenceText: string;
  encounterCount: number;
  updatedAt: number;
};

const vocabularyColumns = `
  normalized_expression AS normalizedExpression,
  expression,
  part_of_speech AS partOfSpeech,
  definition,
  english_definition AS englishDefinition,
  sentence_text AS sentenceText,
  encounter_count AS encounterCount,
  updated_at AS updatedAt
`;

const contextualDefinitionColumns = `
  id,
  book_id AS bookId,
  chapter_href AS chapterHref,
  sentence_hash AS sentenceHash,
  sentence_text AS sentenceText,
  selected_word AS selectedWord,
  resolved_expression AS resolvedExpression,
  part_of_speech AS partOfSpeech,
  definition,
  english_definition AS englishDefinition,
  source,
  created_at AS createdAt,
  updated_at AS updatedAt
`;

export async function listContextualDefinitions(
  database: SQLiteDatabase,
): Promise<ContextualDefinitionListItem[]> {
  return database.getAllAsync<ContextualDefinitionListItem>(
    `SELECT
       contextual_definitions.id,
       contextual_definitions.book_id AS bookId,
       contextual_definitions.chapter_href AS chapterHref,
       contextual_definitions.sentence_hash AS sentenceHash,
       contextual_definitions.sentence_text AS sentenceText,
       contextual_definitions.selected_word AS selectedWord,
       contextual_definitions.resolved_expression AS resolvedExpression,
       contextual_definitions.part_of_speech AS partOfSpeech,
       contextual_definitions.definition,
       contextual_definitions.english_definition AS englishDefinition,
       contextual_definitions.source,
       contextual_definitions.created_at AS createdAt,
       contextual_definitions.updated_at AS updatedAt,
       books.title AS bookTitle
     FROM contextual_definitions
     INNER JOIN books ON books.id = contextual_definitions.book_id
     ORDER BY contextual_definitions.created_at DESC, contextual_definitions.id DESC`,
  );
}

export async function listVocabulary(database: SQLiteDatabase): Promise<VocabularyEntry[]> {
  return database.getAllAsync<VocabularyEntry>(
    `SELECT ${vocabularyColumns}
     FROM vocabulary
     ORDER BY updated_at DESC, expression COLLATE NOCASE`,
  );
}

export async function recordVocabularyEncounter(
  database: SQLiteDatabase,
  definition: Pick<ContextualDefinition, 'resolvedExpression' | 'partOfSpeech' | 'definition' | 'englishDefinition'>,
  sentenceText: string,
): Promise<void> {
  const expression = definition.resolvedExpression.trim();
  if (!expression) throw new Error('Cannot save an empty vocabulary expression.');

  const now = Date.now();
  await database.runAsync(
    `INSERT INTO vocabulary (
       normalized_expression, expression, part_of_speech, definition,
       english_definition, sentence_text, encounter_count, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT(normalized_expression) DO UPDATE SET
       expression = excluded.expression,
       part_of_speech = excluded.part_of_speech,
       definition = excluded.definition,
       english_definition = CASE
         WHEN excluded.english_definition <> '' THEN excluded.english_definition
         ELSE vocabulary.english_definition
       END,
       sentence_text = excluded.sentence_text,
       encounter_count = vocabulary.encounter_count + 1,
       updated_at = excluded.updated_at`,
    expression.normalize('NFKC').toLowerCase(),
    expression,
    definition.partOfSpeech,
    definition.definition,
    definition.englishDefinition,
    sentenceText,
    now,
  );
}

export async function deleteVocabularyEntry(
  database: SQLiteDatabase,
  normalizedExpression: string,
): Promise<void> {
  await database.withExclusiveTransactionAsync(async (transaction) => {
    await transaction.runAsync(
      'DELETE FROM contextual_definitions WHERE lower(trim(resolved_expression)) = ?',
      normalizedExpression,
    );
    await transaction.runAsync(
      'DELETE FROM vocabulary WHERE normalized_expression = ?',
      normalizedExpression,
    );
  });
}

export async function listContextualDefinitionsByBook(
  database: SQLiteDatabase,
  bookId: string,
): Promise<ContextualDefinition[]> {
  return database.getAllAsync<ContextualDefinition>(
    `SELECT ${contextualDefinitionColumns}
     FROM contextual_definitions
     WHERE book_id = ?
     ORDER BY updated_at DESC`,
    bookId,
  );
}

export async function listContextualDefinitionsBySentence(
  database: SQLiteDatabase,
  bookId: string,
  sentenceHash: string,
): Promise<ContextualDefinition[]> {
  return database.getAllAsync<ContextualDefinition>(
    `SELECT ${contextualDefinitionColumns}
     FROM contextual_definitions
     WHERE book_id = ? AND sentence_hash = ?
     ORDER BY updated_at DESC`,
    bookId,
    sentenceHash,
  );
}

export async function findContextualDefinition(
  database: SQLiteDatabase,
  bookId: string,
  sentenceHash: string,
  selectedWord: string,
): Promise<ContextualDefinition | null> {
  return database.getFirstAsync<ContextualDefinition>(
    `SELECT ${contextualDefinitionColumns}
     FROM contextual_definitions
     WHERE book_id = ? AND sentence_hash = ? AND selected_word = ?
     ORDER BY updated_at DESC
     LIMIT 1`,
    bookId,
    sentenceHash,
    selectedWord,
  );
}

export async function saveContextualDefinition(
  database: SQLiteDatabase,
  definition: NewContextualDefinition,
): Promise<void> {
  const now = Date.now();
  await database.runAsync(
    `INSERT INTO contextual_definitions (
       book_id, chapter_href, sentence_hash, sentence_text, selected_word,
       resolved_expression, part_of_speech, definition, english_definition,
       source, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(book_id, sentence_hash, resolved_expression) DO UPDATE SET
       chapter_href = excluded.chapter_href,
       sentence_text = excluded.sentence_text,
       selected_word = excluded.selected_word,
       part_of_speech = excluded.part_of_speech,
       definition = excluded.definition,
       english_definition = excluded.english_definition,
       source = excluded.source,
       updated_at = excluded.updated_at`,
    definition.bookId,
    definition.chapterHref,
    definition.sentenceHash,
    definition.sentenceText,
    definition.selectedWord,
    definition.resolvedExpression,
    definition.partOfSpeech,
    definition.definition,
    definition.englishDefinition,
    definition.source,
    now,
    now,
  );
}

export async function deleteContextualDefinition(
  database: SQLiteDatabase,
  id: number,
): Promise<void> {
  await database.runAsync('DELETE FROM contextual_definitions WHERE id = ?', id);
}

export async function deleteContextualDefinitionsByBook(
  database: SQLiteDatabase,
  bookId: string,
): Promise<void> {
  await database.runAsync('DELETE FROM contextual_definitions WHERE book_id = ?', bookId);
}

export async function countContextualDefinitionsByBook(
  database: SQLiteDatabase,
  bookId: string,
): Promise<number> {
  const result = await database.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) AS count FROM contextual_definitions WHERE book_id = ?',
    bookId,
  );
  return result?.count ?? 0;
}
