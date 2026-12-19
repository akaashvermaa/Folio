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

  const decoded = decodeURIComponent(url);
  const rawName = decoded.split('/').pop()?.split('?')[0] || `shared_${Date.now()}`;
  let safeName = rawName.replace(/[/\\:*?"<>|]/g, '_');

  let managedUri = url;
  if (url.startsWith('content://')) {
    const tempDest = `${APP_DIRS.imports}${Date.now()}_${safeName}`;
    try {
      await FileSystem.copyAsync({ from: url, to: tempDest });
      managedUri = tempDest;
    } catch {
      const res = await fetch(url);
      const buf = await res.arrayBuffer();
      await FileSystem.writeAsStringAsync(
        tempDest,
        uint8ArrayToBase64(new Uint8Array(buf)),
        { encoding: FileSystem.EncodingType.Base64 }
      );
      managedUri = tempDest;
    }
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

        // Move to a properly extensioned filename inside imports/
        const renamedUri = `${APP_DIRS.imports}${Date.now()}_${safeName}`;
        await FileSystem.moveAsync({ from: managedUri, to: renamedUri });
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
