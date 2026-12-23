import * as SQLite from 'expo-sqlite';
import { SCHEMA_SQL } from './schema';
import {
  CloudProviderType,
  CollectionRecord,
  DocumentCategory,
  DocumentRecord,
  SyncStatus,
  TagRecord,
} from '../types/document';

const DB_NAME = 'doccommand_v1.db';

let dbInstance: SQLite.SQLiteDatabase | null = null;
let dbInitPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (dbInstance) return dbInstance;
  if (dbInitPromise) return dbInitPromise;

  dbInitPromise = (async () => {
    const db = await SQLite.openDatabaseAsync(DB_NAME);
    await db.execAsync(SCHEMA_SQL);

    // Safe additive migration for existing installs created before deleted_at existed
    const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(documents)');
    const hasDeletedAt = cols.some((c) => c.name === 'deleted_at');
    if (!hasDeletedAt) {
      await db.execAsync('ALTER TABLE documents ADD COLUMN deleted_at INTEGER;');
    }

    await db.execAsync(
      'CREATE INDEX IF NOT EXISTS idx_documents_deleted ON documents(deleted_at);'
    );

    dbInstance = db;
    return db;
  })();

  try {
    return await dbInitPromise;
  } catch (err) {
    dbInitPromise = null;
    throw err;
  }
}

interface DocumentRow {
  id: string;
  uri: string;
  display_name: string;
  extension: string;
  category: DocumentCategory;
  mime_type: string;
  size_bytes: number;
  modified_at: number;
  last_opened_at: number | null;
  source_folder: string;
  is_favorite: number;
  content_hash: string | null;
  extracted_preview: string | null;
  cloud_provider: CloudProviderType;
  cloud_sync_status: SyncStatus;
  created_at: number;
  deleted_at?: number | null;
}

function mapRowToDocument(row: DocumentRow): DocumentRecord {
  return {
    id: row.id,
    uri: row.uri,
    displayName: row.display_name,
    extension: row.extension,
    category: row.category,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    modifiedAt: row.modified_at,
    lastOpenedAt: row.last_opened_at,
    sourceFolder: row.source_folder,
    isFavorite: row.is_favorite === 1,
    contentHash: row.content_hash,
    extractedPreview: row.extracted_preview,
    cloudProvider: row.cloud_provider,
    cloudSyncStatus: row.cloud_sync_status,
    createdAt: row.created_at,
    deletedAt: row.deleted_at ?? null,
  };
}

