import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { DocumentRecord } from '../types/document';
import { cleanDisplayName } from './fileCategorizer';
import { readFileAsUint8Array } from './documentCreator';
import { uint8ArrayToBase64 } from '../utils/base64';

export interface ExportResult {
  saved: boolean;
  method: 'saf' | 'share';
  message: string;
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
        const destUri = await FileSystem.StorageAccessFramework.createFileAsync(
          permissions.directoryUri,
          cleanName,
          doc.mimeType || 'application/octet-stream'
        );
        const bytes = await readFileAsUint8Array(doc.uri);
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

  await Sharing.shareAsync(doc.uri, {
    mimeType: doc.mimeType,
    dialogTitle: `Save ${cleanName}`,
  });
  return {
    saved: true,
    method: 'share',
    message: `Opened share sheet for "${cleanName}".`,
  };
}
