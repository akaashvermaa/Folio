import * as FileSystem from 'expo-file-system/legacy';
import {
  addDocumentToCollection,
  createCollection,
  getAllDocuments,
  getCollectionDocumentsMap,
  getCollections,
  setMetaValue,
  toggleFavorite,
  upsertDocument,
} from '../db/repository';
import { categorizeFile, cleanDisplayName } from '../services/fileCategorizer';
import { readFileAsUint8Array, writeUint8ArrayToFile } from '../services/documentCreator';
import { APP_DIRS, ensureAppDirectories } from '../services/fileScanner';
import { base64ToUint8Array, uint8ArrayToBase64 } from '../utils/base64';
import {
  CATEGORY_FOLDER_NAMES,
  DriveSyncResult,
  FOLIO_MANIFEST_FILENAME,
  FolioSyncManifest,
  SyncProgress,
  buildSyncManifest,
  extractDriveFolderId,
  getSyncFolderForCategory,
  makeSyncKey,
  parseSyncManifest,
} from './syncManifest';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB per file safety cap for mobile memory

interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
}

async function driveJson<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Google Drive error (${res.status}): ${text.slice(0, 140)}`);
  }
  return (await res.json()) as T;
}

async function findChildByName(
  token: string,
  parentId: string,
  name: string,
  mimeType?: string
): Promise<DriveItem | null> {
  const escaped = name.replace(/'/g, "\\'");
  const mimeClause = mimeType ? ` and mimeType='${mimeType}'` : '';
  const q = encodeURIComponent(
    `'${parentId}' in parents and name='${escaped}' and trashed=false${mimeClause}`
  );
  const data = await driveJson<{ files?: DriveItem[] }>(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name,mimeType,size,modifiedTime)&pageSize=5`,
    token
  );
  return data.files?.[0] ?? null;
}

async function ensureSubfolder(
  token: string,
  parentId: string,
  name: string
): Promise<DriveItem> {
  const existing = await findChildByName(token, parentId, name, FOLDER_MIME);
  if (existing) return existing;
  return driveJson<DriveItem>(`${DRIVE_API}/files?fields=id,name,mimeType`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: FOLDER_MIME,
      parents: [parentId],
    }),
  });
}

async function listFolderChildren(token: string, folderId: string): Promise<DriveItem[]> {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  const data = await driveJson<{ files?: DriveItem[] }>(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name,mimeType,size,modifiedTime)&pageSize=200`,
    token
  );
  return data.files ?? [];
}

async function uploadMultipartBase64(
  token: string,
  parentId: string,
  fileName: string,
  mimeType: string,
  base64Body: string,
  existingFileId?: string
): Promise<string> {
  const boundary = `folio_sync_${Date.now()}`;
  const metadata = existingFileId
    ? { name: fileName, mimeType }
    : { name: fileName, mimeType, parents: [parentId] };

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n` +
    `Content-Transfer-Encoding: base64\r\n\r\n` +
    `${base64Body}\r\n` +
    `--${boundary}--`;

  const url = existingFileId
    ? `${DRIVE_UPLOAD_API}/files/${existingFileId}?uploadType=multipart&fields=id`
    : `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id`;

  const data = await driveJson<{ id: string }>(url, token, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  return data.id;
}

async function downloadFileBytes(token: string, fileId: string): Promise<Uint8Array> {
  const res = await fetch(`${DRIVE_API}/files/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`);
  }
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

async function downloadTextFile(token: string, fileId: string): Promise<string> {
  const res = await fetch(`${DRIVE_API}/files/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Manifest read failed (${res.status})`);
  }
  return res.text();
}

/**
 * Full 2-way Google Drive folder synchronization:
 * 1. Uses the user's chosen Drive folder (or auto-creates `Folio` in Drive root).
 * 2. Reads `.folio-manifest.json` + scans every category subfolder.
 * 3. Downloads missing remote files into Folio & restores pins/collections.
 * 4. Uploads missing local files into their matching category subfolder.
 * 5. Writes updated `.folio-manifest.json` back to Drive.
 */
