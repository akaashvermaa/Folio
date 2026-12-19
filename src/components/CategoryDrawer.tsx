import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  Folder,
  FolderCheck,
  FolderUp,
  HardDrive,
  Home,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react-native';
import { showDialog } from '../store/useDialogStore';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  cleanTitleWithoutExt,
  formatFileSize,
} from '../services/fileCategorizer';
import {
  CollectionRecord,
  DocumentCategory,
  DocumentRecord,
} from '../types/document';
import { ThemeColors } from '../theme/colors';
import { FileTypeIcon } from './FileTypeIcon';
import { FadeSlideIn, SpringPressable } from './Motion';

const DRAWER_WIDTH = 304;

interface Props {
  visible: boolean;
  activeCategory: DocumentCategory | 'all' | 'edits';
  categoryCounts: Record<DocumentCategory | 'all', number>;
  editsCount: number;
  collections: CollectionRecord[];
  collectionDocsMap: Record<string, DocumentRecord[]>;
  allDocuments: DocumentRecord[];
  theme: ThemeColors;
  onSelectCategory: (cat: DocumentCategory | 'all' | 'edits') => void;
  onSelectCollection?: (collectionId: string) => void;
  onOpenStorage?: () => void;
  onImportFiles?: () => void;
  onCreateNote?: () => void;
  onOpenDocument: (docId: string) => void;
  onCreateCollection: (name: string) => Promise<CollectionRecord>;
  onDeleteCollection: (id: string) => Promise<void>;
  onToggleDocInCollection: (
    docId: string,
    collectionId: string,
    isCurrentlyIn: boolean
  ) => Promise<void>;
  onClose: () => void;
}