export function generateId(prefix = 'doc'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export async function upsertDocument(
  input: Omit<DocumentRecord, 'id' | 'createdAt' | 'isFavorite' | 'cloudProvider' | 'cloudSyncStatus'> & {
    id?: string;
    isFavorite?: boolean;
    cloudProvider?: CloudProviderType;
    cloudSyncStatus?: SyncStatus;
  }
): Promise<DocumentRecord> {
  const db = await getDatabase();
  let resultId = '';

  await db.withExclusiveTransactionAsync(async (txn) => {
    const existing = await txn.getFirstAsync<DocumentRow>(
      'SELECT * FROM documents WHERE uri = ?',
      [input.uri]
    );

    const now = Date.now();
    if (existing) {
      // Preserve cleared Exports ('Library') and user-renamed display names across background rescans
      const nextSourceFolder =
        existing.source_folder === 'Library' &&
        (input.sourceFolder === 'Created' || input.sourceFolder === 'Edits')
          ? 'Library'
          : input.sourceFolder;
      const nextDisplayName = existing.display_name || input.displayName;

      await txn.runAsync(
        `UPDATE documents SET
          display_name = ?,
          extension = ?,
          category = ?,
          mime_type = ?,
          size_bytes = ?,
          modified_at = ?,
          source_folder = ?,
          content_hash = COALESCE(?, content_hash),
          extracted_preview = COALESCE(?, extracted_preview)
         WHERE id = ?`,
        [
          nextDisplayName,
          input.extension,
          input.category,
          input.mimeType,
          input.sizeBytes,
          input.modifiedAt,
          nextSourceFolder,
          input.contentHash,
          input.extractedPreview,
          existing.id,
        ]
      );

      await txn.runAsync('DELETE FROM documents_fts WHERE document_id = ?', [existing.id]);
      await txn.runAsync(
        `INSERT INTO documents_fts (document_id, display_name, extension, source_folder, extracted_preview)
         VALUES (?, ?, ?, ?, ?)`,
        [
          existing.id,
          nextDisplayName,
          input.extension,
          nextSourceFolder,
          input.extractedPreview ?? existing.extracted_preview ?? '',
        ]
      );

      resultId = existing.id;
      return;
    }

    const id = input.id ?? generateId('doc');
    await txn.runAsync(
      `INSERT INTO documents (
        id, uri, display_name, extension, category, mime_type, size_bytes,
        modified_at, last_opened_at, source_folder, is_favorite, content_hash,
        extracted_preview, cloud_provider, cloud_sync_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.uri,
        input.displayName,
        input.extension,
        input.category,
        input.mimeType,
        input.sizeBytes,
        input.modifiedAt,
        input.lastOpenedAt,
        input.sourceFolder,
        input.isFavorite ? 1 : 0,
        input.contentHash,
        input.extractedPreview,
        input.cloudProvider ?? 'none',
        input.cloudSyncStatus ?? 'local',
        now,
      ]
    );

    await txn.runAsync('DELETE FROM documents_fts WHERE document_id = ?', [id]);
    await txn.runAsync(
      `INSERT INTO documents_fts (document_id, display_name, extension, source_folder, extracted_preview)
       VALUES (?, ?, ?, ?, ?)`,
      [id, input.displayName, input.extension, input.sourceFolder, input.extractedPreview ?? '']
    );

    resultId = id;
  });

  const saved = await db.getFirstAsync<DocumentRow>(
    'SELECT * FROM documents WHERE id = ?',
    [resultId]
  );
  return mapRowToDocument(saved!);
}

export async function getAllDocuments(options?: {
  category?: DocumentCategory | 'all';
  favoritesOnly?: boolean;
  collectionId?: string;
  tagId?: string;
  sortBy?: 'modified' | 'opened' | 'name' | 'size';
  limit?: number;
}): Promise<DocumentRecord[]> {
  const db = await getDatabase();
  const whereClauses: string[] = ['d.deleted_at IS NULL'];
  const params: (string | number)[] = [];
  let joinSql = '';

  if (options?.collectionId) {
    joinSql += ' INNER JOIN document_collections dc ON dc.document_id = d.id ';
    whereClauses.push('dc.collection_id = ?');
    params.push(options.collectionId);
  }

  if (options?.tagId) {
    joinSql += ' INNER JOIN document_tags dt ON dt.document_id = d.id ';
    whereClauses.push('dt.tag_id = ?');
    params.push(options.tagId);
  }

  if (options?.category && options.category !== 'all') {
    whereClauses.push('d.category = ?');
    params.push(options.category);
  }

  if (options?.favoritesOnly) {
    whereClauses.push('d.is_favorite = 1');
  }

  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
  let orderSql = 'ORDER BY d.modified_at DESC';
  switch (options?.sortBy) {
    case 'opened':
      orderSql = 'ORDER BY COALESCE(d.last_opened_at, 0) DESC, d.modified_at DESC';
      break;
    case 'name':
      orderSql = 'ORDER BY LOWER(d.display_name) ASC';
      break;
    case 'size':
      orderSql = 'ORDER BY d.size_bytes DESC';
      break;
  }

  const limitSql = options?.limit ? `LIMIT ${Number(options.limit)}` : '';
  const rows = await db.getAllAsync<DocumentRow>(
    `SELECT d.* FROM documents d ${joinSql} ${whereSql} ${orderSql} ${limitSql}`,
    params
  );
  return rows.map(mapRowToDocument);
}

export async function searchDocuments(
  query: string,
  optionsOrCategory?:
    | DocumentCategory
    | 'all'
    | {
        category?: DocumentCategory | 'all';
        favoritesOnly?: boolean;
        collectionId?: string;
        tagId?: string;
        sortBy?: 'modified' | 'opened' | 'name' | 'size';
      }
): Promise<DocumentRecord[]> {
  const options =
    typeof optionsOrCategory === 'string' || optionsOrCategory === undefined
      ? { category: optionsOrCategory }
      : optionsOrCategory;

  const trimmed = query.trim();
  if (!trimmed) {
    return getAllDocuments(options);
  }
  const db = await getDatabase();

  // Strip punctuation/operators and quote each FTS5 token so '-', '.', ':', '+', 'AND/OR/NOT' never throw syntax errors
  const safeTokens = trimmed
    .replace(/[^a-zA-Z0-9\u00C0-\u024F\u0900-\u097F]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const safeFts = safeTokens.map((tok) => `"${tok.replace(/"/g, '')}"*`).join(' ');

  let joinSql = '';
  const filterClauses: string[] = [];
  const filterParams: (string | number)[] = [];

  if (options.collectionId) {
    joinSql += ' INNER JOIN document_collections dc ON dc.document_id = d.id ';
    filterClauses.push('dc.collection_id = ?');
    filterParams.push(options.collectionId);
  }
  if (options.tagId) {
    joinSql += ' INNER JOIN document_tags dt ON dt.document_id = d.id ';
    filterClauses.push('dt.tag_id = ?');
    filterParams.push(options.tagId);
  }
  if (options.category && options.category !== 'all') {
    filterClauses.push('d.category = ?');
    filterParams.push(options.category);
  }
  if (options.favoritesOnly) {
    filterClauses.push('d.is_favorite = 1');
  }

  const extraFilterSql = filterClauses.length ? `AND ${filterClauses.join(' AND ')}` : '';
  let orderSql = 'ORDER BY d.modified_at DESC';
  switch (options.sortBy) {
    case 'opened':
      orderSql = 'ORDER BY COALESCE(d.last_opened_at, 0) DESC, d.modified_at DESC';
      break;
    case 'name':
      orderSql = 'ORDER BY LOWER(d.display_name) ASC';
      break;
    case 'size':
      orderSql = 'ORDER BY d.size_bytes DESC';
      break;
  }

  if (safeFts) {
    try {
      const ftsOrderSql = options.sortBy ? orderSql : 'ORDER BY rank, d.modified_at DESC';
      const ftsRows = await db.getAllAsync<DocumentRow>(
        `SELECT d.* FROM documents d
         INNER JOIN documents_fts fts ON fts.document_id = d.id
         ${joinSql}
         WHERE d.deleted_at IS NULL AND documents_fts MATCH ? ${extraFilterSql}
         ${ftsOrderSql}
         LIMIT 200`,
        [safeFts, ...filterParams]
      );
      if (ftsRows.length > 0) {
        return ftsRows.map(mapRowToDocument);
      }
    } catch {
      // Fall through to safe LIKE substring match on any FTS5 edge case
    }
  }

  // Fallback substring match for partial filenames or symbols
  const likeParam = `%${trimmed.toLowerCase()}%`;
  const rows = await db.getAllAsync<DocumentRow>(
    `SELECT d.* FROM documents d
     ${joinSql}
     WHERE d.deleted_at IS NULL AND (LOWER(d.display_name) LIKE ? OR LOWER(d.extension) LIKE ? OR LOWER(d.source_folder) LIKE ?)
     ${extraFilterSql}
     ${orderSql}
     LIMIT 200`,
    [likeParam, likeParam, likeParam, ...filterParams]
  );
  return rows.map(mapRowToDocument);
}

export interface IndexedUriMeta {
  id: string;
  uri: string;
  sizeBytes: number;
  modifiedAt: number;
  deletedAt: number | null;
}

/**
 * Returns lightweight URI + size + mtime metadata for all documents (including trashed)
 * so incremental/device scans skip unchanged files without rewriting SQLite or FTS5.
 */
export async function getAllIndexedUriMeta(): Promise<IndexedUriMeta[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    uri: string;
    size_bytes: number;
    modified_at: number;
    deleted_at: number | null;
  }>('SELECT id, uri, size_bytes, modified_at, deleted_at FROM documents');
  return rows.map((r) => ({
    id: r.id,
    uri: r.uri,
    sizeBytes: r.size_bytes,
    modifiedAt: r.modified_at,
    deletedAt: r.deleted_at ?? null,
  }));
}

export async function getDocumentById(id: string): Promise<DocumentRecord | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<DocumentRow>(
    'SELECT * FROM documents WHERE id = ?',
    [id]
  );
  return row ? mapRowToDocument(row) : null;
}

