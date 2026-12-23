import { create } from 'zustand';
import {
  CollectionRecord,
  DocumentCategory,
  DocumentRecord,
  ScanResult,
  TagRecord,
} from '../types/document';
import {
  addDocumentToCollection,
  batchSetFavorite,
  clearAllDocumentRecents,
  clearDocumentRecent,
  clearExportsFromView,
  createCollection,
  createTag,
  deleteCollection,
  deleteDocumentRecordsBatch,
  getAllDocuments,
  getCategoryCounts,
  getCollectionDocumentsMap,
  getCollections,
  getDocumentById,
  getExpiredTrashedDocuments,
  getMetaValue,
  getTags,
  getTrashedDocuments,
  removeDocumentFromCollection,
  renameDocumentRecord,
  restoreDocumentRecords,
  searchDocuments,
  setMetaValue,
  softDeleteDocumentRecords,
  toggleFavorite,
} from '../db/repository';
import { showToast } from './useToastStore';
import {
  deleteManagedFileIfOwned,
  grantAndScanAndroidFolder,
  importDocumentsViaPicker,
  renameManagedFileIfOwned,
  runIncrementalScan,
} from '../services/fileScanner';

import {
  DEFAULT_PINNED_TOOLS,
  ToolId,
} from '../constants/toolsCatalog';

export type PdfQualityMode = 'eco' | 'balanced' | 'sharp';
export type RecentsWindowDays = 3 | 7 | 14 | 30;

interface DocumentStoreState {
  documents: DocumentRecord[];
  allDocuments: DocumentRecord[];
  pinnedDocuments: DocumentRecord[];
  recentDocuments: DocumentRecord[];
  trashedDocuments: DocumentRecord[];
  ignoredDuplicateIds: string[];
  collections: CollectionRecord[];
  collectionDocsMap: Record<string, DocumentRecord[]>;
  tags: TagRecord[];
  categoryCounts: Record<DocumentCategory | 'all', number>;
  activeCategory: DocumentCategory | 'all' | 'edits';
  activeCollectionId: string | null;
  activeTagId: string | null;
  searchQuery: string;
  sortBy: 'modified' | 'opened' | 'name' | 'size';
  favoritesOnly: boolean;
  isLoading: boolean;
  isScanning: boolean;
  lastScanResult: ScanResult | null;
  darkMode: boolean;
  recentsWindowDays: RecentsWindowDays;
  pdfQuality: PdfQualityMode;
  pinnedToolIds: ToolId[];

  hydrate: () => Promise<void>;
  refreshDocuments: () => Promise<void>;
  refreshVisibleListOnly: () => Promise<void>;
  setCategory: (category: DocumentCategory | 'all' | 'edits') => void;
  setSearchQuery: (query: string) => void;
  setSortBy: (sort: 'modified' | 'opened' | 'name' | 'size') => void;
  setFavoritesOnly: (val: boolean) => void;
  setActiveCollection: (collectionId: string | null) => void;
  setActiveTag: (tagId: string | null) => void;
  toggleDarkMode: () => void;
  setRecentsWindowDays: (days: RecentsWindowDays) => Promise<void>;
  setPdfQuality: (mode: PdfQualityMode) => Promise<void>;
  togglePinnedTool: (toolId: ToolId) => Promise<void>;

  importFiles: () => Promise<DocumentRecord[]>;
  scanDevice: () => Promise<ScanResult>;
  addAndroidFolderAndScan: () => Promise<ScanResult>;
  toggleDocFavorite: (id: string) => Promise<void>;
  removeFromRecents: (id: string) => Promise<void>;
  clearAllRecents: () => Promise<void>;
  clearExportsView: () => Promise<void>;
  renameDoc: (id: string, newName: string) => Promise<DocumentRecord | null>;
  deleteDoc: (id: string) => Promise<void>;
  deleteDocs: (ids: string[]) => Promise<void>;
  restoreDocs: (ids: string[]) => Promise<void>;
  permanentlyDeleteDocs: (ids: string[]) => Promise<void>;
  emptyTrash: () => Promise<void>;
  ignoreDuplicateGroup: (groupId: string) => Promise<void>;
  clearIgnoredDuplicates: () => Promise<void>;
  batchPinDocs: (ids: string[], favorite?: boolean) => Promise<void>;
  batchAssignToCollection: (ids: string[], collectionId: string) => Promise<void>;
  addCollection: (name: string, color?: string) => Promise<CollectionRecord>;
  removeCollection: (id: string) => Promise<void>;
  assignDocToCollection: (documentId: string, collectionId: string) => Promise<void>;
  unassignDocFromCollection: (documentId: string, collectionId: string) => Promise<void>;
  addTag: (name: string, color?: string) => Promise<TagRecord>;
}

