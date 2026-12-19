import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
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
  Copy,
  HardDrive,
  Trash2,
} from 'lucide-react-native';
import { useDocumentStore } from '../src/store/useDocumentStore';
import { showDialog } from '../src/store/useDialogStore';
import { getTheme } from '../src/theme/colors';
import {
  cleanTitleWithoutExt,
  formatFileSize,
} from '../src/services/fileCategorizer';
import { analyzeStorageAndDuplicates } from '../src/services/duplicateFinder';
import {
  StorageBreakdown,
  clearDocumentCache,
  getStorageBreakdown,
} from '../src/services/fileScanner';
import { FileTypeIcon } from '../src/components/FileTypeIcon';
import { FadeSlideIn, SpringPressable } from '../src/components/Motion';

function formatShortDate(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export default function StorageScreen() {
  const router = useRouter();
  const { allDocuments, darkMode, deleteDocs, setCategory } = useDocumentStore();
  const theme = getTheme(darkMode);

  const [cacheInfo, setCacheInfo] = useState<StorageBreakdown | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const refreshCache = useCallback(async () => {
    const info = await getStorageBreakdown();
    setCacheInfo(info);
  }, []);

  useEffect(() => {
    void refreshCache();
  }, [refreshCache]);

  const analysis = useMemo(
    () => analyzeStorageAndDuplicates(allDocuments),
    [allDocuments]
  );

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

  const selectAllOlderDuplicates = () => {
    const ids: string[] = [];
    for (const group of analysis.duplicateGroups) {
      // Keep index 0 (newest copy), select all remaining copies
      for (let i = 1; i < group.files.length; i++) {
        ids.push(group.files[i].id);
      }
    }
    setSelectedIds(ids);
  };

  const confirmDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    showDialog(
      `Delete ${selectedIds.length} ${selectedIds.length === 1 ? 'File' : 'Files'}`,
      `Remove ${selectedIds.length} selected duplicate/similar ${
        selectedIds.length === 1 ? 'file' : 'files'
      } (${formatFileSize(selectedBytes)})?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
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

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={[styles.topBar, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={20} color={theme.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: theme.text }]}>
            Storage & Duplicates
          </Text>
          <Text style={{ color: theme.textMuted, fontSize: 11 }}>
            {analysis.totalFiles} {analysis.totalFiles === 1 ? 'file' : 'files'} ·{' '}
            {formatFileSize(analysis.totalBytes)}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Total Storage Overview */}
        <FadeSlideIn
          index={0}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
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

        {/* Storage by Category */}
        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
          STORAGE BY CATEGORY
        </Text>
        <FadeSlideIn
          index={1}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          {analysis.byCategory.length === 0 ? (
            <Text style={{ color: theme.textMuted, fontSize: 13, textAlign: 'center', paddingVertical: 8 }}>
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
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <FileTypeIcon category={item.category} color={theme.text} size={15} />
                      <Text style={{ color: theme.text, fontSize: 13, fontWeight: '700' }}>
                        {item.label}
                      </Text>
                      <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                        ({item.fileCount})
                      </Text>
                    </View>
                    <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
                      {formatFileSize(item.totalBytes)} · {item.percent}%
                    </Text>
                  </View>
                  <View style={[styles.barTrack, { backgroundColor: theme.surfaceAlt }]}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          backgroundColor: theme.text,
                          width: `${Math.max(item.percent, item.totalBytes > 0 ? 3 : 0)}%`,
                        },
                      ]}
                    />
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </FadeSlideIn>

        {/* Duplicates & Similar Files */}
        <View style={styles.dupHeaderRow}>
          <View>
            <Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 0, marginBottom: 2 }]}>
              DUPLICATES & SIMILAR FILES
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
                  : selectAllOlderDuplicates
              }
              style={[
                styles.smallBtn,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <Text style={{ color: theme.text, fontSize: 11, fontWeight: '700' }}>
                {selectedIds.length > 0 ? 'Clear Selection' : 'Select Duplicates'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {analysis.duplicateGroups.length === 0 ? (
          <View
            style={[
              styles.card,
              { backgroundColor: theme.surface, borderColor: theme.border, alignItems: 'center', paddingVertical: 22, gap: 6 },
            ]}
          >
            <Copy size={18} color={theme.textMuted} />
            <Text style={{ color: theme.text, fontSize: 14, fontWeight: '700' }}>
              No duplicate or similar files found
            </Text>
            <Text style={{ color: theme.textMuted, fontSize: 12, textAlign: 'center' }}>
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
                  { backgroundColor: theme.surface, borderColor: theme.border, gap: 10 },
                ]}
              >
                <View style={styles.groupHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    <FileTypeIcon category={group.category} color={theme.text} size={16} />
                    <Text
                      numberOfLines={1}
                      style={{ color: theme.text, fontSize: 14, fontWeight: '800', flex: 1 }}
                    >
                      {group.label}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.reasonPill,
                      { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                    ]}
                  >
                    <Text style={{ color: theme.textMuted, fontSize: 10, fontWeight: '700' }}>
                      {group.reason} · {formatFileSize(group.totalBytes)}
                    </Text>
                  </View>
                </View>

                {group.files.map((file, idx) => {
                  const isSelected = selectedIds.includes(file.id);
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
                          {formatFileSize(file.sizeBytes)} · {formatShortDate(file.modifiedAt)} ·{' '}
                          {file.sourceFolder}
                          {idx === 0 ? ' · Newest' : ''}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => router.push(`/viewer/${file.id}`)}
                        style={styles.viewLink}
                      >
                        <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '700' }}>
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
      </ScrollView>

      {/* Bottom Batch Delete Bar */}
      {selectedIds.length > 0 && (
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
            onPress={confirmDeleteSelected}
            style={[styles.deleteActionBtn, { backgroundColor: theme.accent }]}
          >
            <Trash2 size={15} color={theme.accentText} />
            <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: '800' }}>
              Delete Selected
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
    borderBottomWidth: 1,
    gap: 10,
  },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  scroll: { padding: 16, paddingBottom: 100 },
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
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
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
    marginTop: 18,
    marginBottom: 8,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  reasonPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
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
