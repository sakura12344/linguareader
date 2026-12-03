import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { Paths } from 'expo-file-system';
import Constants, { AppOwnership, ExecutionEnvironment } from 'expo-constants';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import type { LibraryBook } from '@/src/data/libraryRepository';
import { importEpub } from '@/src/features/library/importEpub';
import { deleteImportedBook } from '@/src/features/library/deleteImportedBook';
import { getImportUriDiagnostics } from '@/src/features/library/importDiagnostics';
import { useLibraryStore } from '@/src/features/library/useLibraryStore';
import {
  EpubImportError,
  getEpubImportErrorMessage,
} from '@/src/features/library/importErrors';

const colors = {
  background: '#F6F3EC',
  surface: '#FFFEFB',
  ink: '#292820',
  muted: '#77756B',
  accent: '#486653',
  border: '#E8E3D8',
  danger: '#A94438',
};

function logPickerFailure(error: unknown): void {
  if (!__DEV__) return;

  const message = error instanceof Error ? error.message : String(error);
  console.error('[EPUB import] DocumentPicker failed', {
    name: error instanceof Error ? error.name : 'UnknownError',
    message: message.replace(/(?:file|content):\/\/\S+/gi, '<uri>'),
  });
}

function BookCard({
  book,
  onPress,
  onDelete,
  isDeleting,
}: {
  book: LibraryBook;
  onPress: () => void;
  onDelete: () => void;
  isDeleting: boolean;
}) {
  const progressPercent = book.totalPages > 0
    ? Math.round((book.currentPage / book.totalPages) * 100)
    : 0;

  return (
    <View style={styles.bookCard}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`阅读：${book.title}`}
        onPress={onPress}
        style={({ pressed }) => [styles.bookContent, pressed && styles.pressed]}
      >
        {book.coverUri ? (
          <Image source={{ uri: book.coverUri }} style={styles.cover} resizeMode="cover" />
        ) : (
          <View style={[styles.cover, styles.coverPlaceholder]}>
            <Text style={styles.coverInitial}>{book.title.slice(0, 1).toUpperCase()}</Text>
            <Text style={styles.coverCaption}>LINGUA READER</Text>
          </View>
        )}
        <View style={styles.bookDetails}>
          <Text numberOfLines={2} style={styles.bookTitle}>{book.title}</Text>
          <Text numberOfLines={1} style={styles.bookAuthor}>{book.author}</Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progressPercent}%` }]} />
          </View>
          <Text style={styles.progressLabel}>
            {book.totalPages > 0
              ? `Estimated position ~${book.currentPage}/${book.totalPages}`
              : 'Not started'}
          </Text>
        </View>
        <Text style={styles.chevron}>›</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`删除：${book.title}`}
        onPress={onDelete}
        disabled={isDeleting}
        hitSlop={8}
        style={({ pressed }) => [
          styles.deleteButton,
          (pressed || isDeleting) && styles.pressed,
        ]}
      >
        {isDeleting ? (
          <ActivityIndicator size="small" color={colors.danger} />
        ) : (
          <Text style={styles.deleteButtonText}>删除</Text>
        )}
      </Pressable>
    </View>
  );
}

export default function BookshelfScreen() {
  const database = useSQLiteContext();
  const router = useRouter();
  const books = useLibraryStore((state) => state.books);
  const refresh = useLibraryStore((state) => state.refresh);
  const [isImporting, setIsImporting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [deletingBookId, setDeletingBookId] = useState<string | null>(null);
  const isImportingRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      refresh(database).catch((error: unknown) => {
        if (active) {
          setErrorMessage(error instanceof Error ? error.message : 'Could not load your bookshelf.');
        }
      });
      return () => {
        active = false;
      };
    }, [database, refresh]),
  );

  const refreshBookshelf = useCallback(async () => {
    setIsRefreshing(true);
    setErrorMessage(null);
    try {
      await refresh(database);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not refresh your bookshelf.');
    } finally {
      setIsRefreshing(false);
    }
  }, [database, refresh]);

  const handleImport = useCallback(async () => {
    if (isImportingRef.current) return;
    isImportingRef.current = true;
    setErrorMessage(null);
    setIsImporting(true);
    try {
      const isExpoGo =
        Constants.expoGoConfig !== null ||
        Constants.appOwnership === AppOwnership.Expo ||
        Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
      const useSafGrant =
        Platform.OS === 'android' && isExpoGo;
      // Expo Go's DocumentPicker cache is outside the current experience's scoped FileSystem cache.
      const copyToCacheDirectory = !useSafGrant;
      if (__DEV__) {
        console.info('[EPUB import] picker opened', {
          copyToCacheDirectory,
          useSafGrant,
          executionEnvironment: Constants.executionEnvironment,
          appOwnership: Constants.appOwnership,
          hasExpoGoConfig: Constants.expoGoConfig !== null,
        });
      }

      let result: DocumentPicker.DocumentPickerResult;
      try {
        result = await DocumentPicker.getDocumentAsync({
          type: '*/*',
          copyToCacheDirectory,
          multiple: false,
        });
      } catch (error) {
        logPickerFailure(error);
        throw new EpubImportError('picker_failed');
      }
      if (result.canceled) {
        if (__DEV__) console.info('[EPUB import] picker canceled');
        return;
      }
      const asset = result.assets[0];
      if (!asset) {
        throw new EpubImportError('file_not_found');
      }
      if (__DEV__) {
        console.info(
          `[EPUB import] ${copyToCacheDirectory ? 'cache copy returned' : 'SAF source returned'}`,
          {
            name: asset.name,
            mimeType: asset.mimeType ?? null,
            size: asset.size ?? null,
            copyToCacheDirectory,
            ...getImportUriDiagnostics(asset.uri, Paths.cache.uri),
          },
        );
      }
      await importEpub(database, asset, useSafGrant ? 'saf-grant' : 'app-cache');
      await refresh(database);
    } catch (error) {
      setErrorMessage(getEpubImportErrorMessage(error));
    } finally {
      isImportingRef.current = false;
      setIsImporting(false);
    }
  }, [database, refresh]);

  const openBook = useCallback((book: LibraryBook) => {
    router.push({ pathname: '/reader/[bookId]', params: { bookId: book.id } });
  }, [router]);

  const confirmDeleteBook = useCallback((book: LibraryBook) => {
    Alert.alert(
      '删除这本书？',
      `将从此设备删除“${book.title}”及其阅读进度和语境记录。词汇表中的词条会保留。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setDeletingBookId(book.id);
              setErrorMessage(null);
              try {
                await deleteImportedBook(database, book.id);
                await refresh(database);
              } catch (error) {
                try {
                  await refresh(database);
                } catch (refreshError) {
                  setErrorMessage(
                    refreshError instanceof Error
                      ? refreshError.message
                      : '无法刷新书架。',
                  );
                  setDeletingBookId(null);
                  return;
                }
                setErrorMessage(error instanceof Error ? error.message : '无法删除这本书。');
              } finally {
                setDeletingBookId(null);
              }
            })();
          },
        },
      ],
    );
  }, [database, refresh]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refreshBookshelf} tintColor={colors.accent} />}
      >
        <View style={styles.topline}>
          <Text style={styles.heading}>我的书架</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="导入 EPUB"
            onPress={handleImport}
            disabled={isImporting}
            hitSlop={8}
            style={({ pressed }) => [styles.importPlusButton, pressed && styles.pressed]}
          >
            <Text style={styles.importPlus}>+</Text>
          </Pressable>
        </View>

        <View style={styles.intro}>
          <Text style={styles.introTitle}>在这里继续阅读</Text>
          <Text style={styles.introCopy}>导入 EPUB，开启下一段阅读。</Text>
        </View>

        {isImporting ? (
          <View style={styles.importProgress}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.importProgressText}>正在导入 EPUB…</Text>
          </View>
        ) : null}

        {errorMessage ? (
          <View accessibilityRole="alert" style={styles.errorBanner}>
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>我的藏书</Text>
          {books.length > 0 ? <Text style={styles.sectionMeta}>{books.length} 本</Text> : null}
        </View>

        {books.length > 0 ? (
          <View style={styles.bookList}>
            {books.map((book) => (
              <BookCard
                key={book.id}
                book={book}
                onPress={() => openBook(book)}
                onDelete={() => confirmDeleteBook(book)}
                isDeleting={deletingBookId === book.id}
              />
            ))}
          </View>
        ) : (
          <View style={styles.emptyState}>
            <View style={styles.emptyIcon}><Text style={styles.emptyIconText}>Aa</Text></View>
            <Text style={styles.emptyTitle}>Your next chapter starts here</Text>
            <Text style={styles.emptyCopy}>
              点击右上角 + 导入 EPUB，书籍将保存在此设备上。
            </Text>
          </View>
        )}

        <Text style={styles.footer}>PRIVATE BY DESIGN · YOUR LIBRARY STAYS ON DEVICE</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 0, paddingBottom: 28 },
  topline: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: -24, paddingLeft: 24, paddingRight: 20, paddingVertical: 11, backgroundColor: colors.accent },
  heading: { color: '#FFFFFF', fontSize: 24, lineHeight: 32, fontWeight: '700' },
  importPlusButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  intro: { marginTop: 26, marginBottom: 20 },
  introTitle: { color: colors.ink, fontFamily: 'Georgia', fontSize: 23, fontWeight: '600' },
  introCopy: { color: colors.muted, fontSize: 14, marginTop: 6 },
  importPlus: { color: '#FFFFFF', fontSize: 30, lineHeight: 34, fontWeight: '400' },
  importProgress: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 10 },
  importProgressText: { color: colors.muted, fontSize: 13 },
  sectionHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 33, marginBottom: 13 },
  sectionTitle: { color: colors.ink, fontSize: 18, fontWeight: '700' },
  sectionMeta: { color: colors.muted, fontSize: 9, letterSpacing: 1 },
  bookList: { gap: 12 },
  bookCard: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  bookContent: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 15 },
  pressed: { opacity: 0.78 },
  cover: { width: 65, height: 91, borderRadius: 8, backgroundColor: '#DDE4D9' },
  coverPlaceholder: { alignItems: 'center', justifyContent: 'center', padding: 5, backgroundColor: '#E5E9DF' },
  coverInitial: { color: colors.accent, fontFamily: 'Georgia', fontSize: 30, fontWeight: '700' },
  coverCaption: { position: 'absolute', bottom: 8, color: colors.accent, fontSize: 5, letterSpacing: 0.8, fontWeight: '700' },
  bookDetails: { flex: 1, gap: 5 },
  bookTitle: { color: colors.ink, fontFamily: 'Georgia', fontSize: 17, fontWeight: '700' },
  bookAuthor: { color: colors.muted, fontSize: 12 },
  progressTrack: { height: 4, marginTop: 4, borderRadius: 3, backgroundColor: '#EDEAE2', overflow: 'hidden' },
  progressFill: { height: 4, borderRadius: 3, backgroundColor: colors.accent },
  progressLabel: { color: colors.muted, fontSize: 10 },
  chevron: { color: '#A8A69D', fontSize: 27, marginLeft: 2 },
  deleteButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  deleteButtonText: { color: colors.danger, fontSize: 12, fontWeight: '600' },
  emptyState: { alignItems: 'center', paddingHorizontal: 20, paddingTop: 26, paddingBottom: 30 },
  emptyIcon: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#EAEDE5', alignItems: 'center', justifyContent: 'center' },
  emptyIconText: { color: colors.accent, fontFamily: 'Georgia', fontSize: 22, fontWeight: '700' },
  emptyTitle: { color: colors.ink, fontFamily: 'Georgia', fontSize: 18, fontWeight: '700', marginTop: 18 },
  emptyCopy: { color: colors.muted, textAlign: 'center', lineHeight: 21, fontSize: 13, marginTop: 8 },
  errorBanner: { backgroundColor: '#FCE9E4', borderRadius: 10, padding: 12, marginTop: 12 },
  errorText: { color: '#8C3328', fontSize: 13 },
  footer: { color: '#99968C', fontSize: 8, letterSpacing: 1.4, textAlign: 'center', marginTop: 'auto', paddingTop: 30 },
});
