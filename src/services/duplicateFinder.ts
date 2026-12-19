import { DocumentCategory, DocumentRecord } from '../types/document';
import { CATEGORY_META, CATEGORY_ORDER, cleanTitleWithoutExt } from './fileCategorizer';

export interface CategoryStorageItem {
  category: DocumentCategory;
  label: string;
  fileCount: number;
  totalBytes: number;
  percent: number; // 0..100
}

export interface DuplicateGroup {
  id: string;
  label: string;
  reason: 'Exact Duplicate' | 'Similar Name';
  category: DocumentCategory;
  extension: string;
  files: DocumentRecord[]; // sorted newest first
  totalBytes: number;
  reclaimableBytes: number;
}

export interface StorageAnalysis {
  totalBytes: number;
  totalFiles: number;
  byCategory: CategoryStorageItem[];
  duplicateGroups: DuplicateGroup[];
  totalReclaimableBytes: number;
  totalDuplicateCount: number;
}

/**
 * Normalizes a document title so near-identical / copy filenames group together:
 * e.g. "Resume (1).pdf", "Resume_2.pdf", "Resume - copy.pdf" -> "resume"
 */
export function normalizeForSimilarity(displayName: string): string {
  let stem = cleanTitleWithoutExt(displayName).toLowerCase();
  // Strip common copy/export suffixes: (1), (2), copy, final, v2, _merged, _compressed, etc.
  stem = stem
    .replace(/\s*\(\d+\)\s*$/g, '')
    .replace(/[\s_-]+(copy|final|edited|merged|compressed|rotated|marked|clean|new|old|bak|v\d+)\b/gi, '')
    .replace(/[\s_-]+\d+$/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  return stem || cleanTitleWithoutExt(displayName).toLowerCase().trim();
}

export function analyzeStorageAndDuplicates(documents: DocumentRecord[]): StorageAnalysis {
  const totalFiles = documents.length;
  const totalBytes = documents.reduce((sum, d) => sum + Math.max(0, d.sizeBytes), 0);

  // 1. Per-category breakdown
  const catMap = new Map<DocumentCategory, { count: number; bytes: number }>();
  for (const cat of CATEGORY_ORDER) {
    catMap.set(cat, { count: 0, bytes: 0 });
  }
  for (const doc of documents) {
    const entry = catMap.get(doc.category) ?? { count: 0, bytes: 0 };
    entry.count += 1;
    entry.bytes += Math.max(0, doc.sizeBytes);
    catMap.set(doc.category, entry);
  }

  const byCategory: CategoryStorageItem[] = CATEGORY_ORDER.map((cat) => {
    const entry = catMap.get(cat)!;
    return {
      category: cat,
      label: CATEGORY_META[cat].shortLabel,
      fileCount: entry.count,
      totalBytes: entry.bytes,
      percent: totalBytes > 0 ? Math.round((entry.bytes / totalBytes) * 100) : 0,
    };
  })
    .filter((item) => item.fileCount > 0)
    .sort((a, b) => b.totalBytes - a.totalBytes);

  // 2. Group exact duplicates & similar filenames (within same extension)
  const buckets = new Map<string, DocumentRecord[]>();
  for (const doc of documents) {
    const norm = normalizeForSimilarity(doc.displayName);
    if (!norm || norm.length < 2) continue;
    const key = `${doc.extension.toLowerCase()}::${norm}`;
    const list = buckets.get(key) ?? [];
    list.push(doc);
    buckets.set(key, list);
  }

  const duplicateGroups: DuplicateGroup[] = [];
  let totalReclaimableBytes = 0;
  let totalDuplicateCount = 0;

  for (const [key, groupDocs] of buckets.entries()) {
    if (groupDocs.length < 2) continue;

    // Sort newest first so index 0 is the copy we keep by default
    const sorted = [...groupDocs].sort((a, b) => b.modifiedAt - a.modifiedAt);
    const groupTotal = sorted.reduce((s, d) => s + Math.max(0, d.sizeBytes), 0);
    const reclaimable = Math.max(0, groupTotal - Math.max(0, sorted[0].sizeBytes));

    // Check if at least two files share identical non-zero byte size
    const sizeCounts = new Map<number, number>();
    let hasExactSizeMatch = false;
    for (const d of sorted) {
      if (d.sizeBytes > 0) {
        const next = (sizeCounts.get(d.sizeBytes) ?? 0) + 1;
        sizeCounts.set(d.sizeBytes, next);
        if (next >= 2) hasExactSizeMatch = true;
      }
    }

    duplicateGroups.push({
      id: key,
      label: cleanTitleWithoutExt(sorted[0].displayName),
      reason: hasExactSizeMatch ? 'Exact Duplicate' : 'Similar Name',
      category: sorted[0].category,
      extension: sorted[0].extension,
      files: sorted,
      totalBytes: groupTotal,
      reclaimableBytes: reclaimable,
    });

    totalReclaimableBytes += reclaimable;
    totalDuplicateCount += sorted.length - 1;
  }

  duplicateGroups.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes);

  return {
    totalBytes,
    totalFiles,
    byCategory,
    duplicateGroups,
    totalReclaimableBytes,
    totalDuplicateCount,
  };
}
