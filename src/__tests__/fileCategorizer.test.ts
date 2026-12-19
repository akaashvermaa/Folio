import {
  categorizeFile,
  cleanDisplayName,
  cleanTitleWithoutExt,
  formatFileSize,
  inferSourceFolder,
  isSupportedDocumentExtension,
} from '../services/fileCategorizer';

describe('fileCategorizer', () => {
  test('categorizes core office and document extensions accurately', () => {
    expect(categorizeFile('invoice.pdf').category).toBe('pdf');
    expect(categorizeFile('report.docx').category).toBe('doc');
    expect(categorizeFile('budget.xlsx').category).toBe('sheet');
    expect(categorizeFile('data.csv').category).toBe('sheet');
    expect(categorizeFile('deck.pptx').category).toBe('slide');
    expect(categorizeFile('notes.md').category).toBe('text');
    expect(categorizeFile('config.json').category).toBe('text');
    expect(categorizeFile('bundle.zip').category).toBe('archive');
    expect(categorizeFile('scan.png').category).toBe('image');
    expect(categorizeFile('mystery.xyz').category).toBe('other');
  });

  test('falls back to MIME type when filename has no extension', () => {
    const res = categorizeFile('document_stream', 'application/pdf');
    expect(res.extension).toBe('pdf');
    expect(res.category).toBe('pdf');
    expect(res.capabilities.viewerType).toBe('pdf');
  });

  test('infers source folders from device URIs', () => {
    expect(
      inferSourceFolder('content://.../WhatsApp/Media/WhatsApp Documents/file.pdf')
    ).toBe('WhatsApp');
    expect(inferSourceFolder('/storage/emulated/0/Download/sheet.csv')).toBe('Downloads');
    expect(inferSourceFolder('file:///data/doccommand/created/a.docx')).toBe('Created');
  });

  test('formats file sizes cleanly', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(1024 * 1024 * 2.5)).toBe('2.50 MB');
  });

  test('identifies supported document extensions', () => {
    expect(isSupportedDocumentExtension('pdf')).toBe(true);
    expect(isSupportedDocumentExtension('CSV')).toBe(true);
    expect(isSupportedDocumentExtension('exe')).toBe(false);
  });

  test('cleans ugly timestamps and hex blobs while keeping meaningful numbers', () => {
    expect(cleanDisplayName('1797602195317_bill_amounts.csv')).toBe('bill_amounts.csv');
    expect(cleanDisplayName('1797602227234_file_00000000bd58720ba6514f9a.png')).toBe('file.png');
    expect(cleanDisplayName('a23126af-fb37-4ee1-a4a9-a809b10c5abd.pdf')).toBe('document.pdf');
    expect(cleanDisplayName('resume2.pdf')).toBe('resume2.pdf');
    expect(cleanDisplayName('resume3.docx')).toBe('resume3.docx');
    expect(cleanDisplayName('Notice NPTEL Swayam Portal 4th n 6th sem.pdf')).toBe(
      'Notice NPTEL Swayam Portal 4th n 6th sem.pdf'
    );
    expect(cleanTitleWithoutExt('1797602195317_bill_amounts.csv')).toBe('bill_amounts');
    expect(cleanTitleWithoutExt('resume2.pdf')).toBe('resume2');
  });
});