export async function runGoogleDriveSync(params: {
  accessToken: string;
  folderUrlOrId?: string;
  onProgress?: (p: SyncProgress) => void;
}): Promise<DriveSyncResult> {
  const startedAt = Date.now();
  const token = params.accessToken.trim();
  if (!token) {
    throw new Error('Google Drive access token is required.');
  }

  const errors: string[] = [];
  let uploaded = 0;
  let downloaded = 0;
  let restoredMetadata = 0;
  let skipped = 0;

  params.onProgress?.({ phase: 'Connecting to Drive folder…', current: 0, total: 1, progress: 0.06 });

  let rootFolderId = extractDriveFolderId(params.folderUrlOrId ?? '');
  let rootFolderName = 'Folio';

  if (rootFolderId) {
    const info = await driveJson<DriveItem>(
      `${DRIVE_API}/files/${rootFolderId}?fields=id,name,mimeType`,
      token
    );
    rootFolderName = info.name || 'Drive Folder';
  } else {
    const root = await ensureSubfolder(token, 'root', 'Folio');
    rootFolderId = root.id;
    rootFolderName = root.name;
  }

  // 1. Read remote manifest if present
  params.onProgress?.({ phase: 'Reading sync manifest…', current: 0, total: 1, progress: 0.14 });
  const manifestItem = await findChildByName(token, rootFolderId, FOLIO_MANIFEST_FILENAME);
  let remoteManifest: FolioSyncManifest | null = null;
  if (manifestItem) {
    try {
      const raw = await downloadTextFile(token, manifestItem.id);
      remoteManifest = parseSyncManifest(raw);
    } catch {
      // Non-fatal: continue scanning folders directly
    }
  }

  // 2. Inspect existing category subfolders on Drive
  const rootChildren = await listFolderChildren(token, rootFolderId);
  const remoteSubfolders = new Map<string, DriveItem>();
  for (const child of rootChildren) {
    if (child.mimeType === FOLDER_MIME) {
      remoteSubfolders.set(child.name.toLowerCase(), child);
    }
  }

  const remoteFilesMap = new Map<string, { folderName: string; item: DriveItem }>();
  const knownFolderNames = Object.values(CATEGORY_FOLDER_NAMES);

  for (const folderName of knownFolderNames) {
    const sub = remoteSubfolders.get(folderName.toLowerCase());
    if (!sub) continue;
    const files = await listFolderChildren(token, sub.id);
    for (const f of files) {
      if (f.mimeType === FOLDER_MIME || f.name === FOLIO_MANIFEST_FILENAME) continue;
      remoteFilesMap.set(makeSyncKey(folderName, f.name), { folderName, item: f });
    }
  }

  // 3. Load local library
  const localDocs = await getAllDocuments({ category: 'all' });
  const localKeySet = new Set(
    localDocs.map((d) => makeSyncKey(getSyncFolderForCategory(d.category), d.displayName))
  );

  // Restore collections from manifest
  const localCollections = await getCollections();
  const colByName = new Map(localCollections.map((c) => [c.name.toLowerCase(), c]));
  if (remoteManifest?.collections?.length) {
    for (const mc of remoteManifest.collections) {
      if (!colByName.has(mc.name.toLowerCase())) {
        try {
          const createdCol = await createCollection(mc.name, mc.color);
          colByName.set(createdCol.name.toLowerCase(), createdCol);
          restoredMetadata += 1;
        } catch {
          // Ignore duplicate
        }
      }
    }
  }

  const manifestEntryMap = new Map(
    (remoteManifest?.files ?? []).map((entry) => [
      makeSyncKey(entry.folderName, entry.name),
      entry,
    ])
  );

  // 4. Download missing remote files into Folio
  const toDownload = Array.from(remoteFilesMap.entries()).filter(
    ([key]) => !localKeySet.has(key)
  );
  const toUpload = localDocs.filter(
    (doc) => !remoteFilesMap.has(makeSyncKey(getSyncFolderForCategory(doc.category), doc.displayName))
  );

  const totalOps = Math.max(1, toDownload.length + toUpload.length);
  let completedOps = 0;

  await ensureAppDirectories();

  for (const [key, { folderName, item }] of toDownload) {
    completedOps += 1;
    params.onProgress?.({
      phase: `Downloading ${item.name}`,
      current: completedOps,
      total: totalOps,
      progress: 0.2 + (completedOps / totalOps) * 0.7,
    });
    try {
      const bytes = await downloadFileBytes(token, item.id);
      const safeName = item.name.replace(/[/\\:*?"<>|]/g, '_');
      const destUri = `${APP_DIRS.imports}${Date.now()}_${safeName}`;
      await writeUint8ArrayToFile(destUri, bytes);

      const manifestMeta = manifestEntryMap.get(key);
      const cat = categorizeFile(safeName, item.mimeType);
      const inserted = await upsertDocument({
        uri: destUri,
        displayName: cleanDisplayName(manifestMeta?.name ?? safeName),
        extension: cat.extension,
        category: manifestMeta?.category ?? cat.category,
        mimeType: cat.mimeType,
        sizeBytes: bytes.length,
        modifiedAt: item.modifiedTime ? Date.parse(item.modifiedTime) : Date.now(),
        lastOpenedAt: null,
        sourceFolder: manifestMeta?.sourceFolder ?? `Drive · ${folderName}`,
        contentHash: null,
        extractedPreview: null,
      });

      if (manifestMeta?.isFavorite) {
        await toggleFavorite(inserted.id);
        restoredMetadata += 1;
      }
      if (manifestMeta?.collections?.length) {
        for (const colName of manifestMeta.collections) {
          const targetCol = colByName.get(colName.toLowerCase());
          if (targetCol) {
            await addDocumentToCollection(inserted.id, targetCol.id);
          }
        }
      }
      downloaded += 1;
    } catch (err) {
      errors.push(`Download ${item.name}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  // 5. Upload missing local files into their category subfolder on Drive
  for (const doc of toUpload) {
    completedOps += 1;
    const folderName = getSyncFolderForCategory(doc.category);
    const cleanName = cleanDisplayName(doc.displayName);
    params.onProgress?.({
      phase: `Uploading ${cleanName}`,
      current: completedOps,
      total: totalOps,
      progress: 0.2 + (completedOps / totalOps) * 0.7,
    });

    if (doc.sizeBytes > MAX_UPLOAD_BYTES) {
      skipped += 1;
      continue;
    }

    try {
      let sub = remoteSubfolders.get(folderName.toLowerCase());
      if (!sub) {
        sub = await ensureSubfolder(token, rootFolderId, folderName);
        remoteSubfolders.set(folderName.toLowerCase(), sub);
      }

      const bytes = await readFileAsUint8Array(doc.uri);
      const b64 = uint8ArrayToBase64(bytes);
      await uploadMultipartBase64(token, sub.id, cleanName, doc.mimeType, b64);
      uploaded += 1;
    } catch (err) {
      errors.push(`Upload ${cleanName}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  // 6. Write updated `.folio-manifest.json` back to Drive root folder
  params.onProgress?.({
    phase: 'Updating sync manifest…',
    current: totalOps,
    total: totalOps,
    progress: 0.95,
  });

  const [finalDocs, finalCols, finalColMap] = await Promise.all([
    getAllDocuments({ category: 'all' }),
    getCollections(),
    getCollectionDocumentsMap(),
  ]);
  const updatedManifest = buildSyncManifest(finalDocs, finalCols, finalColMap);
  const manifestJson = JSON.stringify(updatedManifest, null, 2);
  const manifestBytes = new TextEncoder().encode(manifestJson);
  const manifestB64 = uint8ArrayToBase64(manifestBytes);

  await uploadMultipartBase64(
    token,
    rootFolderId,
    FOLIO_MANIFEST_FILENAME,
    'application/json',
    manifestB64,
    manifestItem?.id
  );

  await setMetaValue('drive_last_synced_at', String(Date.now()));
  await setMetaValue('drive_root_folder_id', rootFolderId);
  await setMetaValue('drive_root_folder_name', rootFolderName);

  params.onProgress?.({ phase: 'Sync complete', current: totalOps, total: totalOps, progress: 1 });

  return {
    uploaded,
    downloaded,
    restoredMetadata,
    skipped,
    folderName: rootFolderName,
    durationMs: Date.now() - startedAt,
    errors,
  };
}

// Keep base64 helper import used if needed for future binary manifest extensions
void base64ToUint8Array;
void FileSystem;
