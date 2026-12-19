import {
  buildSyncManifest,
  extractDriveFolderId,
  getCategoryFromFolderName,
  getSyncFolderForCategory,
  makeSyncKey,
  parseSyncManifest,
} from '../cloud/syncManifest';
import { CollectionRecord, DocumentRecord } from '../types/document';

describe('syncManifest & Drive folder architecture', () => {
  test('extracts Google Drive folder ID from full URLs and raw IDs', () => {
    expect(
      extractDriveFolderId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt')
    ).toBe('1AbCdEfGhIjKlMnOpQrSt');
    expect(
      extractDriveFolderId(
        'https://drive.google.com/drive/u/0/folders/1XyZ_987654321-abc?usp=sharing'
      )
    ).toBe('1XyZ_987654321-abc');
    expect(extractDriveFolderId('https://drive.google.com/open?id=1OpenFolderId12345')).toBe(
      '1OpenFolderId12345'
    );
    expect(extractDriveFolderId('1RawFolderId_123456')).toBe('1RawFolderId_123456');
    expect(extractDriveFolderId('')).toBeNull();
  });

  test('maps categories to clean Drive folder names and back', () => {
    expect(getSyncFolderForCategory('pdf')).toBe('PDF');
    expect(getSyncFolderForCategory('sheet')).toBe('Sheets');
    expect(getSyncFolderForCategory('text')).toBe('Notes');
    expect(getCategoryFromFolderName('PDF')).toBe('pdf');
    expect(getCategoryFromFolderName('Sheets')).toBe('sheet');
    expect(getCategoryFromFolderName('Notes')).toBe('text');
  });

  test('builds and parses portable .folio-manifest.json preserving pins and collections', () => {
    const docs: DocumentRecord[] = [
      {
        id: 'd1',
        uri: 'file:///docs/Resume.pdf',
        displayName: 'Resume.pdf',
        extension: 'pdf',
        category: 'pdf',
        mimeType: 'application/pdf',
        sizeBytes: 12040,
        modifiedAt: 1700000000000,
        lastOpenedAt: 1700000001000,
        isFavorite: true,
        sourceFolder: 'Imported',
        contentHash: null,
        extractedPreview: null,
        cloudProvider: 'none',
        cloudSyncStatus: 'local',
        createdAt: 1700000000000,
      },
    ];
    const cols: CollectionRecord[] = [
      { id: 'c1', name: 'Job Search', color: '#000000', icon: 'folder', createdAt: 1700000000000 },
    ];

    const manifest = buildSyncManifest(docs, cols, { c1: docs });
    const roundTripped = parseSyncManifest(JSON.stringify(manifest));

    expect(roundTripped).not.toBeNull();
    expect(roundTripped?.collections).toHaveLength(1);
    expect(roundTripped?.collections[0].name).toBe('Job Search');
    expect(roundTripped?.files[0].folderName).toBe('PDF');
    expect(roundTripped?.files[0].isFavorite).toBe(true);
    expect(roundTripped?.files[0].collections).toEqual(['Job Search']);
    expect(makeSyncKey('PDF', 'Resume.pdf')).toBe('pdf/resume.pdf');
  });
});
