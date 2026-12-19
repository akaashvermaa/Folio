import React, { useEffect, useRef, useState } from 'react';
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
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderCheck,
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
} from '../services/fileCategorizer';
import {
  CollectionRecord,
  DocumentCategory,
  DocumentRecord,
} from '../types/document';
import { ThemeColors } from '../theme/colors';
import { FileTypeIcon } from './FileTypeIcon';
import { FadeSlideIn } from './Motion';

const DRAWER_WIDTH = 285;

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
  onOpenStorage?: () => void;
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
  onOpenStorage,
  onOpenDocument,
  onCreateCollection,
  onDeleteCollection,
  onToggleDocInCollection,
  onClose,
}: Props) {
  const translateX = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const [rendered, setRendered] = useState(visible);

  // Collections dropdown & inline create state
  const [creatingCol, setCreatingCol] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [expandedColIds, setExpandedColIds] = useState<Record<string, boolean>>({});
  const [pickerColId, setPickerColId] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');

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
        if (finished) setRendered(false);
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
      showDialog('Collection Exists', 'A collection with that name already exists.');
    }
  };

  const toggleExpand = (colId: string) => {
    setExpandedColIds((prev) => ({ ...prev, [colId]: !prev[colId] }));
  };

  const confirmDeleteCollection = (col: CollectionRecord) => {
    showDialog(
      'Delete Collection',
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
          <View style={[styles.header, { borderBottomColor: theme.border }]}>
            <Text style={[styles.headerTitle, { color: theme.text }]}>Folio</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={20} color={theme.text} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.list}>
            {/* Dashboard */}
            <TouchableOpacity
              onPress={() => {
                onSelectCategory('all');
                onClose();
              }}
              style={[
                styles.navItem,
                {
                  backgroundColor:
                    activeCategory === 'all' ? theme.accent : 'transparent',
                },
              ]}
            >
              <View style={styles.navLeft}>
                <Home
                  size={17}
                  color={activeCategory === 'all' ? theme.accentText : theme.text}
                />
                <Text
                  style={[
                    styles.navLabel,
                    { color: activeCategory === 'all' ? theme.accentText : theme.text },
                  ]}
                >
                  Dashboard
                </Text>
              </View>
              <Text
                style={[
                  styles.navCount,
                  {
                    color:
                      activeCategory === 'all' ? theme.accentText : theme.textMuted,
                  },
                ]}
              >
                {categoryCounts.all ?? 0}
              </Text>
            </TouchableOpacity>

            {/* Exports (all merged, compressed, converted, and edited outputs) */}
            <TouchableOpacity
              onPress={() => {
                onSelectCategory('edits');
                onClose();
              }}
              style={[
                styles.navItem,
                {
                  backgroundColor:
                    activeCategory === 'edits' ? theme.accent : 'transparent',
                },
              ]}
            >
              <View style={styles.navLeft}>
                <FolderCheck
                  size={17}
                  color={activeCategory === 'edits' ? theme.accentText : theme.text}
                />
                <Text
                  style={[
                    styles.navLabel,
                    { color: activeCategory === 'edits' ? theme.accentText : theme.text },
                  ]}
                >
                  Exports
                </Text>
              </View>
              <Text
                style={[
                  styles.navCount,
                  {
                    color:
                      activeCategory === 'edits' ? theme.accentText : theme.textMuted,
                  },
                ]}
              >
                {editsCount}
              </Text>
            </TouchableOpacity>

            {/* Storage & Duplicates */}
            {onOpenStorage && (
              <TouchableOpacity
                onPress={() => {
                  onClose();
                  onOpenStorage();
                }}
                style={[styles.navItem, { backgroundColor: 'transparent' }]}
              >
                <View style={styles.navLeft}>
                  <HardDrive size={17} color={theme.text} />
                  <Text style={[styles.navLabel, { color: theme.text }]}>
                    Storage & Duplicates
                  </Text>
                </View>
              </TouchableOpacity>
            )}

            <View style={[styles.divider, { backgroundColor: theme.border }]} />

            {/* Categories */}
            <Text style={[styles.sectionHeading, { color: theme.textMuted }]}>
              CATEGORIES
            </Text>
            {CATEGORY_ORDER.map((cat) => {
              const active = activeCategory === cat;
              const count = categoryCounts[cat] ?? 0;
              return (
                <TouchableOpacity
                  key={cat}
                  onPress={() => {
                    onSelectCategory(cat);
                    onClose();
                  }}
                  style={[
                    styles.navItem,
                    { backgroundColor: active ? theme.accent : 'transparent' },
                  ]}
                >
                  <View style={styles.navLeft}>
                    <FileTypeIcon
                      category={cat}
                      color={active ? theme.accentText : theme.text}
                      size={17}
                    />
                    <Text
                      style={[
                        styles.navLabel,
                        { color: active ? theme.accentText : theme.text },
                      ]}
                    >
                      {CATEGORY_META[cat].shortLabel}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.navCount,
                      { color: active ? theme.accentText : theme.textMuted },
                    ]}
                  >
                    {count}
                  </Text>
                </TouchableOpacity>
              );
            })}

            <View style={[styles.divider, { backgroundColor: theme.border }]} />

            {/* Collections with inline + button & expandable dropdowns */}
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionHeading, { color: theme.textMuted }]}>
                COLLECTIONS
              </Text>
              <TouchableOpacity
                onPress={() => setCreatingCol((v) => !v)}
                hitSlop={8}
                style={[
                  styles.plusBtn,
                  { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                ]}
              >
                <Plus size={14} color={theme.text} />
              </TouchableOpacity>
            </View>

            {creatingCol && (
              <FadeSlideIn index={0} offsetY={6} style={styles.inlineCreateRow}>
                <TextInput
                  value={newColName}
                  onChangeText={setNewColName}
                  onSubmitEditing={handleCreateCollection}
                  placeholder="Collection name…"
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

            {collections.length === 0 && !creatingCol && (
              <Text style={[styles.emptyHint, { color: theme.textMuted }]}>
                Tap + to create a collection
              </Text>
            )}

            {collections.map((col) => {
              const expanded = Boolean(expandedColIds[col.id]);
              const colDocs = collectionDocsMap[col.id] ?? [];
              return (
                <View key={col.id} style={styles.colBlock}>
                  <TouchableOpacity
                    onPress={() => toggleExpand(col.id)}
                    onLongPress={() => confirmDeleteCollection(col)}
                    style={styles.colRow}
                  >
                    <View style={styles.navLeft}>
                      {expanded ? (
                        <ChevronDown size={15} color={theme.textMuted} />
                      ) : (
                        <ChevronRight size={15} color={theme.textMuted} />
                      )}
                      <Folder size={16} color={theme.text} />
                      <Text
                        numberOfLines={1}
                        style={[styles.navLabel, { color: theme.text, maxWidth: 145 }]}
                      >
                        {col.name}
                      </Text>
                    </View>
                    <View style={styles.colRight}>
                      <Text style={[styles.navCount, { color: theme.textMuted }]}>
                        {colDocs.length}
                      </Text>
                      <TouchableOpacity
                        onPress={() => setPickerColId(col.id)}
                        hitSlop={8}
                        style={styles.colAddIcon}
                      >
                        <Plus size={14} color={theme.textMuted} />
                      </TouchableOpacity>
                    </View>
                  </TouchableOpacity>

                  {expanded && (
                    <FadeSlideIn
                      index={0}
                      offsetY={6}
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
                          <Plus size={13} color={theme.textMuted} />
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
                                size={14}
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
          </ScrollView>
        </SafeAreaView>
      </Animated.View>

      {/* Add Files to Collection Checklist Modal */}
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
                      onPress={() => {
                        if (!pickerColId) return;
                        void onToggleDocInCollection(doc.id, pickerColId, selected);
                      }}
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
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    zIndex: 50,
  },
  drawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRightWidth: 1,
    zIndex: 60,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerTitle: { fontSize: 17, fontWeight: '800', letterSpacing: 0.2 },
  closeBtn: { padding: 4 },
  list: { padding: 12, gap: 3, paddingBottom: 40 },
  divider: { height: 1, marginVertical: 10 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    marginBottom: 6,
  },
  sectionHeading: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    paddingHorizontal: 8,
    marginBottom: 4,
  },
  plusBtn: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  navLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  navLabel: { fontSize: 14, fontWeight: '700' },
  navCount: { fontSize: 12, fontWeight: '700' },
  inlineCreateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 6,
    marginBottom: 8,
  },
  inlineInput: {
    flex: 1,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    fontSize: 13,
  },
  inlineSaveBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyHint: { fontSize: 12, paddingHorizontal: 12, paddingVertical: 6 },
  colBlock: { marginBottom: 2 },
  colRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 9,
    borderRadius: 8,
  },
  colRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  colAddIcon: { padding: 2 },
  dropdownList: {
    marginLeft: 18,
    paddingLeft: 12,
    borderLeftWidth: 1,
    gap: 4,
    marginBottom: 6,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    paddingRight: 6,
  },
  dropdownItemText: { flex: 1, fontSize: 13, fontWeight: '500' },
  dropdownExt: { fontSize: 9, fontWeight: '700', letterSpacing: 0.5 },
  dropdownEmptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  dropdownFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    paddingBottom: 2,
    paddingRight: 6,
  },
  dropdownAction: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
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
    gap: 12,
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
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
  },
  pickerSearchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: 0.5,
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
  },
});