let visibleRefreshSeq = 0;

export const useDocumentStore = create<DocumentStoreState>((set, get) => ({
  documents: [],
  allDocuments: [],
  pinnedDocuments: [],
  recentDocuments: [],
  trashedDocuments: [],
  ignoredDuplicateIds: [],
  collections: [],
  collectionDocsMap: {},
  tags: [],
  categoryCounts: {
    all: 0,
    pdf: 0,
    doc: 0,
    sheet: 0,
    slide: 0,
    text: 0,
    archive: 0,
    image: 0,
    other: 0,
  },
  activeCategory: 'all',
  activeCollectionId: null,
  activeTagId: null,
  searchQuery: '',
  sortBy: 'modified',
  favoritesOnly: false,
  isLoading: false,
  isScanning: false,
  lastScanResult: null,
  darkMode: true,
  recentsWindowDays: 7,
  pdfQuality: 'sharp',
  pinnedToolIds: DEFAULT_PINNED_TOOLS,

  hydrate: async () => {
    set({ isLoading: true });
    try {
      const [savedDays, savedQuality, savedPinnedTools, savedIgnoredDups, savedDarkMode] =
        await Promise.all([
          getMetaValue('recents_window_days'),
          getMetaValue('pdf_quality'),
          getMetaValue('pinned_tool_ids'),
          getMetaValue('ignored_duplicate_ids'),
          getMetaValue('dark_mode'),
        ]);
      if (savedDarkMode === '0' || savedDarkMode === '1') {
        set({ darkMode: savedDarkMode === '1' });
      }
      const parsedDays = Number(savedDays);
      if (parsedDays === 3 || parsedDays === 7 || parsedDays === 14 || parsedDays === 30) {
        set({ recentsWindowDays: parsedDays });
      }
      if (savedQuality === 'eco' || savedQuality === 'balanced' || savedQuality === 'sharp') {
        set({ pdfQuality: savedQuality });
      }
      if (savedPinnedTools) {
        try {
          const arr = JSON.parse(savedPinnedTools);
          if (Array.isArray(arr)) set({ pinnedToolIds: arr as ToolId[] });
        } catch {
          // Keep default pinned tools
        }
      }
      if (savedIgnoredDups) {
        try {
          const arr = JSON.parse(savedIgnoredDups);
          if (Array.isArray(arr)) set({ ignoredDuplicateIds: arr as string[] });
        } catch {
          // Ignore malformed value
        }
      }
      // Auto-purge Trash items older than 14 days
      const expired = await getExpiredTrashedDocuments(14);
      if (expired.length > 0) {
        await Promise.all(expired.map((d) => deleteManagedFileIfOwned(d.uri)));
        await deleteDocumentRecordsBatch(expired.map((d) => d.id));
      }
      await runIncrementalScan();
      await get().refreshDocuments();
    } catch (err) {
      console.error('[Folio Hydrate]', err);
    } finally {
      set({ isLoading: false });
    }
  },

  refreshDocuments: async () => {
    const {
      activeCategory,
      searchQuery,
      sortBy,
      favoritesOnly,
      activeCollectionId,
      activeTagId,
    } = get();

    const effectiveCategory = activeCategory === 'edits' ? 'all' : activeCategory;
    const [
      docs,
      allDocs,
      pinned,
      recents,
      trashed,
      counts,
      collections,
      collectionDocsMap,
      tags,
    ] = await Promise.all([
      searchQuery.trim()
        ? searchDocuments(searchQuery, {
            category: effectiveCategory,
            favoritesOnly,
            collectionId: activeCollectionId ?? undefined,
            tagId: activeTagId ?? undefined,
            sortBy,
          })
        : getAllDocuments({
            category: effectiveCategory,
            favoritesOnly,
            collectionId: activeCollectionId ?? undefined,
            tagId: activeTagId ?? undefined,
            sortBy,
          }),
      getAllDocuments({ sortBy: 'modified' }),
      getAllDocuments({ favoritesOnly: true, sortBy: 'opened' }),
      getAllDocuments({ sortBy: 'opened', limit: 30 }),
      getTrashedDocuments(),
      getCategoryCounts(),
      getCollections(),
      getCollectionDocumentsMap(),
      getTags(),
    ]);

    const filteredDocs =
      activeCategory === 'edits'
        ? docs.filter((d) => d.sourceFolder === 'Edits' || d.sourceFolder === 'Created')
        : docs;

    const windowMs = get().recentsWindowDays * 24 * 60 * 60 * 1000;
    const cutoff = Date.now() - windowMs;

    set({
      documents: filteredDocs,
      allDocuments: allDocs,
      pinnedDocuments: pinned,
      recentDocuments: recents.filter(
        (d) => d.lastOpenedAt !== null && d.lastOpenedAt >= cutoff
      ),
      trashedDocuments: trashed,
      categoryCounts: counts,
      collections,
      collectionDocsMap,
      tags,
    });
  },

  // Fast 1-query refresh used when typing in Search or switching Categories (eliminates 8-query lag)
  refreshVisibleListOnly: async () => {
    const seq = ++visibleRefreshSeq;
    const {
      activeCategory,
      searchQuery,
      sortBy,
      favoritesOnly,
      activeCollectionId,
      activeTagId,
    } = get();

    try {
      const effectiveCategory = activeCategory === 'edits' ? 'all' : activeCategory;
      const queryOpts = {
        category: effectiveCategory,
        favoritesOnly,
        collectionId: activeCollectionId ?? undefined,
        tagId: activeTagId ?? undefined,
        sortBy,
      };
      const docs = searchQuery.trim()
        ? await searchDocuments(searchQuery, queryOpts)
        : await getAllDocuments(queryOpts);

      // Ignore stale responses if a newer query has already been dispatched
      if (seq !== visibleRefreshSeq) return;

      const filteredDocs =
        activeCategory === 'edits'
          ? docs.filter((d) => d.sourceFolder === 'Edits' || d.sourceFolder === 'Created')
          : docs;

      set({ documents: filteredDocs });
    } catch (err) {
      console.error('[Folio Query]', err);
    }
  },

  setCategory: (category) => {
    set({ activeCategory: category, activeCollectionId: null, activeTagId: null });
    void get().refreshVisibleListOnly();
  },

  setSearchQuery: (query) => {
    set({ searchQuery: query });
    void get().refreshVisibleListOnly();
  },

  setSortBy: (sortBy) => {
    set({ sortBy });
    void get().refreshVisibleListOnly();
  },

  setFavoritesOnly: (favoritesOnly) => {
    set({ favoritesOnly });
    void get().refreshVisibleListOnly();
  },

  setActiveCollection: (collectionId) => {
    set({ activeCollectionId: collectionId, activeTagId: null, activeCategory: 'all' });
    void get().refreshVisibleListOnly();
  },

  setActiveTag: (tagId) => {
    set({ activeTagId: tagId, activeCollectionId: null, activeCategory: 'all' });
    void get().refreshVisibleListOnly();
  },

  toggleDarkMode: () => {
    const next = !get().darkMode;
    set({ darkMode: next });
    void setMetaValue('dark_mode', next ? '1' : '0').catch(() => {});
  },

  setRecentsWindowDays: async (days) => {
    set({ recentsWindowDays: days });
    await setMetaValue('recents_window_days', String(days));
    await get().refreshDocuments();
  },

  setPdfQuality: async (mode) => {
    set({ pdfQuality: mode });
    await setMetaValue('pdf_quality', mode);
  },

  togglePinnedTool: async (toolId) => {
    const current = get().pinnedToolIds;
    const next = current.includes(toolId)
      ? current.filter((id) => id !== toolId)
      : [...current, toolId];
    set({ pinnedToolIds: next });
    await setMetaValue('pinned_tool_ids', JSON.stringify(next));
  },

  importFiles: async () => {
    const imported = await importDocumentsViaPicker();
    await get().refreshDocuments();
    return imported;
  },

  scanDevice: async () => {
    set({ isScanning: true });
    try {
      const res = await runIncrementalScan();
      set({ lastScanResult: res });
      await get().refreshDocuments();
      return res;
    } finally {
      set({ isScanning: false });
    }
  },

  addAndroidFolderAndScan: async () => {
    set({ isScanning: true });
    try {
      const res = await grantAndScanAndroidFolder();
      set({ lastScanResult: res });
      await get().refreshDocuments();
      return res;
    } finally {
      set({ isScanning: false });
    }
  },

  toggleDocFavorite: async (id) => {
    await toggleFavorite(id);
    await get().refreshDocuments();
  },

  removeFromRecents: async (id) => {
    await clearDocumentRecent(id);
    await get().refreshDocuments();
  },

  clearAllRecents: async () => {
    await clearAllDocumentRecents();
    await get().refreshDocuments();
  },

  clearExportsView: async () => {
    await clearExportsFromView();
    await get().refreshDocuments();
  },

  renameDoc: async (id, newName) => {
    const existing = await getDocumentById(id);
    const nextUri = existing
      ? await renameManagedFileIfOwned(existing.uri, newName)
      : undefined;
    const updated = await renameDocumentRecord(
      id,
      newName,
      nextUri && existing && nextUri !== existing.uri ? nextUri : undefined
    );
    await get().refreshDocuments();
    showToast(`Renamed to ${newName}`);
    return updated;
  },

  deleteDoc: async (id) => {
    await get().deleteDocs([id]);
  },

  deleteDocs: async (ids) => {
    if (ids.length === 0) return;
    await softDeleteDocumentRecords(ids);
    await get().refreshDocuments();
    const label = ids.length === 1 ? 'Moved 1 file to Trash' : `Moved ${ids.length} files to Trash`;
    showToast(label, 'Undo', async () => {
      await get().restoreDocs(ids);
    });
  },

  restoreDocs: async (ids) => {
    if (ids.length === 0) return;
    await restoreDocumentRecords(ids);
    await get().refreshDocuments();
  },

  permanentlyDeleteDocs: async (ids) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const targets = [
      ...get().trashedDocuments,
      ...get().allDocuments,
    ].filter((d) => idSet.has(d.id));
    await Promise.all(targets.map((t) => deleteManagedFileIfOwned(t.uri)));
    await deleteDocumentRecordsBatch(ids);
    await get().refreshDocuments();
  },

  emptyTrash: async () => {
    const ids = get().trashedDocuments.map((d) => d.id);
    if (ids.length === 0) return;
    await get().permanentlyDeleteDocs(ids);
  },

  ignoreDuplicateGroup: async (groupId) => {
    const current = get().ignoredDuplicateIds;
    if (current.includes(groupId)) return;
    const next = [...current, groupId];
    set({ ignoredDuplicateIds: next });
    await setMetaValue('ignored_duplicate_ids', JSON.stringify(next));
  },

  clearIgnoredDuplicates: async () => {
    set({ ignoredDuplicateIds: [] });
    await setMetaValue('ignored_duplicate_ids', '[]');
  },

  batchPinDocs: async (ids, favorite = true) => {
    if (ids.length === 0) return;
    await batchSetFavorite(ids, favorite);
    await get().refreshDocuments();
    showToast(
      favorite
        ? `Pinned ${ids.length} ${ids.length === 1 ? 'file' : 'files'}`
        : `Unpinned ${ids.length} ${ids.length === 1 ? 'file' : 'files'}`
    );
  },

  batchAssignToCollection: async (ids, collectionId) => {
    if (ids.length === 0) return;
    await Promise.all(ids.map((id) => addDocumentToCollection(id, collectionId)));
    await get().refreshDocuments();
    const col = get().collections.find((c) => c.id === collectionId);
    showToast(
      `Added ${ids.length} ${ids.length === 1 ? 'file' : 'files'} to ${col?.name ?? 'Folder'}`
    );
  },

  addCollection: async (name, color) => {
    const created = await createCollection(name, color);
    await get().refreshDocuments();
    return created;
  },

  removeCollection: async (id) => {
    await deleteCollection(id);
    await get().refreshDocuments();
  },

  assignDocToCollection: async (documentId, collectionId) => {
    await addDocumentToCollection(documentId, collectionId);
    await get().refreshDocuments();
  },

  unassignDocFromCollection: async (documentId, collectionId) => {
    await removeDocumentFromCollection(documentId, collectionId);
    await get().refreshDocuments();
  },

  addTag: async (name, color) => {
    const created = await createTag(name, color);
    await get().refreshDocuments();
    return created;
  },
}));
