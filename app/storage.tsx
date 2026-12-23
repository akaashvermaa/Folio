import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  EyeOff,
  FileWarning,
  HardDrive,
  Minimize2,
  RotateCcw,
  ScanSearch,
  Sparkles,
  Trash2,
} from 'lucide-react-native';
import { useDocumentStore } from '../src/store/useDocumentStore';
import { showDialog } from '../src/store/useDialogStore';
import { showToast } from '../src/store/useToastStore';
import { getTheme } from '../src/theme/colors';
import {
  cleanTitleWithoutExt,
  formatFileSize,
} from '../src/services/fileCategorizer';
import { analyzeStorageAndDuplicates } from '../src/services/duplicateFinder';
import {
  HashScanProgress,
  scanCollisionContentHashes,
} from '../src/services/contentHasher';
import {
  StorageBreakdown,
  clearDocumentCache,
  getStorageBreakdown,
} from '../src/services/fileScanner';
import { DocumentRecord } from '../src/types/document';
import { FileTypeIcon } from '../src/components/FileTypeIcon';
import { FadeSlideIn, SpringPressable } from '../src/components/Motion';

type StorageTab = 'overview' | 'duplicates' | 'cleanup' | 'trash';

function formatShortDate(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function daysLeftInTrash(deletedAt?: number | null): number {
  if (!deletedAt) return 14;
  const elapsedDays = Math.floor((Date.now() - deletedAt) / (24 * 60 * 60 * 1000));
  return Math.max(0, 14 - elapsedDays);
}

export default function StorageScreen() {
  const router = useRouter();
  const {
    allDocuments,
    trashedDocuments,
    collectionDocsMap,
    ignoredDuplicateIds,
    darkMode,
    deleteDocs,
    restoreDocs,
    permanentlyDeleteDocs,
    emptyTrash,
    ignoreDuplicateGroup,
    clearIgnoredDuplicates,
    refreshDocuments,
    setCategory,
  } = useDocumentStore();
  const theme = getTheme(darkMode);

  const [activeTab, setActiveTab] = useState<StorageTab>('overview');
  const [cacheInfo, setCacheInfo] = useState<StorageBreakdown | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deepScanning, setDeepScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<HashScanProgress | null>(null);
  const [compressingId, setCompressingId] = useState<string | null>(null);

  const refreshCache = useCallback(async () => {
    const info = await getStorageBreakdown();
    setCacheInfo(info);
  }, []);

  useEffect(() => {
    void refreshCache();
  }, [refreshCache]);

  useEffect(() => {
    setSelectedIds([]);
  }, [activeTab]);

  const collectionDocIds = useMemo(() => {
    const set = new Set<string>();
    for (const docs of Object.values(collectionDocsMap)) {
      for (const d of docs) set.add(d.id);
    }
    return set;
  }, [collectionDocsMap]);

  const ignoredSet = useMemo(
    () => new Set(ignoredDuplicateIds),
    [ignoredDuplicateIds]
  );

  const analysis = useMemo(
    () =>
      analyzeStorageAndDuplicates(allDocuments, {
        collectionDocIds,
        ignoredGroupIds: ignoredSet,
      }),
    [allDocuments, collectionDocIds, ignoredSet]
  );

  const runDeepHashScan = useCallback(async () => {
    if (deepScanning) return;
    setDeepScanning(true);
    setScanProgress({ done: 0, total: analysis.unhashedCollisionCount });
    try {
      const hashed = await scanCollisionContentHashes(allDocuments, setScanProgress);
      if (hashed > 0) {
        await refreshDocuments();
        showToast(`Verified content fingerprints for ${hashed} files`);
      } else {
        showToast('All size-matching files are already verified');
      }
    } finally {
      setDeepScanning(false);
      setScanProgress(null);
    }
  }, [allDocuments, analysis.unhashedCollisionCount, deepScanning, refreshDocuments]);

  const autoScannedRef = React.useRef(false);

  // Automatically run lightweight collision hashing at most once per visit to Duplicates tab
  useEffect(() => {
    if (activeTab !== 'duplicates') {
      autoScannedRef.current = false;
      return;
    }
    if (
      !autoScannedRef.current &&
      analysis.unhashedCollisionCount > 0 &&
      !deepScanning
    ) {
      autoScannedRef.current = true;
      void runDeepHashScan();
    }
  }, [activeTab, analysis.unhashedCollisionCount, deepScanning, runDeepHashScan]);

  const selectedBytes = useMemo(() => {
    const set = new Set(selectedIds);
    return allDocuments
      .filter((d) => set.has(d.id))
      .reduce((sum, d) => sum + Math.max(0, d.sizeBytes), 0);
  }, [allDocuments, selectedIds]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectAllExtraDuplicates = () => {
    const ids: string[] = [];
    for (const group of analysis.duplicateGroups) {
      // Index 0 is the smart-recommended best copy to keep
      for (let i = 1; i < group.files.length; i++) {
        ids.push(group.files[i].id);
      }
    }
    setSelectedIds(ids);
  };

  const confirmTrashSelected = () => {
    if (selectedIds.length === 0) return;
    const count = selectedIds.length;
    showDialog(
      `Move ${count} ${count === 1 ? 'File' : 'Files'} to Trash`,
      `Move ${count} selected ${count === 1 ? 'file' : 'files'} (${formatFileSize(
        selectedBytes
      )}) to Trash? You can restore them for 14 days.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Move to Trash',
          style: 'destructive',
          onPress: async () => {
            await deleteDocs(selectedIds);
            setSelectedIds([]);
          },
        },
      ]
    );
  };

  const handleClearCache = async () => {
    const freed = await clearDocumentCache();
    await refreshCache();
    showDialog('Cache Cleared', `Freed ${formatFileSize(freed)}.`);
  };

  const handleQuickCompress = async (doc: DocumentRecord) => {
    if (compressingId) return;
    const MAX_COMPRESS_BYTES = 35 * 1024 * 1024;
    if (doc.sizeBytes > MAX_COMPRESS_BYTES) {
      showDialog(
        'File Too Large',
        `On-device compression supports files up to 35 MB to keep memory safe (this file is ${formatFileSize(
          doc.sizeBytes
        )}).`
      );
      return;
    }
    setCompressingId(doc.id);
    try {
      const { readFileAsUint8Array, saveBinaryDocument } = await import(
        '../src/services/documentCreator'
      );
      const baseTitle = cleanTitleWithoutExt(doc.displayName);

      if (doc.category === 'pdf') {
        const { compressPdfBytes } = await import('../src/engines/pdfEngine');
        const bytes = await readFileAsUint8Array(doc.uri);
        const compressed = await compressPdfBytes(bytes);
        const savedDoc = await saveBinaryDocument(
          `${baseTitle}_compressed.pdf`,
          compressed,
          'application/pdf',
          'Edits'
        );
        await refreshDocuments();
        const savedPct =
          doc.sizeBytes > 0
            ? Math.max(0, Math.round(((doc.sizeBytes - compressed.length) / doc.sizeBytes) * 100))
            : 0;
        showToast(
          savedPct > 0
            ? `Compressed PDF (${savedPct}% smaller) saved to Exports`
            : `Optimized PDF (${formatFileSize(compressed.length)}) saved to Exports`,
          'Open',
          () => router.push(`/viewer/${savedDoc.id}`)
        );
      } else if (doc.category === 'image') {
        const ImageManipulator = await import('expo-image-manipulator');
        const manipulated = await ImageManipulator.manipulateAsync(
          doc.uri,
          [{ resize: { width: 1600 } }],
          { compress: 0.72, format: ImageManipulator.SaveFormat.JPEG }
        );
        const outBytes = await readFileAsUint8Array(manipulated.uri);
        const savedDoc = await saveBinaryDocument(
          `${baseTitle}_compressed.jpg`,
          outBytes,
          'image/jpeg',
          'Edits'
        );
        await refreshDocuments();
        const savedPct =
          doc.sizeBytes > 0
            ? Math.max(0, Math.round(((doc.sizeBytes - outBytes.length) / doc.sizeBytes) * 100))
            : 0;
        showToast(
          savedPct > 0
            ? `Compressed image (${savedPct}% smaller) saved to Exports`
            : `Saved compressed image (${formatFileSize(outBytes.length)})`,
          'Open',
          () => router.push(`/viewer/${savedDoc.id}`)
        );
      }
    } catch (err) {
      showDialog(
        'Compress Failed',
        err instanceof Error ? err.message : 'Unable to compress this file'
      );
    } finally {
      setCompressingId(null);
    }
  };

  const confirmEmptyTrash = () => {
    if (trashedDocuments.length === 0) return;
    showDialog(
      'Empty Trash Permanently',
      `Permanently remove ${trashedDocuments.length} ${
        trashedDocuments.length === 1 ? 'file' : 'files'
      }? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Empty Trash',
          style: 'destructive',
          onPress: async () => {
            await emptyTrash();
            showToast('Trash emptied');
          },
        },
      ]
    );
  };

  const cleanupBadgeCount = analysis.staleFiles.length + analysis.emptyFiles.length;

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.bg }]}
      edges={['top', 'bottom']}
    >
      {/* Header */}
      <View style={[styles.topBar, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={20} color={theme.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: theme.text }]}>
            Storage & Cleanup
          </Text>
          <Text style={{ color: theme.textMuted, fontSize: 11 }}>
            {analysis.totalFiles} {analysis.totalFiles === 1 ? 'file' : 'files'} ·{' '}
            {formatFileSize(analysis.totalBytes)}
          </Text>
        </View>
      </View>

      {/* Monochrome Tab Switcher */}
      <View
        style={[
          styles.tabBar,
          { backgroundColor: theme.bg, borderBottomColor: theme.border },
        ]}
      >
        {(
          [
            { id: 'overview', label: 'Overview', count: 0 },
            { id: 'duplicates', label: 'Duplicates', count: analysis.totalDuplicateCount },
            { id: 'cleanup', label: 'Cleanup', count: cleanupBadgeCount },
            { id: 'trash', label: 'Trash', count: trashedDocuments.length },
          ] as { id: StorageTab; label: string; count: number }[]
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <TouchableOpacity
              key={tab.id}
              onPress={() => setActiveTab(tab.id)}
              style={[
                styles.tabPill,
                {
                  backgroundColor: active ? theme.accent : theme.surface,
                  borderColor: active ? theme.accent : theme.border,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? theme.accentText : theme.text,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {tab.label}
                {tab.count > 0 ? ` (${tab.count})` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* ================= OVERVIEW TAB ================= */}
        {activeTab === 'overview' && (
          <>
            <FadeSlideIn
              index={0}
              style={[
                styles.card,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <View style={styles.totalRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View
                    style={[
                      styles.iconCircle,
                      { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                    ]}
                  >
                    <HardDrive size={20} color={theme.text} />
                  </View>
                  <View>
                    <Text style={[styles.totalSizeText, { color: theme.text }]}>
                      {formatFileSize(analysis.totalBytes)}
                    </Text>
                    <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                      Total across {analysis.totalFiles}{' '}
                      {analysis.totalFiles === 1 ? 'file' : 'files'}
                    </Text>
                  </View>
                </View>
                <SpringPressable
                  scaleTo={0.94}
                  onPress={handleClearCache}
                  style={[
                    styles.smallBtn,
                    { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                  ]}
                >
                  <Trash2 size={13} color={theme.text} />
                  <Text style={{ color: theme.text, fontSize: 11, fontWeight: '700' }}>
                    Cache ({cacheInfo ? formatFileSize(cacheInfo.cacheBytes) : '0 B'})
                  </Text>
                </SpringPressable>
              </View>
            </FadeSlideIn>

            {/* Quick Action Summary Tiles */}
            <View style={styles.quickGrid}>
              <SpringPressable
                scaleTo={0.96}
                onPress={() => setActiveTab('duplicates')}
                style={[
                  styles.quickTile,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <Copy size={16} color={theme.text} />
                <Text style={[styles.quickVal, { color: theme.text }]}>
                  {formatFileSize(analysis.totalReclaimableBytes)}
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                  {analysis.totalDuplicateCount} duplicate{' '}
                  {analysis.totalDuplicateCount === 1 ? 'copy' : 'copies'}
                </Text>
              </SpringPressable>

              <SpringPressable
                scaleTo={0.96}
                onPress={() => setActiveTab('cleanup')}
                style={[
                  styles.quickTile,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <Sparkles size={16} color={theme.text} />
                <Text style={[styles.quickVal, { color: theme.text }]}>
                  {analysis.staleFiles.length} stale
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                  30d+ unopened files
                </Text>
              </SpringPressable>
            </View>

            {/* Storage by Category */}
            <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
              STORAGE BY CATEGORY
            </Text>
            <FadeSlideIn
              index={1}
              style={[
                styles.card,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              {analysis.byCategory.length === 0 ? (
                <Text
                  style={{
                    color: theme.textMuted,
                    fontSize: 13,
                    textAlign: 'center',
                    paddingVertical: 8,
                  }}
                >
                  No files indexed yet.
                </Text>
              ) : (
                <View style={{ gap: 13 }}>
                  {analysis.byCategory.map((item) => (
                    <TouchableOpacity
                      key={item.category}
                      activeOpacity={0.7}
                      onPress={() => {
                        setCategory(item.category);
                        router.push('/(tabs)');
                      }}
                      style={{ gap: 6 }}
                    >
                      <View style={styles.catRowTop}>
                        <View
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                        >
                          <FileTypeIcon
                            category={item.category}
                            color={theme.text}
                            size={15}
                          />
                          <Text
                            style={{
                              color: theme.text,
                              fontSize: 13,
                              fontWeight: '700',
                            }}
                          >
                            {item.label}
                          </Text>
                          <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                            ({item.fileCount})
                          </Text>
                        </View>
                        <Text
                          style={{
                            color: theme.text,
                            fontSize: 12,
                            fontWeight: '700',
                          }}
                        >
                          {formatFileSize(item.totalBytes)} · {item.percent}%
                        </Text>
                      </View>
                      <View
                        style={[styles.barTrack, { backgroundColor: theme.surfaceAlt }]}
                      >
                        <View
                          style={[
                            styles.barFill,
                            {
                              backgroundColor: theme.text,
                              width: `${Math.max(
                                item.percent,
                                item.totalBytes > 0 ? 3 : 0
                              )}%`,
                            },
                          ]}
                        />
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </FadeSlideIn>
          </>
        )}

        {/* ================= DUPLICATES TAB ================= */}
        {activeTab === 'duplicates' && (
          <>
            {/* 2-Stage Deep Content Scan Banner */}
            <View
              style={[
                styles.card,
                styles.deepScanRow,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.text, fontSize: 13, fontWeight: '800' }}>
                  Content-Hash Duplicate Detection
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 11, marginTop: 2 }}>
                  {deepScanning && scanProgress
                    ? `Fingerprinting ${scanProgress.done}/${scanProgress.total} size-matched files…`
                    : analysis.unhashedCollisionCount > 0
                    ? `${analysis.unhashedCollisionCount} size-matched files ready to verify for renamed copies`
                    : 'Catches renamed exact copies across WhatsApp, Downloads & Exports'}
                </Text>
              </View>
              <SpringPressable
                scaleTo={0.94}
                onPress={() => void runDeepHashScan()}
                style={[
                  styles.smallBtn,
                  { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                ]}
              >
                {deepScanning ? (
                  <ActivityIndicator size="small" color={theme.text} />
                ) : (
                  <ScanSearch size={13} color={theme.text} />
                )}
                <Text style={{ color: theme.text, fontSize: 11, fontWeight: '700' }}>
                  {deepScanning ? 'Scanning' : 'Deep Scan'}
                </Text>
              </SpringPressable>
            </View>

            <View style={styles.dupHeaderRow}>
              <View>
                <Text
                  style={[
                    styles.sectionLabel,
                    { color: theme.textMuted, marginTop: 0, marginBottom: 2 },
                  ]}
                >
                  DUPLICATE & SIMILAR GROUPS
                </Text>
                {analysis.duplicateGroups.length > 0 && (
                  <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                    {analysis.totalDuplicateCount} extra{' '}
                    {analysis.totalDuplicateCount === 1 ? 'copy' : 'copies'} ·{' '}
                    {formatFileSize(analysis.totalReclaimableBytes)} reclaimable
                  </Text>
                )}
              </View>
              {analysis.duplicateGroups.length > 0 && (
                <TouchableOpacity
                  onPress={
                    selectedIds.length > 0
                      ? () => setSelectedIds([])
                      : selectAllExtraDuplicates
                  }
                  style={[
                    styles.smallBtn,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <Text style={{ color: theme.text, fontSize: 11, fontWeight: '700' }}>
                    {selectedIds.length > 0 ? 'Clear' : 'Select Extras'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {analysis.duplicateGroups.length === 0 ? (
              <View
                style={[
                  styles.card,
                  {
                    backgroundColor: theme.surface,
                    borderColor: theme.border,
                    alignItems: 'center',
                    paddingVertical: 26,
                    gap: 6,
                  },
                ]}
              >
                <Copy size={18} color={theme.textMuted} />
                <Text style={{ color: theme.text, fontSize: 14, fontWeight: '700' }}>
                  No duplicate or similar files found
                </Text>
                <Text
                  style={{ color: theme.textMuted, fontSize: 12, textAlign: 'center' }}
                >
                  Your library is clean with zero wasted duplicate space.
                </Text>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                {analysis.duplicateGroups.map((group) => (
                  <View
                    key={group.id}
                    style={[
                      styles.card,
                      {
                        backgroundColor: theme.surface,
                        borderColor: theme.border,
                        gap: 10,
                      },
                    ]}
                  >
                    <View style={styles.groupHeader}>
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                          flex: 1,
                        }}
                      >
                        <FileTypeIcon
                          category={group.category}
                          color={theme.text}
                          size={16}
                        />
                        <Text
                          numberOfLines={1}
                          style={{
                            color: theme.text,
                            fontSize: 14,
                            fontWeight: '800',
                            flex: 1,
                          }}
                        >
                          {group.label}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => {
                          const groupIds = new Set(group.files.map((f) => f.id));
                          setSelectedIds((prev) => prev.filter((id) => !groupIds.has(id)));
                          void ignoreDuplicateGroup(group.id);
                          showToast('Ignored group (kept both files)');
                        }}
                        style={[
                          styles.ignorePill,
                          {
                            backgroundColor: theme.surfaceAlt,
                            borderColor: theme.border,
                          },
                        ]}
                      >
                        <EyeOff size={11} color={theme.textMuted} />
                        <Text
                          style={{
                            color: theme.textMuted,
                            fontSize: 10,
                            fontWeight: '700',
                          }}
                        >
                          Keep Both
                        </Text>
                      </TouchableOpacity>
                    </View>

                    <View style={styles.groupMetaRow}>
                      <View
                        style={[
                          styles.reasonPill,
                          {
                            backgroundColor: theme.surfaceAlt,
                            borderColor: theme.border,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: theme.text,
                            fontSize: 10,
                            fontWeight: '700',
                          }}
                        >
                          {group.reason}
                        </Text>
                      </View>
                      <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                        {group.files.length} files · Save{' '}
                        {formatFileSize(group.reclaimableBytes)}
                      </Text>
                    </View>

                    {group.files.map((file, idx) => {
                      const isSelected = selectedIds.includes(file.id);
                      const isBest = idx === 0;
                      return (
                        <TouchableOpacity
                          key={file.id}
                          onPress={() => toggleSelect(file.id)}
                          onLongPress={() => router.push(`/viewer/${file.id}`)}
                          style={[
                            styles.dupFileRow,
                            { borderTopColor: theme.border },
                          ]}
                        >
                          <View
                            style={[
                              styles.checkbox,
                              {
                                backgroundColor: isSelected
                                  ? theme.accent
                                  : 'transparent',
                                borderColor: isSelected ? theme.accent : theme.border,
                              },
                            ]}
                          >
                            {isSelected && <Check size={12} color={theme.accentText} />}
                          </View>
                          <View style={{ flex: 1, gap: 2 }}>
                            <View
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 6,
                              }}
                            >
                              <Text
                                numberOfLines={1}
                                style={{
                                  color: theme.text,
                                  fontSize: 13,
                                  fontWeight: '600',
                                  flexShrink: 1,
                                }}
                              >
                                {cleanTitleWithoutExt(file.displayName)}
                              </Text>
                              {isBest && (
                                <View
                                  style={[
                                    styles.keepBadge,
                                    {
                                      backgroundColor: theme.accent,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={{
                                      color: theme.accentText,
                                      fontSize: 9,
                                      fontWeight: '800',
                                    }}
                                  >
                                    KEEP · {group.keepReason.toUpperCase()}
                                  </Text>
                                </View>
                              )}
                            </View>
                            <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                              {formatFileSize(file.sizeBytes)} ·{' '}
                              {formatShortDate(file.modifiedAt)} · {file.sourceFolder}
                            </Text>
                          </View>
                          <TouchableOpacity
                            onPress={() => router.push(`/viewer/${file.id}`)}
                            style={styles.viewLink}
                          >
                            <Text
                              style={{
                                color: theme.textMuted,
                                fontSize: 11,
                                fontWeight: '700',
                              }}
                            >
                              Open
                            </Text>
                          </TouchableOpacity>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ))}
              </View>
            )}

            {ignoredDuplicateIds.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  void clearIgnoredDuplicates();
                  showToast('Restored ignored duplicate groups');
                }}
                style={styles.resetIgnoredBtn}
              >
                <Text
                  style={{ color: theme.textMuted, fontSize: 12, fontWeight: '700' }}
                >
                  Show {ignoredDuplicateIds.length} ignored{' '}
                  {ignoredDuplicateIds.length === 1 ? 'group' : 'groups'} again
                </Text>
              </TouchableOpacity>
            )}
          </>
        )}

        {/* ================= CLEANUP TAB ================= */}
        {activeTab === 'cleanup' && (
          <>
            {/* Top 10 Largest Files with 1-Tap Compress */}
            <Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 4 }]}>
              LARGEST FILES (TOP 10)
            </Text>
            <View
              style={[
                styles.card,
                { backgroundColor: theme.surface, borderColor: theme.border, gap: 10 },
              ]}
            >
              {analysis.largestFiles.length === 0 ? (
                <Text
                  style={{
                    color: theme.textMuted,
                    fontSize: 13,
                    textAlign: 'center',
                    paddingVertical: 10,
                  }}
                >
                  No files indexed yet.
                </Text>
              ) : (
                analysis.largestFiles.map((file, idx) => {
                  const isSelected = selectedIds.includes(file.id);
                  const canCompress =
                    file.category === 'pdf' || file.category === 'image';
                  const isCompressing = compressingId === file.id;
                  return (
                    <TouchableOpacity
                      key={file.id}
                      onPress={() => toggleSelect(file.id)}
                      style={[
                        styles.dupFileRow,
                        idx === 0 && { borderTopWidth: 0, paddingTop: 0 },
                        { borderTopColor: theme.border },
                      ]}
                    >
                      <View
                        style={[
                          styles.checkbox,
                          {
                            backgroundColor: isSelected ? theme.accent : 'transparent',
                            borderColor: isSelected ? theme.accent : theme.border,
                          },
                        ]}
                      >
                        {isSelected && <Check size={12} color={theme.accentText} />}
                      </View>
                      <FileTypeIcon
                        category={file.category}
                        color={theme.text}
                        size={16}
                      />
                      <View style={{ flex: 1 }}>
                        <Text
                          numberOfLines={1}
                          style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}
                        >
                          {cleanTitleWithoutExt(file.displayName)}
                        </Text>
                        <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                          {formatFileSize(file.sizeBytes)} · {file.sourceFolder}
                        </Text>
                      </View>
                      {canCompress && (
                        <TouchableOpacity
                          onPress={() => void handleQuickCompress(file)}
                          disabled={Boolean(compressingId)}
                          style={[
                            styles.compressPill,
                            {
                              backgroundColor: theme.surfaceAlt,
                              borderColor: theme.border,
                            },
                          ]}
                        >
                          {isCompressing ? (
                            <ActivityIndicator size="small" color={theme.text} />
                          ) : (
                            <Minimize2 size={11} color={theme.text} />
                          )}
                          <Text
                            style={{
                              color: theme.text,
                              fontSize: 10,
                              fontWeight: '700',
                            }}
                          >
                            Compress
                          </Text>
                        </TouchableOpacity>
                      )}
                    </TouchableOpacity>
                  );
                })
              )}
            </View>

            {/* Stale & Unopened Files (30d+) */}
            <View style={styles.dupHeaderRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Clock size={13} color={theme.textMuted} />
                <Text
                  style={[
                    styles.sectionLabel,
                    { color: theme.textMuted, marginTop: 0, marginBottom: 0 },
                  ]}
                >
                  STALE & UNOPENED (30D+)
                </Text>
              </View>
              {analysis.staleFiles.length > 0 && (
                <TouchableOpacity
                  onPress={() => setSelectedIds(analysis.staleFiles.map((f) => f.id))}
                  style={[
                    styles.smallBtn,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <Text style={{ color: theme.text, fontSize: 11, fontWeight: '700' }}>
                    Select All ({analysis.staleFiles.length})
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <View
              style={[
                styles.card,
                { backgroundColor: theme.surface, borderColor: theme.border, gap: 10 },
              ]}
            >
              {analysis.staleFiles.length === 0 ? (
                <Text
                  style={{
                    color: theme.textMuted,
                    fontSize: 12,
                    textAlign: 'center',
                    paddingVertical: 10,
                  }}
                >
                  No stale unopened files older than 30 days.
                </Text>
              ) : (
                analysis.staleFiles.slice(0, 20).map((file, idx) => {
                  const isSelected = selectedIds.includes(file.id);
                  return (
                    <TouchableOpacity
                      key={file.id}
                      onPress={() => toggleSelect(file.id)}
                      style={[
                        styles.dupFileRow,
                        idx === 0 && { borderTopWidth: 0, paddingTop: 0 },
                        { borderTopColor: theme.border },
                      ]}
                    >
                      <View
                        style={[
                          styles.checkbox,
                          {
                            backgroundColor: isSelected ? theme.accent : 'transparent',
                            borderColor: isSelected ? theme.accent : theme.border,
                          },
                        ]}
                      >
                        {isSelected && <Check size={12} color={theme.accentText} />}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          numberOfLines={1}
                          style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}
                        >
                          {cleanTitleWithoutExt(file.displayName)}
                        </Text>
                        <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                          {formatFileSize(file.sizeBytes)} ·{' '}
                          {formatShortDate(file.modifiedAt)} · {file.sourceFolder}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => router.push(`/viewer/${file.id}`)}
                        style={styles.viewLink}
                      >
                        <Text
                          style={{
                            color: theme.textMuted,
                            fontSize: 11,
                            fontWeight: '700',
                          }}
                        >
                          Open
                        </Text>
                      </TouchableOpacity>
                    </TouchableOpacity>
                  );
                })
              )}
            </View>

            {/* 0-Byte / Broken Files */}
            {analysis.emptyFiles.length > 0 && (
              <>
                <View style={styles.dupHeaderRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <FileWarning size={13} color={theme.textMuted} />
                    <Text
                      style={[
                        styles.sectionLabel,
                        { color: theme.textMuted, marginTop: 0, marginBottom: 0 },
                      ]}
                    >
                      EMPTY / 0-BYTE FILES ({analysis.emptyFiles.length})
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() =>
                      setSelectedIds(analysis.emptyFiles.map((f) => f.id))
                    }
                    style={[
                      styles.smallBtn,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <Text style={{ color: theme.text, fontSize: 11, fontWeight: '700' }}>
                      Select All
                    </Text>
                  </TouchableOpacity>
                </View>

                <View
                  style={[
                    styles.card,
                    {
                      backgroundColor: theme.surface,
                      borderColor: theme.border,
                      gap: 10,
                    },
                  ]}
                >
                  {analysis.emptyFiles.map((file, idx) => {
                    const isSelected = selectedIds.includes(file.id);
                    return (
                      <TouchableOpacity
                        key={file.id}
                        onPress={() => toggleSelect(file.id)}
                        style={[
                          styles.dupFileRow,
                          idx === 0 && { borderTopWidth: 0, paddingTop: 0 },
                          { borderTopColor: theme.border },
                        ]}
                      >
                        <View
                          style={[
                            styles.checkbox,
                            {
                              backgroundColor: isSelected
                                ? theme.accent
                                : 'transparent',
                              borderColor: isSelected ? theme.accent : theme.border,
                            },
                          ]}
                        >
                          {isSelected && <Check size={12} color={theme.accentText} />}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text
                            numberOfLines={1}
                            style={{
                              color: theme.text,
                              fontSize: 13,
                              fontWeight: '600',
                            }}
                          >
                            {cleanTitleWithoutExt(file.displayName)}
                          </Text>
                          <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                            0 B · {file.sourceFolder}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}
          </>
        )}

        {/* ================= TRASH TAB (14-DAY BIN) ================= */}
        {activeTab === 'trash' && (
          <>
            <View style={styles.dupHeaderRow}>
              <View>
                <Text
                  style={[
                    styles.sectionLabel,
                    { color: theme.textMuted, marginTop: 0, marginBottom: 2 },
                  ]}
                >
                  RECENTLY DELETED (14 DAYS)
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                  Items auto-purge permanently after 14 days
                </Text>
              </View>
              {trashedDocuments.length > 0 && (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TouchableOpacity
                    onPress={async () => {
                      await restoreDocs(trashedDocuments.map((d) => d.id));
                      showToast('Restored all files from Trash');
                    }}
                    style={[
                      styles.smallBtn,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <RotateCcw size={12} color={theme.text} />
                    <Text style={{ color: theme.text, fontSize: 11, fontWeight: '700' }}>
                      Restore All
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={confirmEmptyTrash}
                    style={[
                      styles.smallBtn,
                      { backgroundColor: theme.accent, borderColor: theme.accent },
                    ]}
                  >
                    <Trash2 size={12} color={theme.accentText} />
                    <Text
                      style={{
                        color: theme.accentText,
                        fontSize: 11,
                        fontWeight: '700',
                      }}
                    >
                      Empty
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {trashedDocuments.length === 0 ? (
              <View
                style={[
                  styles.card,
                  {
                    backgroundColor: theme.surface,
                    borderColor: theme.border,
                    alignItems: 'center',
                    paddingVertical: 26,
                    gap: 6,
                  },
                ]}
              >
                <Trash2 size={18} color={theme.textMuted} />
                <Text style={{ color: theme.text, fontSize: 14, fontWeight: '700' }}>
                  Trash is empty
                </Text>
                <Text
                  style={{ color: theme.textMuted, fontSize: 12, textAlign: 'center' }}
                >
                  Deleted files stay here for 14 days so you can undo anytime.
                </Text>
              </View>
            ) : (
              <View
                style={[
                  styles.card,
                  { backgroundColor: theme.surface, borderColor: theme.border, gap: 10 },
                ]}
              >
                {trashedDocuments.map((file, idx) => (
                  <View
                    key={file.id}
                    style={[
                      styles.dupFileRow,
                      idx === 0 && { borderTopWidth: 0, paddingTop: 0 },
                      { borderTopColor: theme.border },
                    ]}
                  >
                    <FileTypeIcon
                      category={file.category}
                      color={theme.textMuted}
                      size={16}
                    />
                    <View style={{ flex: 1 }}>
                      <Text
                        numberOfLines={1}
                        style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}
                      >
                        {cleanTitleWithoutExt(file.displayName)}
                      </Text>
                      <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                        {formatFileSize(file.sizeBytes)} ·{' '}
                        {daysLeftInTrash(file.deletedAt)}d left
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={async () => {
                        await restoreDocs([file.id]);
                        showToast('File restored');
                      }}
                      style={[
                        styles.compressPill,
                        {
                          backgroundColor: theme.surfaceAlt,
                          borderColor: theme.border,
                        },
                      ]}
                    >
                      <RotateCcw size={11} color={theme.text} />
                      <Text
                        style={{ color: theme.text, fontSize: 11, fontWeight: '700' }}
                      >
                        Restore
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() =>
                        showDialog(
                          'Delete Permanently',
                          `Permanently delete "${cleanTitleWithoutExt(
                            file.displayName
                          )}"?`,
                          [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: 'Delete',
                              style: 'destructive',
                              onPress: () => void permanentlyDeleteDocs([file.id]),
                            },
                          ]
                        )
                      }
                      style={{ padding: 4 }}
                    >
                      <Trash2 size={14} color={theme.textMuted} />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* Bottom Batch Trash Bar (Duplicates & Cleanup tabs) */}
      {selectedIds.length > 0 && activeTab !== 'trash' && (
        <View
          style={[
            styles.bottomBar,
            { backgroundColor: theme.surface, borderTopColor: theme.border },
          ]}
        >
          <View>
            <Text style={{ color: theme.text, fontSize: 14, fontWeight: '800' }}>
              {selectedIds.length} selected
            </Text>
            <Text style={{ color: theme.textMuted, fontSize: 11 }}>
              Free {formatFileSize(selectedBytes)}
            </Text>
          </View>
          <SpringPressable
            scaleTo={0.95}
            onPress={confirmTrashSelected}
            style={[styles.deleteActionBtn, { backgroundColor: theme.accent }]}
          >
            <Trash2 size={15} color={theme.accentText} />
            <Text
              style={{ color: theme.accentText, fontSize: 13, fontWeight: '800' }}
            >
              Move to Trash
            </Text>
          </SpringPressable>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  tabBar: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  scroll: { padding: 16, paddingBottom: 110 },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  totalSizeText: { fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },
  quickGrid: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  quickTile: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    padding: 13,
    gap: 4,
  },
  quickVal: { fontSize: 16, fontWeight: '800', letterSpacing: -0.3, marginTop: 4 },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
  },
  deepScanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: 18,
    marginBottom: 8,
  },
  catRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  barTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 3,
  },
  dupHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    marginBottom: 8,
    gap: 8,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  groupMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ignorePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 7,
    borderWidth: 1,
  },
  reasonPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  keepBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  dupFileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewLink: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  compressPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  resetIgnoredBtn: {
    alignItems: 'center',
    paddingVertical: 14,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  deleteActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 11,
  },
});
