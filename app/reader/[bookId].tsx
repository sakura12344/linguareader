import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  Reader,
  useReader,
  type Location as EpubLocation,
  type Section as EpubSection,
  type Toc,
} from '@epubjs-react-native/core';
import { useFileSystem } from '@epubjs-react-native/expo-file-system';
import { createWordContextFromMessage } from '@/src/features/lookup/contextService';
import type { WordContext } from '@/src/features/lookup/types';
import { getDefinitionForContext } from '@/src/ai/DictionaryService';
import type { DefinitionResult } from '@/src/ai/types';
import { WORD_TAP_INJECTION_SCRIPT } from '@/src/features/reader/wordTapScript';
import {
  CLEAR_PHRASE_HIGHLIGHT_SCRIPT,
  createPhraseHighlightScript,
} from '@/src/features/reader/phraseHighlightScript';
import { PAGINATION_RUNTIME_DIAGNOSTICS_SCRIPT } from '@/src/features/reader/paginationRuntimeDiagnostics';
import {
  getBook,
  getSetting,
  saveReadingPosition,
  setSetting,
  updateBookMetadata,
  type LibraryBook,
  type ReadingPosition,
} from '@/src/data/libraryRepository';
import { getReadingProgress } from '@/src/features/reader/readingProgress';

const colors = {
  background: '#F6F3EC',
  surface: '#FFFEFB',
  ink: '#292820',
  muted: '#77756B',
  accent: '#486653',
  border: '#E8E3D8',
  reader: '#FBF8F1',
};

type BookWithPosition = LibraryBook & {
  position: ReadingPosition | null;
};

type NavigationTrace = {
  id: number;
  action: 'next' | 'previous' | 'display';
  startedAt: number;
  currentHref: string | null;
  currentCfi: string | null;
  startPage: number | null;
  startTotal: number | null;
  targetChapter: string | null;
};

