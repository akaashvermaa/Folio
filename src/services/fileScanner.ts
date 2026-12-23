import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import { Linking, PermissionsAndroid, Platform } from 'react-native';
import {
  categorizeFile,
  cleanDisplayName,
  inferSourceFolder,
  isSupportedDocumentExtension,
} from './fileCategorizer';
import {
  IndexedUriMeta,
  deleteDocumentRecord,
  findDuplicateDocument,
  getAllDocuments,
  getAllIndexedUriMeta,
  getMetaValue,
  setMetaValue,
  upsertDocument,
} from '../db/repository';
import { DocumentRecord, ScanResult } from '../types/document';
import { uint8ArrayToBase64 } from '../utils/base64';
import { normalizeLocalFileUri } from './documentCreator';

function safeDecodeUri(uri: string): string {
  try {
    return decodeURIComponent(uri);
  } catch {
    return uri;
  }
}

function uriLookupKeys(uri: string): string[] {
  const keys = new Set<string>([uri]);
  if (uri.startsWith('file://')) {
    keys.add(normalizeLocalFileUri(uri));
  }
  keys.add(safeDecodeUri(uri));
  return Array.from(keys);
}

async function buildExistingUriIndex(): Promise<Map<string, IndexedUriMeta>> {
  const map = new Map<string, IndexedUriMeta>();
  const rows = await getAllIndexedUriMeta();
  for (const row of rows) {
    for (const key of uriLookupKeys(row.uri)) {
      map.set(key, row);
    }
  }
  return map;
}

function findExistingUriMeta(
  index: Map<string, IndexedUriMeta>,
  uri: string
): IndexedUriMeta | undefined {
  for (const key of uriLookupKeys(uri)) {
    const hit = index.get(key);
    if (hit) return hit;
  }
  return undefined;
}

function registerUriMeta(
  index: Map<string, IndexedUriMeta>,
  meta: IndexedUriMeta
): void {
  for (const key of uriLookupKeys(meta.uri)) {
    index.set(key, meta);
  }
}

function isFileUnchanged(
  existing: IndexedUriMeta,
  sizeBytes: number,
  modifiedAt: number,
  hasModTime: boolean
): boolean {
  if (existing.deletedAt !== null) return true;
  if (existing.sizeBytes !== sizeBytes) return false;
  if (!hasModTime) return true;
  return Math.abs(existing.modifiedAt - modifiedAt) <= 2000;
}

export const APP_DIRS = {
  root: `${FileSystem.documentDirectory ?? ''}doccommand/`,
  imports: `${FileSystem.documentDirectory ?? ''}doccommand/imports/`,
  created: `${FileSystem.documentDirectory ?? ''}doccommand/created/`,
  cache: `${FileSystem.cacheDirectory ?? ''}doccommand_cache/`,
};

export async function ensureAppDirectories(): Promise<void> {
  for (const dir of Object.values(APP_DIRS)) {
    if (!dir) continue;
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    }
  }
}

