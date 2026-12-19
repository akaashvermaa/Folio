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

export interface ZipExtractLimits {
  maxFiles?: number;
  maxTotalBytes?: number;
  maxSingleFileBytes?: number;
}

export interface ZipStreamResult {
  extractedCount: number;
  skippedCount: number;
  totalExtractedBytes: number;
}

const DEFAULT_MAX_FILES = 150;
const DEFAULT_MAX_TOTAL_BYTES = 80 * 1024 * 1024; // 80 MB zip-bomb cap
const DEFAULT_MAX_SINGLE_FILE_BYTES = 25 * 1024 * 1024; // 25 MB single file cap

function isUnsafeArchivePath(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/');
  if (normalized.includes('..') || normalized.startsWith('/')) return true;
  if (normalized.startsWith('__MACOSX/') || normalized.endsWith('.DS_Store')) return true;
  return false;
}

export async function inspectZipBytes(bytes: Uint8Array): Promise<ArchiveInspectResult> {
  try {
    const zip = await JSZip.loadAsync(bytes);
    const entries: ArchiveEntry[] = [];

    zip.forEach((relativePath, file) => {
      if (isUnsafeArchivePath(relativePath)) return;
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
 * Single-parse streaming ZIP extraction:
 * Parses the ZIP ONCE (O(N) instead of O(N^2)), enforces zip-bomb limits,
 * skips unsafe/macOS junk entries, and yields to the UI between files.
 */
export async function extractZipStreaming(
  zipBytes: Uint8Array,
  onEntry: (entry: { name: string; path: string; bytes: Uint8Array }) => Promise<void>,
  limits?: ZipExtractLimits
): Promise<ZipStreamResult> {
  const maxFiles = limits?.maxFiles ?? DEFAULT_MAX_FILES;
  const maxTotalBytes = limits?.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  const maxSingleFileBytes = limits?.maxSingleFileBytes ?? DEFAULT_MAX_SINGLE_FILE_BYTES;

  const zip = await JSZip.loadAsync(zipBytes);
  const filePaths = Object.keys(zip.files).filter((p) => {
    const f = zip.files[p];
    return f && !f.dir && !isUnsafeArchivePath(p);
  });

  let extractedCount = 0;
  let skippedCount = 0;
  let totalExtractedBytes = 0;

  for (const path of filePaths) {
    if (extractedCount >= maxFiles) {
      skippedCount += filePaths.length - extractedCount - skippedCount;
      break;
    }

    const file = zip.files[path];
    if (!file) continue;

    const bytes = await file.async('uint8array');
    if (
      bytes.length > maxSingleFileBytes ||
      totalExtractedBytes + bytes.length > maxTotalBytes
    ) {
      skippedCount += 1;
      continue;
    }

    const cleanPath = path.replace(/\/$/, '');
    const name = cleanPath.split('/').pop() || cleanPath;
    await onEntry({ name, path, bytes });

    extractedCount += 1;
    totalExtractedBytes += bytes.length;
  }

  return { extractedCount, skippedCount, totalExtractedBytes };
}

/**
 * Sequential low-memory ZIP builder using fast mobile DEFLATE (level 3).
 */
export async function createZipSequential(
  files: { name: string; loadBytes: () => Promise<Uint8Array> }[]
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
    const bytes = await file.loadBytes();
    zip.file(uniqueName, bytes);
  }

  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 3 },
  });
}

/**
 * Bundles multiple files into a compressed .zip archive offline.
 */
export async function createZipFromFiles(
  files: { name: string; bytes: Uint8Array }[]
): Promise<Uint8Array> {
  return createZipSequential(
    files.map((f) => ({ name: f.name, loadBytes: async () => f.bytes }))
  );
}
