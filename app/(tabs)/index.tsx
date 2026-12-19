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
  Moon,
  Pencil,
  Pin,
  Search,
  Share2,
  Star,
  Sun,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react-native';
import { useDocumentStore } from '../../src/store/useDocumentStore';
import { showDialog } from '../../src/store/useDialogStore';
import { getTheme } from '../../src/theme/colors';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  cleanTitleWithoutExt,
} from '../../src/services/fileCategorizer';
import { DocumentCategory, DocumentRecord } from '../../src/types/document';
import { CategoryDrawer } from '../../src/components/CategoryDrawer';
import { FileTypeIcon } from '../../src/components/FileTypeIcon';
import { RenameModal } from '../../src/components/RenameModal';
import { ALL_TOOLS_META, ToolId } from '../../src/constants/toolsCatalog';
import {
  AnimatedPopIcon,
  FadeSlideIn,
  SpringPressable,
  SpringSheet,
} from '../../src/components/Motion';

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

  const groupedRecents = useMemo(
    () =>
      CATEGORY_ORDER.map((cat) => ({
        category: cat as DocumentCategory,
        label: CATEGORY_META[cat].shortLabel,
        items: recentDocuments.filter((d) => d.category === cat),
      })).filter((group) => group.items.length > 0),
    [recentDocuments]
  );

  const editsCount = useMemo(
    () =>
      allDocuments.filter(
        (d) => d.sourceFolder === 'Edits' || d.sourceFolder === 'Created'
      ).length,
    [allDocuments]
  );

  const listDocuments = isDashboardView ? recentDocuments : documents;

  const theme = getTheme(darkMode);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState(searchQuery);
  const [renameTarget, setRenameTarget] = useState<DocumentRecord | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectionMode = selectedIds.length > 0;
  const themeSpin = useRef(new Animated.Value(0)).current;
  const fabSpin = useRef(new Animated.Value(0)).current;

  // Clear selection whenever user switches category, folder, or search query
  useEffect(() => {
    setSelectedIds([]);
  }, [activeCategory, activeCollectionId, searchQuery]);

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

  // Debounce search input (120ms) so typing stays 120Hz smooth with zero lag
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
    themeSpin.setValue(0);
    Animated.spring(themeSpin, {
      toValue: 1,
      speed: 22,
      bounciness: 6,
      useNativeDriver: true,
    }).start();
    toggleDarkMode();
  };

  const themeIconStyle = {
    transform: [
      {
        rotate: themeSpin.interpolate({
          inputRange: [0, 1],
          outputRange: ['0deg', '180deg'],
        }),
      },
    ],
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

  const handleRenameSubmit = async () => {
    if (!renameTarget) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    const ext = renameTarget.extension ? `.${renameTarget.extension}` : '';
    const finalName =
      ext && !trimmed.toLowerCase().endsWith(ext.toLowerCase())
        ? `${trimmed}${ext}`
        : trimmed;
    await renameDoc(renameTarget.id, finalName);
    setRenameTarget(null);
    setRenameDraft('');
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

  // Clean uncluttered row for Dashboard Recents (Long-press to multi-select!)
  const renderRecentRow = (item: DocumentRecord) => {
    const title = cleanTitleWithoutExt(item.displayName);
    const isSelected = selectedIds.includes(item.id);
    return (
      <SpringPressable
        key={item.id}
        onPress={() =>
          selectionMode ? toggleSelection(item.id) : router.push(`/viewer/${item.id}`)
        }
        onLongPress={() => toggleSelection(item.id)}
        scaleTo={0.975}
        style={[
          styles.recentRow,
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
              styles.recentIconBox,
              { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
            ]}
          >
            <FileTypeIcon category={item.category} color={theme.text} size={17} />
          </View>
        )}
        <View style={styles.docInfo}>
          <Text numberOfLines={1} style={[styles.recentRowTitle, { color: theme.text }]}>
            {title}
          </Text>
          <Text numberOfLines={1} style={[styles.docMeta, { color: theme.textMuted }]}>
            {item.extension.slice(0, 4).toUpperCase()} · {formatShortDate(item.lastOpenedAt ?? item.modifiedAt)}
          </Text>
        </View>
        {!selectionMode && (
          <View style={styles.rowActions}>
            <TouchableOpacity
              onPress={() => void toggleDocFavorite(item.id)}
              hitSlop={8}
              style={styles.iconBtn}
            >
              <AnimatedPopIcon active={item.isFavorite}>
                <Pin
                  size={15}
                  color={item.isFavorite ? theme.text : theme.textMuted}
                  fill={item.isFavorite ? theme.text : 'transparent'}
                />
              </AnimatedPopIcon>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void removeFromRecents(item.id)}
              hitSlop={8}
              style={styles.iconBtn}
            >
              <X size={16} color={theme.textMuted} />
            </TouchableOpacity>
          </View>
        )}
      </SpringPressable>
    );
  };

  // Full action row for Categories, Exports, Folders, and Search (Long-press to multi-select!)
  const renderDocRow = ({ item }: { item: DocumentRecord }) => {
    const title = cleanTitleWithoutExt(item.displayName);
    const isSelected = selectedIds.includes(item.id);
    return (
      <SpringPressable
        onPress={() =>
          selectionMode ? toggleSelection(item.id) : router.push(`/viewer/${item.id}`)
        }
        onLongPress={() => toggleSelection(item.id)}
        scaleTo={0.975}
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
              { backgroundColor: theme.surfaceAlt, borderColor: theme.border, borderWidth: 1 },
            ]}
          >
            <FileTypeIcon category={item.category} color={theme.text} size={18} />
          </View>
        )}
        <View style={styles.docInfo}>
          <Text numberOfLines={1} style={[styles.docTitle, { color: theme.text }]}>
            {title}
          </Text>
          <Text numberOfLines={1} style={[styles.docMeta, { color: theme.textMuted }]}>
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
              style={styles.iconBtn}
            >
              <Pencil size={15} color={theme.textMuted} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => void toggleDocFavorite(item.id)} style={styles.iconBtn}>
              <AnimatedPopIcon active={item.isFavorite}>
                <Star
                  size={17}
                  color={item.isFavorite ? theme.text : theme.textMuted}
                  fill={item.isFavorite ? theme.text : 'transparent'}
                />
              </AnimatedPopIcon>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => void Sharing.shareAsync(item.uri)} style={styles.iconBtn}>
              <Share2 size={16} color={theme.textMuted} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => confirmDelete(item)} style={styles.iconBtn}>
              <Trash2 size={16} color={theme.textMuted} />
            </TouchableOpacity>
          </View>
        )}
      </SpringPressable>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top']}>
      {/* Header or Multi-Select Action Bar */}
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
              styles.menuBtn,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            {activeCollection ? (
              <ArrowLeft size={20} color={theme.text} />
            ) : (
              <Menu size={20} color={theme.text} />
            )}
          </SpringPressable>
          <View>
            <Text numberOfLines={1} style={[styles.brandTitle, { color: theme.text }]}>
              {activeCollection
                ? activeCollection.name
                : activeCategory === 'all'
                ? 'Folio'
                : activeCategory === 'edits'
                ? 'Exports'
                : CATEGORY_META[activeCategory].label}
            </Text>
            {(activeCollection || activeCategory !== 'all') && (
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
        <View style={styles.headerActions}>
          <SpringPressable
            scaleTo={0.93}
            style={[
              styles.actionPill,
              { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1 },
            ]}
            onPress={handleToggleTheme}
          >
            <Animated.View style={themeIconStyle}>
              {darkMode ? (
                <Sun size={15} color={theme.text} />
              ) : (
                <Moon size={15} color={theme.text} />
              )}
            </Animated.View>
            <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>
              {darkMode ? 'Day' : 'Night'}
            </Text>
          </SpringPressable>
        </View>
      </View>
      )}

      {/* Instant FTS5 Search Bar */}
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
            placeholder="Search files…"
            placeholderTextColor={theme.textMuted}
            style={[styles.searchInput, { color: theme.text }]}
          />
          {Boolean(localSearch) && (
            <TouchableOpacity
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

      {/* Pinned Cards (Dashboard only) */}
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
              <Pin size={14} color={theme.textMuted} />
              <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                Pin important files for instant access here
              </Text>
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pinnedScroll}
            >
              {pinnedDocuments.map((doc, idx) => (
                <FadeSlideIn
                  key={doc.id}
                  index={idx}
                  offsetX={14}
                  offsetY={0}
                >
                  <SpringPressable
                    scaleTo={0.95}
                    onPress={() => router.push(`/viewer/${doc.id}`)}
                    style={[
                      styles.pinnedCard,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View style={styles.pinnedCardTop}>
                      <View style={styles.pinnedTitleRow}>
                        <FileTypeIcon category={doc.category} color={theme.text} size={15} />
                        <Text
                          numberOfLines={2}
                          style={[styles.pinnedTitle, { color: theme.text }]}
                        >
                          {cleanTitleWithoutExt(doc.displayName)}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => void toggleDocFavorite(doc.id)}
                        hitSlop={10}
                        style={styles.pinTopBtn}
                      >
                        <Pin size={12} color={theme.text} fill={theme.text} />
                      </TouchableOpacity>
                    </View>

                    <View style={styles.pinnedCardBottom}>
                      <Text style={[styles.pinnedDateText, { color: theme.textMuted }]}>
                        {formatShortDate(doc.lastOpenedAt ?? doc.modifiedAt)}
                      </Text>
                      <Text style={[styles.pinnedExtText, { color: theme.textMuted }]}>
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

      {/* Folders Strip (Extracted ZIP folders & Collections on Dashboard) */}
      {isDashboardView && collections.length > 0 && (
        <View style={styles.foldersSection}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
              FOLDERS
            </Text>
            <Text style={[styles.sectionCount, { color: theme.textMuted }]}>
              {collections.length}
            </Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.foldersScroll}
          >
            {collections.map((col) => {
              const count = (collectionDocsMap[col.id] ?? []).length;
              return (
                <SpringPressable
                  key={col.id}
                  scaleTo={0.95}
                  onPress={() => setActiveCollection(col.id)}
                  style={[
                    styles.folderPill,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <Folder size={15} color={theme.text} />
                  <Text
                    numberOfLines={1}
                    style={[styles.folderPillTitle, { color: theme.text }]}
                  >
                    {col.name}
                  </Text>
                  <Text style={[styles.folderPillCount, { color: theme.textMuted }]}>
                    {count}
                  </Text>
                </SpringPressable>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* Main Section Header */}
      {isDashboardView ? (
        <View style={styles.recentsHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
              RECENT · {recentsWindowDays}D
            </Text>
            {recentDocuments.length > 0 && (
              <Text style={[styles.sectionCount, { color: theme.textMuted }]}>
                {recentDocuments.length}
              </Text>
            )}
          </View>
          {recentDocuments.length > 0 && (
            <TouchableOpacity
              hitSlop={8}
              onPress={() =>
                showDialog(
                  'Clear Recent',
                  'Remove all items from Recent? Your files stay safely in your library.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Clear All',
                      onPress: () => void clearAllRecents(),
                    },
                  ]
                )
              }
            >
              <Text style={[styles.clearActionText, { color: theme.textMuted }]}>
                Clear All
              </Text>
            </TouchableOpacity>
          )}
        </View>
      ) : activeCategory === 'edits' && !searchQuery.trim() && editsCount > 0 ? (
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
                  {
                    text: 'Clear List',
                    onPress: () => void clearExportsView(),
                  },
                ]
              )
            }
          >
            <Text style={[styles.clearActionText, { color: theme.textMuted }]}>
              Clear All
            </Text>
          </TouchableOpacity>
        </View>
      ) : Boolean(searchQuery.trim()) ? (
        <View style={styles.recentsHeader}>
          <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
            SEARCH RESULTS
          </Text>
          <Text style={[styles.sectionCount, { color: theme.textMuted }]}>
            {listDocuments.length}
          </Text>
        </View>
      ) : null}

      {/* Document List */}
      <View style={{ flex: 1, paddingHorizontal: 16 }}>
        {listDocuments.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              {isDashboardView
                ? 'Nothing opened recently'
                : 'No files here yet'}
            </Text>
            <Text style={[styles.emptySub, { color: theme.textMuted }]}>
              {isDashboardView
                ? `Files opened in the last ${recentsWindowDays} days appear here. Use the menu to browse all categories.`
                : 'Tap + to import files or create a note.'}
            </Text>
            {isDashboardView && (
              <TouchableOpacity
                onPress={() => setDrawerOpen(true)}
                style={[
                  styles.browseBtn,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <Menu size={15} color={theme.text} />
                <Text style={{ color: theme.text, fontSize: 13, fontWeight: '700' }}>
                  Browse Files
                </Text>
              </TouchableOpacity>
            )}
          </View>
        ) : isDashboardView ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 96, paddingTop: 2 }}
          >
            {groupedRecents.map((group) => (
              <View key={group.category} style={styles.recentGroup}>
                <View style={styles.recentGroupHeader}>
                  <Text style={[styles.recentGroupTitle, { color: theme.textMuted }]}>
                    {group.label.toUpperCase()}
                  </Text>
                  <View style={[styles.groupHairline, { backgroundColor: theme.border }]} />
                </View>
                {group.items.map((item) => renderRecentRow(item))}
              </View>
            ))}
          </ScrollView>
        ) : (
          <FlashList
            data={listDocuments}
            keyExtractor={(item) => item.id}
            renderItem={renderDocRow}
            contentContainerStyle={{ paddingBottom: 90, paddingTop: 4 }}
          />
        )}
      </View>

      {/* Quick Pinned Tools FAB */}
      <SpringPressable
        scaleTo={0.9}
        style={[styles.fab, { backgroundColor: theme.accent }]}
        onPress={() => setCreateOpen(true)}
      >
        <Animated.View style={fabIconStyle}>
          <Zap size={22} color={theme.accentText} />
        </Animated.View>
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
        onOpenStorage={() => router.push('/storage' as any)}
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
    paddingVertical: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  menuBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: { fontSize: 20, fontWeight: '800' },
  brandSub: { fontSize: 11, marginTop: 2 },
  headerActions: { flexDirection: 'row', gap: 8 },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  searchRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 10,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14 },
  favFilterBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryScroll: { paddingHorizontal: 16, gap: 8, alignItems: 'center' },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
  },
  pinnedSection: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12 },
  foldersSection: { paddingHorizontal: 16, paddingBottom: 12 },
  foldersScroll: { gap: 8 },
  folderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
    borderWidth: 1,
    maxWidth: 190,
  },
  folderPillTitle: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  folderPillCount: {
    fontSize: 11,
    fontWeight: '700',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  recentsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 6,
  },
  sectionLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  sectionCount: { fontSize: 11, fontWeight: '700' },
  clearActionText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
  recentGroup: { marginBottom: 16 },
  recentGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  recentGroupTitle: { fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  groupHairline: { flex: 1, height: 1, opacity: 0.6 },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 7,
    gap: 11,
  },
  recentIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentRowTitle: { fontSize: 14, fontWeight: '700', letterSpacing: -0.1 },
  pinnedScroll: { gap: 10, paddingRight: 6 },
  pinnedCard: {
    width: 176,
    height: 92,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'space-between',
  },
  pinnedCardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 6,
  },
  pinnedTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
  },
  pinnedTitle: { flex: 1, fontSize: 13, fontWeight: '700', lineHeight: 18 },
  pinTopBtn: { paddingTop: 2 },
  pinnedCardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pinnedDateText: { fontSize: 10, fontWeight: '500' },
  pinnedExtText: { fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  emptyPinBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  browseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 16,
  },
  docCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 8,
    gap: 12,
  },
  extBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  extText: { fontSize: 11, fontWeight: '800' },
  docInfo: { flex: 1 },
  docTitle: { fontSize: 14, fontWeight: '700' },
  docMeta: { fontSize: 11, marginTop: 3 },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  iconBtn: { padding: 6 },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  emptyTitle: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  emptySub: { fontSize: 13, textAlign: 'center', marginTop: 8, lineHeight: 20 },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  renameModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.68)',
    justifyContent: 'flex-start',
    paddingTop: 110,
    paddingHorizontal: 22,
  },
  centerModalCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 20,
    gap: 14,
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
  modalInput: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  kindGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kindChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  createSubmit: {
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  importAltBtn: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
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
