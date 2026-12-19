import { CollectionRecord, DocumentCategory, DocumentRecord } from '../types/document';
import { cleanDisplayName } from '../services/fileCategorizer';

export const FOLIO_MANIFEST_FILENAME = '.folio-manifest.json';

export const CATEGORY_FOLDER_NAMES: Record<DocumentCategory, string> = {
  pdf: 'PDF',
  doc: 'Docs',
  sheet: 'Sheets',
  slide: 'Slides',
  text: 'Notes',
  archive: 'Archives',
  image: 'Images',
  other: 'Other',
};

export interface ManifestFileEntry {
  name: string;
  category: DocumentCategory;
  folderName: string;
  extension: string;
  sizeBytes: number;
  modifiedAt: number;
  isFavorite: boolean;
  sourceFolder: string;
  collections: string[];
}

export interface FolioSyncManifest {
  version: 1;
  updatedAt: number;
  collections: { name: string; color: string }[];
  files: ManifestFileEntry[];
}

export interface SyncProgress {
  phase: string;
  current: number;
  total: number;
  progress: number; // 0..1
}

export interface DriveSyncResult {
  uploaded: number;
  downloaded: number;
  restoredMetadata: number;
  skipped: number;
  folderName: string;
  durationMs: number;
  errors: string[];
}

/**
 * Extracts a Google Drive folder ID from either a full Drive URL or a raw folder ID.
 * Supports:
 *  - https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz
 *  - https://drive.google.com/drive/u/0/folders/1AbCdEf...?usp=sharing
 *  - https://drive.google.com/open?id=1AbCdEf...
 *  - Raw ID: 1AbCdEfGhIjKlMnOpQrStUvWxYz
 */
export function extractDriveFolderId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const foldersMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (foldersMatch?.[1]) return foldersMatch[1];

  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParamMatch?.[1]) return idParamMatch[1];

  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  return null;
}

export function getSyncFolderForCategory(category: DocumentCategory): string {
  return CATEGORY_FOLDER_NAMES[category] ?? 'Other';
}

export function getCategoryFromFolderName(folderName: string): DocumentCategory {
  const lower = folderName.trim().toLowerCase();
  for (const [cat, label] of Object.entries(CATEGORY_FOLDER_NAMES)) {
    if (label.toLowerCase() === lower) {
      return cat as DocumentCategory;
    }
  }
  return 'other';
}

/**
 * Builds the portable `.folio-manifest.json` snapshot representing the user's
 * organized library (categories, pins, collections, clean names).
 */
export function buildSyncManifest(
  documents: DocumentRecord[],
  collections: CollectionRecord[],
  collectionDocsMap: Record<string, DocumentRecord[]>
): FolioSyncManifest {
  const docToCollections = new Map<string, string[]>();
  for (const col of collections) {
    const colDocs = collectionDocsMap[col.id] ?? [];
    for (const d of colDocs) {
      const list = docToCollections.get(d.id) ?? [];
      list.push(col.name);
      docToCollections.set(d.id, list);
    }
  }

  return {
    version: 1,
    updatedAt: Date.now(),
    collections: collections.map((c) => ({ name: c.name, color: c.color })),
    files: documents.map((doc) => ({
      name: cleanDisplayName(doc.displayName),
      category: doc.category,
      folderName: getSyncFolderForCategory(doc.category),
      extension: doc.extension,
      sizeBytes: doc.sizeBytes,
      modifiedAt: doc.modifiedAt,
      isFavorite: doc.isFavorite,
      sourceFolder: doc.sourceFolder,
      collections: docToCollections.get(doc.id) ?? [],
    })),
  };
}

export function parseSyncManifest(raw: string): FolioSyncManifest | null {
  try {
    const parsed = JSON.parse(raw) as Partial<FolioSyncManifest>;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.files)) {
      return null;
    }
    return {
      version: 1,
      updatedAt: Number(parsed.updatedAt ?? Date.now()),
      collections: Array.isArray(parsed.collections) ? parsed.collections : [],
      files: parsed.files,
    };
  } catch {
    return null;
  }
}

export function makeSyncKey(folderName: string, fileName: string): string {
  return `${folderName.trim().toLowerCase()}/${cleanDisplayName(fileName).toLowerCase()}`;
}
