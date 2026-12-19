import {
  createPdfFromText,
  mergePdfSequential,
  sanitizeForWinAnsi,
} from '../engines/pdfEngine';
import {
  createZipSequential,
  extractZipStreaming,
} from '../engines/archiveEngine';

describe('Tools mobile memory & crash optimizations', () => {
  test('sanitizeForWinAnsi cleans ₹, smart quotes, em-dashes, and emojis', () => {
    const cleaned = sanitizeForWinAnsi('Total: ₹1,500 — “Paid” • Done 🚀');
    expect(cleaned).toBe('Total: Rs.1,500 - "Paid" * Done ');
  });

  test('createPdfFromText succeeds with non-ASCII symbols and emojis', async () => {
    const bytes = await createPdfFromText(
      'Invoice ₹500 — “Client”',
      'Amount: ₹500 • Status: Paid ✅\nThank you…'
    );
    expect(bytes.length).toBeGreaterThan(200);
  });

  test('mergePdfSequential merges sequentially and returns exact pageCount', async () => {
    const pdf1 = await createPdfFromText('Doc 1', 'First page');
    const pdf2 = await createPdfFromText('Doc 2', 'Second page');

    const { bytes, pageCount } = await mergePdfSequential([
      async () => pdf1,
      async () => pdf2,
    ]);
    expect(pageCount).toBe(2);
    expect(bytes.length).toBeGreaterThan(300);
  });

  test('createZipSequential + extractZipStreaming respects zip-bomb caps in single pass', async () => {
    const enc = new TextEncoder();
    const zipBytes = await createZipSequential([
      { name: 'a.txt', loadBytes: async () => enc.encode('hello a') },
      { name: 'b.txt', loadBytes: async () => enc.encode('hello b') },
      { name: 'c.txt', loadBytes: async () => enc.encode('hello c') },
    ]);

    const extractedNames: string[] = [];
    const res = await extractZipStreaming(
      zipBytes,
      async (entry) => {
        extractedNames.push(entry.name);
      },
      { maxFiles: 2 }
    );

    expect(res.extractedCount).toBe(2);
    expect(res.skippedCount).toBe(1);
    expect(extractedNames).toEqual(['a.txt', 'b.txt']);
  });
});
