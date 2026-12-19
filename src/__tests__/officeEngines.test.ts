import JSZip from 'jszip';
import { createDocxBytes, parseDocxBytes, textToDocxBlocks } from '../engines/docxEngine';
import { createPptxBytes, parsePptxBytes } from '../engines/pptxEngine';
import {
  annotatePdfPage,
  compressPdfBytes,
  createPdfFromText,
  extractPdfPages,
  imagesToPdfBytes,
  inspectPdfBytes,
  mergePdfBytes,
  reorderPdfPages,
  rotatePdfPages,
  watermarkPdfBytes,
} from '../engines/pdfEngine';
import {
  createZipFromFiles,
  extractZipEntryBytes,
  inspectZipBytes,
} from '../engines/archiveEngine';

describe('Offline Office & Document Engines', () => {
  test('DOCX: creates valid .docx offline and parses back to HTML + text', async () => {
    const blocks = textToDocxBlocks('# Quarterly Review\n## Highlights\n- Revenue up 25%\nAll offline.');
    const bytes = await createDocxBytes(blocks, 'Quarterly Review');
    expect(bytes.length).toBeGreaterThan(500);

    const parsed = await parseDocxBytes(bytes);
    expect(parsed.error).toBeUndefined();
    expect(parsed.plainText).toContain('Quarterly Review');
    expect(parsed.plainText).toContain('Revenue up 25%');
    expect(parsed.html).toContain('Quarterly Review');
  });

  test('PPTX: creates multi-slide .pptx offline and parses slides + notes', async () => {
    const bytes = await createPptxBytes(
      [
        {
          index: 0,
          title: 'Product Roadmap',
          bullets: ['Offline First', 'Zero Ads'],
          notes: 'Emphasize battery efficiency',
        },
        {
          index: 1,
          title: 'Architecture',
          bullets: ['SQLite FTS5', 'Crash Isolation'],
          notes: '',
        },
      ],
      'Roadmap Deck'
    );
    expect(bytes.length).toBeGreaterThan(1000);

    const parsed = await parsePptxBytes(bytes);
    expect(parsed.error).toBeUndefined();
    expect(parsed.slides.length).toBe(2);
    expect(parsed.slides[0].title).toContain('Product Roadmap');
    expect(parsed.slides[0].bullets.join(' ')).toContain('Offline First');
    expect(parsed.slides[0].notes).toContain('battery efficiency');
  });

  test('PDF: creates, inspects, merges, extracts pages, and annotates offline', async () => {
    const pdf1 = await createPdfFromText('Doc One', 'Hello from document one.');
    const pdf2 = await createPdfFromText('Doc Two', 'Hello from document two.');

    const meta1 = await inspectPdfBytes(pdf1);
    expect(meta1.error).toBeUndefined();
    expect(meta1.pageCount).toBe(1);

    const merged = await mergePdfBytes([pdf1, pdf2]);
    const mergedMeta = await inspectPdfBytes(merged);
    expect(mergedMeta.pageCount).toBe(2);

    // Multi-page merge verification: 2-page PDF + 2-page PDF = 4 pages (never drops pages)
    const multiMerged = await mergePdfBytes([merged, merged]);
    expect((await inspectPdfBytes(multiMerged)).pageCount).toBe(4);

    const extracted = await extractPdfPages(merged, [2]);
    const extractedMeta = await inspectPdfBytes(extracted);
    expect(extractedMeta.pageCount).toBe(1);

    const annotated = await annotatePdfPage(extracted, 1, 'Reviewed offline');
    const annotatedMeta = await inspectPdfBytes(annotated);
    expect(annotatedMeta.error).toBeUndefined();
    expect(annotatedMeta.pageCount).toBe(1);

    const reordered = await reorderPdfPages(merged, [2, 1]);
    expect((await inspectPdfBytes(reordered)).pageCount).toBe(2);

    const compressed = await compressPdfBytes(merged);
    expect((await inspectPdfBytes(compressed)).pageCount).toBe(2);

    // 1x1 valid PNG pixel
    const tinyPng = new Uint8Array([
      137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1,
      0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84,
      120, 156, 99, 248, 255, 255, 63, 0, 5, 254, 2, 254, 167, 53, 129, 132, 0,
      0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
    ]);
    const imgPdf = await imagesToPdfBytes([{ bytes: tinyPng, type: 'png' }]);
    expect((await inspectPdfBytes(imgPdf)).pageCount).toBe(1);

    const rotated = await rotatePdfPages(merged, 90);
    expect((await inspectPdfBytes(rotated)).pageCount).toBe(2);

    const watermarked = await watermarkPdfBytes(merged, 'CONFIDENTIAL', true);
    expect((await inspectPdfBytes(watermarked)).pageCount).toBe(2);
  });

  test('ZIP: inspects archive entries and extracts individual file bytes', async () => {
    const zip = new JSZip();
    zip.file('readme.txt', 'Hello Archive');
    zip.file('data/items.csv', 'a,b\n1,2');
    const zipBytes = await zip.generateAsync({ type: 'uint8array' });

    const inspected = await inspectZipBytes(zipBytes);
    expect(inspected.error).toBeUndefined();
    expect(inspected.totalFiles).toBe(2);

    const extracted = await extractZipEntryBytes(zipBytes, 'readme.txt');
    expect(extracted).not.toBeNull();
    expect(Buffer.from(extracted!).toString('utf8')).toBe('Hello Archive');

    const bundled = await createZipFromFiles([
      { name: 'a.txt', bytes: new TextEncoder().encode('one') },
      { name: 'a.txt', bytes: new TextEncoder().encode('two') },
    ]);
    const bundledInfo = await inspectZipBytes(bundled);
    expect(bundledInfo.totalFiles).toBe(2);
  });

  test('Corrupted binaries return structured error states instead of crashing', async () => {
    const garbage = new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2, 1]);

    const docxRes = await parseDocxBytes(garbage);
    expect(docxRes.error).toBeDefined();

    const pptxRes = await parsePptxBytes(garbage);
    expect(pptxRes.error).toBeDefined();

    const pdfRes = await inspectPdfBytes(garbage);
    expect(pdfRes.error).toBeDefined();

    const zipRes = await inspectZipBytes(garbage);
    expect(zipRes.error).toBeDefined();
  });
});
