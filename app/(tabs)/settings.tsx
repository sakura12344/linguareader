import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Directory, Paths } from 'expo-file-system';
import { useSQLiteContext } from 'expo-sqlite';
import {
  DEFAULT_AI_CONFIG,
  getAIConfig,
  getDeepSeekApiKey,
  saveAIConfig,
  saveDeepSeekApiKey,
} from '@/src/ai/AIConfig';
import { DeepSeekError, testDeepSeekConnection } from '@/src/ai/DeepSeekProvider';
import {
  getLocalModelSnapshot,
  downloadLocalModelForSetup,
  loadLocalModelForSetup,
  refreshLocalModelStatus,
  subscribeToLocalModelStatus,
  uninstallLocalModelForSetup,
  unloadLocalModelForSetup,
  type ModelSnapshot,
} from '@/src/ai/LocalProvider';
import { LOCAL_MODEL } from '@/src/features/local-llm/modelCatalog';
import { getSetting, setSetting } from '@/src/data/libraryRepository';
import type { AIConfig, AIProviderMode } from '@/src/ai/types';

const modes: { value: AIProviderMode; label: string; detail: string }[] = [
  { value: 'AUTO', label: '自动模式', detail: 'DeepSeek 优先，本地 Qwen 兜底' },
  { value: 'LOCAL_ONLY', label: '仅本地', detail: '只在设备上运行 Qwen，不发送网络请求' },
  { value: 'API_ONLY', label: '仅 API', detail: '只请求 DeepSeek，适用于连通性测试' },
];

