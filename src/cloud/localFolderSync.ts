import * as FileSystem from 'expo-file-system/legacy';
import {
  addDocumentToCollection,
  createCollection,
  getAllDocuments,
  getCollectionDocumentsMap,
  getCollections,
  getMetaValue,
  setMetaValue,
  toggleFavorite,
  upsertDocument,
} from '../db/repository';
import { categorizeFile, cleanDisplayName } from '../services/fileCategorizer';
import { readFileAsUint8Array, writeUint8ArrayToFile } from '../services/documentCreator';
import { APP_DIRS, ensureAppDirectories } from '../services/fileScanner';
import { base64ToUint8Array, uint8ArrayToBase64 } from '../utils/base64';
import {
  DriveSyncResult,
  FOLIO_MANIFEST_FILENAME,
  FolioSyncManifest,
  SyncProgress,
  buildSyncManifest,
  getSyncFolderForCategory,
  makeSyncKey,
  parseSyncManifest,
} from './syncManifest';

const SAF_SYNC_URI_KEY = 'saf_sync_folder_uri';
const SAF_SYNC_NAME_KEY = 'saf_sync_folder_name';
const SAF_LAST_SYNCED_KEY = 'saf_last_synced_at';
const MAX_LOCAL_SYNC_BYTES = 25 * 1024 * 1024;

function decodeSafFileName(uri: string): string {
  const decoded = decodeURIComponent(uri);
  const slash = decoded.lastIndexOf('/');
  const colon = decoded.lastIndexOf(':');
  const idx = Math.max(slash, colon);
  return idx >= 0 ? decoded.slice(idx + 1) : decoded;
}

export async function getSavedSyncFolder(): Promise<{
  uri: string | null;
  name: string | null;
  lastSyncedAt: number | null;
}> {
  const [uri, name, last] = await Promise.all([
    getMetaValue(SAF_SYNC_URI_KEY),
    getMetaValue(SAF_SYNC_NAME_KEY),
    getMetaValue(SAF_LAST_SYNCED_KEY),
  ]);
  return {
    uri,
    name,
    lastSyncedAt: last ? Number(last) : null,
  };
}

/**
 * 10-second Zero-OAuth Sync Folder picker using Android Storage Access Framework.
 * User picks ANY folder (e.g. a DriveSync / FolderSync / Syncthing / Backup folder).
 */
export async function pickSyncFolder(): Promise<{ uri: string; name: string } | null> {
  const perm = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!perm.granted || !perm.directoryUri) return null;

  const folderName = decodeSafFileName(perm.directoryUri) || 'Sync Folder';
  await setMetaValue(SAF_SYNC_URI_KEY, perm.directoryUri);
  await setMetaValue(SAF_SYNC_NAME_KEY, folderName);
  return { uri: perm.directoryUri, name: folderName };
}

export async function clearSavedSyncFolder(): Promise<void> {
  await setMetaValue(SAF_SYNC_URI_KEY, '');
  await setMetaValue(SAF_SYNC_NAME_KEY, '');
}

/**
 * 2-way Sync & Restore with the chosen SAF Sync Folder.
 * Uses flat prefix naming (`PDF__Resume.pdf`, `Sheets__Budget.csv`) + `.folio-manifest.json`
 * so Android SAF never hits nested-directory permission bugs and any cloud sync app
 * (DriveSync, FolderSync, Syncthing) mirrors it reliably across devices.
 */