export default function ReaderScreen() {
  const { bookId } = useLocalSearchParams<{ bookId: string }>();
  const router = useRouter();
  const database = useSQLiteContext();
  const { changeFontSize, getMeta, goToLocation } = useReader();
  const [book, setBook] = useState<BookWithPosition | null>(null);
  const [toc, setToc] = useState<Toc>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isTocVisible, setIsTocVisible] = useState(false);
  const [fontSize, setFontSize] = useState(18);
  const [estimatedPosition, setEstimatedPosition] = useState(0);
  const [totalEstimatedPositions, setTotalEstimatedPositions] = useState(0);
  const [chapterPage, setChapterPage] = useState(0);
  const [chapterTotalPages, setChapterTotalPages] = useState(0);
  const [currentChapterHref, setCurrentChapterHref] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const injectionRef = useRef<((script: string) => void) | null>(null);
  const [isWordContextVisible, setIsWordContextVisible] = useState(false);
  const [definitionResult, setDefinitionResult] = useState<DefinitionResult | null>(null);
  const [definitionError, setDefinitionError] = useState<string | null>(null);
  const [isGeneratingDefinition, setIsGeneratingDefinition] = useState(false);
  const lookupRequestId = useRef(0);
  const definitionAbortController = useRef<AbortController | null>(null);
  const activeLookupChapterHref = useRef<string | null>(null);
  const currentLocationRef = useRef<EpubLocation | null>(null);
  const renderedSectionHrefRef = useRef<string | null>(null);
  const navigationTraceRef = useRef<NavigationTrace | null>(null);
  const navigationSequenceRef = useRef(0);
  const readerTheme = useMemo(() => ({
    body: {
      color: '#302D26',
      background: colors.reader,
      'font-size': `${fontSize}px`,
      'line-height': '1.65',
    },
    'body, body *': {
      hyphens: 'none !important',
      '-webkit-hyphens': 'none !important',
      'word-break': 'normal !important',
      'overflow-wrap': 'normal !important',
    },
  }), [fontSize]);
  const injectWordTapHandler = useCallback(() => {
    injectionRef.current?.(WORD_TAP_INJECTION_SCRIPT);
  }, []);
  useEffect(() => {
    let active = true;
    async function loadReaderData() {
      try {
        const [loadedBook, savedFontSize] = await Promise.all([
          getBook(database, bookId),
          getSetting(database, 'reader.fontSize'),
        ]);
        if (!loadedBook) {
          throw new Error('This book is no longer in your library.');
        }
        if (active) {
          const parsedFontSize = Number(savedFontSize);
          setFontSize(Number.isFinite(parsedFontSize) && parsedFontSize >= 14 && parsedFontSize <= 30
            ? parsedFontSize
            : 18);
          setEstimatedPosition(loadedBook.position?.currentPage ?? 0);
          setTotalEstimatedPositions(loadedBook.position?.totalPages ?? 0);
          setCurrentChapterHref(loadedBook.position?.chapterHref ?? null);
          setBook(loadedBook);
        }
      } catch (error) {
        if (active) {
          setErrorMessage(error instanceof Error ? error.message : 'Could not open this book.');
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }
    loadReaderData();
    return () => {
      active = false;
    };
  }, [bookId, database]);

  const persistFontSize = useCallback(async (nextSize: number) => {
    setFontSize(nextSize);
    changeFontSize(`${nextSize}px`);
    try {
      await setSetting(database, 'reader.fontSize', String(nextSize));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not save your reading settings.');
    }
  }, [changeFontSize, database]);

  const changeSize = useCallback((delta: number) => {
    const nextSize = Math.min(30, Math.max(14, fontSize + delta));
    if (nextSize !== fontSize) void persistFontSize(nextSize);
  }, [fontSize, persistFontSize]);

  const handleMetadata = useCallback(() => {
    injectWordTapHandler();
    if (!book) return;
    const metadata = getMeta();
    const nextTitle = metadata.title?.trim() || book.title;
    const nextAuthor = metadata.author?.trim() || book.author;
    const coverUri = typeof metadata.cover === 'string' ? metadata.cover : null;
    const updatedBook = { ...book, title: nextTitle, author: nextAuthor, coverUri };
    setBook(updatedBook);
    updateBookMetadata(database, book.id, { title: nextTitle, author: nextAuthor, coverUri })
      .catch((error: unknown) => {
        setErrorMessage(error instanceof Error ? error.message : 'Could not save book details.');
      });
  }, [book, database, getMeta, injectWordTapHandler]);

  const handleLocationChange = useCallback((
    locationCount: number,
    currentLocation: EpubLocation,
    progressPercent: number,
    currentSection: EpubSection | null,
  ) => {
    const previousLocation = currentLocationRef.current;
    currentLocationRef.current = currentLocation;
    const chapterHref = currentSection?.href ?? currentLocation.start.href;
    const chapterPage = currentLocation.start.displayed.page;
    const chapterTotal = currentLocation.start.displayed.total;
    setChapterPage(chapterPage);
    setChapterTotalPages(chapterTotal);

    const navigationTrace = navigationTraceRef.current;
    const locationChanged = navigationTrace && (
      currentLocation.start.href !== navigationTrace.currentHref
      || currentLocation.start.cfi !== navigationTrace.currentCfi
      || chapterPage !== navigationTrace.startPage
    );
    if (navigationTrace && locationChanged) {
      const completedAt = Date.now();
      if (__DEV__) {
        console.info('[EPUB pagination] navigation relocated', {
          action: navigationTrace.action,
          currentHref: navigationTrace.currentHref,
          currentCfi: navigationTrace.currentCfi,
          startPage: navigationTrace.startPage,
          startTotal: navigationTrace.startTotal,
          targetChapter: navigationTrace.targetChapter,
          sectionRenderObservedForHref: renderedSectionHrefRef.current === currentLocation.start.href,
          newHref: currentLocation.start.href,
          newCfi: currentLocation.start.cfi,
          newPage: chapterPage,
          newTotal: chapterTotal,
          elapsedMs: completedAt - navigationTrace.startedAt,
          completedAt,
        });
      }
      navigationTraceRef.current = null;
    }

    if (__DEV__) {
      console.info('[EPUB pagination] relocated', {
        at: Date.now(),
        previousHref: previousLocation?.start.href ?? null,
        newHref: currentLocation.start.href,
        actualCfi: currentLocation.start.cfi,
        chapterPage,
        chapterTotal,
        estimatedLocation: currentLocation.start.location,
        estimatedTotalLocations: locationCount,
        sectionHref: chapterHref,
      });
    }
    if (
      activeLookupChapterHref.current
      && activeLookupChapterHref.current !== chapterHref
    ) {
      activeLookupChapterHref.current = null;
      lookupRequestId.current += 1;
      definitionAbortController.current?.abort();
      definitionAbortController.current = null;
      injectionRef.current?.(CLEAR_PHRASE_HIGHLIGHT_SCRIPT);
      setIsWordContextVisible(false);
      setDefinitionResult(null);
      setDefinitionError(null);
      setIsGeneratingDefinition(false);
    }
    const readingProgress = getReadingProgress(locationCount, currentLocation, progressPercent);
    setEstimatedPosition(readingProgress.estimatedPosition);
    setTotalEstimatedPositions(readingProgress.totalEstimatedPositions);
    if (!book) return;
    const position = {
      cfi: currentLocation.start.cfi,
      chapterHref,
      progress: readingProgress.progress,
      currentPage: readingProgress.estimatedPosition,
      totalPages: readingProgress.totalEstimatedPositions,
    };
    setCurrentChapterHref(position.chapterHref);
    injectWordTapHandler();
    saveQueue.current = saveQueue.current
      .then(() => saveReadingPosition(database, book.id, position))
      .catch((error: unknown) => {
        setErrorMessage(error instanceof Error ? error.message : 'Could not save your reading progress.');
      });
  }, [book, database, injectWordTapHandler]);

  const handleReaderReady = useCallback((
    locationCount: number,
    currentLocation: EpubLocation,
    progress: number,
  ) => {
    if (__DEV__) injectionRef.current?.(PAGINATION_RUNTIME_DIAGNOSTICS_SCRIPT);
    handleLocationChange(locationCount, currentLocation, progress * 100, null);
    handleMetadata();
  }, [handleLocationChange, handleMetadata]);

  const handleLocationsReady = useCallback((
    _epubKey: string,
    _locations: string[],
    locationCount: number,
    currentLocation: EpubLocation,
    progress: number,
  ) => {
    handleLocationChange(locationCount, currentLocation, progress * 100, null);
  }, [handleLocationChange]);

  const recordNavigationAction = useCallback((action: 'next' | 'previous') => {
    const currentLocation = currentLocationRef.current;
    const currentTocIndex = currentLocation
      ? toc.findIndex((section) => section.href === currentLocation.start.href)
      : -1;
    const targetChapter = currentTocIndex < 0
      ? null
      : toc[currentTocIndex + (action === 'next' ? 1 : -1)]?.href ?? null;
    const trace: NavigationTrace = {
      id: ++navigationSequenceRef.current,
      action,
      startedAt: Date.now(),
      currentHref: currentLocation?.start.href ?? null,
      currentCfi: currentLocation?.start.cfi ?? null,
      startPage: currentLocation?.start.displayed.page ?? null,
      startTotal: currentLocation?.start.displayed.total ?? null,
      targetChapter,
    };
    navigationTraceRef.current = trace;
    if (__DEV__) {
      console.info('[EPUB pagination] navigation requested', {
        ...trace,
        estimatedPosition,
        totalEstimatedPositions,
      });
    }
  }, [estimatedPosition, toc, totalEstimatedPositions]);

  const selectChapter = useCallback((href: string) => {
    lookupRequestId.current += 1;
    definitionAbortController.current?.abort();
    definitionAbortController.current = null;
    activeLookupChapterHref.current = null;
    injectionRef.current?.(CLEAR_PHRASE_HIGHLIGHT_SCRIPT);
    setIsWordContextVisible(false);
    setDefinitionResult(null);
    setDefinitionError(null);
    setIsGeneratingDefinition(false);
    const location = href.replace(/^\/+/, '');
    const currentLocation = currentLocationRef.current;
    const trace: NavigationTrace = {
      id: ++navigationSequenceRef.current,
      action: 'display',
      startedAt: Date.now(),
      currentHref: currentLocation?.start.href ?? null,
      currentCfi: currentLocation?.start.cfi ?? null,
      startPage: currentLocation?.start.displayed.page ?? null,
      startTotal: currentLocation?.start.displayed.total ?? null,
      targetChapter: location,
    };
    navigationTraceRef.current = trace;
    if (__DEV__) console.info('[EPUB pagination] navigation requested', trace);
    goToLocation(location);
    setIsTocVisible(false);
  }, [goToLocation]);

  const handleNavigationLoaded = useCallback(({ toc: navigation }: { toc: Toc }) => {
    setToc(navigation);
  }, []);

  const handleGetInjectionJavascript = useCallback((injectJavascript: (script: string) => void) => {
    injectionRef.current = injectJavascript;
    if (__DEV__) injectJavascript(PAGINATION_RUNTIME_DIAGNOSTICS_SCRIPT);
  }, []);

  const handleSectionRendered = useCallback((section: { href?: string } | null) => {
    renderedSectionHrefRef.current = section?.href ?? currentLocationRef.current?.start.href ?? null;
    injectWordTapHandler();
  }, [injectWordTapHandler]);

  useEffect(() => () => {
    lookupRequestId.current += 1;
    definitionAbortController.current?.abort();
  }, []);

  const requestDefinition = useCallback((
    context: WordContext,
    reliableSentence: boolean,
    requestId: number,
  ) => {
    const abortController = new AbortController();
    definitionAbortController.current = abortController;
    void getDefinitionForContext(
      database,
      context,
      reliableSentence,
      { signal: abortController.signal },
    ).then((result) => {
      if (requestId !== lookupRequestId.current) return;
      setDefinitionResult(result);
      if (result.lookupType === 'phrase') {
        const selected = context.candidates?.find(
          (candidate) => candidate.id === result.selectedCandidateId,
        );
        if (selected) {
          injectionRef.current?.(
            createPhraseHighlightScript(selected.cfi, selected.text),
          );
        }
      }
    }).catch((error: unknown) => {
      if (requestId === lookupRequestId.current) {
        setDefinitionError(error instanceof Error ? error.message : 'AI 查询失败。');
      }
    }).finally(() => {
      if (requestId === lookupRequestId.current) setIsGeneratingDefinition(false);
    });
  }, [database]);

  const closeWordContext = useCallback(() => {
    lookupRequestId.current += 1;
    definitionAbortController.current?.abort();
    definitionAbortController.current = null;
    activeLookupChapterHref.current = null;
    injectionRef.current?.(CLEAR_PHRASE_HIGHLIGHT_SCRIPT);
    setIsWordContextVisible(false);
    setDefinitionResult(null);
    setDefinitionError(null);
    setIsGeneratingDefinition(false);
  }, []);

  const handleWebViewMessage = useCallback((message: unknown) => {
    if (
      typeof message === 'object'
      && message !== null
      && 'type' in message
      && message.type === 'lingua.paginationRuntimeDiagnostic'
    ) {
      if (__DEV__) console.info('[EPUB pagination diagnostic]', message);
      return;
    }
    if (!book) return;
    const result = createWordContextFromMessage(message, book.id);
    if (!result) {
      if (__DEV__) console.warn('[EPUB lookup] Ignored invalid WebView message');
      return;
    }
    definitionAbortController.current?.abort();
    definitionAbortController.current = null;
    const requestId = ++lookupRequestId.current;
    injectionRef.current?.(CLEAR_PHRASE_HIGHLIGHT_SCRIPT);
    activeLookupChapterHref.current = result.context?.chapterHref ?? null;
    setIsWordContextVisible(true);
    setDefinitionResult(null);
    setDefinitionError(null);
    setIsGeneratingDefinition(Boolean(result.context));
    if (result.context) {
      requestDefinition(result.context, result.status === 'ready', requestId);
    } else {
      setDefinitionError('无法提取单词所在语境，请在正文中重试。');
    }
  }, [book, requestDefinition]);

  const handleDisplayError = useCallback((reason?: string) => {
    if (__DEV__) console.error('[EPUB reader] display failed', { reason });
    setErrorMessage('EPUB 文件损坏或格式不受支持，无法打开。');
  }, []);

  if (isLoading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator color={colors.accent} size="large" />
        <Text style={styles.loadingText}>Opening your book…</Text>
      </SafeAreaView>
    );
  }

  if (!book || errorMessage?.startsWith('This book is no longer')) {
    return (
      <SafeAreaView style={styles.centered}>
        <Text style={styles.errorTitle}>Unable to open book</Text>
        <Text style={styles.errorCopy}>{errorMessage ?? 'The book could not be found.'}</Text>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Text style={styles.backButtonText}>Back to bookshelf</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.toolbar}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.toolbarButton}>
          <Text style={styles.backArrow}>‹</Text>
          <Text style={styles.toolbarLabel}>Library</Text>
        </Pressable>
        <Text numberOfLines={1} style={styles.toolbarTitle}>{book.title}</Text>
        <View style={styles.fontControls}>
          <Pressable accessibilityLabel="Decrease font size" onPress={() => changeSize(-2)} style={styles.fontButton}>
            <Text style={styles.fontButtonText}>A−</Text>
          </Pressable>
          <Pressable accessibilityLabel="Increase font size" onPress={() => changeSize(2)} style={styles.fontButton}>
            <Text style={styles.fontButtonText}>A+</Text>
          </Pressable>
        </View>
      </View>

      {errorMessage ? (
        <View accessibilityRole="alert" style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>{errorMessage}</Text>
        </View>
      ) : null}

      <View style={styles.readingArea}>
        <Reader
          src={book.fileUri}
          fileSystem={useFileSystem}
          initialLocation={book.position?.cfi || undefined}
          charactersPerLocation={400}
          defaultTheme={readerTheme}
          onReady={handleReaderReady}
          onDisplayError={handleDisplayError}
          onRendered={handleSectionRendered}
          onLocationChange={handleLocationChange}
          onLocationsReady={handleLocationsReady}
          onSwipeLeft={() => recordNavigationAction('next')}
          onSwipeRight={() => recordNavigationAction('previous')}
          onNavigationLoaded={handleNavigationLoaded}
          getInjectionJavascriptFn={handleGetInjectionJavascript}
          onWebViewMessage={handleWebViewMessage}
          renderLoadingFileComponent={() => (
            <View style={styles.readerLoading}>
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.loadingText}>Preparing your book…</Text>
            </View>
          )}
        />
      </View>

      <View style={styles.bottomBar}>
        <Pressable onPress={() => setIsTocVisible(true)} style={styles.chapterButton}>
          <Text style={styles.chapterButtonLabel}>CONTENTS</Text>
          <Text numberOfLines={1} style={styles.chapterButtonTitle}>
            {currentChapterHref
              ? toc.find((chapter) => chapter.href === currentChapterHref)?.label ?? 'Choose a chapter'
              : 'Choose a chapter'}
          </Text>
        </Pressable>
        <View style={styles.progressLabels}>
          <Text style={styles.progressText}>
            {chapterTotalPages > 0 ? `本章 ${chapterPage}/${chapterTotalPages} 页` : '本章 —/— 页'}
          </Text>
          <Text style={styles.estimatedProgressText}>
            {totalEstimatedPositions > 0
              ? `全书估算位置 ${estimatedPosition}/${totalEstimatedPositions}`
              : '全书估算位置 —/—'}
          </Text>
        </View>
      </View>

      <Modal
        visible={isTocVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setIsTocVisible(false)}
      >
        <Pressable style={styles.modalScrim} onPress={() => setIsTocVisible(false)}>
          <View style={styles.tocSheet} onStartShouldSetResponder={() => true}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetEyebrow}>YOUR BOOK</Text>
            <Text style={styles.sheetTitle}>Contents</Text>
            {toc.length > 0 ? (
              <FlatList
                data={toc}
                keyExtractor={(item, index) => `${item.href}-${index}`}
                renderItem={({ item, index }) => (
                  <Pressable onPress={() => selectChapter(item.href)} style={styles.chapterRow}>
                    <Text style={styles.chapterIndex}>{String(index + 1).padStart(2, '0')}</Text>
                    <Text style={styles.chapterName}>{item.label}</Text>
                    <Text style={styles.chapterChevron}>›</Text>
                  </Pressable>
                )}
              />
            ) : (
              <Text style={styles.emptyContents}>No table of contents is available for this EPUB.</Text>
            )}
            <Pressable onPress={() => setIsTocVisible(false)} style={styles.dismissButton}>
              <Text style={styles.dismissButtonText}>Close</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      <Modal
        visible={isWordContextVisible}
        animationType="fade"
        transparent
        onRequestClose={closeWordContext}
      >
        <Pressable style={styles.definitionModalScrim} onPress={closeWordContext}>
          <View style={styles.definitionCard} onStartShouldSetResponder={() => true}>
            {definitionResult ? (
              <ScrollView
                style={styles.definitionScroll}
                showsVerticalScrollIndicator={false}
              >
                <View style={styles.lookupTitleRow}>
                  <Text style={styles.lookupText}>{definitionResult.lookupText}</Text>
                  <Text style={styles.lookupPartOfSpeech}>
                    ({definitionResult.partOfSpeech})
                  </Text>
                </View>
                <Text style={styles.lookupDefinition}>{definitionResult.definition}</Text>
              </ScrollView>
            ) : isGeneratingDefinition ? (
              <View style={styles.definitionLoading}>
                <ActivityIndicator size="small" color="#E7E1D2" />
              </View>
            ) : (
              <Text accessibilityRole="alert" style={styles.definitionError}>
                {definitionError ?? '查询失败，请稍后重试。'}
              </Text>
            )}
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background, padding: 28 },
  loadingText: { color: colors.muted, fontSize: 13, marginTop: 12 },
  toolbar: { minHeight: 62, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  toolbarButton: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  backArrow: { color: colors.accent, fontSize: 29, lineHeight: 30, marginRight: 3 },
  toolbarLabel: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  toolbarTitle: { flex: 1, color: colors.ink, textAlign: 'center', fontFamily: 'Georgia', fontSize: 14, fontWeight: '700' },
  fontControls: { flexDirection: 'row', gap: 5 },
  fontButton: { minWidth: 38, height: 36, borderRadius: 10, backgroundColor: '#EAEDE5', alignItems: 'center', justifyContent: 'center' },
  fontButtonText: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  readingArea: { flex: 1, overflow: 'hidden', backgroundColor: colors.reader },
  readerLoading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.reader },
  bottomBar: { minHeight: 68, paddingHorizontal: 20, paddingVertical: 11, borderTopWidth: 1, borderTopColor: colors.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  chapterButton: { flex: 1, paddingRight: 18 },
  chapterButtonLabel: { color: colors.muted, fontSize: 8, letterSpacing: 1.5, fontWeight: '700' },
  chapterButtonTitle: { color: colors.ink, fontSize: 13, marginTop: 4 },
  progressLabels: { alignItems: 'flex-end', gap: 3 },
  progressText: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  estimatedProgressText: { color: colors.muted, fontSize: 10 },
  errorBanner: { backgroundColor: '#FCE9E4', paddingHorizontal: 14, paddingVertical: 9 },
  errorBannerText: { color: '#8C3328', fontSize: 12 },
  errorTitle: { color: colors.ink, fontFamily: 'Georgia', fontSize: 22, fontWeight: '700' },
  errorCopy: { color: colors.muted, textAlign: 'center', lineHeight: 21, fontSize: 14, marginTop: 8 },
  backButton: { paddingHorizontal: 18, paddingVertical: 12, marginTop: 20, borderRadius: 12, backgroundColor: colors.accent },
  backButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  modalScrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(24, 25, 21, 0.35)' },
  tocSheet: { maxHeight: '82%', minHeight: '45%', paddingHorizontal: 22, paddingTop: 12, paddingBottom: 20, backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  sheetHandle: { width: 38, height: 4, borderRadius: 3, backgroundColor: '#D9D5CA', alignSelf: 'center', marginBottom: 20 },
  sheetEyebrow: { color: colors.accent, fontSize: 9, letterSpacing: 1.7, fontWeight: '700' },
  sheetTitle: { color: colors.ink, fontFamily: 'Georgia', fontSize: 25, fontWeight: '700', marginTop: 4, marginBottom: 12 },
  chapterRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border },
  chapterIndex: { color: colors.accent, width: 36, fontSize: 10, fontWeight: '700' },
  chapterName: { flex: 1, color: colors.ink, fontSize: 14 },
  chapterChevron: { color: '#A8A69D', fontSize: 22 },
  emptyContents: { color: colors.muted, fontSize: 13, lineHeight: 20, paddingVertical: 16 },
  dismissButton: { height: 46, justifyContent: 'center', alignItems: 'center', backgroundColor: '#EAEDE5', borderRadius: 12, marginTop: 12 },
  dismissButtonText: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  definitionModalScrim: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0, 0, 0, 0.56)', paddingVertical: 24 },
  definitionCard: { width: '78%', maxWidth: 360, maxHeight: '75%', paddingHorizontal: 22, paddingVertical: 23, borderRadius: 19, backgroundColor: '#191A18' },
  definitionScroll: { flexShrink: 1 },
  lookupTitleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 9 },
  lookupText: { color: '#F4F1E9', fontSize: 28, lineHeight: 36, fontWeight: '700', flexShrink: 1 },
  lookupPartOfSpeech: { color: '#A8A69E', fontSize: 14, fontStyle: 'italic', lineHeight: 20, flexShrink: 1 },
  lookupDefinition: { color: '#F0EFE9', fontSize: 20, lineHeight: 29, fontWeight: '400', marginTop: 18 },
  definitionLoading: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  definitionError: { color: '#E5B8AE', fontSize: 14, lineHeight: 21, paddingVertical: 8 },
});