async function copyAssetSafely(sourceUri: string, destUri: string): Promise<string> {
  // 1. Try direct native copy first (fast path in standalone builds)
  try {
    await FileSystem.copyAsync({ from: sourceUri, to: destUri });
    return destUri;
  } catch {
    // Expo Go SDK 58 restricts copyAsync from host.exp.exponent/cache/DocumentPicker
  }

  // 2. Fallback: stream bytes via fetch() and write into our managed workspace
  try {
    const response = await fetch(sourceUri);
    const buffer = await response.arrayBuffer();
    const base64 = uint8ArrayToBase64(new Uint8Array(buffer));
    await FileSystem.writeAsStringAsync(destUri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return destUri;
  } catch {
    // 3. Last resort: use the picker URI directly so import never crashes
    return sourceUri;
  }
}

/**
 * Prompts the user to pick one or more files from device storage / iCloud / Downloads
 * and safely copies them into DocCommand's managed workspace for reliable offline access.
 */
export async function importDocumentsViaPicker(): Promise<DocumentRecord[]> {
  await ensureAppDirectories();
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    multiple: true,
    copyToCacheDirectory: true,
  });

  if (result.canceled || !result.assets?.length) {
    return [];
  }

  const imported: DocumentRecord[] = [];
  for (const asset of result.assets) {
    try {
      const safeName = (asset.name || `document_${Date.now()}`).replace(/[/\\:*?"<>|#%]/g, '_');
      const cleanedName = cleanDisplayName(safeName);

      // Deduplicate: if the same file (name + size) is already imported and exists on disk, reuse it
      if (asset.size && asset.size > 0) {
        const existing = await findDuplicateDocument(cleanedName, asset.size);
        if (existing) {
          try {
            const existingInfo = await FileSystem.getInfoAsync(existing.uri);
            if (existingInfo.exists) {
              imported.push(existing);
              continue;
            }
          } catch {
            // Existing URI unreadable; proceed to re-import
          }
        }
      }

      const destUri = `${APP_DIRS.imports}${Date.now()}_${encodeURIComponent(safeName)}`;
      const finalUri = await copyAssetSafely(asset.uri, destUri);

      let sizeBytes = asset.size ?? 0;
      if (!sizeBytes) {
        try {
          const info = await FileSystem.getInfoAsync(finalUri);
          if (info.exists && 'size' in info) sizeBytes = info.size;
        } catch {
          // Ignore size lookup failure on restricted cache paths
        }
      }

      const meta = categorizeFile(safeName, asset.mimeType ?? undefined);
      const record = await upsertDocument({
        uri: finalUri,
        displayName: cleanedName,
        extension: meta.extension,
        category: meta.category,
        mimeType: meta.mimeType,
        sizeBytes,
        modifiedAt: Date.now(),
        lastOpenedAt: null,
        sourceFolder: inferSourceFolder(asset.uri),
        contentHash: null,
        extractedPreview: null,
      });
      imported.push(record);
    } catch {
      // Skip unreadable file without crashing the app
    }
  }

  return imported;
}

/**
 * Android SAF folder grant & incremental scan (e.g., Downloads, Documents, WhatsApp Documents).
 * Battery-safe: only runs on-demand or when triggered, skips unmodified files.
 */
export async function grantAndScanAndroidFolder(): Promise<ScanResult> {
  const started = Date.now();
  const result: ScanResult = { added: 0, updated: 0, skipped: 0, errors: [], durationMs: 0 };

  if (Platform.OS !== 'android' || !FileSystem.StorageAccessFramework) {
    result.errors.push('Folder scanning via SAF is supported on Android devices.');
    result.durationMs = Date.now() - started;
    return result;
  }

  const permissions =
    await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!permissions.granted) {
    result.durationMs = Date.now() - started;
    return result;
  }

  const savedRaw = await getMetaValue('saf_folders');
  let savedFolders: string[] = [];
  if (savedRaw) {
    try {
      const parsed = JSON.parse(savedRaw);
      if (Array.isArray(parsed)) savedFolders = parsed as string[];
    } catch {
      savedFolders = [];
    }
  }
  if (!savedFolders.includes(permissions.directoryUri)) {
    savedFolders.push(permissions.directoryUri);
    await setMetaValue('saf_folders', JSON.stringify(savedFolders));
  }

  const folderResult = await scanSafDirectoryUri(permissions.directoryUri);
  folderResult.durationMs = Date.now() - started;
  return folderResult;
}

