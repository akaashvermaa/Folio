import {
  colIndexToLetter,
  csvRowsToJsonText,
  deduplicateCsvRows,
  evaluateCellValue,
  jsonTextToCsv,
  parseCsvText,
  parseXlsxBytes,
  serializeToCsv,
  serializeToXlsxBytes,
} from '../engines/spreadsheetEngine';

describe('spreadsheetEngine', () => {
  test('parses and serializes CSV round-trip', () => {
    const csv = 'Name,Amount\nApples,100\nOranges,250';
    const parsed = parseCsvText(csv);
    expect(parsed.error).toBeUndefined();
    expect(parsed.data.sheets[0].rows).toEqual([
      ['Name', 'Amount'],
      ['Apples', '100'],
      ['Oranges', '250'],
    ]);

    const back = serializeToCsv(parsed.data.sheets[0].rows);
    expect(back).toContain('Apples,100');
  });

  test('creates and parses multi-sheet XLSX round-trip', () => {
    const bytes = serializeToXlsxBytes({
      format: 'xlsx',
      sheets: [
        { name: 'Sales', rows: [['Item', 'Qty'], ['Pen', '10']] },
        { name: 'Summary', rows: [['Total', '10']] },
      ],
    });
    expect(bytes.length).toBeGreaterThan(100);

    const parsed = parseXlsxBytes(bytes);
    expect(parsed.error).toBeUndefined();
    expect(parsed.data.sheets.map((s) => s.name)).toEqual(['Sales', 'Summary']);
    expect(parsed.data.sheets[0].rows[1]).toEqual(['Pen', '10']);
  });

  test('evaluates SUM, AVERAGE, MIN, MAX, COUNT, IF, and arithmetic formulas', () => {
    const rows = [
      ['Item', 'Qty', 'Price', 'Total'],
      ['A', '2', '50', '=B2*C2'],
      ['B', '4', '25', '=B3*C3'],
      ['Sum', '', '', '=SUM(D2:D3)'],
      ['Avg', '', '', '=AVERAGE(D2:D3)'],
      ['Min', '', '', '=MIN(B2:B3)'],
      ['Max', '', '', '=MAX(C2:C3)'],
      ['Count', '', '', '=COUNT(D2:D3)'],
      ['Check', '', '', '=IF(D4>=200, "Pass", "Fail")'],
    ];

    expect(evaluateCellValue(1, 3, rows)).toBe('100');
    expect(evaluateCellValue(2, 3, rows)).toBe('100');
    expect(evaluateCellValue(3, 3, rows)).toBe('200');
    expect(evaluateCellValue(4, 3, rows)).toBe('100');
    expect(evaluateCellValue(5, 3, rows)).toBe('2');
    expect(evaluateCellValue(6, 3, rows)).toBe('50');
    expect(evaluateCellValue(7, 3, rows)).toBe('2');
    expect(evaluateCellValue(8, 3, rows)).toBe('Pass');
  });

  test('guards against circular references and division by zero', () => {
    const rows = [
      ['=B1', '=A1', '=10/0'],
    ];
    expect(evaluateCellValue(0, 0, rows)).toBe('#CYCLE!');
    expect(evaluateCellValue(0, 2, rows)).toBe('#DIV/0!');
  });

  test('converts column indices to Excel letters', () => {
    expect(colIndexToLetter(0)).toBe('A');
    expect(colIndexToLetter(25)).toBe('Z');
    expect(colIndexToLetter(26)).toBe('AA');
  });

  test('handles corrupted XLSX bytes gracefully without crashing', () => {
    const corrupt = new Uint8Array([0, 1, 2, 3, 4, 5]);
    const res = parseXlsxBytes(corrupt);
    expect(res.data.sheets.length).toBeGreaterThanOrEqual(1);
  });

  test('deduplicates CSV rows and converts JSON <-> CSV', () => {
    const dedup = deduplicateCsvRows([
      ['Name', 'Amount'],
      ['Rent', '1000'],
      ['Rent', '1000'],
      ['Food', '300'],
    ]);
    expect(dedup.removedCount).toBe(1);
    expect(dedup.rows.length).toBe(3);

    const json = csvRowsToJsonText(dedup.rows);
    expect(JSON.parse(json)).toEqual([
      { Name: 'Rent', Amount: '1000' },
      { Name: 'Food', Amount: '300' },
    ]);

    const csvBack = jsonTextToCsv(json);
    expect(csvBack).toContain('Rent,1000');
    expect(csvBack).toContain('Food,300');
  });
});