export async function runLocalFolderSync(
  onProgress?: (p: SyncProgress) => void
): Promise<DriveSyncResult> {
  const startedAt = Date.now();
  const saved = await getSavedSyncFolder();
  if (!saved.uri) {
    throw new Error('No sync folder selected yet. Tap "Pick Sync Folder" first.');
  }

  const rootUri = saved.uri;
  const folderName = saved.name || 'Sync Folder';
  const errors: string[] = [];
  let uploaded = 0;
  let downloaded = 0;
  let restoredMetadata = 0;
  let skipped = 0;

  onProgress?.({ phase: 'Scanning sync folder…', current: 0, total: 1, progress: 0.08 });

  const entries = await FileSystem.StorageAccessFramework.readDirectoryAsync(rootUri);
  let manifestUri: string | null = null;
  const remoteFiles = new Map<string, { uri: string; rawName: string; categoryFolder: string; fileName: string }>();

  for (const entryUri of entries) {
    const rawName = decodeSafFileName(entryUri);
    if (rawName === FOLIO_MANIFEST_FILENAME) {
      manifestUri = entryUri;
      continue;
    }
    const sepIdx = rawName.indexOf('__');
    const categoryFolder = sepIdx > 0 ? rawName.slice(0, sepIdx) : 'Other';
    const fileName = sepIdx > 0 ? rawName.slice(sepIdx + 2) : rawName;
    if (!fileName || fileName.startsWith('.')) continue;
    remoteFiles.set(makeSyncKey(categoryFolder, fileName), {
      uri: entryUri,
      rawName,
      categoryFolder,
      fileName,
    });
  }

  // 1. Read manifest if present
  let remoteManifest: FolioSyncManifest | null = null;
  if (manifestUri) {
    try {
      const raw = await FileSystem.readAsStringAsync(manifestUri, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      remoteManifest = parseSyncManifest(raw);
    } catch {
      // Continue without manifest
    }
  }

  // 2. Restore collections from manifest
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

  // 3. Diff local vs sync folder
  const localDocs = await getAllDocuments({ category: 'all' });
  const localKeys = new Set(
    localDocs.map((d) => makeSyncKey(getSyncFolderForCategory(d.category), d.displayName))
  );

  const toDownload = Array.from(remoteFiles.entries()).filter(([key]) => !localKeys.has(key));
  const toUpload = localDocs.filter(
    (d) => !remoteFiles.has(makeSyncKey(getSyncFolderForCategory(d.category), d.displayName))
  );

  const totalOps = Math.max(1, toDownload.length + toUpload.length);
  let done = 0;

  await ensureAppDirectories();

  // 4. Download/restore missing files from sync folder into Folio
  for (const [key, remote] of toDownload) {
    done += 1;
    onProgress?.({
      phase: `Restoring ${remote.fileName}`,
      current: done,
      total: totalOps,
      progress: 0.15 + (done / totalOps) * 0.75,
    });
    try {
      const b64 = await FileSystem.readAsStringAsync(remote.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const bytes = base64ToUint8Array(b64);
      const safeName = remote.fileName.replace(/[/\\:*?"<>|]/g, '_');
      const destUri = `${APP_DIRS.imports}${Date.now()}_${safeName}`;
      await writeUint8ArrayToFile(destUri, bytes);

      const manifestMeta = manifestEntryMap.get(key);
      const cat = categorizeFile(safeName);
      const inserted = await upsertDocument({
        uri: destUri,
        displayName: cleanDisplayName(manifestMeta?.name ?? safeName),
        extension: cat.extension,
        category: manifestMeta?.category ?? cat.category,
        mimeType: cat.mimeType,
        sizeBytes: bytes.length,
        modifiedAt: manifestMeta?.modifiedAt ?? Date.now(),
        lastOpenedAt: null,
        sourceFolder: manifestMeta?.sourceFolder ?? `Sync · ${remote.categoryFolder}`,
        contentHash: null,
        extractedPreview: null,
      });

      if (manifestMeta?.isFavorite) {
        await toggleFavorite(inserted.id);
        restoredMetadata += 1;
      }
      if (manifestMeta?.collections?.length) {
        for (const colName of manifestMeta.collections) {
          const col = colByName.get(colName.toLowerCase());
          if (col) await addDocumentToCollection(inserted.id, col.id);
        }
      }
      downloaded += 1;
    } catch (err) {
      errors.push(`Restore ${remote.fileName}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  // 5. Export missing local files into sync folder
  for (const doc of toUpload) {
    done += 1;
    const catFolder = getSyncFolderForCategory(doc.category);
    const cleanName = cleanDisplayName(doc.displayName).replace(/[/\\:*?"<>|]/g, '_');
    onProgress?.({
      phase: `Syncing ${cleanName}`,
      current: done,
      total: totalOps,
      progress: 0.15 + (done / totalOps) * 0.75,
    });

    if (doc.sizeBytes > MAX_LOCAL_SYNC_BYTES) {
      skipped += 1;
      continue;
    }

    try {
      const bytes = await readFileAsUint8Array(doc.uri);
      const b64 = uint8ArrayToBase64(bytes);
      const targetName = `${catFolder}__${cleanName}`;
      const newUri = await FileSystem.StorageAccessFramework.createFileAsync(
        rootUri,
        targetName,
        doc.mimeType || 'application/octet-stream'
      );
      await FileSystem.writeAsStringAsync(newUri, b64, {
        encoding: FileSystem.EncodingType.Base64,
      });
      uploaded += 1;
    } catch (err) {
      errors.push(`Sync ${cleanName}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  // 6. Write updated manifest
  onProgress?.({
    phase: 'Saving manifest…',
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
  const manifestText = JSON.stringify(updatedManifest, null, 2);

  try {
    if (manifestUri) {
      await FileSystem.writeAsStringAsync(manifestUri, manifestText, {
        encoding: FileSystem.EncodingType.UTF8,
      });
    } else {
      const createdManifestUri = await FileSystem.StorageAccessFramework.createFileAsync(
        rootUri,
        FOLIO_MANIFEST_FILENAME,
        'application/json'
      );
      await FileSystem.writeAsStringAsync(createdManifestUri, manifestText, {
        encoding: FileSystem.EncodingType.UTF8,
      });
    }
  } catch {
    // Non-fatal
  }

  await setMetaValue(SAF_LAST_SYNCED_KEY, String(Date.now()));
  onProgress?.({ phase: 'Sync complete', current: totalOps, total: totalOps, progress: 1 });

  return {
    uploaded,
    downloaded,
    restoredMetadata,
    skipped,
    folderName,
    durationMs: Date.now() - startedAt,
    errors,
  };
}
