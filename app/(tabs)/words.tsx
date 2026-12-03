import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  deleteVocabularyEntry,
  listVocabulary,
  type VocabularyEntry,
} from '@/src/data/contextualDefinitionRepository';

const colors = {
  background: '#F6F3EC',
  surface: '#FFFEFB',
  ink: '#292820',
  muted: '#77756B',
  accent: '#486653',
  border: '#E8E3D8',
};

function VocabularyRow({
  entry,
  onPress,
}: {
  entry: VocabularyEntry;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.entryRow, pressed && styles.pressed]}
    >
      <View style={styles.entryHeading}>
        <Text style={styles.expression}>{entry.expression}</Text>
        {entry.partOfSpeech ? <Text style={styles.partOfSpeech}>{entry.partOfSpeech}</Text> : null}
      </View>
      <Text style={styles.definition}>{entry.definition}</Text>
      {entry.englishDefinition ? (
        <Text style={styles.englishDefinition}>{entry.englishDefinition}</Text>
      ) : null}
      <Text style={styles.encounterCount}>遇见过 {entry.encounterCount} 次</Text>
    </Pressable>
  );
}

export default function WordsScreen() {
  const database = useSQLiteContext();
  const [entries, setEntries] = useState<VocabularyEntry[]>([]);
  const [search, setSearch] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<VocabularyEntry | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setIsLoading(true);
      setErrorMessage(null);
      listVocabulary(database)
        .then((result) => {
          if (active) setEntries(result);
        })
        .catch((error: unknown) => {
          if (active) {
            setErrorMessage(error instanceof Error ? error.message : '无法读取词汇记录。');
          }
        })
        .finally(() => {
          if (active) setIsLoading(false);
        });
      return () => {
        active = false;
      };
    }, [database]),
  );

  const filteredEntries = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return entries;
    return entries.filter((entry) => (
      entry.expression.toLocaleLowerCase().includes(query)
      || entry.definition.toLocaleLowerCase().includes(query)
      || entry.englishDefinition.toLocaleLowerCase().includes(query)
    ));
  }, [entries, search]);

  const removeEntry = useCallback((entry: VocabularyEntry) => {
    Alert.alert(
      '移除这个词汇？',
      `将移除“${entry.expression}”，并删除它在所有书籍中的语境记录。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '移除',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await deleteVocabularyEntry(database, entry.normalizedExpression);
                setSelectedEntry(null);
                setEntries(await listVocabulary(database));
              } catch (error) {
                setSelectedEntry(null);
                setErrorMessage(error instanceof Error ? error.message : '无法移除该词汇。');
              }
            })();
          },
        },
      ],
    );
  }, [database]);

  const listHeader = (
    <View style={styles.listHeader}>
      <Text style={styles.heading}>词汇</Text>
      <TextInput
        accessibilityLabel="搜索单词"
        value={search}
        onChangeText={setSearch}
        placeholder="搜索单词或释义"
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.searchInput}
      />
      <View style={styles.categoryRow}>
        <View style={styles.categoryChip}>
          <Text style={styles.categoryText}>全部</Text>
        </View>
      </View>
      {errorMessage ? (
        <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <FlatList
        data={filteredEntries}
        keyExtractor={(entry) => entry.normalizedExpression}
        renderItem={({ item }) => (
          <VocabularyRow entry={item} onPress={() => setSelectedEntry(item)} />
        )}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={isLoading ? (
          <ActivityIndicator color={colors.accent} style={styles.loading} />
        ) : entries.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>还没有词汇记录</Text>
            <Text style={styles.emptyCopy}>阅读时查询并保存的词汇会显示在这里。</Text>
          </View>
        ) : (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>没有匹配的记录</Text>
            <Text style={styles.emptyCopy}>试试其他单词或释义。</Text>
          </View>
        )}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />

      <Modal
        animationType="fade"
        transparent
        visible={selectedEntry !== null}
        onRequestClose={() => setSelectedEntry(null)}
      >
        {selectedEntry ? (
          <View style={styles.modalBackdrop}>
            <View style={styles.detailCard}>
              <ScrollView style={styles.detailContent}>
                <View style={styles.entryHeading}>
                  <Text style={styles.detailExpression}>{selectedEntry.expression}</Text>
                  {selectedEntry.partOfSpeech ? (
                    <Text style={styles.partOfSpeech}>{selectedEntry.partOfSpeech}</Text>
                  ) : null}
                </View>
                <Text style={styles.detailDefinition}>{selectedEntry.definition}</Text>
                <Text style={styles.detailLabel}>原句</Text>
                <Text style={styles.sentence}>{selectedEntry.sentenceText}</Text>
              </ScrollView>
              <View style={styles.detailActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setSelectedEntry(null)}
                  style={styles.closeButton}
                >
                  <Text style={styles.closeButtonText}>关闭</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => removeEntry(selectedEntry)}
                  style={styles.removeButton}
                >
                  <Text style={styles.removeButtonText}>移除词汇</Text>
                </Pressable>
              </View>
            </View>
          </View>
        ) : null}
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  listContent: { flexGrow: 1, paddingHorizontal: 22, paddingBottom: 24 },
  listHeader: { paddingTop: 18 },
  heading: { color: colors.ink, fontSize: 28, lineHeight: 36, fontWeight: '700' },
  searchInput: { minHeight: 44, borderRadius: 11, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 13, color: colors.ink, fontSize: 14, marginTop: 14 },
  categoryRow: { flexDirection: 'row', marginTop: 14, marginBottom: 4 },
  categoryChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, backgroundColor: '#EAEDE5' },
  categoryText: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  entryRow: { paddingVertical: 15, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  pressed: { opacity: 0.72 },
  entryHeading: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 9, rowGap: 3 },
  expression: { color: colors.ink, fontFamily: 'Georgia', fontSize: 20, lineHeight: 27, fontWeight: '700', flexShrink: 1 },
  partOfSpeech: { color: colors.accent, fontSize: 12, fontStyle: 'italic' },
  definition: { color: colors.ink, fontSize: 14, lineHeight: 21, marginTop: 4 },
  englishDefinition: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 3 },
  encounterCount: { color: colors.muted, fontSize: 11, marginTop: 7 },
  loading: { marginTop: 30 },
  error: { color: '#8C3328', backgroundColor: '#FCE9E4', borderRadius: 10, padding: 12, fontSize: 13, marginTop: 14 },
  emptyState: { alignItems: 'center', paddingHorizontal: 24, paddingTop: 42 },
  emptyTitle: { color: colors.ink, fontSize: 17, fontWeight: '700' },
  emptyCopy: { color: colors.muted, textAlign: 'center', fontSize: 13, lineHeight: 20, marginTop: 8 },
  modalBackdrop: { flex: 1, justifyContent: 'center', backgroundColor: '#00000066', padding: 22 },
  detailCard: { maxHeight: '85%', padding: 19, borderRadius: 18, backgroundColor: colors.surface },
  detailContent: { flexShrink: 1 },
  detailExpression: { color: colors.ink, fontFamily: 'Georgia', fontSize: 23, lineHeight: 30, fontWeight: '700', flexShrink: 1 },
  detailDefinition: { color: colors.ink, fontSize: 16, lineHeight: 24, marginTop: 15 },
  detailLabel: { color: colors.muted, fontSize: 11, fontWeight: '700', marginTop: 20, marginBottom: 6 },
  sentence: { color: colors.ink, fontSize: 14, lineHeight: 22 },
  detailActions: { flexDirection: 'row', gap: 10, marginTop: 22 },
  closeButton: { flex: 1, minHeight: 42, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, borderRadius: 10, backgroundColor: '#EAEDE5' },
  closeButtonText: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  removeButton: { flex: 1, minHeight: 42, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, borderRadius: 10, backgroundColor: '#FCE9E4' },
  removeButtonText: { color: '#9B3F32', fontSize: 13, fontWeight: '700' },
});
