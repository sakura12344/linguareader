import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  countContextualDefinitionsByBook,
  deleteContextualDefinition,
  deleteVocabularyEntry,
  findContextualDefinition,
  listContextualDefinitions,
  listContextualDefinitionsByBook,
  listContextualDefinitionsBySentence,
  listVocabulary,
} from '../src/data/contextualDefinitionRepository.ts';
import { initializeDatabase } from '../src/data/schema.ts';
import { ContextualDefinitionService } from '../src/features/lookup/contextualDefinitionService.ts';

function createDatabase(databasePath = ':memory:') {
  const sqlite = new DatabaseSync(databasePath);
  const database = {
    execAsync: async (sql) => sqlite.exec(sql),
    getAllAsync: async (sql, ...parameters) => sqlite.prepare(sql).all(...parameters),
    getFirstAsync: async (sql, ...parameters) => sqlite.prepare(sql).get(...parameters) ?? null,
    runAsync: async (sql, ...parameters) => sqlite.prepare(sql).run(...parameters),
    withExclusiveTransactionAsync: async (callback) => callback(database),
  };
  return { sqlite, database };
}

function addBook(sqlite, id) {
  sqlite.prepare(
    `INSERT INTO books (id, file_uri, source_name, title, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(id, `file:///books/${id}.epub`, `${id}.epub`, id, Date.now());
}

function context({
  bookId = 'book-1',
  sentence = 'She ejaculated the answer beneath her breath.',
  word = 'ejaculated',
  candidates = [{ id: 'C01', text: word, cfi: 'cfi-1' }],
} = {}) {
  return {
    word,
    sentence,
    candidates,
    bookId,
    chapterHref: 'chapter.xhtml',
    cfi: 'cfi-1',
  };
}

function aiResult(wordContext, phrase = wordContext.word) {
  const candidate = wordContext.candidates.find(({ text }) => text === phrase);
  return {
    word: phrase,
    lookupText: phrase,
    selectedCandidateId: candidate.id,
    lookupType: phrase === wordContext.word ? 'word' : 'phrase',
    sourceLanguage: 'English',
    partOfSpeech: '动词',
    definition: `语境释义：${phrase}`,
    englishDefinition: `To express ${phrase} in context.`,
    needsMoreContext: false,
    provider: 'deepseek',
    model: 'deepseek-flash',
    latencyMs: 42,
    metrics: {
      apiRequestMs: 42,
      localInferenceMs: null,
      fallback: false,
      fallbackReason: null,
    },
    apiWarning: null,
  };
}

function service(generateDefinition, hashSentence = async (value) => `sha256:${value}`) {
  return new ContextualDefinitionService({ generateDefinition, hashSentence });
}

test('stores a successful first lookup and reuses it across spacing and line-break differences', async () => {
  const { sqlite, database } = createDatabase();
  try {
    await initializeDatabase(database);
    addBook(sqlite, 'book-1');
    let aiCalls = 0;
    const definitions = service(async (wordContext) => {
      aiCalls += 1;
      return aiResult(wordContext);
    });

    const first = context();
    const result = await definitions.getDefinition(database, first, true);
    const cached = await definitions.getDefinition(
      database,
      context({ sentence: ' She   ejaculated the answer\nbeneath her breath. ' }),
      true,
    );

    assert.equal(result.definition, '语境释义：ejaculated');
    assert.equal(cached.definition, result.definition);
    assert.equal(cached.model, 'cache');
    assert.equal(aiCalls, 1);
    assert.equal(await countContextualDefinitionsByBook(database, 'book-1'), 1);
    const vocabulary = await listVocabulary(database);
    assert.equal(vocabulary.length, 1);
    assert.equal(vocabulary[0].encounterCount, 2);
    assert.equal(vocabulary[0].englishDefinition, 'To express ejaculated in context.');
    const entries = await listContextualDefinitionsBySentence(
      database,
      'book-1',
      'sha256:She ejaculated the answer beneath her breath.',
    );
    assert.equal(entries[0].sentenceText, 'She ejaculated the answer beneath her breath.');
  } finally {
    sqlite.close();
  }
});

test('isolates identical clicked words by sentence and book, and persists the resolved phrase', async () => {
  const { sqlite, database } = createDatabase();
  try {
    await initializeDatabase(database);
    addBook(sqlite, 'book-1');
    addBook(sqlite, 'book-2');
    const definitions = service(async (wordContext) => aiResult(wordContext));

    await definitions.getDefinition(database, context(), true);
    await definitions.getDefinition(
      database,
      context({ sentence: 'He ejaculated suddenly beneath his breath.' }),
      true,
    );
    await definitions.getDefinition(database, context({ bookId: 'book-2' }), true);
    const phraseContext = context({
      sentence: 'Poirot said, mon ami, you must understand.',
      word: 'mon',
      candidates: [
        { id: 'C01', text: 'mon', cfi: 'word-cfi' },
        { id: 'C02', text: 'mon ami', cfi: 'phrase-cfi' },
      ],
    });
    const phraseService = service(async (wordContext) => aiResult(wordContext, 'mon ami'));
    await phraseService.getDefinition(database, phraseContext, true);
    const clickedSecondPhraseWord = await service(async () => {
      throw new Error('cached phrase should not call AI');
    }).getDefinition(database, context({
      sentence: phraseContext.sentence,
      word: 'ami',
      candidates: [
        { id: 'C01', text: 'ami', cfi: 'ami-cfi' },
        { id: 'C02', text: 'mon ami', cfi: 'phrase-cfi' },
      ],
    }), true);

    assert.equal(await countContextualDefinitionsByBook(database, 'book-1'), 3);
    assert.equal(await countContextualDefinitionsByBook(database, 'book-2'), 1);
    const vocabulary = await listVocabulary(database);
    assert.equal(vocabulary.filter(({ normalizedExpression }) => normalizedExpression === 'ejaculated').length, 1);
    assert.equal(vocabulary.find(({ normalizedExpression }) => normalizedExpression === 'ejaculated').encounterCount, 3);
    assert.equal(clickedSecondPhraseWord.lookupText, 'mon ami');
    const phrase = await findContextualDefinition(
      database,
      'book-1',
      'sha256:Poirot said, mon ami, you must understand.',
      'mon',
    );
    assert.equal(phrase.resolvedExpression, 'mon ami');
    assert.equal(phrase.source, 'deepseek');
    assert.equal((await listContextualDefinitionsByBook(database, 'book-1')).length, 3);
  } finally {
    sqlite.close();
  }
});

test('lists and deletes separate contextual entries with their associated book title', async () => {
  const { sqlite, database } = createDatabase();
  try {
    await initializeDatabase(database);
    addBook(sqlite, 'book-1');
    const definitions = service(async (wordContext) => ({
      ...aiResult(wordContext),
      definition: wordContext.sentence.startsWith('She') ? '经营' : '奔跑',
    }));

    await definitions.getDefinition(
      database,
      context({ sentence: 'She runs a small shop.', word: 'runs' }),
      true,
    );
    await definitions.getDefinition(
      database,
      context({ sentence: 'He runs through the park.', word: 'runs' }),
      true,
    );

    const entries = await listContextualDefinitions(database);
    assert.equal(entries.length, 2);
    assert.deepEqual(new Set(entries.map(({ definition }) => definition)), new Set(['经营', '奔跑']));
    assert.ok(entries.every(({ bookTitle }) => bookTitle === 'book-1'));
    const vocabulary = await listVocabulary(database);
    assert.equal(vocabulary.length, 1);
    assert.equal(vocabulary[0].encounterCount, 2);
    assert.equal(vocabulary[0].sentenceText, 'He runs through the park.');

    await deleteContextualDefinition(database, entries[0].id);
    assert.equal((await listContextualDefinitions(database)).length, 1);
  } finally {
    sqlite.close();
  }
});

test('removes a vocabulary entry and its contextual records permanently', async () => {
  const { sqlite, database } = createDatabase();
  try {
    await initializeDatabase(database);
    addBook(sqlite, 'book-1');
    addBook(sqlite, 'book-2');
    const definitions = service(async (wordContext) => aiResult(wordContext));

    await definitions.getDefinition(database, context(), true);
    await definitions.getDefinition(database, context({
      bookId: 'book-2',
      sentence: 'He ejaculated suddenly.',
    }), true);
    assert.equal((await listVocabulary(database)).length, 1);

    await deleteVocabularyEntry(database, 'ejaculated');

    assert.equal((await listVocabulary(database)).length, 0);
    assert.equal(await countContextualDefinitionsByBook(database, 'book-1'), 0);
    assert.equal(await countContextualDefinitionsByBook(database, 'book-2'), 0);
    await initializeDatabase(database);
    assert.equal((await listVocabulary(database)).length, 0);
  } finally {
    sqlite.close();
  }
});

test('reads cached definitions after reopening the SQLite database', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'linguareader-contextual-'));
  const databasePath = join(directory, 'reader.db');
  let firstDatabase;
  let reopenedDatabase;
  try {
    firstDatabase = createDatabase(databasePath);
    await initializeDatabase(firstDatabase.database);
    addBook(firstDatabase.sqlite, 'book-1');
    await service(async (wordContext) => aiResult(wordContext))
      .getDefinition(firstDatabase.database, context(), true);
    firstDatabase.sqlite.close();
    firstDatabase = null;

    reopenedDatabase = createDatabase(databasePath);
    await initializeDatabase(reopenedDatabase.database);
    const result = await service(async () => {
      throw new Error('reopened cache should work without AI');
    }).getDefinition(reopenedDatabase.database, context(), true);
    assert.equal(result.model, 'cache');
    assert.equal(result.definition, '语境释义：ejaculated');
  } finally {
    firstDatabase?.sqlite.close();
    reopenedDatabase?.sqlite.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('does not cache paragraph fallback results or failed AI requests', async () => {
  const { sqlite, database } = createDatabase();
  try {
    await initializeDatabase(database);
    addBook(sqlite, 'book-1');
    const fallbackService = service(async (wordContext) => aiResult(wordContext));
    await fallbackService.getDefinition(database, context(), false);
    assert.equal(await countContextualDefinitionsByBook(database, 'book-1'), 0);

    const failingService = service(async () => {
      throw new Error('AI unavailable');
    });
    await assert.rejects(
      failingService.getDefinition(database, context({ sentence: 'A new sentence.' }), true),
      /AI unavailable/,
    );
    assert.equal(await countContextualDefinitionsByBook(database, 'book-1'), 0);
  } finally {
    sqlite.close();
  }
});

test('keeps rapid concurrent lookups tied to their own sentences', async () => {
  const { sqlite, database } = createDatabase();
  try {
    await initializeDatabase(database);
    addBook(sqlite, 'book-1');
    const definitions = service(async (wordContext) => {
      await new Promise((resolve) => setTimeout(resolve, wordContext.sentence.startsWith('Second') ? 1 : 15));
      return {
        ...aiResult(wordContext),
        definition: wordContext.sentence.startsWith('Second') ? '释义二' : '释义一',
      };
    });

    await Promise.all([
      definitions.getDefinition(
        database,
        context({ sentence: 'First sentence includes ejaculated.' }),
        true,
      ),
      definitions.getDefinition(
        database,
        context({ sentence: 'Second sentence includes ejaculated.' }),
        true,
      ),
    ]);

    const records = await listContextualDefinitionsByBook(database, 'book-1');
    assert.equal(records.length, 2);
    assert.equal(
      records.find(({ sentenceText }) => sentenceText.startsWith('First')).definition,
      '释义一',
    );
    assert.equal(
      records.find(({ sentenceText }) => sentenceText.startsWith('Second')).definition,
      '释义二',
    );
  } finally {
    sqlite.close();
  }
});

test('returns a valid AI result if saving the cache fails', async () => {
  const { sqlite, database } = createDatabase();
  try {
    await initializeDatabase(database);
    addBook(sqlite, 'book-1');
    const brokenDatabase = {
      ...database,
      runAsync: async (sql, ...parameters) => {
        if (sql.includes('INSERT INTO contextual_definitions')) {
          throw new Error('disk full');
        }
        return database.runAsync(sql, ...parameters);
      },
    };
    const definitions = service(async (wordContext) => aiResult(wordContext));
    const originalConsoleError = console.error;
    console.error = () => {};
    try {
      const result = await definitions.getDefinition(brokenDatabase, context(), true);
      assert.equal(result.definition, '语境释义：ejaculated');
      assert.equal((await listVocabulary(database))[0].encounterCount, 1);
    } finally {
      console.error = originalConsoleError;
    }
  } finally {
    sqlite.close();
  }
});

test('continues with AI and logs when reading the cache fails', async () => {
  const { sqlite, database } = createDatabase();
  try {
    await initializeDatabase(database);
    addBook(sqlite, 'book-1');
    let aiCalls = 0;
    const brokenDatabase = {
      ...database,
      getAllAsync: async () => {
        throw new Error('database unavailable');
      },
    };
    const definitions = service(async (wordContext) => {
      aiCalls += 1;
      return aiResult(wordContext);
    });
    const originalConsoleError = console.error;
    console.error = () => {};
    try {
      const result = await definitions.getDefinition(brokenDatabase, context(), true);
      assert.equal(result.definition, '语境释义：ejaculated');
    } finally {
      console.error = originalConsoleError;
    }
    assert.equal(aiCalls, 1);
    assert.equal(await countContextualDefinitionsByBook(database, 'book-1'), 1);
  } finally {
    sqlite.close();
  }
});