export function CategoryDrawer({
  visible,
  activeCategory,
  categoryCounts,
  editsCount,
  collections,
  collectionDocsMap,
  allDocuments,
  theme,
  onSelectCategory,
  onSelectCollection,
  onOpenStorage,
  onImportFiles,
  onCreateNote,
  onOpenDocument,
  onCreateCollection,
  onDeleteCollection,
  onToggleDocInCollection,
  onClose,
}: Props) {
  const translateX = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const [rendered, setRendered] = useState(visible);

  // Collections dropdown, filter & inline create state
  const [creatingCol, setCreatingCol] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [drawerFilter, setDrawerFilter] = useState('');
  const [expandedColIds, setExpandedColIds] = useState<Record<string, boolean>>({});
  const [pickerColId, setPickerColId] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');

  const totalBytes = useMemo(
    () => allDocuments.reduce((sum, d) => sum + Math.max(0, d.sizeBytes), 0),
    [allDocuments]
  );

  useEffect(() => {
    if (visible) {
      setRendered(true);
      Animated.parallel([
        Animated.spring(translateX, {
          toValue: 0,
          speed: 22,
          bounciness: 3,
          useNativeDriver: true,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: 210,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(translateX, {
          toValue: -DRAWER_WIDTH,
          duration: 190,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) {
          setRendered(false);
          setDrawerFilter('');
        }
      });
    }
  }, [visible, translateX, backdropOpacity]);

  if (!rendered) return null;

  const handleCreateCollection = async () => {
    const trimmed = newColName.trim();
    if (!trimmed) return;
    try {
      const created = await onCreateCollection(trimmed);
      setNewColName('');
      setCreatingCol(false);
      setExpandedColIds((prev) => ({ ...prev, [created.id]: true }));
    } catch {
      showDialog('Folder Exists', 'A folder with that name already exists.');
    }
  };

  const toggleExpand = (colId: string) => {
    setExpandedColIds((prev) => ({ ...prev, [colId]: !prev[colId] }));
  };

  const confirmDeleteCollection = (col: CollectionRecord) => {
    showDialog(
      'Delete Folder',
      `Remove "${col.name}"? Your files stay untouched.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void onDeleteCollection(col.id),
        },
      ]
    );
  };

  const filterLower = drawerFilter.trim().toLowerCase();
  const visibleCollections = filterLower
    ? collections.filter((c) => c.name.toLowerCase().includes(filterLower))
    : collections;

  const pickerCollection = collections.find((c) => c.id === pickerColId) ?? null;
  const pickerDocIds = new Set(
    (pickerColId ? collectionDocsMap[pickerColId] ?? [] : []).map((d) => d.id)
  );
  const filteredPickerDocs = allDocuments.filter((doc) => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      cleanTitleWithoutExt(doc.displayName).toLowerCase().includes(q) ||
      doc.extension.toLowerCase().includes(q)
    );
  });

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>

      <Animated.View
        style={[
          styles.drawer,
          {
            width: DRAWER_WIDTH,
            backgroundColor: theme.bg,
            borderRightColor: theme.border,
            transform: [{ translateX }],
          },
        ]}
      >
        <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
          {/* Editorial Header */}
          <View style={styles.header}>
            <View>
              <Text style={[styles.headerTitle, { color: theme.text }]}>Folio</Text>
              <Text style={[styles.headerSub, { color: theme.textMuted }]}>
                {categoryCounts.all ?? 0} files · {formatFileSize(totalBytes)}
              </Text>
            </View>
            <SpringPressable
              scaleTo={0.9}
              onPress={onClose}
              style={[
                styles.closeCircle,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <X size={16} color={theme.text} />
            </SpringPressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
          >
            {/* 3-Tile Bento Quick Navigation */}
            <View style={styles.bentoRow}>
              <SpringPressable
                scaleTo={0.95}
                onPress={() => {
                  onSelectCategory('all');
                  onClose();
                }}
                style={[
                  styles.bentoTile,
                  {
                    backgroundColor:
                      activeCategory === 'all' ? theme.accent : theme.surface,
                    borderColor:
                      activeCategory === 'all' ? theme.accent : theme.border,
                  },
                ]}
              >
                <Home
                  size={16}
                  color={activeCategory === 'all' ? theme.accentText : theme.text}
                />
                <Text
                  style={[
                    styles.bentoLabel,
                    { color: activeCategory === 'all' ? theme.accentText : theme.text },
                  ]}
                >
                  Home
                </Text>
                <Text
                  style={[
                    styles.bentoMeta,
                    {
                      color:
                        activeCategory === 'all' ? theme.accentText : theme.textMuted,
                    },
                  ]}
                >
                  {categoryCounts.all ?? 0}
                </Text>
              </SpringPressable>

              <SpringPressable
                scaleTo={0.95}
                onPress={() => {
                  onSelectCategory('edits');
                  onClose();
                }}
                style={[
                  styles.bentoTile,
                  {
                    backgroundColor:
                      activeCategory === 'edits' ? theme.accent : theme.surface,
                    borderColor:
                      activeCategory === 'edits' ? theme.accent : theme.border,
                  },
                ]}
              >
                <FolderCheck
                  size={16}
                  color={activeCategory === 'edits' ? theme.accentText : theme.text}
                />
                <Text
                  style={[
                    styles.bentoLabel,
                    { color: activeCategory === 'edits' ? theme.accentText : theme.text },
                  ]}
                >
                  Exports
                </Text>
                <Text
                  style={[
                    styles.bentoMeta,
                    {
                      color:
                        activeCategory === 'edits' ? theme.accentText : theme.textMuted,
                    },
                  ]}
                >
                  {editsCount}
                </Text>
              </SpringPressable>

              {onOpenStorage && (
                <SpringPressable
                  scaleTo={0.95}
                  onPress={() => {
                    onClose();
                    onOpenStorage();
                  }}
                  style={[
                    styles.bentoTile,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <HardDrive size={16} color={theme.text} />
                  <Text style={[styles.bentoLabel, { color: theme.text }]}>Storage</Text>
                  <Text numberOfLines={1} style={[styles.bentoMeta, { color: theme.textMuted }]}>
                    {formatFileSize(totalBytes)}
                  </Text>
                </SpringPressable>
              )}
            </View>

            {/* 2-Column Monochrome Category Grid */}
            <Text style={[styles.sectionHeading, { color: theme.textMuted }]}>
              CATEGORIES
            </Text>
            <View style={styles.catGrid}>
              {CATEGORY_ORDER.map((cat) => {
                const active = activeCategory === cat;
                const count = categoryCounts[cat] ?? 0;
                return (
                  <SpringPressable
                    key={cat}
                    scaleTo={0.95}
                    onPress={() => {
                      onSelectCategory(cat);
                      onClose();
                    }}
                    style={[
                      styles.catTile,
                      {
                        backgroundColor: active ? theme.accent : theme.surface,
                        borderColor: active ? theme.accent : theme.border,
                      },
                    ]}
                  >
                    <View style={styles.catTileLeft}>
                      <FileTypeIcon
                        category={cat}
                        color={active ? theme.accentText : theme.text}
                        size={15}
                      />
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.catTileLabel,
                          { color: active ? theme.accentText : theme.text },
                        ]}
                      >
                        {CATEGORY_META[cat].shortLabel}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.catTileCount,
                        { color: active ? theme.accentText : theme.textMuted },
                      ]}
                    >
                      {count}
                    </Text>
                  </SpringPressable>
                );
              })}
            </View>

            {/* Collections & Extracted Folders */}
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionHeading, { color: theme.textMuted, marginTop: 0, marginBottom: 0 }]}>
                FOLDERS
              </Text>
              <SpringPressable
                scaleTo={0.92}
                onPress={() => setCreatingCol((v) => !v)}
                style={[
                  styles.newFolderPill,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <Plus size={12} color={theme.text} />
                <Text style={{ color: theme.text, fontSize: 11, fontWeight: '700' }}>
                  New
                </Text>
              </SpringPressable>
            </View>

            {creatingCol && (
              <FadeSlideIn index={0} offsetY={6} style={styles.inlineCreateRow}>
                <TextInput
                  value={newColName}
                  onChangeText={setNewColName}
                  onSubmitEditing={handleCreateCollection}
                  placeholder="Folder name…"
                  placeholderTextColor={theme.textMuted}
                  autoFocus
                  style={[
                    styles.inlineInput,
                    {
                      backgroundColor: theme.surface,
                      color: theme.text,
                      borderColor: theme.border,
                    },
                  ]}
                />
                <TouchableOpacity
                  onPress={handleCreateCollection}
                  style={[styles.inlineSaveBtn, { backgroundColor: theme.accent }]}
                >
                  <Check size={15} color={theme.accentText} />
                </TouchableOpacity>
              </FadeSlideIn>
            )}

            {collections.length > 4 && (
              <View
                style={[
                  styles.miniSearchBox,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <Search size={13} color={theme.textMuted} />
                <TextInput
                  value={drawerFilter}
                  onChangeText={setDrawerFilter}
                  placeholder="Filter folders…"
                  placeholderTextColor={theme.textMuted}
                  style={[styles.miniSearchInput, { color: theme.text }]}
                />
                {Boolean(drawerFilter) && (
                  <TouchableOpacity onPress={() => setDrawerFilter('')}>
                    <X size={13} color={theme.textMuted} />
                  </TouchableOpacity>
                )}
              </View>
            )}

            {visibleCollections.length === 0 && !creatingCol ? (
              <View
                style={[
                  styles.emptyFolderBox,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <Folder size={14} color={theme.textMuted} />
                <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                  {collections.length === 0
                    ? 'Tap + New to create a folder'
                    : 'No matching folders'}
                </Text>
              </View>
            ) : (
              <View
                style={[
                  styles.folderCardGroup,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                {visibleCollections.map((col, idx) => {
                  const expanded = Boolean(expandedColIds[col.id]);
                  const colDocs = collectionDocsMap[col.id] ?? [];
                  const isLast = idx === visibleCollections.length - 1;
                  return (
                    <View
                      key={col.id}
                      style={[
                        !isLast && {
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: theme.border,
                        },
                      ]}
                    >
                      <TouchableOpacity
                        onPress={() => toggleExpand(col.id)}
                        onLongPress={() => confirmDeleteCollection(col)}
                        style={styles.colRow}
                      >
                        <View style={styles.navLeft}>
                          {expanded ? (
                            <ChevronDown size={14} color={theme.textMuted} />
                          ) : (
                            <ChevronRight size={14} color={theme.textMuted} />
                          )}
                          <Folder size={15} color={theme.text} />
                          <Text
                            numberOfLines={1}
                            style={[styles.colName, { color: theme.text }]}
                          >
                            {col.name}
                          </Text>
                        </View>
                        <View style={styles.colRight}>
                          <Text style={[styles.colCount, { color: theme.textMuted }]}>
                            {colDocs.length}
                          </Text>
                          {onSelectCollection && (
                            <TouchableOpacity
                              onPress={() => {
                                onSelectCollection(col.id);
                                onClose();
                              }}
                              hitSlop={8}
                              style={styles.colIconBtn}
                            >
                              <ArrowUpRight size={14} color={theme.textMuted} />
                            </TouchableOpacity>
                          )}
                          <TouchableOpacity
                            onPress={() => setPickerColId(col.id)}
                            hitSlop={8}
                            style={styles.colIconBtn}
                          >
                            <Plus size={14} color={theme.textMuted} />
                          </TouchableOpacity>
                        </View>
                      </TouchableOpacity>

                      {expanded && (
                        <FadeSlideIn
                          index={0}
                          offsetY={4}
                          style={[
                            styles.dropdownList,
                            { borderLeftColor: theme.border },
                          ]}
                        >
                          {colDocs.length === 0 ? (
                            <TouchableOpacity
                              onPress={() => setPickerColId(col.id)}
                              style={styles.dropdownEmptyBtn}
                            >
                              <Plus size={12} color={theme.textMuted} />
                              <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                                Add files
                              </Text>
                            </TouchableOpacity>
                          ) : (
                            <>
                              {colDocs.map((doc) => (
                                <TouchableOpacity
                                  key={doc.id}
                                  onPress={() => {
                                    onClose();
                                    onOpenDocument(doc.id);
                                  }}
                                  style={styles.dropdownItem}
                                >
                                  <FileTypeIcon
                                    category={doc.category}
                                    color={theme.textMuted}
                                    size={13}
                                  />
                                  <Text
                                    numberOfLines={1}
                                    style={[styles.dropdownItemText, { color: theme.text }]}
                                  >
                                    {cleanTitleWithoutExt(doc.displayName)}
                                  </Text>
                                  <Text style={[styles.dropdownExt, { color: theme.textMuted }]}>
                                    {doc.extension.slice(0, 4).toUpperCase()}
                                  </Text>
                                </TouchableOpacity>
                              ))}
                              <View style={styles.dropdownFooter}>
                                <TouchableOpacity
                                  onPress={() => setPickerColId(col.id)}
                                  style={styles.dropdownAction}
                                >
                                  <Plus size={12} color={theme.textMuted} />
                                  <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                                    Add files
                                  </Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  onPress={() => confirmDeleteCollection(col)}
                                  style={styles.dropdownAction}
                                >
                                  <Trash2 size={12} color={theme.textMuted} />
                                </TouchableOpacity>
                              </View>
                            </>
                          )}
                        </FadeSlideIn>
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </ScrollView>

          {/* Quick Actions Footer */}
          {(onImportFiles || onCreateNote) && (
            <View style={[styles.footerBar, { borderTopColor: theme.border }]}>
              {onCreateNote && (
                <SpringPressable
                  scaleTo={0.95}
                  onPress={() => {
                    onClose();
                    onCreateNote();
                  }}
                  style={[
                    styles.footerBtn,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <FilePlus2 size={14} color={theme.text} />
                  <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
                    New Note
                  </Text>
                </SpringPressable>
              )}
              {onImportFiles && (
                <SpringPressable
                  scaleTo={0.95}
                  onPress={() => {
                    onClose();
                    onImportFiles();
                  }}
                  style={[
                    styles.footerBtn,
                    { backgroundColor: theme.accent, borderColor: theme.accent },
                  ]}
                >
                  <FolderUp size={14} color={theme.accentText} />
                  <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                    Import
                  </Text>
                </SpringPressable>
              )}
            </View>
          )}
        </SafeAreaView>
      </Animated.View>

      {/* Add Files to Folder Checklist Modal */}
      <Modal visible={Boolean(pickerCollection)} transparent animationType="slide">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'padding'}
          style={styles.modalBackdrop}
        >
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.bg, borderColor: theme.border },
            ]}
          >
            <View style={[styles.modalHeader, { borderBottomColor: theme.border }]}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                Add to {pickerCollection?.name}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setPickerColId(null);
                  setPickerSearch('');
                }}
              >
                <X size={20} color={theme.text} />
              </TouchableOpacity>
            </View>
            <View
              style={[
                styles.pickerSearchBox,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <Search size={15} color={theme.textMuted} />
              <TextInput
                value={pickerSearch}
                onChangeText={setPickerSearch}
                placeholder="Search files by name or type…"
                placeholderTextColor={theme.textMuted}
                style={[styles.pickerSearchInput, { color: theme.text }]}
              />
              {Boolean(pickerSearch) && (
                <TouchableOpacity onPress={() => setPickerSearch('')}>
                  <X size={15} color={theme.textMuted} />
                </TouchableOpacity>
              )}
            </View>
            <ScrollView style={{ maxHeight: 340 }} keyboardShouldPersistTaps="handled">
              {filteredPickerDocs.length === 0 ? (
                <Text style={{ color: theme.textMuted, padding: 20, textAlign: 'center' }}>
                  {allDocuments.length === 0 ? 'No files imported yet.' : 'No matching files.'}
                </Text>
              ) : (
                filteredPickerDocs.map((doc) => {
                  const selected = pickerDocIds.has(doc.id);
                  return (
                    <TouchableOpacity
                      key={doc.id}
                      onPress={() =>
                        pickerCollection &&
                        void onToggleDocInCollection(doc.id, pickerCollection.id, selected)
                      }
                      style={[styles.pickerRow, { borderBottomColor: theme.border }]}
                    >
                      <FileTypeIcon category={doc.category} color={theme.text} size={16} />
                      <Text
                        numberOfLines={1}
                        style={{ flex: 1, color: theme.text, fontSize: 14, fontWeight: '600' }}
                      >
                        {cleanTitleWithoutExt(doc.displayName)}
                      </Text>
                      <View
                        style={[
                          styles.checkbox,
                          {
                            backgroundColor: selected ? theme.accent : 'transparent',
                            borderColor: selected ? theme.accent : theme.border,
                          },
                        ]}
                      >
                        {selected && <Check size={13} color={theme.accentText} />}
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
            <TouchableOpacity
              onPress={() => {
                setPickerColId(null);
                setPickerSearch('');
              }}
              style={[styles.doneBtn, { backgroundColor: theme.accent }]}
            >
              <Text style={{ color: theme.accentText, fontWeight: '700', fontSize: 14 }}>
                Done
              </Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
    zIndex: 50,
  },
  drawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRightWidth: 1,
    borderTopRightRadius: 24,
    borderBottomRightRadius: 24,
    overflow: 'hidden',
    zIndex: 60,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 10,
  },
  headerTitle: {
    fontSize: 23,
    fontWeight: '800',
    letterSpacing: -0.7,
    lineHeight: 26,
  },
  headerSub: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  closeCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: 24,
  },
  bentoRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 18,
  },
  bentoTile: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 4,
  },
  bentoLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  bentoMeta: {
    fontSize: 10,
    fontWeight: '700',
  },
  sectionHeading: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    paddingHorizontal: 2,
    marginBottom: 8,
  },
  catGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginBottom: 18,
  },
  catTile: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  catTileLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  catTileLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  catTileCount: {
    fontSize: 11,
    fontWeight: '700',
    marginLeft: 4,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  newFolderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  inlineCreateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  inlineInput: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    fontSize: 13,
  },
  inlineSaveBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    marginBottom: 8,
  },
  miniSearchInput: {
    flex: 1,
    fontSize: 12.5,
  },
  emptyFolderBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  folderCardGroup: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  colRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingHorizontal: 11,
  },
  navLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  colName: {
    fontSize: 13.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  colRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  colCount: {
    fontSize: 11,
    fontWeight: '700',
    marginRight: 2,
  },
  colIconBtn: {
    padding: 4,
  },
  dropdownList: {
    marginLeft: 20,
    marginRight: 10,
    paddingLeft: 10,
    borderLeftWidth: 1,
    paddingBottom: 8,
    gap: 2,
  },
  dropdownEmptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  dropdownItemText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
  },
  dropdownExt: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  dropdownFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
  },
  dropdownAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 3,
  },
  footerBar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerBtn: {
    flex: 1,
    height: 38,
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  modalTitle: { fontSize: 16, fontWeight: '800' },
  pickerSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 11,
  },
  pickerSearchInput: {
    flex: 1,
    fontSize: 13,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBtn: {
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
});
