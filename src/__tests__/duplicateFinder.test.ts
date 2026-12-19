import {
  analyzeStorageAndDuplicates,
  normalizeForSimilarity,
} from '../services/duplicateFinder';
import { DocumentRecord } from '../types/document';

function makeDoc(
  id: string,
  displayName: string,
  sizeBytes: number,
  modifiedAt: number,
  category: DocumentRecord['category'] = 'pdf',
  extension = 'pdf'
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
    expect(res.duplicateGroups[0].files[0].id).toBe('1'); // newest kept first
    expect(res.totalReclaimableBytes).toBe(980_000);
    expect(res.totalDuplicateCount).toBe(2);
  });
});
