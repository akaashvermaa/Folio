import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  FilePlus2,
  Folder,
  FolderUp,
  Menu,
  Pencil,
  Pin,
  Search,
  Share2,
  Star,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react-native';
import { useDocumentStore } from '../../src/store/useDocumentStore';
import { useThemeTransitionStore } from '../../src/store/useThemeTransitionStore';
import { showDialog } from '../../src/store/useDialogStore';
import { getTheme } from '../../src/theme/colors';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  cleanTitleWithoutExt,
  formatFileSize,
} from '../../src/services/fileCategorizer';
import { DocumentCategory, DocumentRecord } from '../../src/types/document';
import { CategoryDrawer } from '../../src/components/CategoryDrawer';
import { EclipseToggle } from '../../src/components/EclipseToggle';
import { FileTypeIcon } from '../../src/components/FileTypeIcon';
import { RenameModal } from '../../src/components/RenameModal';
import { ALL_TOOLS_META, ToolId } from '../../src/constants/toolsCatalog';
import {
  AnimatedPopIcon,
  FadeSlideIn,
  SpringPressable,
  SpringSheet,
} from '../../src/components/Motion';

type DashboardTab = 'recent' | 'folders' | 'exports';

function formatShortDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'Today';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export default function CommandCentreScreen() {
  const router = useRouter();
  const {
    documents,
    allDocuments,
    pinnedDocuments,
    recentDocuments,
    collections,
    collectionDocsMap,
    categoryCounts,
    activeCategory,
    activeCollectionId,
    activeTagId,
    searchQuery,
    darkMode,
    recentsWindowDays,
    pinnedToolIds,
    setCategory,
    setActiveCollection,
    setSearchQuery,
    toggleDarkMode,
    importFiles,
    toggleDocFavorite,
    removeFromRecents,
    clearAllRecents,
    clearExportsView,
    renameDoc,
    deleteDoc,
    deleteDocs,
    addCollection,
    removeCollection,
    assignDocToCollection,
    unassignDocFromCollection,
    refreshDocuments,
  } = useDocumentStore();

  const activeCollection = useMemo(
    () =>
      activeCollectionId
        ? collections.find((c) => c.id === activeCollectionId) ?? null
        : null,
    [activeCollectionId, collections]
  );

  const isDashboardView =
    activeCategory === 'all' &&
    !searchQuery.trim() &&
    !activeCollectionId &&
    !activeTagId;

  const totalLibraryBytes = useMemo(
    () => allDocuments.reduce((sum, d) => sum + Math.max(0, d.sizeBytes), 0),
    [allDocuments]
  );

  const groupedRecents = useMemo(
    () =>
      CATEGORY_ORDER.map((cat) => ({
        category: cat as DocumentCategory,
        label: CATEGORY_META[cat].shortLabel,
        items: recentDocuments.filter((d) => d.category === cat),
      })).filter((group) => group.items.length > 0),
    [recentDocuments]
  );

  const exportDocuments = useMemo(
    () =>
      allDocuments.filter(
        (d) => d.sourceFolder === 'Edits' || d.sourceFolder === 'Created'
      ),
    [allDocuments]
  );

  const editsCount = exportDocuments.length;

  const [dashTab, setDashTab] = useState<DashboardTab>('recent');

  const listDocuments = isDashboardView
    ? dashTab === 'exports'
      ? exportDocuments
      : recentDocuments
    : documents;

  const theme = getTheme(darkMode);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState(searchQuery);
  const [renameTarget, setRenameTarget] = useState<DocumentRecord | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectionMode = selectedIds.length > 0;
  const triggerThemeTransition = useThemeTransitionStore((s) => s.trigger);
  const fabSpin = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setSelectedIds([]);
  }, [activeCategory, activeCollectionId, searchQuery, dashTab]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (localSearch !== searchQuery) {
        setSearchQuery(localSearch);
      }
    }, 120);
    return () => clearTimeout(t);
  }, [localSearch, searchQuery, setSearchQuery]);

  useEffect(() => {
    Animated.spring(fabSpin, {
      toValue: createOpen ? 1 : 0,
      speed: 28,
      bounciness: 5,
      useNativeDriver: true,
    }).start();
  }, [createOpen, fabSpin]);

  const handleToggleTheme = () => {
    triggerThemeTransition(!darkMode, toggleDarkMode);
  };

  const fabIconStyle = {
    transform: [
      {
        rotate: fabSpin.interpolate({
          inputRange: [0, 1],
          outputRange: ['0deg', '45deg'],
        }),
      },
    ],
  };

  const toggleSelection = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const confirmBatchDelete = () => {
    const count = selectedIds.length;
    if (count === 0) return;
    showDialog(
      `Delete ${count} ${count === 1 ? 'File' : 'Files'}`,
      `Remove ${count} selected ${count === 1 ? 'file' : 'files'} from Folio?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: `Delete (${count})`,
          style: 'destructive',
          onPress: async () => {
            await deleteDocs(selectedIds);
            setSelectedIds([]);
          },
        },
      ]
    );
  };

  const handleCreateNote = async () => {
    try {
      const { createNewNote } = await import('../../src/services/documentCreator');
      const created = await createNewNote('txt', 'Untitled');
      setCreateOpen(false);
      await refreshDocuments();
      router.push(`/viewer/${created.id}?mode=edit`);
    } catch (err) {
      showDialog('Create Failed', err instanceof Error ? err.message : 'Unable to create note');
    }
  };

  const confirmDelete = (doc: DocumentRecord) => {
    showDialog(
      'Remove from Folio',
      `Remove "${cleanTitleWithoutExt(doc.displayName)}" from your library?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => void deleteDoc(doc.id) },
      ]
    );
  };

  // Inset row rendered inside a unified monochrome category card (zero "box soup")
  const renderInsetRecentRow = (item: DocumentRecord, isLast: boolean) => {
    const title = cleanTitleWithoutExt(item.displayName);
    const isSelected = selectedIds.includes(item.id);
    return (
      <Pressable
        key={item.id}
        onPress={() =>
          selectionMode ? toggleSelection(item.id) : router.push(`/viewer/${item.id}`)
        }
        onLongPress={() => toggleSelection(item.id)}
        style={({ pressed }) => [
          styles.insetRow,
          !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
          (pressed || isSelected) && { backgroundColor: theme.surfaceAlt },
        ]}
      >
        {selectionMode ? (
          <View
            style={[
              styles.selectBox,
              {
                backgroundColor: isSelected ? theme.accent : 'transparent',
                borderColor: isSelected ? theme.accent : theme.border,
              },
            ]}
          >
            {isSelected && <Check size={13} color={theme.accentText} />}
          </View>
        ) : (
          <View
            style={[
              styles.insetIconTile,
              { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
            ]}
          >
            <FileTypeIcon category={item.category} color={theme.text} size={16} />
          </View>
        )}

        <View style={styles.docInfo}>
          <Text numberOfLines={1} style={[styles.insetTitle, { color: theme.text }]}>
            {title}
          </Text>
          <Text numberOfLines={1} style={[styles.insetMeta, { color: theme.textMuted }]}>
            {item.extension.slice(0, 4).toUpperCase()} · {formatShortDate(item.lastOpenedAt ?? item.modifiedAt)}
          </Text>
        </View>

        {!selectionMode && (
          <View style={styles.rowActions}>
            <TouchableOpacity
              onPress={() => void toggleDocFavorite(item.id)}
              hitSlop={10}
              style={styles.iconBtn}
            >
              <AnimatedPopIcon active={item.isFavorite}>
                <Pin
                  size={14}
                  color={item.isFavorite ? theme.text : theme.textMuted}
                  fill={item.isFavorite ? theme.text : 'transparent'}
                />
              </AnimatedPopIcon>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void removeFromRecents(item.id)}
              hitSlop={10}
              style={styles.iconBtn}
            >
              <X size={15} color={theme.textMuted} />
            </TouchableOpacity>
          </View>
        )}
      </Pressable>
    );
  };

  // Full action row for All, Categories, Exports, Folders, and Search (Long-press to multi-select)
  const renderDocRow = ({ item }: { item: DocumentRecord }) => {
    const title = cleanTitleWithoutExt(item.displayName);
    const isSelected = selectedIds.includes(item.id);
    return (
      <SpringPressable
        onPress={() =>
          selectionMode ? toggleSelection(item.id) : router.push(`/viewer/${item.id}`)
        }
        onLongPress={() => toggleSelection(item.id)}
        scaleTo={0.98}
        style={[
          styles.docCard,
          {
            backgroundColor: theme.surface,
            borderColor: isSelected ? theme.accent : theme.border,
            borderWidth: isSelected ? 1.5 : 1,
          },
        ]}
      >
        {selectionMode ? (
          <View
            style={[
              styles.selectBox,
              {
                backgroundColor: isSelected ? theme.accent : 'transparent',
                borderColor: isSelected ? theme.accent : theme.border,
              },
            ]}
          >
            {isSelected && <Check size={13} color={theme.accentText} />}
          </View>
        ) : (
          <View
            style={[
              styles.extBadge,
              { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
            ]}
          >
            <FileTypeIcon category={item.category} color={theme.text} size={17} />
          </View>
        )}
        <View style={styles.docInfo}>
          <Text numberOfLines={1} style={[styles.docTitle, { color: theme.text }]}>
            {title}
          </Text>
          <Text numberOfLines={1} style={[styles.insetMeta, { color: theme.textMuted }]}>
            {item.extension.slice(0, 4).toUpperCase()} · {formatShortDate(item.lastOpenedAt ?? item.modifiedAt)}
          </Text>
        </View>
        {!selectionMode && (
          <View style={styles.rowActions}>
            <TouchableOpacity
              onPress={() => {
                setRenameTarget(item);
                setRenameDraft(cleanTitleWithoutExt(item.displayName));
              }}
              hitSlop={6}
              style={styles.iconBtn}
            >
              <Pencil size={14} color={theme.textMuted} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void toggleDocFavorite(item.id)}
              hitSlop={6}
              style={styles.iconBtn}
            >
              <AnimatedPopIcon active={item.isFavorite}>
                <Star
                  size={16}
                  color={item.isFavorite ? theme.text : theme.textMuted}
                  fill={item.isFavorite ? theme.text : 'transparent'}
                />
              </AnimatedPopIcon>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void Sharing.shareAsync(item.uri)}
              hitSlop={6}
              style={styles.iconBtn}
            >
              <Share2 size={15} color={theme.textMuted} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => confirmDelete(item)}
              hitSlop={6}
              style={styles.iconBtn}
            >
              <Trash2 size={15} color={theme.textMuted} />
            </TouchableOpacity>
          </View>
        )}
      </SpringPressable>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top']}>
      {/* Editorial Header or Multi-Select Action Bar */}
      {selectionMode ? (
        <View
          style={[
            styles.selectionBar,
            { backgroundColor: theme.surface, borderBottomColor: theme.border },
          ]}
        >
          <TouchableOpacity onPress={() => setSelectedIds([])} style={styles.iconBtn}>
            <X size={20} color={theme.text} />
          </TouchableOpacity>
          <Text style={[styles.selectionCount, { color: theme.text }]}>
            {selectedIds.length} selected
          </Text>
          <TouchableOpacity
            onPress={() => {
              if (selectedIds.length === listDocuments.length) {
                setSelectedIds([]);
              } else {
                setSelectedIds(listDocuments.map((d) => d.id));
              }
            }}
            style={[
              styles.selectAllPill,
              { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
            ]}
          >
            <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
              {selectedIds.length === listDocuments.length ? 'None' : 'All'}
            </Text>
          </TouchableOpacity>
          <SpringPressable
            scaleTo={0.94}
            onPress={confirmBatchDelete}
            style={[styles.batchDeleteBtn, { backgroundColor: theme.accent }]}
          >
            <Trash2 size={14} color={theme.accentText} />
            <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '800' }}>
              Delete ({selectedIds.length})
            </Text>
          </SpringPressable>
        </View>
      ) : (
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <SpringPressable
              onPress={() => {
                if (activeCollection) {
                  setActiveCollection(null);
                } else {
                  setDrawerOpen(true);
                }
              }}
              scaleTo={0.92}
              style={[
                styles.circleBtn,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              {activeCollection ? (
                <ArrowLeft size={19} color={theme.text} />
              ) : (
                <Menu size={19} color={theme.text} />
              )}
            </SpringPressable>
            <View style={{ flexShrink: 1 }}>
              <Text numberOfLines={1} style={[styles.brandTitle, { color: theme.text }]}>
                {activeCollection
                  ? activeCollection.name
                  : activeCategory === 'all'
                  ? 'Folio'
                  : activeCategory === 'edits'
                  ? 'Exports'
                  : CATEGORY_META[activeCategory].label}
              </Text>
              {isDashboardView ? (
                <TouchableOpacity
                  onPress={() => router.push('/storage' as any)}
                  activeOpacity={0.65}
                  style={styles.pulseRow}
                >
                  <Text style={[styles.brandSub, { color: theme.textMuted }]}>
                    {allDocuments.length} {allDocuments.length === 1 ? 'file' : 'files'} ·{' '}
                    {formatFileSize(totalLibraryBytes)}
                  </Text>
                  <ChevronRight size={11} color={theme.textMuted} />
                </TouchableOpacity>
              ) : (
                <Text style={[styles.brandSub, { color: theme.textMuted }]}>
                  {activeCollection
                    ? `${listDocuments.length} ${listDocuments.length === 1 ? 'file' : 'files'}`
                    : activeCategory === 'edits'
                    ? `${editsCount} ${editsCount === 1 ? 'file' : 'files'}`
                    : `${categoryCounts[activeCategory] ?? 0} ${
                        (categoryCounts[activeCategory] ?? 0) === 1 ? 'file' : 'files'
                      }`}
                </Text>
              )}
            </View>
          </View>

          <EclipseToggle
            darkMode={darkMode}
            theme={theme}
            onPress={handleToggleTheme}
          />
        </View>
      )}

      {/* Minimalist Pill Search Bar */}
      <View style={styles.searchRow}>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Search size={16} color={theme.textMuted} />
          <TextInput
            value={localSearch}
            onChangeText={setLocalSearch}
            placeholder="Search files, PDFs, notes…"
            placeholderTextColor={theme.textMuted}
            style={[styles.searchInput, { color: theme.text }]}
          />
          {Boolean(localSearch) && (
            <TouchableOpacity
              hitSlop={8}
              onPress={() => {
                setLocalSearch('');
                setSearchQuery('');
              }}
            >
              <X size={16} color={theme.textMuted} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Sculpted Bento Pinned Strip (Dashboard only) */}
      {isDashboardView && (
        <View style={styles.pinnedSection}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
              PINNED
            </Text>
            {pinnedDocuments.length > 0 && (
              <Text style={[styles.sectionCount, { color: theme.textMuted }]}>
                {pinnedDocuments.length}
              </Text>
            )}
          </View>
          {pinnedDocuments.length === 0 ? (
            <View
              style={[
                styles.emptyPinBox,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <Pin size={13} color={theme.textMuted} />
              <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                Pin files for instant one-tap access
              </Text>
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pinnedScroll}
            >
              {pinnedDocuments.map((doc, idx) => (
                <FadeSlideIn key={doc.id} index={idx} offsetX={12} offsetY={0}>
                  <SpringPressable
                    scaleTo={0.95}
                    onPress={() => router.push(`/viewer/${doc.id}`)}
                    style={[
                      styles.bentoPinCard,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View style={styles.bentoPinTop}>
                      <View
                        style={[
                          styles.bentoIconTile,
                          { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                        ]}
                      >
                        <FileTypeIcon category={doc.category} color={theme.text} size={14} />
                      </View>
                      <TouchableOpacity
                        onPress={() => void toggleDocFavorite(doc.id)}
                        hitSlop={10}
                        style={styles.pinTopBtn}
                      >
                        <Pin size={12} color={theme.text} fill={theme.text} />
                      </TouchableOpacity>
                    </View>

                    <Text
                      numberOfLines={2}
                      style={[styles.bentoPinTitle, { color: theme.text }]}
                    >
                      {cleanTitleWithoutExt(doc.displayName)}
                    </Text>

                    <View style={styles.bentoPinFooter}>
                      <Text style={[styles.bentoPinMeta, { color: theme.textMuted }]}>
                        {formatShortDate(doc.lastOpenedAt ?? doc.modifiedAt)}
                      </Text>
                      <Text style={[styles.bentoPinExt, { color: theme.textMuted }]}>
                        {doc.extension.slice(0, 4).toUpperCase()}
                      </Text>
                    </View>
                  </SpringPressable>
                </FadeSlideIn>
              ))}
            </ScrollView>
          )}
        </View>
      )}

      {/* Monochrome Segmented Switcher (Dashboard only) */}
      {isDashboardView && (
        <View style={styles.segmentWrap}>
          <View
            style={[
              styles.segmentTrack,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            {(
              [
                { id: 'recent', label: 'Recent' },
                { id: 'folders', label: `Folders${collections.length ? ` (${collections.length})` : ''}` },
                { id: 'exports', label: `Exports${editsCount ? ` (${editsCount})` : ''}` },
              ] as const
            ).map((tab) => {
              const active = dashTab === tab.id;
              return (
                <SpringPressable
                  key={tab.id}
                  scaleTo={0.96}
                  onPress={() => setDashTab(tab.id)}
                  style={[
                    styles.segmentBtn,
                    active && { backgroundColor: theme.accent },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.segmentLabel,
                      { color: active ? theme.accentText : theme.textMuted },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </SpringPressable>
              );
            })}
          </View>

          {dashTab === 'recent' && recentDocuments.length > 0 && (
            <TouchableOpacity
              hitSlop={8}
              onPress={() =>
                showDialog(
                  'Clear Recent',
                  'Remove all items from Recent? Your files stay safely in your library.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Clear All', onPress: () => void clearAllRecents() },
                  ]
                )
              }
              style={styles.clearInlineBtn}
            >
              <Text style={[styles.clearActionText, { color: theme.textMuted }]}>
                Clear
              </Text>
            </TouchableOpacity>
          )}
          {dashTab === 'exports' && editsCount > 0 && (
            <TouchableOpacity
              hitSlop={8}
              onPress={() =>
                showDialog(
                  'Clear Exports',
                  'Clear all items from the Exports list? Your files stay safely in Categories and on your device.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Clear List', onPress: () => void clearExportsView() },
                  ]
                )
              }
              style={styles.clearInlineBtn}
            >
              <Text style={[styles.clearActionText, { color: theme.textMuted }]}>
                Clear
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Non-Dashboard Section Headers (Exports / Search) */}
      {!isDashboardView && activeCategory === 'edits' && !searchQuery.trim() && editsCount > 0 ? (
        <View style={styles.recentsHeader}>
          <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
            EXPORTS
          </Text>
          <TouchableOpacity
            hitSlop={8}
            onPress={() =>
              showDialog(
                'Clear Exports List',
                'Clear all items from the Exports view? Your files remain intact on your device and in Categories.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Clear List', onPress: () => void clearExportsView() },
                ]
              )
            }
          >
            <Text style={[styles.clearActionText, { color: theme.textMuted }]}>
              Clear All
            </Text>
          </TouchableOpacity>
        </View>
      ) : !isDashboardView && Boolean(searchQuery.trim()) ? (
        <View style={styles.recentsHeader}>
          <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
            SEARCH RESULTS
          </Text>
          <Text style={[styles.sectionCount, { color: theme.textMuted }]}>
            {listDocuments.length}
          </Text>
        </View>
      ) : null}

      {/* Main Content Area */}
      <View style={{ flex: 1, paddingHorizontal: 16 }}>
        {isDashboardView && dashTab === 'folders' ? (
          collections.length === 0 ? (
            <View style={styles.emptyState}>
              <Folder size={22} color={theme.textMuted} />
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                No folders yet
              </Text>
              <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                Create collections in the side menu or extract a ZIP file to see folders here.
              </Text>
              <SpringPressable
                scaleTo={0.95}
                onPress={() => setDrawerOpen(true)}
                style={[
                  styles.browseBtn,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <Menu size={14} color={theme.text} />
                <Text style={{ color: theme.text, fontSize: 13, fontWeight: '700' }}>
                  Open Menu
                </Text>
              </SpringPressable>
            </View>
          ) : (
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.folderGridScroll}
            >
              <View style={styles.folderGrid}>
                {collections.map((col, idx) => {
                  const count = (collectionDocsMap[col.id] ?? []).length;
                  return (
                    <FadeSlideIn
                      key={col.id}
                      index={idx}
                      offsetY={10}
                      style={styles.folderGridItem}
                    >
                      <SpringPressable
                        scaleTo={0.96}
                        onPress={() => setActiveCollection(col.id)}
                        style={[
                          styles.bentoFolderCard,
                          { backgroundColor: theme.surface, borderColor: theme.border },
                        ]}
                      >
                        <View
                          style={[
                            styles.bentoIconTile,
                            { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                          ]}
                        >
                          <Folder size={16} color={theme.text} />
                        </View>
                        <Text
                          numberOfLines={1}
                          style={[styles.bentoFolderTitle, { color: theme.text }]}
                        >
                          {col.name}
                        </Text>
                        <Text style={[styles.bentoPinMeta, { color: theme.textMuted }]}>
                          {count} {count === 1 ? 'file' : 'files'}
                        </Text>
                      </SpringPressable>
                    </FadeSlideIn>
                  );
                })}
              </View>
            </ScrollView>
          )
        ) : listDocuments.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              {isDashboardView && dashTab === 'recent'
                ? 'Nothing opened recently'
                : isDashboardView && dashTab === 'exports'
                ? 'No exports yet'
                : 'No files here yet'}
            </Text>
            <Text style={[styles.emptySub, { color: theme.textMuted }]}>
              {isDashboardView && dashTab === 'recent'
                ? 'Files you open will appear here.'
                : isDashboardView && dashTab === 'exports'
                ? 'Merged, compressed, or converted files from Tools appear here.'
                : 'Tap Quick Tools below to import files or create a note.'}
            </Text>
            {isDashboardView && (
              <SpringPressable
                scaleTo={0.95}
                onPress={() => setDrawerOpen(true)}
                style={[
                  styles.browseBtn,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <Menu size={14} color={theme.text} />
                <Text style={{ color: theme.text, fontSize: 13, fontWeight: '700' }}>
                  Browse Categories
                </Text>
              </SpringPressable>
            )}
          </View>
        ) : isDashboardView && dashTab === 'recent' ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 100, paddingTop: 2 }}
          >
            {groupedRecents.map((group) => (
              <View key={group.category} style={styles.recentGroup}>
                <View style={styles.recentGroupHeader}>
                  <Text style={[styles.recentGroupTitle, { color: theme.textMuted }]}>
                    {group.label.toUpperCase()}
                  </Text>
                  <Text style={[styles.recentGroupCount, { color: theme.textMuted }]}>
                    {group.items.length}
                  </Text>
                </View>
                {/* Unified Inset Monochrome Card */}
                <View
                  style={[
                    styles.insetCard,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  {group.items.map((item, idx) =>
                    renderInsetRecentRow(item, idx === group.items.length - 1)
                  )}
                </View>
              </View>
            ))}
          </ScrollView>
        ) : (
          <FlashList
            data={listDocuments}
            keyExtractor={(item) => item.id}
            renderItem={renderDocRow}
            contentContainerStyle={{ paddingBottom: 100, paddingTop: 4 }}
          />
        )}
      </View>

      {/* Refined Floating Quick Tools Capsule */}
      <SpringPressable
        scaleTo={0.92}
        style={[
          styles.fabCapsule,
          { backgroundColor: theme.accent, borderColor: theme.border },
        ]}
        onPress={() => setCreateOpen(true)}
      >
        <Animated.View style={fabIconStyle}>
          <Zap size={17} color={theme.accentText} fill={theme.accentText} />
        </Animated.View>
        <Text style={[styles.fabCapsuleText, { color: theme.accentText }]}>
          Quick Tools
        </Text>
      </SpringPressable>

      {/* Quick Pinned Tools Sheet */}
      <Modal
        visible={createOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCreateOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setCreateOpen(false)}
          />
          <SpringSheet
            style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                <Zap size={16} color={theme.text} />
                <Text style={[styles.modalTitle, { color: theme.text }]}>Quick Tools</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <TouchableOpacity
                  onPress={() => {
                    setCreateOpen(false);
                    router.push('/(tabs)/tools');
                  }}
                >
                  <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '700' }}>
                    Edit Pins
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setCreateOpen(false)}>
                  <X size={20} color={theme.textMuted} />
                </TouchableOpacity>
              </View>
            </View>

            {pinnedToolIds.length === 0 ? (
              <TouchableOpacity
                onPress={() => {
                  setCreateOpen(false);
                  router.push('/(tabs)/tools');
                }}
                style={[
                  styles.quickToolRow,
                  { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                ]}
              >
                <Wrench size={16} color={theme.textMuted} />
                <Text style={{ color: theme.textMuted, fontSize: 13, flex: 1 }}>
                  No pinned tools yet — tap here to pin your favorites
                </Text>
                <ChevronRight size={15} color={theme.textMuted} />
              </TouchableOpacity>
            ) : (
              <View style={{ gap: 8 }}>
                {pinnedToolIds.map((toolId: ToolId) => {
                  const meta = ALL_TOOLS_META[toolId];
                  if (!meta) return null;
                  return (
                    <SpringPressable
                      key={toolId}
                      scaleTo={0.97}
                      onPress={() => {
                        setCreateOpen(false);
                        router.push(`/(tabs)/tools?launchTool=${toolId}&ts=${Date.now()}`);
                      }}
                      style={[
                        styles.quickToolRow,
                        { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                      ]}
                    >
                      <Wrench size={16} color={theme.text} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: theme.text, fontWeight: '700', fontSize: 14 }}>
                          {meta.title}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={{ color: theme.textMuted, fontSize: 11 }}
                        >
                          {meta.subtitle}
                        </Text>
                      </View>
                      <ChevronRight size={16} color={theme.textMuted} />
                    </SpringPressable>
                  );
                })}
              </View>
            )}

            <View style={styles.quickFooterRow}>
              <SpringPressable
                scaleTo={0.96}
                style={[
                  styles.quickSecondaryBtn,
                  { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                ]}
                onPress={() => void handleCreateNote()}
              >
                <FilePlus2 size={15} color={theme.text} />
                <Text style={{ color: theme.text, fontWeight: '700', fontSize: 13 }}>
                  New Note
                </Text>
              </SpringPressable>

              <SpringPressable
                scaleTo={0.96}
                style={[
                  styles.quickSecondaryBtn,
                  { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                ]}
                onPress={async () => {
                  setCreateOpen(false);
                  await importFiles();
                }}
              >
                <FolderUp size={15} color={theme.text} />
                <Text style={{ color: theme.text, fontWeight: '700', fontSize: 13 }}>
                  Import Files
                </Text>
              </SpringPressable>
            </View>
          </SpringSheet>
        </View>
      </Modal>

      {/* Rename Modal (unified, keyboard-safe) */}
      <RenameModal
        visible={Boolean(renameTarget)}
        initialName={renameDraft}
        extension={renameTarget?.extension ?? ''}
        theme={theme}
        onClose={() => {
          setRenameTarget(null);
          setRenameDraft('');
        }}
        onSave={async (finalName) => {
          if (!renameTarget) return;
          await renameDoc(renameTarget.id, finalName);
          setRenameTarget(null);
          setRenameDraft('');
        }}
      />

      {/* Collapsible Side Category & Collections Navbar */}
      <CategoryDrawer
        visible={drawerOpen}
        activeCategory={activeCategory}
        categoryCounts={categoryCounts}
        editsCount={editsCount}
        collections={collections}
        collectionDocsMap={collectionDocsMap}
        allDocuments={allDocuments}
        theme={theme}
        onSelectCategory={setCategory}
        onSelectCollection={setActiveCollection}
        onOpenStorage={() => router.push('/storage' as any)}
        onImportFiles={() => void importFiles()}
        onCreateNote={() => void handleCreateNote()}
        onOpenDocument={(docId) => router.push(`/viewer/${docId}`)}
        onCreateCollection={(name) => addCollection(name)}
        onDeleteCollection={removeCollection}
        onToggleDocInCollection={async (docId, colId, isCurrentlyIn) => {
          if (isCurrentlyIn) {
            await unassignDocFromCollection(docId, colId);
          } else {
            await assignDocToCollection(docId, colId);
          }
        }}
        onClose={() => setDrawerOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    marginRight: 10,
  },
  circleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.8,
    lineHeight: 28,
  },
  pulseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginTop: 1,
  },
  brandSub: {
    fontSize: 11.5,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  searchRow: {
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    gap: 9,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
  },
  pinnedSection: {
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  sectionCount: {
    fontSize: 11,
    fontWeight: '700',
  },
  emptyPinBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  pinnedScroll: {
    gap: 10,
    paddingRight: 4,
  },
  bentoPinCard: {
    width: 158,
    height: 112,
    borderRadius: 18,
    borderWidth: 1,
    padding: 13,
    justifyContent: 'space-between',
  },
  bentoPinTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bentoIconTile: {
    width: 30,
    height: 30,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinTopBtn: {
    padding: 2,
  },
  bentoPinTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    lineHeight: 17.5,
    letterSpacing: -0.2,
  },
  bentoPinFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bentoPinMeta: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  bentoPinExt: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  segmentWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 12,
    gap: 10,
  },
  segmentTrack: {
    flex: 1,
    flexDirection: 'row',
    borderRadius: 13,
    borderWidth: 1,
    padding: 3,
    gap: 2,
  },
  segmentBtn: {
    flex: 1,
    height: 33,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  segmentLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  clearInlineBtn: {
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  clearActionText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  recentsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  recentGroup: {
    marginBottom: 16,
  },
  recentGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginBottom: 6,
  },
  recentGroupTitle: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  recentGroupCount: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  insetCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  insetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 12,
    gap: 11,
  },
  insetIconTile: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  insetTitle: {
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: -0.15,
  },
  insetMeta: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
  },
  docCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    marginBottom: 8,
    gap: 11,
  },
  extBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docInfo: { flex: 1 },
  docTitle: { fontSize: 14, fontWeight: '700', letterSpacing: -0.15 },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  iconBtn: { padding: 6 },
  folderGridScroll: {
    paddingBottom: 100,
    paddingTop: 2,
  },
  folderGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  folderGridItem: {
    width: '48.3%',
  },
  bentoFolderCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 8,
  },
  bentoFolderTitle: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.2,
    marginTop: 2,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingBottom: 60,
    gap: 6,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  emptySub: { fontSize: 12.5, textAlign: 'center', lineHeight: 18 },
  browseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 8,
  },
  fabCapsule: {
    position: 'absolute',
    right: 18,
    bottom: 20,
    height: 46,
    paddingHorizontal: 16,
    borderRadius: 23,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  fabCapsuleText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    padding: 20,
    gap: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  quickToolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  quickFooterRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  quickSecondaryBtn: {
    flex: 1,
    height: 42,
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  selectBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
  },
  selectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 10,
  },
  selectionCount: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
  },
  selectAllPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  batchDeleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
});