export async function scanSafDirectoryUri(
  directoryUri: string,
  existingIndex?: Map<string, IndexedUriMeta>
): Promise<ScanResult> {
  const started = Date.now();
  const result: ScanResult = { added: 0, updated: 0, skipped: 0, errors: [], durationMs: 0 };

  try {
    const uriIndex = existingIndex ?? (await buildExistingUriIndex());
    const entries = await FileSystem.StorageAccessFramework.readDirectoryAsync(directoryUri);
    const sourceFolder = inferSourceFolder(directoryUri);

    for (const entryUri of entries) {
      try {
        const decoded = safeDecodeUri(entryUri);
        const name = decoded.split('/').pop() || 'file';
        const meta = categorizeFile(name);

        if (!isSupportedDocumentExtension(meta.extension)) {
          result.skipped += 1;
          continue;
        }

        const info = await FileSystem.getInfoAsync(entryUri);
        const sizeBytes = info.exists && 'size' in info ? info.size : 0;
        const hasModTime = Boolean(
          info.exists && 'modificationTime' in info && info.modificationTime
        );
        const modifiedAt =
          hasModTime && 'modificationTime' in info && info.modificationTime
            ? Math.round(info.modificationTime * 1000)
            : Date.now();

        const existing = findExistingUriMeta(uriIndex, entryUri);
        if (existing) {
          if (isFileUnchanged(existing, sizeBytes, modifiedAt, hasModTime)) {
            result.skipped += 1;
            continue;
          }
          await upsertDocument({
            uri: existing.uri,
            displayName: name,
            extension: meta.extension,
            category: meta.category,
            mimeType: meta.mimeType,
            sizeBytes,
            modifiedAt,
            lastOpenedAt: null,
            sourceFolder,
            contentHash: null,
            extractedPreview: null,
          });
          registerUriMeta(uriIndex, { ...existing, sizeBytes, modifiedAt });
          result.updated += 1;
          continue;
        }

        const created = await upsertDocument({
          uri: entryUri,
          displayName: name,
          extension: meta.extension,
          category: meta.category,
          mimeType: meta.mimeType,
          sizeBytes,
          modifiedAt,
          lastOpenedAt: null,
          sourceFolder,
          contentHash: null,
          extractedPreview: null,
        });
        registerUriMeta(uriIndex, {
          id: created.id,
          uri: created.uri,
          sizeBytes: created.sizeBytes,
          modifiedAt: created.modifiedAt,
          deletedAt: null,
        });
        result.added += 1;
      } catch (err) {
        result.errors.push(err instanceof Error ? err.message : String(err));
      }
    }
  } catch (err) {
    result.errors.push(err instanceof Error ? err.message : String(err));
  }

  result.durationMs = Date.now() - started;
  return result;
}

/**
 * Scans DocCommand's managed workspace folders + all previously granted Android SAF folders.
 */
