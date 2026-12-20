import {
  analyzeStorageAndDuplicates,
  matchesSmartFilter,
  normalizeForSimilarity,
} from '../services/duplicateFinder';
import { DocumentRecord } from '../types/document';

function makeDoc(
  id: string,
  displayName: string,
  sizeBytes: number,
  modifiedAt: number,
  category: DocumentRecord['category'] = 'pdf',
  extension = 'pdf',
  overrides?: Partial<DocumentRecord>
): DocumentRecord {
  return {
    id,
    uri: `file:///docs/${id}.${extension}`,
    displayName,
    extension,
    category,
    mimeType: 'application/pdf',
    sizeBytes,
    modifiedAt,
    lastOpenedAt: null,
    isFavorite: false,
    sourceFolder: 'Downloads',
    contentHash: null,
    extractedPreview: null,
    cloudProvider: 'none',
    cloudSyncStatus: 'local',
    createdAt: modifiedAt,
    ...overrides,
  };
}

describe('duplicateFinder & storage breakdown', () => {
  test('normalizes copy and version suffixes cleanly', () => {
    expect(normalizeForSimilarity('Resume.pdf')).toBe('resume');
    expect(normalizeForSimilarity('Resume (1).pdf')).toBe('resume');
    expect(normalizeForSimilarity('Resume_copy.pdf')).toBe('resume');
    expect(normalizeForSimilarity('Resume_final.pdf')).toBe('resume');
  });

  test('computes category breakdown and groups duplicate/similar files', () => {
    const docs: DocumentRecord[] = [
      makeDoc('1', 'Resume.pdf', 500_000, 2000),
      makeDoc('2', 'Resume (1).pdf', 500_000, 1000),
      makeDoc('3', 'Resume_copy.pdf', 480_000, 500),
      makeDoc('4', 'Budget.csv', 20_000, 1500, 'sheet', 'csv'),
    ];

    const res = analyzeStorageAndDuplicates(docs);
    expect(res.totalFiles).toBe(4);
    expect(res.totalBytes).toBe(1_500_000);
    expect(res.byCategory[0].category).toBe('pdf');
    expect(res.byCategory[0].fileCount).toBe(3);
    expect(res.duplicateGroups).toHaveLength(1);
    expect(res.duplicateGroups[0].reason).toBe('Exact Duplicate');
    expect(res.duplicateGroups[0].files[0].id).toBe('1');
    expect(res.totalReclaimableBytes).toBe(980_000);
    expect(res.totalDuplicateCount).toBe(2);
  });

  test('catches renamed exact duplicates via contentHash and scores best copy to keep', () => {
    const docs: DocumentRecord[] = [
      makeDoc('wa', 'DOC-20261210-WA0014.pdf', 320_000, 5000, 'pdf', 'pdf', {
        sourceFolder: 'WhatsApp Documents',
        contentHash: 'sha256_abc',
      }),
      makeDoc('clean', 'Semester_Notes.pdf', 320_000, 2000, 'pdf', 'pdf', {
        sourceFolder: 'Downloads',
        contentHash: 'sha256_abc',
        isFavorite: true,
      }),
    ];

    const res = analyzeStorageAndDuplicates(docs);
    expect(res.duplicateGroups).toHaveLength(1);
    expect(res.duplicateGroups[0].reason).toBe('Exact Copy · Renamed');
    // Pinned clean file beats newer WhatsApp copy
    expect(res.duplicateGroups[0].recommendedKeepId).toBe('clean');
    expect(res.duplicateGroups[0].keepReason).toBe('Pinned');
    expect(res.duplicateGroups[0].files[0].id).toBe('clean');
  });

  test('respects ignoredGroupIds and computes largest, stale, and empty cleanup buckets', () => {
    const now = 1_800_000_000_000;
    const old45d = now - 45 * 24 * 60 * 60 * 1000;
    const docs: DocumentRecord[] = [
      makeDoc('a', 'Invoice.pdf', 8_000_000, old45d),
      makeDoc('b', 'Invoice (1).pdf', 8_000_000, now - 1000),
      makeDoc('c', 'Broken.pdf', 0, now - 5000),
    ];

    const withoutIgnore = analyzeStorageAndDuplicates(docs, { nowMs: now });
    expect(withoutIgnore.duplicateGroups).toHaveLength(1);
    expect(withoutIgnore.largestFiles[0].sizeBytes).toBe(8_000_000);
    expect(withoutIgnore.staleFiles.map((d) => d.id)).toEqual(['a']);
    expect(withoutIgnore.emptyFiles.map((d) => d.id)).toEqual(['c']);

    const withIgnore = analyzeStorageAndDuplicates(docs, {
      nowMs: now,
      ignoredGroupIds: new Set([withoutIgnore.duplicateGroups[0].id]),
    });
    expect(withIgnore.duplicateGroups).toHaveLength(0);
  });

  test('matches virtual Smart Filters accurately', () => {
    const colSet = new Set(['d1']);
    const d1 = makeDoc('d1', 'Electricity_Bill_Dec.pdf', 6_000_000, 1000);
    const d2 = makeDoc('d2', 'DOC-20261210-WA0002.pdf', 100_000, 1000, 'pdf', 'pdf', {
      sourceFolder: 'WhatsApp Documents',
    });

    expect(matchesSmartFilter(d1, 'unorganized', colSet)).toBe(false);
    expect(matchesSmartFilter(d2, 'unorganized', colSet)).toBe(true);
    expect(matchesSmartFilter(d1, 'large', colSet)).toBe(true);
    expect(matchesSmartFilter(d1, 'bills', colSet)).toBe(true);
    expect(matchesSmartFilter(d2, 'whatsapp', colSet)).toBe(true);
  });
});
