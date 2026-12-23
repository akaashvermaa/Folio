import { DocumentCategory, DocumentRecord } from '../types/document';
import { CATEGORY_META, CATEGORY_ORDER, cleanTitleWithoutExt } from './fileCategorizer';

export interface CategoryStorageItem {
  category: DocumentCategory;
  label: string;
  fileCount: number;
  totalBytes: number;
  percent: number; // 0..100
}

export type KeepReason = 'Pinned' | 'In Folder' | 'Cleanest Name' | 'Newest';

export interface DuplicateGroup {
  id: string;
  label: string;
  reason: 'Exact Copy · Renamed' | 'Exact Duplicate' | 'Similar Name';
  category: DocumentCategory;
  extension: string;
  files: DocumentRecord[]; // sorted with recommended keep copy at index 0
  recommendedKeepId: string;
  keepReason: KeepReason;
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
  largestFiles: DocumentRecord[];
  staleFiles: DocumentRecord[];
  emptyFiles: DocumentRecord[];
  unhashedCollisionCount: number;
}

export interface AnalyzeOptions {
  collectionDocIds?: Set<string>;
  ignoredGroupIds?: Set<string>;
  nowMs?: number;
  staleDays?: number;
}

export type SmartFilterId = 'unorganized' | 'whatsapp' | 'large' | 'bills';

const BILLS_REGEX =
  /\b(invoice|receipt|bill|statement|ticket|boarding|booking|tax|gst|payslip|salary|order|emi|challan)\b/i;

const NOISY_NAME_REGEX =
  /(\(\d+\)|[\s_-](copy|bak|old)\b|^doc-\d{8}-wa\d+|^img[-_]\d{8}|^wa\d{4})/i;

/**
 * Normalizes a document title so near-identical / copy filenames group together:
 * e.g. "Resume (1).pdf", "Resume_2.pdf", "Resume - copy.pdf" -> "resume"
 */
export function normalizeForSimilarity(displayName: string): string {
  let stem = cleanTitleWithoutExt(displayName).toLowerCase();
  // Strip common copy/export suffixes: (1), (2), copy, final, v2, _merged, _compressed, etc.
  stem = stem
    .replace(/\s*\(\d+\)\s*$/g, '')
    .replace(
      /[\s_-]+(copy|final|edited|merged|compressed|rotated|marked|clean|new|old|bak|v\d+)\b/gi,
      ''
    )
    .replace(/[\s_-]+\d+$/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  return stem || cleanTitleWithoutExt(displayName).toLowerCase().trim();
}

/**
 * Scores a file to automatically recommend the best copy to keep in a duplicate group:
 * Pinned > In a Collection/Folder > Cleanest filename > Newest modified.
 */
export function scoreFileToKeep(
  doc: DocumentRecord,
  collectionDocIds?: Set<string>
): { score: number; reason: KeepReason } {
  let score = 0;
  let reason: KeepReason = 'Newest';

  if (doc.isFavorite) {
    score += 1000;
    reason = 'Pinned';
  }
  if (collectionDocIds?.has(doc.id)) {
    score += 500;
    if (reason === 'Newest') reason = 'In Folder';
  }
  const stem = cleanTitleWithoutExt(doc.displayName);
  const isNoisy = NOISY_NAME_REGEX.test(stem) || NOISY_NAME_REGEX.test(doc.displayName);
  if (!isNoisy) {
    score += 200;
    if (reason === 'Newest') reason = 'Cleanest Name';
  }

  return { score, reason };
}

function sortByBestKeep(
  files: DocumentRecord[],
  collectionDocIds?: Set<string>
): { sorted: DocumentRecord[]; keepReason: KeepReason } {
  const scored = files.map((file) => ({
    file,
    ...scoreFileToKeep(file, collectionDocIds),
  }));

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.file.modifiedAt - a.file.modifiedAt;
  });

  // If all files tied on score (e.g. all had clean names), explain keep choice as 'Newest'
  const top = scored[0];
  const allTiedScore = scored.every((s) => s.score === top.score);
  const keepReason: KeepReason =
    allTiedScore && top.reason === 'Cleanest Name' ? 'Newest' : top.reason;

  return {
    sorted: scored.map((s) => s.file),
    keepReason,
  };
}

/**
 * Checks whether a document matches a virtual Smart Filter.
 */
export function matchesSmartFilter(
  doc: DocumentRecord,
  filter: SmartFilterId,
  collectionDocIds: Set<string>
): boolean {
  switch (filter) {
    case 'unorganized':
      return !collectionDocIds.has(doc.id);
    case 'whatsapp':
      return (
        /whatsapp/i.test(doc.sourceFolder) ||
        /wa\d{4}/i.test(doc.displayName) ||
        /whatsapp/i.test(doc.uri)
      );
    case 'large':
      return doc.sizeBytes >= 5 * 1024 * 1024;
    case 'bills':
      return BILLS_REGEX.test(doc.displayName.replace(/[_-]+/g, ' '));
  }
}