export async function runIncrementalScan(
  sharedUriIndex?: Map<string, IndexedUriMeta>
): Promise<ScanResult> {
  const started = Date.now();
  const total: ScanResult = { added: 0, updated: 0, skipped: 0, errors: [], durationMs: 0 };
  await ensureAppDirectories();
  const uriIndex = sharedUriIndex ?? (await buildExistingUriIndex());

  const localDirs = [
    { dir: APP_DIRS.imports, source: 'Imported' },
    { dir: APP_DIRS.created, source: 'Created' },
  ];

  for (const { dir, source } of localDirs) {
    try {
      const files = await FileSystem.readDirectoryAsync(dir);
      for (const fileName of files) {
        const fullUri = `${dir}${encodeURIComponent(fileName)}`;
        const info = await FileSystem.getInfoAsync(fullUri);
        if (!info.exists || info.isDirectory) continue;

        const sizeBytes = 'size' in info ? info.size : 0;
        const hasModTime = Boolean('modificationTime' in info && info.modificationTime);
        const modifiedAt =
          hasModTime && 'modificationTime' in info && info.modificationTime
            ? Math.round(info.modificationTime * 1000)
            : Date.now();

        const existing = findExistingUriMeta(uriIndex, fullUri);
        if (existing) {
          if (isFileUnchanged(existing, sizeBytes, modifiedAt, hasModTime)) {
            total.skipped += 1;
            continue;
          }
          const meta = categorizeFile(fileName);
          await upsertDocument({
            uri: existing.uri,
            displayName: cleanDisplayName(fileName),
            extension: meta.extension,
            category: meta.category,
            mimeType: meta.mimeType,
            sizeBytes,
            modifiedAt,
            lastOpenedAt: null,
            sourceFolder: source,
            contentHash: null,
            extractedPreview: null,
          });
          registerUriMeta(uriIndex, { ...existing, sizeBytes, modifiedAt });
          total.updated += 1;
          continue;
        }

        const meta = categorizeFile(fileName);
        const created = await upsertDocument({
          uri: fullUri,
          displayName: cleanDisplayName(fileName),
          extension: meta.extension,
          category: meta.category,
          mimeType: meta.mimeType,
          sizeBytes,
          modifiedAt,
          lastOpenedAt: null,
          sourceFolder: source,
          contentHash: null,
          extractedPreview: null,
        });
        registerUriMeta(uriIndex, {
          id: created.id,
          uri: created.uri,
          sizeBytes: created.sizeBytes,
          modifiedAt: created.modifiedAt,
          deletedAt: null,
        });
        total.added += 1;
      }
    } catch (err) {
      total.errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (Platform.OS === 'android') {
    const savedRaw = await getMetaValue('saf_folders');
    let savedFolders: string[] = [];
    if (savedRaw) {
      try {
        const parsed = JSON.parse(savedRaw);
        if (Array.isArray(parsed)) savedFolders = parsed as string[];
      } catch {
        savedFolders = [];
      }
    }
    for (const folderUri of savedFolders) {
      const r = await scanSafDirectoryUri(folderUri, uriIndex);
      total.added += r.added;
      total.updated += r.updated;
      total.skipped += r.skipped;
      total.errors.push(...r.errors);
    }
  }

  // Prune stale index entries for managed files that were deleted from disk
  try {
    const indexed = await getAllDocuments();
    for (const doc of indexed) {
      if (isManagedAppFile(doc.uri)) {
        const info = await FileSystem.getInfoAsync(doc.uri);
        if (!info.exists) {
          const normalized = normalizeLocalFileUri(doc.uri);
          const normInfo =
            normalized !== doc.uri
              ? await FileSystem.getInfoAsync(normalized)
              : null;
          if (!normInfo?.exists) {
            await deleteDocumentRecord(doc.id);
          }
        }
      }
    }
  } catch {
    // Non-fatal cleanup error
  }

  await setMetaValue('last_scan_at', String(Date.now()));
  total.durationMs = Date.now() - started;
  return total;
}

export function isManagedAppFile(uri: string): boolean {
  return (
    (Boolean(APP_DIRS.imports) && uri.startsWith(APP_DIRS.imports)) ||
    (Boolean(APP_DIRS.created) && uri.startsWith(APP_DIRS.created)) ||
    (Boolean(APP_DIRS.cache) && uri.startsWith(APP_DIRS.cache))
  );
}

/**
 * Deletes the physical file from disk ONLY if it lives inside Folio's managed
 * sandbox directories (never deletes original external device files).
 */
export async function deleteManagedFileIfOwned(uri: string): Promise<void> {
  if (!isManagedAppFile(uri)) return;
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    // Ignore if already removed
  }
}

/**
 * Physically renames a file on disk ONLY if it lives inside Folio's managed
 * sandbox directories (e.g. imports from WhatsApp / third-party apps or Created).
 * Returns the new URI on success, or the original URI if unmanaged or if moving fails.
 */
export async function renameManagedFileIfOwned(
  uri: string,
  newDisplayName: string
): Promise<string> {
  if (!isManagedAppFile(uri)) return uri;

  // Preserve exact parent directory (including extracted ZIP subfolders under created/)
  const lastSlash = uri.lastIndexOf('/');
  const parentDir = lastSlash >= 0 ? uri.slice(0, lastSlash + 1) : '';
  if (!parentDir) return uri;

  const sanitized = newDisplayName
    .trim()
    .replace(/[/\\:*?"<>|#%]/g, '_')
    .replace(/\s+/g, ' ');
  if (!sanitized) return uri;

  const lastDot = sanitized.lastIndexOf('.');
  const hasExt = lastDot > 0 && lastDot < sanitized.length - 1;
  const baseName = hasExt ? sanitized.slice(0, lastDot) : sanitized;
  const ext = hasExt ? sanitized.slice(lastDot) : '';

  try {
    let candidateName = sanitized;
    let targetUri = `${parentDir}${encodeURIComponent(candidateName)}`;
    if (targetUri === uri) return uri;

    // Avoid overwriting another managed file with the same name
    let counter = 1;
    while (counter < 100) {
      const info = await FileSystem.getInfoAsync(targetUri);
      if (!info.exists) break;
      candidateName = `${baseName} (${counter})${ext}`;
      targetUri = `${parentDir}${encodeURIComponent(candidateName)}`;
      if (targetUri === uri) return uri;
      counter += 1;
    }

    await FileSystem.moveAsync({ from: uri, to: targetUri });
    return targetUri;
  } catch {
    return uri;
  }
}

export interface StorageBreakdown {
  importsBytes: number;
  createdBytes: number;
  cacheBytes: number;
  totalBytes: number;
}

async function getDirectoryBytes(dir: string): Promise<number> {
  try {
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) return 0;
    const files = await FileSystem.readDirectoryAsync(dir);
    let total = 0;
    for (const f of files) {
      const fi = await FileSystem.getInfoAsync(`${dir}${encodeURIComponent(f)}`);
      if (fi.exists && 'size' in fi) total += fi.size;
    }
    return total;
  } catch {
    return 0;
  }
}

export async function getStorageBreakdown(): Promise<StorageBreakdown> {
  await ensureAppDirectories();
  const [importsBytes, createdBytes, cacheBytes] = await Promise.all([
    getDirectoryBytes(APP_DIRS.imports),
    getDirectoryBytes(APP_DIRS.created),
    getDirectoryBytes(APP_DIRS.cache),
  ]);
  return {
    importsBytes,
    createdBytes,
    cacheBytes,
    totalBytes: importsBytes + createdBytes + cacheBytes,
  };
}

const ANDROID_DEVICE_SCAN_DIRS = [
  { uri: 'file:///storage/emulated/0/Download/', source: 'Downloads' },
  { uri: 'file:///storage/emulated/0/Documents/', source: 'Documents' },
  {
    uri: 'file:///storage/emulated/0/Android/media/com.whatsapp/WhatsApp/Media/WhatsApp%20Documents/',
    source: 'WhatsApp',
  },
  {
    uri: 'file:///storage/emulated/0/WhatsApp/Media/WhatsApp%20Documents/',
    source: 'WhatsApp',
  },
  {
    uri: 'file:///storage/emulated/0/Telegram/Telegram%20Documents/',
    source: 'Telegram',
  },
  {
    uri: 'file:///storage/emulated/0/Download/Telegram/',
    source: 'Telegram',
  },
];

async function walkAndroidDirectory(
  dirUri: string,
  source: string,
  depth: number,
  result: ScanResult,
  uriIndex: Map<string, IndexedUriMeta>
): Promise<boolean> {
  if (depth > 3) return false;
  try {
    const entries = await FileSystem.readDirectoryAsync(dirUri);
    for (const entryName of entries) {
      if (entryName.startsWith('.')) continue;
      const encodedName = encodeURIComponent(entryName);
      const fullUri = `${dirUri}${encodedName}`;
      try {
        const info = await FileSystem.getInfoAsync(fullUri);
        if (!info.exists) continue;
        if (info.isDirectory) {
          await walkAndroidDirectory(`${fullUri}/`, source, depth + 1, result, uriIndex);
          continue;
        }
        const meta = categorizeFile(entryName);
        if (!isSupportedDocumentExtension(meta.extension)) {
          result.skipped += 1;
          continue;
        }
        const sizeBytes = 'size' in info ? info.size : 0;
        const hasModTime = Boolean('modificationTime' in info && info.modificationTime);
        const modifiedAt =
          hasModTime && 'modificationTime' in info && info.modificationTime
            ? Math.round(info.modificationTime * 1000)
            : Date.now();

        const existing = findExistingUriMeta(uriIndex, fullUri);
        if (existing) {
          if (isFileUnchanged(existing, sizeBytes, modifiedAt, hasModTime)) {
            result.skipped += 1;
            continue;
          }
          await upsertDocument({
            uri: existing.uri,
            displayName: cleanDisplayName(entryName),
            extension: meta.extension,
            category: meta.category,
            mimeType: meta.mimeType,
            sizeBytes,
            modifiedAt,
            lastOpenedAt: null,
            sourceFolder: source,
            contentHash: null,
            extractedPreview: null,
          });
          registerUriMeta(uriIndex, { ...existing, sizeBytes, modifiedAt });
          result.updated += 1;
          continue;
        }

        const created = await upsertDocument({
          uri: fullUri,
          displayName: cleanDisplayName(entryName),
          extension: meta.extension,
          category: meta.category,
          mimeType: meta.mimeType,
          sizeBytes,
          modifiedAt,
          lastOpenedAt: null,
          sourceFolder: source,
          contentHash: null,
          extractedPreview: null,
        });
        registerUriMeta(uriIndex, {
          id: created.id,
          uri: created.uri,
          sizeBytes: created.sizeBytes,
          modifiedAt: created.modifiedAt,
          deletedAt: null,
        });
        result.added += 1;
      } catch (entryErr) {
        result.errors.push(
          `${entryName}: ${entryErr instanceof Error ? entryErr.message : String(entryErr)}`
        );
      }
    }
    return true;
  } catch (dirErr) {
    result.errors.push(
      `${source}: ${dirErr instanceof Error ? dirErr.message : String(dirErr)}`
    );
    return false;
  }
}

/**
 * Scans standard Android folders (Downloads, Documents, WhatsApp, Telegram)
 * plus any SAF-linked folders and imports all supported PDFs & documents in-place.
 */
export interface ScanProgress {
  folder: string;
  found: number;
  progress: number; // 0..1
}

export async function scanAllDeviceDocuments(
  onProgress?: (state: ScanProgress) => void
): Promise<
  ScanResult & {
    needsAllFilesPermission: boolean;
    byFolder: Record<string, number>;
  }
> {
  const started = Date.now();
  onProgress?.({ folder: 'Workspace', found: 0, progress: 0.1 });
  const uriIndex = await buildExistingUriIndex();
  const base = await runIncrementalScan(uriIndex);
  const deviceResult: ScanResult = {
    added: 0,
    updated: 0,
    skipped: 0,
    errors: [],
    durationMs: 0,
  };
  const byFolder: Record<string, number> = {};

  let readableDirCount = 0;

  if (Platform.OS === 'android') {
    const totalDirs = ANDROID_DEVICE_SCAN_DIRS.length;
    for (let i = 0; i < totalDirs; i++) {
      const dir = ANDROID_DEVICE_SCAN_DIRS[i];
      const before = deviceResult.added;
      onProgress?.({
        folder: dir.source,
        found: base.added + deviceResult.added,
        progress: 0.15 + ((i + 0.5) / totalDirs) * 0.8,
      });
      const readable = await walkAndroidDirectory(
        dir.uri,
        dir.source,
        0,
        deviceResult,
        uriIndex
      );
      if (readable) readableDirCount += 1;
      const delta = deviceResult.added - before;
      if (delta > 0) {
        byFolder[dir.source] = (byFolder[dir.source] ?? 0) + delta;
      }
    }
  }

  base.added += deviceResult.added;
  base.updated += deviceResult.updated;
  base.skipped += deviceResult.skipped;
  base.errors.push(...deviceResult.errors);
  base.durationMs = Date.now() - started;

  onProgress?.({ folder: 'Done', found: base.added, progress: 1 });

  const foundAnyDeviceEntry =
    deviceResult.added + deviceResult.updated + deviceResult.skipped > 0;
  return {
    ...base,
    byFolder,
    // On Android 11+ scoped storage without MANAGE_EXTERNAL_STORAGE, readDirectoryAsync
    // returns [] without throwing, so require at least one visible device entry.
    needsAllFilesPermission: Platform.OS === 'android' && !foundAnyDeviceEntry,
  };
}

/**
 * Checks whether Folio can currently read device Downloads / Documents folders.
 */
export async function hasDeviceStorageAccess(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  for (const dir of ANDROID_DEVICE_SCAN_DIRS.slice(0, 2)) {
    try {
      const entries = await FileSystem.readDirectoryAsync(dir.uri);
      if (entries.length > 0) return true;
    } catch {
      // Permission not granted yet
    }
  }
  return false;
}

/**
 * Opens Android's exact "All files access" system permission screen for Folio.
 * Falls back to the generic All Files list or App Info on older Android.
 */
export async function openAllFilesAccessSettings(): Promise<void> {
  if (Platform.OS !== 'android') return;

  try {
    await Linking.sendIntent('android.settings.MANAGE_APP_ALL_FILES_ACCESS_PERMISSION', [
      { key: 'android.provider.extra.APP_PACKAGE', value: 'com.phoneutility.folio' },
    ]);
    return;
  } catch {
    // Fall back to global All Files Access list
  }

  try {
    await Linking.sendIntent('android.settings.MANAGE_ALL_FILES_ACCESS_PERMISSION');
    return;
  } catch {
    // Fallback for Android 10 and below
  }

  try {
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 33;
    if (apiLevel < 33) {
      await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE
      );
      return;
    }
  } catch {
    // Fall through to App Settings
  }

  await Linking.openSettings();
}

export async function clearDocumentCache(): Promise<number> {
  try {
    const info = await FileSystem.getInfoAsync(APP_DIRS.cache);
    if (!info.exists) return 0;
    const files = await FileSystem.readDirectoryAsync(APP_DIRS.cache);
    let freed = 0;
    for (const f of files) {
      const target = `${APP_DIRS.cache}${encodeURIComponent(f)}`;
      const fi = await FileSystem.getInfoAsync(target);
      if (fi.exists && 'size' in fi) freed += fi.size;
      await FileSystem.deleteAsync(target, { idempotent: true });
    }
    return freed;
  } catch {
    return 0;
  }
}
