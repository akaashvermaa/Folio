import { detectFileFormatFromBytes } from '../services/magicBytes';
import { createDocxBytes, textToDocxBlocks } from '../engines/docxEngine';
import { serializeToXlsxBytes } from '../engines/spreadsheetEngine';
import { createPdfFromText } from '../engines/pdfEngine';

describe('magicBytes format sniffer', () => {
  test('detects PDF from raw bytes with no filename', async () => {
    const pdfBytes = await createPdfFromText('Test', 'Hello');
    const detected = await detectFileFormatFromBytes(pdfBytes);
    expect(detected?.extension).toBe('pdf');
    expect(detected?.mimeType).toBe('application/pdf');
  });

  test('detects DOCX and XLSX from OOXML zip bytes', async () => {
    const docxBytes = await createDocxBytes(textToDocxBlocks('Hello'), 'Test');
    expect((await detectFileFormatFromBytes(docxBytes))?.extension).toBe('docx');

    const xlsxBytes = serializeToXlsxBytes({
      format: 'xlsx',
      sheets: [{ name: 'Sheet1', rows: [['A', 'B']] }],
    });
    expect((await detectFileFormatFromBytes(xlsxBytes))?.extension).toBe('xlsx');
  });

  test('detects PNG, JSON, and CSV from bytes', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect((await detectFileFormatFromBytes(png))?.extension).toBe('png');

    const json = new TextEncoder().encode('{"hello": "world"}');
    expect((await detectFileFormatFromBytes(json))?.extension).toBe('json');

    const csv = new TextEncoder().encode('name,price\napple,10\nbanana,20');
    expect((await detectFileFormatFromBytes(csv))?.extension).toBe('csv');
  });
});
