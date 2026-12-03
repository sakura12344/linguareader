import { create } from 'zustand';
import type { SQLiteDatabase } from 'expo-sqlite';
import { listBooks, type LibraryBook } from '@/src/data/libraryRepository';

type LibraryState = {
  books: LibraryBook[];
  refresh: (database: SQLiteDatabase) => Promise<void>;
};

export const useLibraryStore = create<LibraryState>((set) => ({
  books: [],
  refresh: async (database) => {
    const books = await listBooks(database);
    set({ books });
  },
}));
