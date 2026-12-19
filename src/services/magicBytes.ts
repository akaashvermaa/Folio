import JSZip from 'jszip';

export interface DetectedFormat {
  extension: string;
  mimeType: string;
  defaultBaseName: string;
}

/**
 * Inspects file magic bytes (and OOXML zip structure for DOCX/XLSX/PPTX)
 * so extensionless Android content:// URIs (like WhatsApp's UUIDs) always
 * open in the exact right viewer.
 */
export async function detectFileFormatFromBytes(
  bytes: Uint8Array
): Promise<DetectedFormat | null> {
  if (!bytes || bytes.length < 4) return null;

  // PDF: "%PDF-" (25 50 44 46 2D)
  if (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  ) {
    return {
      extension: 'pdf',
      mimeType: 'application/pdf',
      defaultBaseName: 'Document',
    };
  }

  // PNG: 89 50 4E 47
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return {
      extension: 'png',
      mimeType: 'image/png',
      defaultBaseName: 'Image',
    };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return {
      extension: 'jpg',
      mimeType: 'image/jpeg',
      defaultBaseName: 'Image',
    };
  }

  // GIF: "GIF8"
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return {
      extension: 'gif',
      mimeType: 'image/gif',
      defaultBaseName: 'Image',
    };
  }

  // WEBP: "RIFF....WEBP"
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return {
      extension: 'webp',
      mimeType: 'image/webp',
      defaultBaseName: 'Image',
    };
  }

  // ZIP / OOXML (PK\x03\x04)
  if (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  ) {
    try {
      const zip = await JSZip.loadAsync(bytes);
      const names = Object.keys(zip.files);
      if (names.some((n) => n.startsWith('word/'))) {
        return {
          extension: 'docx',
          mimeType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          defaultBaseName: 'Document',
        };
      }
      if (names.some((n) => n.startsWith('xl/'))) {
        return {
          extension: 'xlsx',
          mimeType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          defaultBaseName: 'Spreadsheet',
        };
      }
      if (names.some((n) => n.startsWith('ppt/'))) {
        return {
          extension: 'pptx',
          mimeType:
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          defaultBaseName: 'Presentation',
        };
      }
    } catch {
      // Fall through to generic zip
    }
    return {
      extension: 'zip',
      mimeType: 'application/zip',
      defaultBaseName: 'Archive',
    };
  }

  // Printable UTF-8 text heuristic (JSON / CSV / TXT)
  const sampleLen = Math.min(bytes.length, 2048);
  let nonPrintable = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0) {
      nonPrintable += 10;
      break;
    }
    if (b < 9 || (b > 13 && b < 32)) nonPrintable += 1;
  }

  if (nonPrintable === 0) {
    const text = new TextDecoder('utf-8', { fatal: false })
      .decode(bytes.subarray(0, sampleLen))
      .trim();
    if (text.startsWith('{') || text.startsWith('[')) {
      return {
        extension: 'json',
        mimeType: 'application/json',
        defaultBaseName: 'Data',
      };
    }
    const lines = text.split(/\r?\n/).filter(Boolean);
    if (lines.length >= 2 && lines[0].includes(',') && lines[1].includes(',')) {
      return {
        extension: 'csv',
        mimeType: 'text/csv',
        defaultBaseName: 'Spreadsheet',
      };
    }
    return {
      extension: 'txt',
      mimeType: 'text/plain',
      defaultBaseName: 'Note',
    };
  }

  return null;
}
