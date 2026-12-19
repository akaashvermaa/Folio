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
  clearAllDocumentRecents,
  clearDocumentRecent,
  clearExportsFromView,
  createCollection,
  createTag,
  deleteCollection,
  deleteDocumentRecord,
  deleteDocumentRecordsBatch,
  getAllDocuments,
  getCategoryCounts,
  getCollectionDocumentsMap,
  getCollections,
  getMetaValue,
  getTags,
  removeDocumentFromCollection,
  renameDocumentRecord,
  searchDocuments,
  setMetaValue,
  toggleFavorite,
} from '../db/repository';
import {
  deleteManagedFileIfOwned,
  grantAndScanAndroidFolder,
  importDocumentsViaPicker,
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
  renameDoc: (id: string, newName: string) => Promise<void>;
  deleteDoc: (id: string) => Promise<void>;
  deleteDocs: (ids: string[]) => Promise<void>;
  addCollection: (name: string, color?: string) => Promise<CollectionRecord>;
  removeCollection: (id: string) => Promise<void>;
  assignDocToCollection: (documentId: string, collectionId: string) => Promise<void>;
  unassignDocFromCollection: (documentId: string, collectionId: string) => Promise<void>;
  addTag: (name: string, color?: string) => Promise<TagRecord>;
}

export const useDocumentStore = create<DocumentStoreState>((set, get) => ({
  documents: [],
  allDocuments: [],
  pinnedDocuments: [],
  recentDocuments: [],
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
  pdfQuality: 'balanced',
  pinnedToolIds: DEFAULT_PINNED_TOOLS,

  hydrate: async () => {
    set({ isLoading: true });
    try {
      const [savedDays, savedQuality, savedPinnedTools] = await Promise.all([
        getMetaValue('recents_window_days'),
        getMetaValue('pdf_quality'),
        getMetaValue('pinned_tool_ids'),
      ]);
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
      await runIncrementalScan();
      await get().refreshDocuments();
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
    const [docs, allDocs, pinned, recents, counts, collections, collectionDocsMap, tags] =
      await Promise.all([
        searchQuery.trim()
          ? searchDocuments(searchQuery, effectiveCategory)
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
      categoryCounts: counts,
      collections,
      collectionDocsMap,
      tags,
    });
  },

  // Fast 1-query refresh used when typing in Search or switching Categories (eliminates 8-query lag)
  refreshVisibleListOnly: async () => {
    const {
      activeCategory,
      searchQuery,
      sortBy,
      favoritesOnly,
      activeCollectionId,
      activeTagId,
    } = get();

    const effectiveCategory = activeCategory === 'edits' ? 'all' : activeCategory;
    const docs = searchQuery.trim()
      ? await searchDocuments(searchQuery, effectiveCategory)
      : await getAllDocuments({
          category: effectiveCategory,
          favoritesOnly,
          collectionId: activeCollectionId ?? undefined,
          tagId: activeTagId ?? undefined,
          sortBy,
        });

    const filteredDocs =
      activeCategory === 'edits'
        ? docs.filter((d) => d.sourceFolder === 'Edits' || d.sourceFolder === 'Created')
        : docs;

    set({ documents: filteredDocs });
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

  toggleDarkMode: () => set((s) => ({ darkMode: !s.darkMode })),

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
    await renameDocumentRecord(id, newName);
    await get().refreshDocuments();
  },

  deleteDoc: async (id) => {
    const target =
      get().allDocuments.find((d) => d.id === id) ??
      get().documents.find((d) => d.id === id);
    if (target) {
      await deleteManagedFileIfOwned(target.uri);
    }
    await deleteDocumentRecord(id);
    await get().refreshDocuments();
  },

  deleteDocs: async (ids) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const targets = get().allDocuments.filter((d) => idSet.has(d.id));
    await Promise.all(targets.map((t) => deleteManagedFileIfOwned(t.uri)));
    await deleteDocumentRecordsBatch(ids);
    await get().refreshDocuments();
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
