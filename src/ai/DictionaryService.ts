import type { SQLiteDatabase } from 'expo-sqlite';
import type { WordContext } from '../features/lookup/types';
import type { DefinitionResult, ProviderRequestOptions } from './types';
import { contextualDefinitionService } from '../features/lookup/contextualDefinitionService';

export function getDefinitionForContext(
  database: SQLiteDatabase,
  context: WordContext,
  reliableSentence: boolean,
  options?: ProviderRequestOptions,
): Promise<DefinitionResult> {
  return contextualDefinitionService.getDefinition(database, context, reliableSentence, options);
}
