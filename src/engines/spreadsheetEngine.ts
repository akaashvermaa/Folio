import Papa from 'papaparse';
import * as XLSX from 'xlsx';

export interface SheetData {
  name: string;
  rows: string[][];
}

export interface WorkbookData {
  sheets: SheetData[];
  format: 'csv' | 'tsv' | 'xlsx';
}

const MAX_SAFE_CELLS = 500_000;

export function parseCsvText(
  content: string,
  delimiter?: string
): { data: WorkbookData; truncated: boolean; error?: string } {
  try {
    const parsed = Papa.parse<string[]>(content, {
      delimiter: delimiter || '',
      skipEmptyLines: false,
    });

    const rawRows = (parsed.data || []).map((r) =>
      Array.isArray(r) ? r.map((cell) => (cell == null ? '' : String(cell))) : []
    );

    let cellCount = 0;
    let truncated = false;
    const safeRows: string[][] = [];

    for (const row of rawRows) {
      cellCount += row.length || 1;
      if (cellCount > MAX_SAFE_CELLS) {
        truncated = true;
        break;
      }
      safeRows.push(row);
    }

    return {
      data: {
        format: delimiter === '\t' ? 'tsv' : 'csv',
        sheets: [{ name: 'Sheet1', rows: safeRows.length ? safeRows : [['']] }],
      },
      truncated,
    };
  } catch (err) {
    return {
      data: { format: 'csv', sheets: [{ name: 'Sheet1', rows: [['']] }] },
      truncated: false,
      error: err instanceof Error ? err.message : 'Failed to parse CSV file',
    };
  }
}

export function serializeToCsv(rows: string[][], delimiter = ','): string {
  return Papa.unparse(rows, { delimiter });
}

export function parseXlsxBytes(
  bytes: Uint8Array
): { data: WorkbookData; truncated: boolean; error?: string } {
  try {
    const wb = XLSX.read(bytes, { type: 'array', cellFormula: true });
    if (!wb.SheetNames || wb.SheetNames.length === 0) {
      return {
        data: { format: 'xlsx', sheets: [{ name: 'Sheet1', rows: [['']] }] },
        truncated: false,
        error: 'Workbook contains no sheets',
      };
    }

    let truncated = false;
    const sheets: SheetData[] = wb.SheetNames.map((name) => {
      const ws = wb.Sheets[name];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        defval: '',
        raw: false,
      });

      let cellCount = 0;
      const normalized: string[][] = [];
      for (const row of rows) {
        const arr = Array.isArray(row) ? row.map((v) => (v == null ? '' : String(v))) : [];
        cellCount += arr.length || 1;
        if (cellCount > MAX_SAFE_CELLS) {
          truncated = true;
          break;
        }
        normalized.push(arr);
      }
      return { name, rows: normalized.length ? normalized : [['']] };
    });

    return { data: { format: 'xlsx', sheets }, truncated };
  } catch (err) {
    return {
      data: { format: 'xlsx', sheets: [{ name: 'Sheet1', rows: [['']] }] },
      truncated: false,
      error: err instanceof Error ? err.message : 'Failed to parse Excel workbook',
    };
  }
}

export function serializeToXlsxBytes(workbook: WorkbookData): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const sheet of workbook.sheets) {
    const ws = XLSX.utils.aoa_to_sheet(sheet.rows);
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31) || 'Sheet1');
  }
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(out);
}

/**
 * Converts column index (0 -> A, 25 -> Z, 26 -> AA)
 */