export default function AISettingsScreen() {
  const database = useSQLiteContext();
  const [config, setConfig] = useState<AIConfig>(DEFAULT_AI_CONFIG);
  const [localSnapshot, setLocalSnapshot] = useState<ModelSnapshot>(getLocalModelSnapshot());
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [hasSavedApiKey, setHasSavedApiKey] = useState(false);
  const [isLoading, setIsLoading] = useState(Platform.OS !== 'web');
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isModelBusy, setIsModelBusy] = useState(false);
  const [modelProgress, setModelProgress] = useState(0);
  const [timeoutSeconds, setTimeoutSeconds] = useState('10');
  const [readerFontSize, setReaderFontSize] = useState(18);
  const [apiStatus, setApiStatus] = useState('尚未测试');
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    Platform.OS === 'web' ? 'API Key 与 AI 设置仅在 iOS / Android App 中通过 SecureStore 保存。' : null,
  );

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeToLocalModelStatus(setLocalSnapshot);
    if (Platform.OS === 'web') {
      return () => {
        active = false;
        unsubscribe();
      };
    }

    Promise.all([
      getAIConfig(),
      getDeepSeekApiKey(),
      refreshLocalModelStatus(),
      getSetting(database, 'reader.fontSize'),
    ])
      .then(([savedConfig, apiKey, snapshot, savedFontSize]) => {
        if (!active) return;
        setConfig(savedConfig);
        setTimeoutSeconds(String(savedConfig.timeoutMs / 1_000));
        setHasSavedApiKey(Boolean(apiKey));
        setLocalSnapshot(snapshot);
        const parsedFontSize = Number(savedFontSize);
        if (Number.isFinite(parsedFontSize) && parsedFontSize >= 14 && parsedFontSize <= 30) {
          setReaderFontSize(parsedFontSize);
        }
      })
      .catch((error: unknown) => {
        if (active) setErrorMessage(error instanceof Error ? error.message : '无法读取 AI 设置。');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [database]);

  const persistConfig = useCallback(async (next: AIConfig) => {
    setErrorMessage(null);
    setIsSaving(true);
    try {
      await saveAIConfig(next);
      setConfig(next);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '无法保存 AI 设置。');
    } finally {
      setIsSaving(false);
    }
  }, []);

  const setDeepSeekEnabled = useCallback((enabled: boolean) => {
    if (enabled && !config.privacyNoticeAcknowledged) {
      Alert.alert(
        '启用 DeepSeek 云端查询',
        '查询时，选中的英文单词及其英文上下文会发送到 DeepSeek 云端 API。你可以随时关闭此选项，改用纯本地模式。',
        [
          { text: '取消', style: 'cancel' },
          {
            text: '继续',
            onPress: () => {
              void persistConfig({
                ...config,
                deepSeekEnabled: true,
                privacyNoticeAcknowledged: true,
              });
            },
          },
        ],
      );
      return;
    }
    void persistConfig({ ...config, deepSeekEnabled: enabled });
  }, [config, persistConfig]);

  const changeMode = useCallback((mode: AIProviderMode) => {
    void persistConfig({ ...config, mode });
  }, [config, persistConfig]);

  const saveKey = useCallback(async () => {
    const key = apiKeyDraft.trim();
    if (!key) {
      setErrorMessage('请输入 API Key；若要移除已保存的密钥，请使用“删除 API Key”。');
      return;
    }
    setErrorMessage(null);
    setIsSaving(true);
    try {
      await saveDeepSeekApiKey(key);
      setApiKeyDraft('');
      setHasSavedApiKey(true);
      setApiStatus('API Key 已保存，尚未测试');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '无法保存 API Key。');
    } finally {
      setIsSaving(false);
    }
  }, [apiKeyDraft]);

  const deleteKey = useCallback(async () => {
    setErrorMessage(null);
    setIsSaving(true);
    try {
      await saveDeepSeekApiKey('');
      setHasSavedApiKey(false);
      setApiKeyDraft('');
      setApiStatus('未配置 API Key，将使用本地模型');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '无法删除 API Key。');
    } finally {
      setIsSaving(false);
    }
  }, []);

  const testApi = useCallback(async () => {
    setErrorMessage(null);
    setIsTesting(true);
    try {
      const key = apiKeyDraft.trim() || await getDeepSeekApiKey();
      if (!key) throw new Error('请先保存 DeepSeek API Key。');
      const timeout = Number(timeoutSeconds);
      if (!Number.isFinite(timeout) || timeout < 1 || timeout > 60) {
        throw new Error('请求超时需设置为 1 到 60 秒。');
      }
      const result = await testDeepSeekConnection(key, timeout * 1_000);
      setApiStatus(`DeepSeek 可用 · ${result.latencyMs}ms`);
      await persistConfig({ ...config, timeoutMs: timeout * 1_000 });
    } catch (error) {
      const message = error instanceof DeepSeekError && error.userMessage
        ? error.userMessage
        : error instanceof Error ? error.message : 'DeepSeek 连通性测试失败。';
      setApiStatus('测试失败');
      setErrorMessage(message);
    } finally {
      setIsTesting(false);
    }
  }, [apiKeyDraft, config, persistConfig, timeoutSeconds]);

  const runModelAction = useCallback(async (action: () => Promise<void>) => {
    setErrorMessage(null);
    setIsModelBusy(true);
    try {
      await action();
      setLocalSnapshot(await refreshLocalModelStatus());
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '本地模型操作失败。');
      setLocalSnapshot(getLocalModelSnapshot());
    } finally {
      setIsModelBusy(false);
    }
  }, []);

  const changeReaderFontSize = useCallback(async (delta: number) => {
    const nextSize = Math.min(30, Math.max(14, readerFontSize + delta));
    if (nextSize === readerFontSize) return;
    setErrorMessage(null);
    try {
      await setSetting(database, 'reader.fontSize', String(nextSize));
      setReaderFontSize(nextSize);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '无法保存阅读设置。');
    }
  }, [database, readerFontSize]);

  const clearTemporaryCache = useCallback(() => {
    Alert.alert(
      '清理临时缓存？',
      '这只会清理应用缓存目录，不会删除已导入的 EPUB、生词记录或本地模型。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '清理缓存',
          style: 'destructive',
          onPress: () => {
            try {
              const cacheDirectory = new Directory(Paths.cache);
              if (cacheDirectory.exists) cacheDirectory.delete();
              cacheDirectory.create({ intermediates: true, idempotent: true });
              setCacheMessage('临时缓存已清理。书籍与生词记录未受影响。');
              setErrorMessage(null);
            } catch (error) {
              setErrorMessage(error instanceof Error ? error.message : '无法清理临时缓存。');
            }
          },
        },
      ],
    );
  }, []);

  const confirmUninstallModel = useCallback(() => {
    Alert.alert(
      '卸载本地模型？',
      `将卸载 ${LOCAL_MODEL.name}，之后可重新下载。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '卸载',
          style: 'destructive',
          onPress: () => {
            void runModelAction(uninstallLocalModelForSetup);
          },
        },
      ],
    );
  }, [runModelAction]);

  const modelStatusText = localSnapshot.status === 'READY'
    ? '已加载并就绪'
    : localSnapshot.status === 'NOT_LOADED'
      ? '已安装，尚未加载'
      : localSnapshot.status === 'NOT_INSTALLED'
        ? '未安装'
        : localSnapshot.status === 'ERROR'
          ? localSnapshot.error ?? '不可用'
          : localSnapshot.status === 'LOADING'
            ? '正在加载'
            : localSnapshot.status === 'GENERATING'
              ? '正在推理'
              : '状态未知';
  const currentModel = config.mode === 'LOCAL_ONLY'
    ? 'Qwen3.5-2B（本地）'
    : config.mode === 'API_ONLY'
      ? 'DeepSeek Flash'
      : config.deepSeekEnabled && hasSavedApiKey
        ? 'DeepSeek Flash（优先）／Qwen3.5-2B（兜底）'
        : 'Qwen3.5-2B（本地；未启用 DeepSeek）';

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>LINGUAREADER</Text>
        <Text style={styles.heading}>设置</Text>
        <Text style={styles.intro}>管理 AI 服务、本地模型和阅读偏好。</Text>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>调用模式</Text>
          {modes.map((item) => (
            <Pressable
              key={item.value}
              accessibilityRole="radio"
              accessibilityState={{ selected: config.mode === item.value }}
              onPress={() => changeMode(item.value)}
              style={[styles.modeRow, config.mode === item.value && styles.modeSelected]}
            >
              <View style={styles.radioOuter}>
                {config.mode === item.value ? <View style={styles.radioInner} /> : null}
              </View>
              <View style={styles.modeCopy}>
                <Text style={styles.modeTitle}>{item.label}</Text>
                <Text style={styles.modeDetail}>{item.detail}</Text>
              </View>
            </Pressable>
          ))}
          <View style={styles.switchRow}>
            <View style={styles.modeCopy}>
              <Text style={styles.modeTitle}>启用 DeepSeek API</Text>
              <Text style={styles.modeDetail}>关闭后，自动模式只使用本地模型</Text>
            </View>
            <Switch
              value={config.deepSeekEnabled}
              onValueChange={setDeepSeekEnabled}
              trackColor={{ false: '#D5D1C8', true: '#8EA394' }}
              thumbColor={config.deepSeekEnabled ? '#486653' : '#F6F3EC'}
              disabled={isSaving || isLoading || Platform.OS === 'web'}
            />
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>DeepSeek API</Text>
          <Text style={styles.fieldLabel}>API Key（加密保存在设备 SecureStore）</Text>
          <TextInput
            value={apiKeyDraft}
            onChangeText={setApiKeyDraft}
            placeholder={hasSavedApiKey ? '已保存；输入新密钥可替换' : '粘贴 DeepSeek API Key'}
            placeholderTextColor="#969287"
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            editable={!isSaving && !isLoading && Platform.OS !== 'web'}
            style={styles.input}
            accessibilityLabel="DeepSeek API Key"
          />
          <View style={styles.actionRow}>
            <Pressable disabled={isSaving || !apiKeyDraft.trim()} onPress={() => void saveKey()} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>{isSaving ? '保存中…' : '保存 API Key'}</Text>
            </Pressable>
            {hasSavedApiKey ? (
              <Pressable disabled={isSaving} onPress={() => void deleteKey()} style={styles.textButton}>
                <Text style={styles.deleteText}>删除 API Key</Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={styles.fieldLabel}>请求超时（秒，1–60）</Text>
          <TextInput
            value={timeoutSeconds}
            onChangeText={setTimeoutSeconds}
            keyboardType="number-pad"
            style={[styles.input, styles.timeoutInput]}
            accessibilityLabel="API request timeout in seconds"
          />
          <Pressable
            accessibilityRole="button"
            disabled={isTesting || isLoading || Platform.OS === 'web'}
            onPress={() => void testApi()}
            style={[styles.primaryButton, (isTesting || isLoading) && styles.disabled]}
          >
            {isTesting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>测试 API 连通性</Text>}
          </Pressable>
          <Text accessibilityLiveRegion="polite" style={styles.status}>{apiStatus}</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>引擎状态</Text>
          <InfoRow label="当前模式" value={modes.find((item) => item.value === config.mode)?.label ?? config.mode} />
          <InfoRow label="当前模型" value={currentModel} />
          <InfoRow label="DeepSeek 服务" value={config.deepSeekEnabled && hasSavedApiKey ? apiStatus : '未启用或未配置密钥'} />
          <InfoRow label="本地 Qwen3.5-2B Q4_K_M" value={modelStatusText} />
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>本地模型</Text>
          <InfoRow label="当前模型" value={LOCAL_MODEL.name} />
          <InfoRow
            label="模型文件"
            value={`${(LOCAL_MODEL.sizeBytes / 1_073_741_824).toFixed(2)} GiB · ${LOCAL_MODEL.license}`}
          />
          {localSnapshot.status === 'NOT_INSTALLED' || localSnapshot.status === 'ERROR' ? (
            <Pressable
              accessibilityRole="button"
              disabled={isModelBusy || isLoading || Platform.OS === 'web'}
              onPress={() => {
                setModelProgress(0);
                void runModelAction(() => downloadLocalModelForSetup(setModelProgress));
              }}
              style={[styles.primaryButton, (isModelBusy || isLoading) && styles.disabled]}
            >
              <Text style={styles.primaryButtonText}>
                {isModelBusy ? `下载中 ${Math.round(modelProgress * 100)}%` : '下载本地模型'}
              </Text>
            </Pressable>
          ) : null}
          {localSnapshot.status === 'NOT_LOADED' ? (
            <Pressable
              accessibilityRole="button"
              disabled={isModelBusy || isLoading || Platform.OS === 'web'}
              onPress={() => void runModelAction(loadLocalModelForSetup)}
              style={[styles.primaryButton, (isModelBusy || isLoading) && styles.disabled]}
            >
              <Text style={styles.primaryButtonText}>{isModelBusy ? '加载中…' : '加载模型'}</Text>
            </Pressable>
          ) : null}
          {localSnapshot.status === 'READY' ? (
            <Pressable
              accessibilityRole="button"
              disabled={isModelBusy}
              onPress={() => void runModelAction(unloadLocalModelForSetup)}
              style={[styles.secondaryButton, styles.modelAction, isModelBusy && styles.disabled]}
            >
              <Text style={styles.secondaryButtonText}>卸载已加载模型</Text>
            </Pressable>
          ) : null}
          {localSnapshot.status === 'NOT_LOADED' || localSnapshot.status === 'READY' ? (
            <Pressable
              accessibilityRole="button"
              disabled={isModelBusy}
              onPress={confirmUninstallModel}
              style={styles.textButton}
            >
              <Text style={styles.deleteText}>删除本地模型文件</Text>
            </Pressable>
          ) : null}
          {isModelBusy && modelProgress > 0 && modelProgress < 1 ? (
            <View style={styles.modelProgressTrack}>
              <View style={[styles.modelProgressFill, { width: `${Math.round(modelProgress * 100)}%` }]} />
            </View>
          ) : null}
          {Platform.OS === 'web' ? (
            <Text style={styles.note}>本地模型下载和推理需要 iOS 或 Android Development Build。</Text>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>阅读设置</Text>
          <Text style={styles.fieldLabel}>正文大小 · {readerFontSize}px</Text>
          <View style={styles.fontSizeRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="缩小正文"
              disabled={readerFontSize <= 14}
              onPress={() => void changeReaderFontSize(-2)}
              style={[styles.fontSizeButton, readerFontSize <= 14 && styles.disabled]}
            >
              <Text style={styles.fontSizeButtonText}>A−</Text>
            </Pressable>
            <Text style={styles.fontSizeValue}>{readerFontSize}px</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="放大正文"
              disabled={readerFontSize >= 30}
              onPress={() => void changeReaderFontSize(2)}
              style={[styles.fontSizeButton, readerFontSize >= 30 && styles.disabled]}
            >
              <Text style={styles.fontSizeButtonText}>A+</Text>
            </Pressable>
          </View>
          <Text style={styles.note}>设置会同步应用到 EPUB 阅读器。</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>数据管理</Text>
          <Text style={styles.modeDetail}>清理临时缓存不会删除书架中的 EPUB 或已保存的语境释义。</Text>
          <Pressable
            accessibilityRole="button"
            disabled={Platform.OS === 'web'}
            onPress={clearTemporaryCache}
            style={[styles.secondaryButton, styles.modelAction, Platform.OS === 'web' && styles.disabled]}
          >
            <Text style={styles.secondaryButtonText}>清理临时缓存</Text>
          </Pressable>
          {cacheMessage ? <Text style={styles.status}>{cacheMessage}</Text> : null}
        </View>

        {errorMessage ? (
          <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text>
        ) : null}
        {isLoading ? <ActivityIndicator color="#486653" style={styles.loading} /> : null}
        {Platform.OS === 'web' ? (
          <Text style={styles.note}>SecureStore 不支持 Web；请在 iOS 或 Android App 中管理 API Key。</Text>
        ) : null}
        <Text style={styles.note}>
          API 查询会将当前选中的英文原文及其上下文发送至 DeepSeek。请勿在公开分发版本中直接内置个人密钥。
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F6F3EC' },
  content: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 36 },
  eyebrow: { color: '#486653', fontSize: 10, letterSpacing: 2, fontWeight: '700', marginTop: 10 },
  heading: { color: '#292820', fontSize: 28, lineHeight: 36, fontWeight: '700', marginTop: 5 },
  intro: { color: '#77756B', fontSize: 14, lineHeight: 21, marginTop: 7, marginBottom: 19 },
  card: { backgroundColor: '#FFFEFB', borderRadius: 16, borderWidth: 1, borderColor: '#E8E3D8', padding: 16, marginBottom: 14 },
  sectionTitle: { color: '#292820', fontSize: 16, fontWeight: '700', marginBottom: 12 },
  modeRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, paddingHorizontal: 9, borderRadius: 11 },
  modeSelected: { backgroundColor: '#F1F4EE' },
  radioOuter: { width: 19, height: 19, borderRadius: 10, borderWidth: 1.5, borderColor: '#486653', alignItems: 'center', justifyContent: 'center' },
  radioInner: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#486653' },
  modeCopy: { flex: 1, marginLeft: 11 },
  modeTitle: { color: '#292820', fontSize: 14, fontWeight: '600' },
  modeDetail: { color: '#77756B', fontSize: 12, lineHeight: 17, marginTop: 3 },
  switchRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#EEEAE2', paddingTop: 13, marginTop: 8 },
  fieldLabel: { color: '#56544B', fontSize: 12, fontWeight: '600', marginTop: 9, marginBottom: 7 },
  input: { minHeight: 47, borderRadius: 10, borderWidth: 1, borderColor: '#DED9CE', color: '#292820', backgroundColor: '#FFFFFF', paddingHorizontal: 12, fontSize: 14 },
  timeoutInput: { width: 105 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 10, marginBottom: 5 },
  secondaryButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 13, borderRadius: 9, backgroundColor: '#EAEDE5' },
  secondaryButtonText: { color: '#486653', fontSize: 13, fontWeight: '700' },
  modelAction: { alignSelf: 'flex-start', marginTop: 12 },
  modelProgressTrack: { height: 5, borderRadius: 3, backgroundColor: '#EDEAE2', overflow: 'hidden', marginTop: 12 },
  modelProgressFill: { height: 5, borderRadius: 3, backgroundColor: '#486653' },
  fontSizeRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 7 },
  fontSizeButton: { width: 43, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#EAEDE5' },
  fontSizeButtonText: { color: '#486653', fontSize: 15, fontWeight: '700' },
  fontSizeValue: { minWidth: 48, color: '#292820', textAlign: 'center', fontSize: 14, fontWeight: '600' },
  textButton: { paddingVertical: 10 },
  deleteText: { color: '#8C3328', fontSize: 13, fontWeight: '600' },
  primaryButton: { minHeight: 46, justifyContent: 'center', alignItems: 'center', borderRadius: 10, backgroundColor: '#486653', marginTop: 13 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  status: { color: '#77756B', fontSize: 12, marginTop: 9 },
  infoRow: { borderTopWidth: 1, borderTopColor: '#EEEAE2', paddingVertical: 11 },
  infoLabel: { color: '#77756B', fontSize: 11 },
  infoValue: { color: '#292820', fontSize: 13, lineHeight: 19, marginTop: 3 },
  error: { color: '#8C3328', backgroundColor: '#FCE9E4', borderRadius: 10, padding: 12, fontSize: 13, lineHeight: 19, marginBottom: 10 },
  loading: { marginVertical: 10 },
  note: { color: '#77756B', fontSize: 11, lineHeight: 17, marginTop: 13, paddingHorizontal: 2 },
});