export function analyzeStorageAndDuplicates(
  documents: DocumentRecord[],
  options?: AnalyzeOptions
): StorageAnalysis {
  const now = options?.nowMs ?? Date.now();
  const staleDays = options?.staleDays ?? 30;
  const staleCutoff = now - staleDays * 24 * 60 * 60 * 1000;
  const collectionDocIds = options?.collectionDocIds;
  const ignoredGroupIds = options?.ignoredGroupIds;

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

  // Count size collisions that are hashable (<= 20 MB) and don't have a contentHash yet
  const MAX_HASHABLE_BYTES = 20 * 1024 * 1024;
  const sizeBuckets = new Map<number, DocumentRecord[]>();
  for (const doc of documents) {
    if (doc.sizeBytes > 0 && doc.sizeBytes <= MAX_HASHABLE_BYTES) {
      const list = sizeBuckets.get(doc.sizeBytes) ?? [];
      list.push(doc);
      sizeBuckets.set(doc.sizeBytes, list);
    }
  }
  let unhashedCollisionCount = 0;
  for (const bucket of sizeBuckets.values()) {
    if (bucket.length >= 2) {
      for (const doc of bucket) {
        if (!doc.contentHash) unhashedCollisionCount += 1;
      }
    }
  }

  const duplicateGroups: DuplicateGroup[] = [];
  const matchedByHashDocIds = new Set<string>();

  // 2A. Stage-1 Exact Content Hash Grouping (catches renamed WhatsApp/Download copies!)
  const hashBuckets = new Map<string, DocumentRecord[]>();
  for (const doc of documents) {
    if (!doc.contentHash) continue;
    const list = hashBuckets.get(doc.contentHash) ?? [];
    list.push(doc);
    hashBuckets.set(doc.contentHash, list);
  }

  for (const [hash, groupDocs] of hashBuckets.entries()) {
    if (groupDocs.length < 2) continue;
    const groupId = `hash::${hash}`;
    for (const d of groupDocs) matchedByHashDocIds.add(d.id);
    if (ignoredGroupIds?.has(groupId)) continue;

    const { sorted, keepReason } = sortByBestKeep(groupDocs, collectionDocIds);
    const groupTotal = sorted.reduce((s, d) => s + Math.max(0, d.sizeBytes), 0);
    const reclaimable = Math.max(0, groupTotal - Math.max(0, sorted[0].sizeBytes));

    const uniqueNames = new Set(sorted.map((d) => normalizeForSimilarity(d.displayName)));
    const reason = uniqueNames.size > 1 ? 'Exact Copy · Renamed' : 'Exact Duplicate';

    duplicateGroups.push({
      id: groupId,
      label: cleanTitleWithoutExt(sorted[0].displayName),
      reason,
      category: sorted[0].category,
      extension: sorted[0].extension,
      files: sorted,
      recommendedKeepId: sorted[0].id,
      keepReason,
      totalBytes: groupTotal,
      reclaimableBytes: reclaimable,
    });
  }

  // 2B. Name-similarity & size-match grouping (for files not already matched by hash)
  const nameBuckets = new Map<string, DocumentRecord[]>();
  for (const doc of documents) {
    if (matchedByHashDocIds.has(doc.id)) continue;
    const norm = normalizeForSimilarity(doc.displayName);
    if (!norm || norm.length < 2) continue;
    const key = `${doc.extension.toLowerCase()}::${norm}`;
    const list = nameBuckets.get(key) ?? [];
    list.push(doc);
    nameBuckets.set(key, list);
  }

  for (const [key, groupDocs] of nameBuckets.entries()) {
    if (groupDocs.length < 2) continue;
    if (ignoredGroupIds?.has(key)) continue;

    const { sorted, keepReason } = sortByBestKeep(groupDocs, collectionDocIds);
    const groupTotal = sorted.reduce((s, d) => s + Math.max(0, d.sizeBytes), 0);
    const reclaimable = Math.max(0, groupTotal - Math.max(0, sorted[0].sizeBytes));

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
      recommendedKeepId: sorted[0].id,
      keepReason,
      totalBytes: groupTotal,
      reclaimableBytes: reclaimable,
    });
  }

  duplicateGroups.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes);

  const totalReclaimableBytes = duplicateGroups.reduce(
    (sum, g) => sum + g.reclaimableBytes,
    0
  );
  const totalDuplicateCount = duplicateGroups.reduce(
    (sum, g) => sum + (g.files.length - 1),
    0
  );

  // 3. Actionable cleanup buckets
  const largestFiles = [...documents]
    .filter((d) => d.sizeBytes > 0)
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
    .slice(0, 10);

  const staleFiles = documents
    .filter(
      (d) =>
        !d.isFavorite &&
        d.lastOpenedAt === null &&
        d.modifiedAt > 0 &&
        d.modifiedAt < staleCutoff
    )
    .sort((a, b) => b.sizeBytes - a.sizeBytes);

  const emptyFiles = documents.filter((d) => d.sizeBytes <= 0);

  return {
    totalBytes,
    totalFiles,
    byCategory,
    duplicateGroups,
    totalReclaimableBytes,
    totalDuplicateCount,
    largestFiles,
    staleFiles,
    emptyFiles,
    unhashedCollisionCount,
  };
}