export function colIndexToLetter(index: number): string {
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

export function cellRefToCoords(ref: string): { row: number; col: number } | null {
  const match = /^([A-Z]+)(\d+)$/i.exec(ref.trim());
  if (!match) return null;
  const colStr = match[1].toUpperCase();
  const rowNum = parseInt(match[2], 10) - 1;
  let col = 0;
  for (let i = 0; i < colStr.length; i++) {
    col = col * 26 + (colStr.charCodeAt(i) - 64);
  }
  return { row: rowNum, col: col - 1 };
}

function getRangeNumbers(
  rangeStr: string,
  rows: string[][],
  visited: Set<string>
): number[] {
  const nums: number[] = [];
  const parts = rangeStr.split(',').map((p) => p.trim()).filter(Boolean);

  for (const part of parts) {
    if (part.includes(':')) {
      const [startRef, endRef] = part.split(':');
      const start = cellRefToCoords(startRef);
      const end = cellRefToCoords(endRef);
      if (!start || !end) continue;
      const rMin = Math.min(start.row, end.row);
      const rMax = Math.max(start.row, end.row);
      const cMin = Math.min(start.col, end.col);
      const cMax = Math.max(start.col, end.col);

      for (let r = rMin; r <= rMax; r++) {
        for (let c = cMin; c <= cMax; c++) {
          const val = evaluateCellValue(r, c, rows, new Set(visited));
          const num = Number(val);
          if (val !== '' && Number.isFinite(num)) {
            nums.push(num);
          }
        }
      }
    } else {
      const coords = cellRefToCoords(part);
      if (coords) {
        const val = evaluateCellValue(coords.row, coords.col, rows, new Set(visited));
        const num = Number(val);
        if (val !== '' && Number.isFinite(num)) {
          nums.push(num);
        }
      } else {
        const num = Number(part);
        if (Number.isFinite(num)) nums.push(num);
      }
    }
  }
  return nums;
}

/**
 * Lightweight, safe offline spreadsheet formula evaluator.
 * Supports SUM, AVERAGE/AVG, COUNT, MIN, MAX, IF, and arithmetic with cell refs.
 */
export function evaluateCellValue(
  rowIdx: number,
  colIdx: number,
  rows: string[][],
  visited = new Set<string>()
): string {
  const key = `${rowIdx}:${colIdx}`;
  if (visited.has(key)) return '#CYCLE!';
  visited.add(key);

  const raw = rows[rowIdx]?.[colIdx] ?? '';
  if (!raw.startsWith('=')) return raw;

  const expr = raw.slice(1).trim();
  if (!expr) return '';

  try {
    // Aggregate functions: SUM(...), AVERAGE(...), AVG(...), MIN(...), MAX(...), COUNT(...)
    const fnMatch = /^(SUM|AVERAGE|AVG|MIN|MAX|COUNT)\(([^)]+)\)$/i.exec(expr);
    if (fnMatch) {
      const fn = fnMatch[1].toUpperCase();
      const nums = getRangeNumbers(fnMatch[2], rows, visited);
      if (fn === 'COUNT') return String(nums.length);
      if (nums.length === 0) return '0';
      if (fn === 'SUM') return String(nums.reduce((a, b) => a + b, 0));
      if (fn === 'AVERAGE' || fn === 'AVG') {
        const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
        return Number.isInteger(avg) ? String(avg) : avg.toFixed(2);
      }
      if (fn === 'MIN') return String(Math.min(...nums));
      if (fn === 'MAX') return String(Math.max(...nums));
    }

    // Simple IF(A1>10, "Yes", "No")
    const ifMatch = /^IF\(([^,]+),([^,]+),([^)]+)\)$/i.exec(expr);
    if (ifMatch) {
      const condRaw = ifMatch[1].trim();
      const trueVal = ifMatch[2].trim().replace(/^["']|["']$/g, '');
      const falseVal = ifMatch[3].trim().replace(/^["']|["']$/g, '');
      const cmp = /^(.+?)(>=|<=|!=|=|>|<)(.+)$/.exec(condRaw);
      if (cmp) {
        const resolveOperand = (op: string): number => {
          const c = cellRefToCoords(op.trim());
          if (c) return Number(evaluateCellValue(c.row, c.col, rows, new Set(visited))) || 0;
          return Number(op.trim()) || 0;
        };
        const left = resolveOperand(cmp[1]);
        const op = cmp[2];
        const right = resolveOperand(cmp[3]);
        const ok =
          op === '>'
            ? left > right
            : op === '<'
            ? left < right
            : op === '>='
            ? left >= right
            : op === '<='
            ? left <= right
            : op === '!='
            ? left !== right
            : left === right;
        return ok ? trueVal : falseVal;
      }
    }

    // Arithmetic expression with cell references (strictly sanitized to numbers & operators)
    let cycleDetected = false;
    const replaced = expr.replace(/\b([A-Z]+\d+)\b/gi, (match) => {
      const coords = cellRefToCoords(match);
      if (!coords) return '0';
      const v = evaluateCellValue(coords.row, coords.col, rows, new Set(visited));
      if (v === '#CYCLE!') {
        cycleDetected = true;
        return '0';
      }
      const n = Number(v);
      return Number.isFinite(n) ? String(n) : '0';
    });

    if (cycleDetected) return '#CYCLE!';

    if (!/^[\d+\-*/().\s]+$/.test(replaced)) {
      return '#ERR';
    }

    // Safe arithmetic evaluation using Function after strict numeric-operator whitelist
    const value = Function(`"use strict"; return (${replaced});`)() as number;
    if (!Number.isFinite(value)) return '#DIV/0!';
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
  } catch {
    return '#ERR';
  }
}

/**
 * Removes duplicate rows from a spreadsheet/CSV (keeping the header and first occurrence).
 */
export function deduplicateCsvRows(rows: string[][]): {
  rows: string[][];
  removedCount: number;
} {
  if (rows.length <= 1) return { rows, removedCount: 0 };
  const seen = new Set<string>();
  const unique: string[][] = [rows[0]];
  let removedCount = 0;

  for (let i = 1; i < rows.length; i++) {
    const key = JSON.stringify(rows[i].map((c) => c.trim()));
    if (seen.has(key)) {
      removedCount += 1;
    } else {
      seen.add(key);
      unique.push(rows[i]);
    }
  }
  return { rows: unique, removedCount };
}

/**
 * Converts a JSON array of objects into CSV text.
 */
export function jsonTextToCsv(jsonText: string): string {
  const parsed: unknown = JSON.parse(jsonText);
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  if (arr.length === 0) return '';
  return Papa.unparse(arr as Record<string, unknown>[]);
}

/**
 * Converts spreadsheet rows (first row = headers) into pretty-printed JSON.
 */
export function csvRowsToJsonText(rows: string[][]): string {
  if (rows.length === 0) return '[]';
  const headers = rows[0].map((h, i) => h.trim() || `col_${i + 1}`);
  const objects = rows.slice(1).map((row) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = row[idx] ?? '';
    });
    return obj;
  });
  return JSON.stringify(objects, null, 2);
}
