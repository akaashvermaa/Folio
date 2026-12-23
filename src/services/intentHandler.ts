import * as FileSystem from 'expo-file-system/legacy';
import {
  categorizeFile,
  cleanDisplayName,
  inferSourceFolder,
  isSupportedDocumentExtension,
} from './fileCategorizer';
import { APP_DIRS, ensureAppDirectories } from './fileScanner';
import { upsertDocument } from '../db/repository';
import { DocumentRecord } from '../types/document';
import { readFileAsUint8Array } from './documentCreator';
import { detectFileFormatFromBytes } from './magicBytes';
import { uint8ArrayToBase64 } from '../utils/base64';

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Copies an incoming content:// URI into Folio's managed imports directory
 * using multiple Android-safe strategies (never relying solely on fetch(),
 * which fails on content:// in React Native Android).
 */
async function copyContentUriToManagedFile(
  sourceUri: string,
  destUri: string
): Promise<string> {
  const errors: string[] = [];

  // 1. Direct native ContentResolver stream copy (fastest, zero base64 RAM overhead)
  try {
    await FileSystem.copyAsync({ from: sourceUri, to: destUri });
    const info = await FileSystem.getInfoAsync(destUri);
    if (info.exists && (!('size' in info) || info.size > 0)) {
      return destUri;
    }
  } catch (err) {
    errors.push(`copyAsync: ${err instanceof Error ? err.message : String(err)}`);
  }

  // 2. Fallback: readAsStringAsync(Base64) via ContentResolver
  try {
    const b64 = await FileSystem.readAsStringAsync(sourceUri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    if (b64 && b64.length > 0) {
      await FileSystem.writeAsStringAsync(destUri, b64, {
        encoding: FileSystem.EncodingType.Base64,
      });
      return destUri;
    }
  } catch (err) {
    errors.push(`readAsStringAsync: ${err instanceof Error ? err.message : String(err)}`);
  }

  // 3. Last resort: fetch()
  try {
    const res = await fetch(sourceUri);
    const buf = await res.arrayBuffer();
    if (buf.byteLength > 0) {
      await FileSystem.writeAsStringAsync(
        destUri,
        uint8ArrayToBase64(new Uint8Array(buf)),
        { encoding: FileSystem.EncodingType.Base64 }
      );
      return destUri;
    }
  } catch (err) {
    errors.push(`fetch: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Clean up any 0-byte orphan temp file before failing
  try {
    await FileSystem.deleteAsync(destUri, { idempotent: true });
  } catch {
    // Ignore cleanup error
  }

  throw new Error(
    `Unable to read shared file from source app (${errors.join(' | ') || 'empty stream'}).`
  );
}

/**
 * Resolves an incoming OS "Open With" or "Share To" URL (content:// or file://),
 * copies ephemeral content URIs safely into Folio's managed workspace, detects
 * the real file format from magic bytes if the URI has no extension (e.g. WhatsApp UUIDs),
 * and indexes it.
 */
export async function handleIncomingFileUrl(url: string): Promise<DocumentRecord | null> {
  if (!url) return null;
  if (!url.startsWith('content://') && !url.startsWith('file://')) {
    return null;
  }

  await ensureAppDirectories();

  const decoded = safeDecodeURIComponent(url);
  const rawName = decoded.split('/').pop()?.split('?')[0] || `shared_${Date.now()}`;
  let safeName = rawName.replace(/[/\\:*?"<>|#%]/g, '_');
  const diskSafeName = safeName.replace(/[^a-zA-Z0-9._-]/g, '_');

  let managedUri = url;
  if (url.startsWith('content://')) {
    const tempDest = `${APP_DIRS.imports}${Date.now()}_${diskSafeName}`;
    managedUri = await copyContentUriToManagedFile(url, tempDest);
  }

  let meta = categorizeFile(safeName);
  let detectedMime: string | undefined;

  // If URI had no recognized extension (e.g. WhatsApp content://.../item/<uuid>), sniff magic bytes!
  if (!isSupportedDocumentExtension(meta.extension)) {
    try {
      const bytes = await readFileAsUint8Array(managedUri);
      const detected = await detectFileFormatFromBytes(bytes);
      if (detected) {
        const source = inferSourceFolder(url);
        const cleanBase = cleanDisplayName(safeName).replace(/\.[^.]+$/, '');
        const niceBase =
          !cleanBase || cleanBase === 'document'
            ? `${source}_${detected.defaultBaseName}`
            : cleanBase;
        safeName = `${niceBase}.${detected.extension}`;
        detectedMime = detected.mimeType;

        // Move if already in imports/, otherwise copy so we never remove an external device file
        const renamedDiskName = safeName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const renamedUri = `${APP_DIRS.imports}${Date.now()}_${renamedDiskName}`;
        if (managedUri.startsWith(APP_DIRS.imports)) {
          await FileSystem.moveAsync({ from: managedUri, to: renamedUri });
        } else {
          await FileSystem.copyAsync({ from: managedUri, to: renamedUri });
        }
        managedUri = renamedUri;
        meta = categorizeFile(safeName, detectedMime);
      }
    } catch {
      // Keep original file if sniffing fails
    }
  }

  const info = await FileSystem.getInfoAsync(managedUri);

  return upsertDocument({
    uri: managedUri,
    displayName: cleanDisplayName(safeName),
    extension: meta.extension,
    category: meta.category,
    mimeType: detectedMime ?? meta.mimeType,
    sizeBytes: info.exists && 'size' in info ? info.size : 0,
    modifiedAt: Date.now(),
    lastOpenedAt: Date.now(),
    sourceFolder: inferSourceFolder(url),
    contentHash: null,
    extractedPreview: null,
  });
}
