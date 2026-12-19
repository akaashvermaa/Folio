import JSZip from 'jszip';

export interface ArchiveEntry {
  path: string;
  name: string;
  isDirectory: boolean;
  date: Date;
}

export interface ArchiveInspectResult {
  entries: ArchiveEntry[];
  totalFiles: number;
  error?: string;
}

export async function inspectZipBytes(bytes: Uint8Array): Promise<ArchiveInspectResult> {
  try {
    const zip = await JSZip.loadAsync(bytes);
    const entries: ArchiveEntry[] = [];

    zip.forEach((relativePath, file) => {
      const cleanPath = relativePath.replace(/\/$/, '');
      const name = cleanPath.split('/').pop() || cleanPath;
      entries.push({
        path: relativePath,
        name,
        isDirectory: file.dir,
        date: file.date,
      });
    });

    entries.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.path.localeCompare(b.path);
    });

    return {
      entries,
      totalFiles: entries.filter((e) => !e.isDirectory).length,
    };
  } catch (err) {
    return {
      entries: [],
      totalFiles: 0,
      error: err instanceof Error ? err.message : 'Invalid or corrupted ZIP archive',
    };
  }
}

export async function extractZipEntryBytes(
  zipBytes: Uint8Array,
  entryPath: string
): Promise<Uint8Array | null> {
  const zip = await JSZip.loadAsync(zipBytes);
  const file = zip.files[entryPath];
  if (!file || file.dir) return null;
  return file.async('uint8array');
}

/**
 * Bundles multiple files into a compressed .zip archive offline.
 */
export async function createZipFromFiles(
  files: { name: string; bytes: Uint8Array }[]
): Promise<Uint8Array> {
  if (files.length === 0) {
    throw new Error('Select at least one file to archive');
  }
  const zip = new JSZip();
  const usedNames = new Set<string>();
  for (const file of files) {
    let uniqueName = file.name.replace(/[/\\]/g, '_') || 'file';
    let counter = 1;
    while (usedNames.has(uniqueName.toLowerCase())) {
      const dot = file.name.lastIndexOf('.');
      uniqueName =
        dot > 0
          ? `${file.name.slice(0, dot)}_${counter}${file.name.slice(dot)}`
          : `${file.name}_${counter}`;
      counter += 1;
    }
    usedNames.add(uniqueName.toLowerCase());
    zip.file(uniqueName, file.bytes);
  }
  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
