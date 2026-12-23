import * as FileSystem from 'expo-file-system/legacy';
import { APP_DIRS, ensureAppDirectories } from './fileScanner';
import { categorizeFile } from './fileCategorizer';
import { upsertDocument } from '../db/repository';
import { DocumentRecord } from '../types/document';
import { base64ToUint8Array, uint8ArrayToBase64 } from '../utils/base64';

export type NewNoteKind = 'txt' | 'md';

/**
 * Creates a lightweight offline note (.txt or .md).
 */
export async function createNewNote(
  kind: NewNoteKind,
  rawTitle: string
): Promise<DocumentRecord> {
  await ensureAppDirectories();

  const cleanBase = (rawTitle.trim() || `Note_${Date.now()}`).replace(
    /[/\\:*?"<>|#%]/g,
    '_'
  );
  const fileName = cleanBase.toLowerCase().endsWith(`.${kind}`)
    ? cleanBase
    : `${cleanBase}.${kind}`;
  const uri = `${APP_DIRS.created}${Date.now()}_${encodeURIComponent(fileName)}`;

  const initialContent = '';

  await FileSystem.writeAsStringAsync(uri, initialContent, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const info = await FileSystem.getInfoAsync(uri);
  const meta = categorizeFile(fileName);

  return upsertDocument({
    uri,
    displayName: fileName,
    extension: meta.extension,
    category: meta.category,
    mimeType: meta.mimeType,
    sizeBytes: info.exists && 'size' in info ? info.size : initialContent.length,
    modifiedAt: Date.now(),
    lastOpenedAt: Date.now(),
    sourceFolder: 'Created',
    contentHash: null,
    extractedPreview: null,
  });
}

/**
 * Ensures file:// URIs with raw spaces, #, or ? in path segments are safely percent-encoded
 * so Android Uri.parse() does not truncate filenames.
 */
export function normalizeLocalFileUri(uri: string): string {
  if (!uri.startsWith('file://')) return uri;
  const rawPath = uri.slice('file://'.length);
  const encodedPath = rawPath
    .split('/')
    .map((seg) => {
      if (!seg) return seg;
      try {
        return encodeURIComponent(decodeURIComponent(seg));
      } catch {
        return encodeURIComponent(seg);
      }
    })
    .join('/');
  return `file://${encodedPath}`;
}

export async function readFileAsUint8Array(uri: string): Promise<Uint8Array> {
  const candidates = uri.startsWith('file://')
    ? Array.from(new Set([uri, normalizeLocalFileUri(uri)]))
    : [uri];

  let lastErr: unknown = null;
  for (const candidate of candidates) {
    try {
      const base64 = await FileSystem.readAsStringAsync(candidate, {
        encoding: FileSystem.EncodingType.Base64,
      });
      return base64ToUint8Array(base64);
    } catch (err) {
      lastErr = err;
    }
  }

  try {
    const res = await fetch(uri);
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    throw lastErr instanceof Error
      ? lastErr
      : new Error('Unable to read document bytes');
  }
}

/**
 * Writes binary bytes to Folio's Edits/Exports directory and indexes it in SQLite.
 */
export async function saveBinaryDocument(
  rawFileName: string,
  bytes: Uint8Array,
  mimeOverride?: string,
  sourceFolder: 'Edits' | 'Created' = 'Edits'
): Promise<DocumentRecord> {
  await ensureAppDirectories();
  const safeName = rawFileName.replace(/[/\\:*?"<>|#%]/g, '_');
  const uri = `${APP_DIRS.created}${Date.now()}_${encodeURIComponent(safeName)}`;
  await FileSystem.writeAsStringAsync(uri, uint8ArrayToBase64(bytes), {
    encoding: FileSystem.EncodingType.Base64,
  });
  const meta = categorizeFile(safeName);
  return upsertDocument({
    uri,
    displayName: safeName,
    extension: meta.extension,
    category: meta.category,
    mimeType: mimeOverride || meta.mimeType,
    sizeBytes: bytes.length,
    modifiedAt: Date.now(),
    lastOpenedAt: Date.now(),
    sourceFolder,
    contentHash: null,
    extractedPreview: null,
  });
}

export async function writeUint8ArrayToFile(uri: string, bytes: Uint8Array): Promise<void> {
  await FileSystem.writeAsStringAsync(uri, uint8ArrayToBase64(bytes), {
    encoding: FileSystem.EncodingType.Base64,
  });
}
