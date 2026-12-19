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
    /[/\\:*?"<>|]/g,
    '_'
  );
  const fileName = cleanBase.toLowerCase().endsWith(`.${kind}`)
    ? cleanBase
    : `${cleanBase}.${kind}`;
  const uri = `${APP_DIRS.created}${Date.now()}_${fileName}`;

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

export async function readFileAsUint8Array(uri: string): Promise<Uint8Array> {
  try {
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return base64ToUint8Array(base64);
  } catch {
    const res = await fetch(uri);
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  }
}

export async function writeUint8ArrayToFile(uri: string, bytes: Uint8Array): Promise<void> {
  await FileSystem.writeAsStringAsync(uri, uint8ArrayToBase64(bytes), {
    encoding: FileSystem.EncodingType.Base64,
  });
}
