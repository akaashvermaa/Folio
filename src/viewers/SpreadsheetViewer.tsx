import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { FlashList } from '@shopify/flash-list';
import { WebView } from 'react-native-webview';
import { Plus, Save, Search } from 'lucide-react-native';
import { DocumentRecord } from '../types/document';
import { ThemeColors } from '../theme/colors';
import {
  WorkbookData,
  colIndexToLetter,
  evaluateCellValue,
  parseCsvText,
  parseXlsxBytes,
  serializeToCsv,
  serializeToXlsxBytes,
} from '../engines/spreadsheetEngine';
import {
  readFileAsUint8Array,
  saveBinaryDocument,
  writeUint8ArrayToFile,
} from '../services/documentCreator';
import { isManagedAppFile } from '../services/fileScanner';
import { updateDocumentFileMeta } from '../db/repository';
import { showDialog } from '../store/useDialogStore';

interface Props {
  document: DocumentRecord;
  theme: ThemeColors;
  isEditing: boolean;
  onSaved?: () => void;
}

const CSV_STREAM_THRESHOLD_BYTES = 2 * 1024 * 1024;
const CSV_CHUNK_BYTES = 512 * 1024;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function SpreadsheetViewer({ document, theme, isEditing, onSaved }: Props) {
  const [workbook, setWorkbook] = useState<WorkbookData | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [csvLoadedBytes, setCsvLoadedBytes] = useState(0);
  const [csvTotalBytes, setCsvTotalBytes] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number } | null>(null);
  const [cellDraft, setCellDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const loadCsvChunk = async (offset: number, append: boolean, totalSize: number) => {
    const ext = document.extension.toLowerCase();
    const chunk = await FileSystem.readAsStringAsync(document.uri, {
      encoding: FileSystem.EncodingType.UTF8,
      position: offset,
      length: CSV_CHUNK_BYTES,
    });
    const hasMore = offset + CSV_CHUNK_BYTES < totalSize;
    const lastNewline = hasMore ? chunk.lastIndexOf('\n') : chunk.length;
    const cleanChunk = lastNewline > 0 ? chunk.slice(0, lastNewline) : chunk;
    const res = parseCsvText(cleanChunk, ext === 'tsv' ? '\t' : undefined);

    setCsvLoadedBytes(
      Math.min(totalSize, offset + (lastNewline > 0 ? lastNewline + 1 : CSV_CHUNK_BYTES))
    );
    if (append) {
      setWorkbook((prev) => {
        if (!prev) return res.data;
        const prevRows = prev.sheets[0]?.rows ?? [];
        return {
          ...prev,
          sheets: [{ name: prev.sheets[0].name, rows: [...prevRows, ...res.data.sheets[0].rows] }],
        };
      });
    } else {
      setWorkbook(res.data);
    }
  };

  useEffect(() => {
    let mounted = true;
    async function load() {
      setLoading(true);
      setError(null);
      setCsvLoadedBytes(0);
      setCsvTotalBytes(0);
      try {
        const ext = document.extension.toLowerCase();
        if (ext === 'csv' || ext === 'tsv') {
          let totalSize = document.sizeBytes;
          try {
            const info = await FileSystem.getInfoAsync(document.uri);
            if (info.exists && 'size' in info) totalSize = info.size;
          } catch {
            // Use indexed size
          }

          if (totalSize > CSV_STREAM_THRESHOLD_BYTES) {
            if (!mounted) return;
            setCsvTotalBytes(totalSize);
            await loadCsvChunk(0, false, totalSize);
          } else {
            const text = await FileSystem.readAsStringAsync(document.uri, {
              encoding: FileSystem.EncodingType.UTF8,
            });
            const res = parseCsvText(text, ext === 'tsv' ? '\t' : undefined);
            if (!mounted) return;
            if (res.error) setError(res.error);
            setWorkbook(res.data);
          }
        } else {
          const bytes = await readFileAsUint8Array(document.uri);
          const res = parseXlsxBytes(bytes);
          if (!mounted) return;
          if (res.error) setError(res.error);
          setWorkbook(res.data);
        }
      } catch (err) {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Unable to load spreadsheet');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void load();
    return () => {
      mounted = false;
    };
  }, [document.uri, document.extension]);

  const activeSheet = workbook?.sheets[activeSheetIdx] ?? null;

  const colCount = useMemo(() => {
    if (!activeSheet) return 0;
    return activeSheet.rows.reduce((max, r) => Math.max(max, r.length), 1);
  }, [activeSheet]);

  // Pre-evaluate formulas ONCE so scrolling/rendering is 100% zero-lag
  const evaluatedRows = useMemo(() => {
    if (!activeSheet) return [];
    return activeSheet.rows.map((row, rIdx) =>
      Array.from({ length: colCount }, (_, cIdx) => {
        const raw = row[cIdx] ?? '';
        return raw.startsWith('=')
          ? evaluateCellValue(rIdx, cIdx, activeSheet.rows)
          : raw;
      })
    );
  }, [activeSheet, colCount]);

  const filteredRows = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return evaluatedRows
      .map((cells, originalIdx) => ({ cells, originalIdx }))
      .filter(({ cells, originalIdx }) => {
        if (!q || originalIdx === 0) return true;
        return cells.some((c) => c.toLowerCase().includes(q));
      });
  }, [evaluatedRows, filterText]);

  // Hardware-accelerated HTML spreadsheet for View Mode with natural pinch-to-zoom by hand
  const tableHtml = useMemo(() => {
    if (isEditing || filteredRows.length === 0) return '';
    const maxRenderRows = Math.min(filteredRows.length, 2500);
    const colHeaders = Array.from(
      { length: colCount },
      (_, cIdx) => `<th>${colIndexToLetter(cIdx)}</th>`
    ).join('');

    const bodyRows: string[] = [];
    for (let i = 0; i < maxRenderRows; i++) {
      const { cells, originalIdx } = filteredRows[i];
      const cls = originalIdx === 0 ? ' class="hdr-row"' : '';
      const tds = cells.map((v) => `<td>${escapeHtml(v)}</td>`).join('');
      bodyRows.push(`<tr${cls}><td class="rn">${originalIdx + 1}</td>${tds}</tr>`);
    }

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=0.35, maximum-scale=5.0, user-scalable=yes" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    background: #FFFFFF;
    color: #0F172A;
    font-family: -apple-system, Roboto, sans-serif;
    font-size: 13px;
  }
  table {
    border-collapse: collapse;
    width: max-content;
    min-width: 100%;
  }
  th, td {
    border: 1px solid #E2E8F0;
    padding: 7px 10px;
    white-space: nowrap;
    max-width: 260px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  thead th {
    position: sticky;
    top: 0;
    background: #F1F5F9;
    color: #475569;
    font-size: 11px;
    font-weight: 700;
    z-index: 2;
  }
  .rn {
    background: #F8FAFC;
    color: #64748B;
    font-size: 11px;
    text-align: center;
    min-width: 36px;
  }
  .hdr-row td {
    background: #F8FAFC;
    font-weight: 700;
  }
</style>
</head>
<body>
  <table>
    <thead><tr><th class="rn">#</th>${colHeaders}</tr></thead>
    <tbody>${bodyRows.join('')}</tbody>
  </table>
</body>
</html>`;
  }, [isEditing, filteredRows, colCount]);

  const handleSelectCell = (row: number, col: number) => {
    if (!activeSheet) return;
    setSelectedCell({ row, col });
    setCellDraft(activeSheet.rows[row]?.[col] ?? '');
  };

  const commitCellEdit = () => {
    if (!workbook || !selectedCell) return;
    const nextSheets = workbook.sheets.map((s, idx) => {
      if (idx !== activeSheetIdx) return s;
      const nextRows = s.rows.map((r) => [...r]);
      while (nextRows.length <= selectedCell.row) nextRows.push([]);
      while (nextRows[selectedCell.row].length <= selectedCell.col) {
        nextRows[selectedCell.row].push('');
      }
      nextRows[selectedCell.row][selectedCell.col] = cellDraft;
      return { ...s, rows: nextRows };
    });
    setWorkbook({ ...workbook, sheets: nextSheets });
  };

  const handleAddRow = () => {
    if (!workbook || !activeSheet) return;
    const emptyRow = Array.from({ length: Math.max(1, colCount) }, () => '');
    const nextSheets = workbook.sheets.map((s, idx) =>
      idx === activeSheetIdx ? { ...s, rows: [...s.rows, emptyRow] } : s
    );
    setWorkbook({ ...workbook, sheets: nextSheets });
  };

  const handleAddColumn = () => {
    if (!workbook || !activeSheet) return;
    const nextSheets = workbook.sheets.map((s, idx) =>
      idx === activeSheetIdx ? { ...s, rows: s.rows.map((r) => [...r, '']) } : s
    );
    setWorkbook({ ...workbook, sheets: nextSheets });
  };

  const handleSave = async () => {
    if (!workbook || !activeSheet) return;
    const ext = document.extension.toLowerCase();

    // Prevent truncating large streamed CSVs before 100% of rows are loaded
    if ((ext === 'csv' || ext === 'tsv') && csvTotalBytes > 0 && csvLoadedBytes < csvTotalBytes) {
      showDialog(
        'Load Full File First',
        'This large CSV is only partially loaded. Scroll to load all rows before saving so no data is truncated.'
      );
      return;
    }

    // Commit any active formula-bar edit before serializing
    let workbookToSave = workbook;
    if (selectedCell) {
      const nextSheets = workbook.sheets.map((s, idx) => {
        if (idx !== activeSheetIdx) return s;
        const nextRows = s.rows.map((r) => [...r]);
        while (nextRows.length <= selectedCell.row) nextRows.push([]);
        while (nextRows[selectedCell.row].length <= selectedCell.col) {
          nextRows[selectedCell.row].push('');
        }
        nextRows[selectedCell.row][selectedCell.col] = cellDraft;
        return { ...s, rows: nextRows };
      });
      workbookToSave = { ...workbook, sheets: nextSheets };
      setWorkbook(workbookToSave);
    }
    const sheetToSave = workbookToSave.sheets[activeSheetIdx] ?? activeSheet;

    setSaving(true);
    try {
      if (ext === 'csv' || ext === 'tsv') {
        const text = serializeToCsv(sheetToSave.rows, ext === 'tsv' ? '\t' : ',');
        if (isManagedAppFile(document.uri)) {
          await FileSystem.writeAsStringAsync(document.uri, text, {
            encoding: FileSystem.EncodingType.UTF8,
          });
          await updateDocumentFileMeta(document.id, text.length);
          showDialog('Saved', `${document.displayName} saved offline.`);
        } else {
          const base = document.displayName.replace(/\.[^.]+$/, '');
          const encoded = new TextEncoder().encode(text);
          const savedCopy = await saveBinaryDocument(
            `${base}_edited.${ext}`,
            encoded,
            document.mimeType,
            'Edits'
          );
          showDialog(
            'Saved Edited Copy',
            `Original external file was preserved. Saved "${savedCopy.displayName}" to Exports.`
          );
        }
      } else {
        const bytes = serializeToXlsxBytes(workbookToSave);
        if (isManagedAppFile(document.uri)) {
          await writeUint8ArrayToFile(document.uri, bytes);
          await updateDocumentFileMeta(document.id, bytes.length);
          showDialog('Saved', `${document.displayName} saved offline.`);
        } else {
          const base = document.displayName.replace(/\.[^.]+$/, '');
          const savedCopy = await saveBinaryDocument(
            `${base}_edited.xlsx`,
            bytes,
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Edits'
          );
          showDialog(
            'Saved Edited Copy',
            `Original external file was preserved. Saved "${savedCopy.displayName}" to Exports.`
          );
        }
      }
      onSaved?.();
    } catch (err) {
      showDialog('Save Failed', err instanceof Error ? err.message : 'Unable to write file');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.accent} />
      </View>
    );
  }

  if (error && !workbook) {
    return (
      <View style={styles.center}>
        <Text style={{ color: theme.danger, fontWeight: '700' }}>{error}</Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: '#FFFFFF' }]}>
      {/* Filter & Edit Toolbar */}
      <View style={[styles.toolbar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <View style={[styles.searchBox, { backgroundColor: theme.surfaceAlt }]}>
          <Search size={15} color={theme.textMuted} />
          <TextInput
            value={filterText}
            onChangeText={setFilterText}
            placeholder="Filter rows…"
            placeholderTextColor={theme.textMuted}
            style={[styles.searchInput, { color: theme.text }]}
          />
        </View>
        {isEditing && (
          <View style={styles.editActions}>
            <TouchableOpacity
              style={[styles.smallBtn, { backgroundColor: theme.surfaceAlt }]}
              onPress={handleAddRow}
            >
              <Plus size={14} color={theme.text} />
              <Text style={{ color: theme.text, fontSize: 12 }}>Row</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.smallBtn, { backgroundColor: theme.surfaceAlt }]}
              onPress={handleAddColumn}
            >
              <Plus size={14} color={theme.text} />
              <Text style={{ color: theme.text, fontSize: 12 }}>Col</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.smallBtn, { backgroundColor: theme.accent }]}
              onPress={handleSave}
              disabled={saving}
            >
              <Save size={14} color={theme.accentText} />
              <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                {saving ? '…' : 'Save'}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {isEditing && selectedCell && (
        <View style={[styles.formulaBar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cellBadge, { color: theme.text }]}>
            {colIndexToLetter(selectedCell.col)}
            {selectedCell.row + 1}
          </Text>
          <TextInput
            value={cellDraft}
            onChangeText={setCellDraft}
            onSubmitEditing={commitCellEdit}
            onBlur={commitCellEdit}
            placeholder="Value or formula (=SUM(A1:A5))"
            placeholderTextColor={theme.textMuted}
            style={[styles.formulaInput, { color: theme.text, backgroundColor: theme.surfaceAlt }]}
          />
          <TouchableOpacity
            style={[styles.applyBtn, { backgroundColor: theme.accent }]}
            onPress={commitCellEdit}
          >
            <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>Set</Text>
          </TouchableOpacity>
        </View>
      )}

      {csvTotalBytes > 0 && csvLoadedBytes < csvTotalBytes && (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: theme.surface,
              borderBottomColor: theme.border,
              borderBottomWidth: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            },
          ]}
        >
          <Text style={{ color: theme.textMuted, fontSize: 12 }}>
            Loaded {Math.round((csvLoadedBytes / csvTotalBytes) * 100)}% of large CSV
          </Text>
          <TouchableOpacity
            disabled={loadingMore}
            onPress={async () => {
              setLoadingMore(true);
              try {
                await loadCsvChunk(csvLoadedBytes, true, csvTotalBytes);
              } finally {
                setLoadingMore(false);
              }
            }}
            style={[styles.smallBtn, { backgroundColor: theme.accent, height: 28 }]}
          >
            <Text style={{ color: theme.accentText, fontSize: 11, fontWeight: '700' }}>
              {loadingMore ? 'Loading…' : 'Load More'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Silky pinch-to-zoom WebView table in View Mode; interactive grid in Edit Mode */}
      {!isEditing ? (
        <WebView
          originWhitelist={['*']}
          source={{ html: tableHtml }}
          scalesPageToFit
          style={{ flex: 1, backgroundColor: '#FFFFFF' }}
        />
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator style={{ backgroundColor: '#FFFFFF' }}>
          <View style={{ width: Math.max(420, 44 + colCount * 124), flex: 1, backgroundColor: '#FFFFFF' }}>
            <View style={[styles.row, { backgroundColor: '#F1F5F9', borderColor: '#CBD5E1' }]}>
              <View style={[styles.rowNumCell, { borderColor: '#CBD5E1' }]}>
                <Text style={{ color: '#475569', fontSize: 11, fontWeight: '700' }}>#</Text>
              </View>
              {Array.from({ length: colCount }).map((_, cIdx) => (
                <View key={cIdx} style={[styles.cell, { borderColor: '#CBD5E1' }]}>
                  <Text style={{ color: '#475569', fontSize: 11, fontWeight: '700' }}>
                    {colIndexToLetter(cIdx)}
                  </Text>
                </View>
              ))}
            </View>
            <FlashList
              data={filteredRows}
              keyExtractor={(item) => String(item.originalIdx)}
              renderItem={({ item }) => (
                <View
                  style={[
                    styles.row,
                    {
                      backgroundColor: item.originalIdx === 0 ? '#F8FAFC' : '#FFFFFF',
                      borderColor: '#E2E8F0',
                    },
                  ]}
                >
                  <View style={[styles.rowNumCell, { borderColor: '#E2E8F0' }]}>
                    <Text style={{ color: '#64748B', fontSize: 11 }}>
                      {item.originalIdx + 1}
                    </Text>
                  </View>
                  {item.cells.map((val, cIdx) => {
                    const isSelected =
                      selectedCell?.row === item.originalIdx && selectedCell?.col === cIdx;
                    return (
                      <TouchableOpacity
                        key={cIdx}
                        onPress={() => handleSelectCell(item.originalIdx, cIdx)}
                        style={[
                          styles.cell,
                          {
                            borderColor: isSelected ? '#000000' : '#E2E8F0',
                            borderWidth: isSelected ? 1.5 : 0.5,
                          },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          style={{
                            color: '#0F172A',
                            fontSize: 13,
                            fontWeight: item.originalIdx === 0 ? '700' : '400',
                          }}
                        >
                          {val}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            />
          </View>
        </ScrollView>
      )}

      {workbook && workbook.sheets.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={[styles.sheetBar, { backgroundColor: theme.surface, borderColor: theme.border }]}
          contentContainerStyle={{ paddingHorizontal: 10, gap: 8, alignItems: 'center' }}
        >
          {workbook.sheets.map((sheet, idx) => (
            <TouchableOpacity
              key={sheet.name}
              onPress={() => {
                setActiveSheetIdx(idx);
                setSelectedCell(null);
              }}
              style={[
                styles.sheetTab,
                {
                  backgroundColor:
                    idx === activeSheetIdx ? theme.accent : theme.surfaceAlt,
                },
              ]}
            >
              <Text
                style={{
                  color: idx === activeSheetIdx ? theme.accentText : theme.text,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {sheet.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    gap: 8,
    borderBottomWidth: 1,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    borderRadius: 8,
    height: 34,
    gap: 6,
  },
  searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
  editActions: { flexDirection: 'row', gap: 6 },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    height: 34,
    borderRadius: 8,
  },
  formulaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    gap: 8,
    borderBottomWidth: 1,
  },
  cellBadge: { fontWeight: '800', fontSize: 13, minWidth: 32, textAlign: 'center' },
  formulaInput: {
    flex: 1,
    height: 34,
    borderRadius: 8,
    paddingHorizontal: 10,
    fontSize: 13,
  },
  applyBtn: {
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  banner: { paddingHorizontal: 12, paddingVertical: 6 },
  row: { flexDirection: 'row', minHeight: 36, borderBottomWidth: 0.5 },
  rowNumCell: {
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRightWidth: 0.5,
  },
  cell: {
    width: 124,
    paddingHorizontal: 8,
    justifyContent: 'center',
    borderRightWidth: 0.5,
  },
  sheetBar: { maxHeight: 46, borderTopWidth: 1 },
  sheetTab: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
});
