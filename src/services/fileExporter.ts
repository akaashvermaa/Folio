import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { DocumentRecord } from '../types/document';
import { cleanDisplayName } from './fileCategorizer';
import { readFileAsUint8Array } from './documentCreator';
import { APP_DIRS, ensureAppDirectories } from './fileScanner';
import { uint8ArrayToBase64 } from '../utils/base64';

export interface ExportResult {
  saved: boolean;
  method: 'saf' | 'share';
  message: string;
}

/**
 * Shares any Folio document reliably — if the URI is a SAF content:// URI
 * (which Android expo-sharing rejects), stages a temporary local copy in cache first.
 */
export async function shareDocumentSafely(doc: DocumentRecord): Promise<void> {
  const cleanName = cleanDisplayName(doc.displayName);
  let shareUri = doc.uri;

  if (doc.uri.startsWith('content://')) {
    await ensureAppDirectories();
    const safeFileName = cleanName.replace(/[/\\:*?"<>|#%]/g, '_');
    const cachedUri = `${APP_DIRS.cache}share_${Date.now()}_${encodeURIComponent(safeFileName)}`;
    const bytes = await readFileAsUint8Array(doc.uri);
    await FileSystem.writeAsStringAsync(cachedUri, uint8ArrayToBase64(bytes), {
      encoding: FileSystem.EncodingType.Base64,
    });
    shareUri = cachedUri;
  }

  await Sharing.shareAsync(shareUri, {
    mimeType: doc.mimeType,
    dialogTitle: `Share ${cleanName}`,
  });
}

/**
 * Exports a copy of any Folio document to device storage:
 * - On Android: lets the user pick a destination folder via SAF and writes the file directly.
 * - On iOS (or if SAF is unavailable): opens the native Save to Files / Share sheet.
 */
export async function exportDocumentToDevice(
  doc: DocumentRecord
): Promise<ExportResult> {
  const cleanName = cleanDisplayName(doc.displayName);

  if (Platform.OS === 'android' && FileSystem.StorageAccessFramework) {
    try {
      const permissions =
        await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
      if (permissions.granted) {
        // Read bytes BEFORE creating the SAF file so a read error never leaves a 0-byte orphan
        const bytes = await readFileAsUint8Array(doc.uri);
        const destUri = await FileSystem.StorageAccessFramework.createFileAsync(
          permissions.directoryUri,
          cleanName,
          doc.mimeType || 'application/octet-stream'
        );
        await FileSystem.writeAsStringAsync(destUri, uint8ArrayToBase64(bytes), {
          encoding: FileSystem.EncodingType.Base64,
        });
        return {
          saved: true,
          method: 'saf',
          message: `Saved "${cleanName}" to selected folder.`,
        };
      }
      return { saved: false, method: 'saf', message: 'Export cancelled.' };
    } catch {
      // Fall back to Share Sheet if SAF folder write fails
    }
  }

  await shareDocumentSafely(doc);
  return {
    saved: true,
    method: 'share',
    message: `Opened share sheet for "${cleanName}".`,
  };
}