export async function findDuplicateDocument(
  displayName: string,
  sizeBytes: number
): Promise<DocumentRecord | null> {
  if (!displayName || sizeBytes <= 0) return null;
  const db = await getDatabase();
  const row = await db.getFirstAsync<DocumentRow>(
    'SELECT * FROM documents WHERE deleted_at IS NULL AND LOWER(display_name) = LOWER(?) AND size_bytes = ? LIMIT 1',
    [displayName.trim(), sizeBytes]
  );
  return row ? mapRowToDocument(row) : null;
}

export async function markDocumentOpened(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('UPDATE documents SET last_opened_at = ? WHERE id = ?', [
    Date.now(),
    id,
  ]);
}

export async function clearDocumentRecent(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('UPDATE documents SET last_opened_at = NULL WHERE id = ?', [
    id,
  ]);
}

export async function clearAllDocumentRecents(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'UPDATE documents SET last_opened_at = NULL WHERE last_opened_at IS NOT NULL'
  );
}

/**
 * Removes items from the Exports list only — never deletes files from disk or library.
 */
export async function clearExportsFromView(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE documents SET source_folder = 'Library' WHERE source_folder IN ('Edits', 'Created')`
  );
  await db.runAsync(
    `UPDATE documents_fts SET source_folder = 'Library' WHERE source_folder IN ('Edits', 'Created')`
  );
}

/**
 * Updates size, mtime, and clears stale content_hash after an in-place document edit.
 */
export async function updateDocumentFileMeta(
  id: string,
  sizeBytes: number,
  modifiedAt = Date.now()
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'UPDATE documents SET size_bytes = ?, modified_at = ?, content_hash = NULL WHERE id = ?',
    [sizeBytes, modifiedAt, id]
  );
}

export async function toggleFavorite(id: string): Promise<boolean> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ is_favorite: number }>(
    'SELECT is_favorite FROM documents WHERE id = ?',
    [id]
  );
  if (!row) return false;
  const next = row.is_favorite === 1 ? 0 : 1;
  await db.runAsync('UPDATE documents SET is_favorite = ? WHERE id = ?', [next, id]);
  return next === 1;
}

export async function renameDocumentRecord(
  id: string,
  newDisplayName: string,
  newUri?: string
): Promise<DocumentRecord | null> {
  const db = await getDatabase();
  const now = Date.now();
  let canUpdateUri = false;
  if (newUri) {
    const conflict = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM documents WHERE uri = ? AND id != ?',
      [newUri, id]
    );
    canUpdateUri = !conflict;
  }

  if (canUpdateUri && newUri) {
    await db.runAsync(
      'UPDATE documents SET display_name = ?, uri = ?, modified_at = ? WHERE id = ?',
      [newDisplayName, newUri, now, id]
    );
  } else {
    await db.runAsync(
      'UPDATE documents SET display_name = ?, modified_at = ? WHERE id = ?',
      [newDisplayName, now, id]
    );
  }
  await db.runAsync('UPDATE documents_fts SET display_name = ? WHERE document_id = ?', [
    newDisplayName,
    id,
  ]);
  const updated = await db.getFirstAsync<DocumentRow>(
    'SELECT * FROM documents WHERE id = ?',
    [id]
  );
  return updated ? mapRowToDocument(updated) : null;
}

export async function deleteDocumentRecord(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM documents WHERE id = ?', [id]);
  await db.runAsync('DELETE FROM documents_fts WHERE document_id = ?', [id]);
}

export async function deleteDocumentRecordsBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDatabase();
  const placeholders = ids.map(() => '?').join(',');
  await db.runAsync(
    `DELETE FROM documents WHERE id IN (${placeholders})`,
    ids
  );
  await db.runAsync(
    `DELETE FROM documents_fts WHERE document_id IN (${placeholders})`,
    ids
  );
}

export async function softDeleteDocumentRecords(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDatabase();
  const placeholders = ids.map(() => '?').join(',');
  await db.runAsync(
    `UPDATE documents SET deleted_at = ? WHERE id IN (${placeholders})`,
    [Date.now(), ...ids]
  );
}

export async function restoreDocumentRecords(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDatabase();
  const placeholders = ids.map(() => '?').join(',');
  await db.runAsync(
    `UPDATE documents SET deleted_at = NULL WHERE id IN (${placeholders})`,
    ids
  );
}

export async function getTrashedDocuments(): Promise<DocumentRecord[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<DocumentRow>(
    'SELECT * FROM documents WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC'
  );
  return rows.map(mapRowToDocument);
}

export async function getExpiredTrashedDocuments(maxAgeDays = 14): Promise<DocumentRecord[]> {
  const db = await getDatabase();
  const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  const rows = await db.getAllAsync<DocumentRow>(
    'SELECT * FROM documents WHERE deleted_at IS NOT NULL AND deleted_at < ?',
    [cutoff]
  );
  return rows.map(mapRowToDocument);
}

export async function updateDocumentContentHash(id: string, hash: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('UPDATE documents SET content_hash = ? WHERE id = ?', [hash, id]);
}

export async function batchSetFavorite(ids: string[], favorite: boolean): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDatabase();
  const placeholders = ids.map(() => '?').join(',');
  await db.runAsync(
    `UPDATE documents SET is_favorite = ? WHERE id IN (${placeholders})`,
    [favorite ? 1 : 0, ...ids]
  );
}

export async function getCategoryCounts(): Promise<Record<DocumentCategory | 'all', number>> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ category: DocumentCategory; cnt: number }>(
    'SELECT category, COUNT(*) as cnt FROM documents WHERE deleted_at IS NULL GROUP BY category'
  );
  const counts: Record<DocumentCategory | 'all', number> = {
    all: 0,
    pdf: 0,
    doc: 0,
    sheet: 0,
    slide: 0,
    text: 0,
    archive: 0,
    image: 0,
    other: 0,
  };
  for (const r of rows) {
    counts[r.category] = r.cnt;
    counts.all += r.cnt;
  }
  return counts;
}

export async function getIndexedLibraryStats(): Promise<{
  fileCount: number;
  totalBytes: number;
}> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ cnt: number; total_bytes: number | null }>(
    'SELECT COUNT(*) as cnt, SUM(size_bytes) as total_bytes FROM documents WHERE deleted_at IS NULL'
  );
  return {
    fileCount: row?.cnt ?? 0,
    totalBytes: row?.total_bytes ?? 0,
  };
}

// Collections
export async function getCollections(): Promise<CollectionRecord[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    color: string;
    icon: string;
    created_at: number;
    doc_count: number;
  }>(
    `SELECT c.*, COUNT(d.id) as doc_count
     FROM collections c
     LEFT JOIN document_collections dc ON dc.collection_id = c.id
     LEFT JOIN documents d ON d.id = dc.document_id AND d.deleted_at IS NULL
     GROUP BY c.id
     ORDER BY c.created_at DESC`
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    icon: r.icon,
    createdAt: r.created_at,
    documentCount: r.doc_count,
  }));
}

export async function createCollection(
  name: string,
  color = '#3B82F6',
  icon = 'Folder'
): Promise<CollectionRecord> {
  const db = await getDatabase();
  const id = generateId('col');
  const now = Date.now();
  await db.runAsync(
    'INSERT INTO collections (id, name, color, icon, created_at) VALUES (?, ?, ?, ?, ?)',
    [id, name.trim(), color, icon, now]
  );
  return { id, name: name.trim(), color, icon, createdAt: now, documentCount: 0 };
}

export async function deleteCollection(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM collections WHERE id = ?', [id]);
}

export async function addDocumentToCollection(
  documentId: string,
  collectionId: string
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'INSERT OR IGNORE INTO document_collections (document_id, collection_id, added_at) VALUES (?, ?, ?)',
    [documentId, collectionId, Date.now()]
  );
}

export async function removeDocumentFromCollection(
  documentId: string,
  collectionId: string
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'DELETE FROM document_collections WHERE document_id = ? AND collection_id = ?',
    [documentId, collectionId]
  );
}

export async function getCollectionDocumentsMap(): Promise<
  Record<string, DocumentRecord[]>
> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<DocumentRow & { collection_id: string }>(
    `SELECT d.*, dc.collection_id
     FROM document_collections dc
     INNER JOIN documents d ON d.id = dc.document_id
     WHERE d.deleted_at IS NULL
     ORDER BY dc.added_at DESC`
  );
  const map: Record<string, DocumentRecord[]> = {};
  for (const row of rows) {
    if (!map[row.collection_id]) map[row.collection_id] = [];
    map[row.collection_id].push(mapRowToDocument(row));
  }
  return map;
}

// Tags
export async function getTags(): Promise<TagRecord[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    color: string;
    doc_count: number;
  }>(
    `SELECT t.*, COUNT(dt.document_id) as doc_count
     FROM tags t
     LEFT JOIN document_tags dt ON dt.tag_id = t.id
     GROUP BY t.id
     ORDER BY t.name ASC`
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    documentCount: r.doc_count,
  }));
}

export async function createTag(name: string, color = '#8B5CF6'): Promise<TagRecord> {
  const db = await getDatabase();
  const id = generateId('tag');
  await db.runAsync('INSERT INTO tags (id, name, color) VALUES (?, ?, ?)', [
    id,
    name.trim(),
    color,
  ]);
  return { id, name: name.trim(), color, documentCount: 0 };
}

export async function attachTagToDocument(documentId: string, tagId: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'INSERT OR IGNORE INTO document_tags (document_id, tag_id) VALUES (?, ?)',
    [documentId, tagId]
  );
}

export async function getMetaValue(key: string): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_meta WHERE key = ?',
    [key]
  );
  return row?.value ?? null;
}

export async function setMetaValue(key: string, value: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value]
  );
}
