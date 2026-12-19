import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as FileSystem from 'expo-file-system/legacy';
import { Href, useLocalSearchParams, useRouter } from 'expo-router';
import {
  Archive,
  ArrowLeftRight,
  Camera,
  Check,
  FileDown,
  FileText,
  Filter,
  FolderCheck,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Minimize2,
  Pin,
  RotateCw,
  Scissors,
  Search,
  Stamp,
  X,
} from 'lucide-react-native';
import { useDocumentStore } from '../../src/store/useDocumentStore';
import { showDialog } from '../../src/store/useDialogStore';
import { getTheme } from '../../src/theme/colors';
import { DocumentRecord } from '../../src/types/document';
import {
  categorizeFile,
  cleanDisplayName,
  cleanTitleWithoutExt,
  formatFileSize,
} from '../../src/services/fileCategorizer';
import { APP_DIRS, ensureAppDirectories } from '../../src/services/fileScanner';
import { upsertDocument } from '../../src/db/repository';
import { FileTypeIcon } from '../../src/components/FileTypeIcon';
import {
  AnimatedPopIcon,
  FadeSlideIn,
  SpringPressable,
  SpringSheet,
} from '../../src/components/Motion';
import { RenameModal } from '../../src/components/RenameModal';
import { ToolId } from '../../src/constants/toolsCatalog';

interface ToolSpec {
  id: ToolId;
  title: string;
  subtitle: string;
  multiSelect: boolean;
  instantAction?: boolean;
  needsPageOrder?: boolean;
  needsRotation?: boolean;
  needsWatermark?: boolean;
  filter: (doc: DocumentRecord) => boolean;
}

const TOOL_GROUPS: { heading: string; tools: ToolSpec[] }[] = [
  {
    heading: 'PDF TOOLS',
    tools: [
      {
        id: 'pdf_merge',
        title: 'Merge PDFs',
        subtitle: 'Combine 2 or more PDFs into one',
        multiSelect: true,
        filter: (d) => d.extension === 'pdf',
      },
      {
        id: 'pdf_reorder',
        title: 'Organize & Extract Pages',
        subtitle: 'Visually reorder, delete, or extract pages',
        multiSelect: false,
        filter: (d) => d.extension === 'pdf',
      },
      {
        id: 'pdf_compress',
        title: 'Compress PDF',
        subtitle: 'Strip metadata and optimize streams',
        multiSelect: false,
        filter: (d) => d.extension === 'pdf',
      },
      {
        id: 'pdf_rotate',
        title: 'Rotate PDF Pages',
        subtitle: 'Fix sideways scans (90°, 180°, 270°)',
        multiSelect: false,
        needsRotation: true,
        filter: (d) => d.extension === 'pdf',
      },
      {
        id: 'pdf_watermark',
        title: 'Page Numbers & Watermark',
        subtitle: 'Stamp page numbers and optional watermark text',
        multiSelect: false,
        needsWatermark: true,
        filter: (d) => d.extension === 'pdf',
      },
    ],
  },
  {
    heading: 'IMAGE TOOLS',
    tools: [
      {
        id: 'camera_to_pdf',
        title: 'Camera Scan to PDF',
        subtitle: 'Snap a paper document and save straight as PDF',
        multiSelect: false,
        instantAction: true,
        filter: () => true,
      },
      {
        id: 'images_to_pdf',
        title: 'Images to PDF',
        subtitle: 'Turn PNG / JPG images into a single PDF',
        multiSelect: true,
        filter: (d) => ['png', 'jpg', 'jpeg'].includes(d.extension),
      },
      {
        id: 'image_compress',
        title: 'Compress Image',
        subtitle: 'Shrink large photos for forms and upload portals',
        multiSelect: false,
        filter: (d) => ['png', 'jpg', 'jpeg', 'webp'].includes(d.extension),
      },
      {
        id: 'image_convert',
        title: 'Convert PNG ↔ JPG',
        subtitle: 'Switch between PNG and JPG formats offline',
        multiSelect: false,
        filter: (d) => ['png', 'jpg', 'jpeg', 'webp'].includes(d.extension),
      },
    ],
  },
  {
    heading: 'ARCHIVE (ZIP) TOOLS',
    tools: [
      {
        id: 'zip_create',
        title: 'Create ZIP Archive',
        subtitle: 'Bundle multiple files into one .zip to share',
        multiSelect: true,
        filter: () => true,
      },
      {
        id: 'zip_extract',
        title: 'Extract All from ZIP',
        subtitle: 'Unpack files inside a .zip into your library',
        multiSelect: false,
        filter: (d) => d.extension === 'zip',
      },
    ],
  },
  {
    heading: 'SHEETS & DATA TOOLS',
    tools: [
      {
        id: 'csv_to_xlsx',
        title: 'CSV to Excel (.xlsx)',
        subtitle: 'Convert a CSV file into an Excel workbook',
        multiSelect: false,
        filter: (d) => d.extension === 'csv' || d.extension === 'tsv',
      },
      {
        id: 'xlsx_to_csv',
        title: 'Excel to CSV (.csv)',
        subtitle: 'Export first sheet of an Excel file to CSV',
        multiSelect: false,
        filter: (d) => d.extension === 'xlsx' || d.extension === 'xls',
      },
      {
        id: 'csv_dedup',
        title: 'Remove CSV Duplicates',
        subtitle: 'Clean duplicate rows while preserving header',
        multiSelect: false,
        filter: (d) => d.extension === 'csv' || d.extension === 'tsv',
      },
      {
        id: 'json_csv_convert',
        title: 'JSON ↔ CSV',
        subtitle: 'Convert JSON array to CSV or CSV to JSON',
        multiSelect: false,
        filter: (d) => d.extension === 'json' || d.extension === 'csv',
      },
    ],
  },
  {
    heading: 'DOCUMENT TOOLS',
    tools: [
      {
        id: 'doc_to_pdf',
        title: 'Word / Text to PDF',
        subtitle: 'Convert DOCX, Markdown, or TXT into PDF',
        multiSelect: false,
        filter: (d) => ['docx', 'txt', 'md', 'markdown'].includes(d.extension),
      },
    ],
  },
];

function ToolIcon({ id, color }: { id: ToolId; color: string }) {
  switch (id) {
    case 'pdf_merge':
      return <Layers size={18} color={color} />;
    case 'pdf_reorder':
      return <Scissors size={18} color={color} />;
    case 'pdf_compress':
    case 'image_compress':
      return <Minimize2 size={18} color={color} />;
    case 'pdf_rotate':
      return <RotateCw size={18} color={color} />;
    case 'pdf_watermark':
      return <Stamp size={18} color={color} />;
    case 'camera_to_pdf':
      return <Camera size={18} color={color} />;
    case 'images_to_pdf':
      return <ImageIcon size={18} color={color} />;
    case 'zip_create':
      return <Archive size={18} color={color} />;
    case 'zip_extract':
      return <FolderOpen size={18} color={color} />;
    case 'csv_dedup':
      return <Filter size={18} color={color} />;
    case 'image_convert':
    case 'csv_to_xlsx':
    case 'xlsx_to_csv':
    case 'json_csv_convert':
      return <ArrowLeftRight size={18} color={color} />;
    case 'doc_to_pdf':
      return <FileDown size={18} color={color} />;
    default:
      return <FileText size={18} color={color} />;
  }
}

export default function ToolsScreen() {
  const router = useRouter();
  const { launchTool, ts } = useLocalSearchParams<{ launchTool?: string; ts?: string }>();
  const {
    allDocuments,
    collections,
    darkMode,
    pinnedToolIds,
    refreshDocuments,
    renameDoc,
    setCategory,
    setActiveCollection,
    addCollection,
    assignDocToCollection,
    togglePinnedTool,
  } = useDocumentStore();
  const theme = getTheme(darkMode);
  const lastHandledLaunch = useRef<string>('');

  const [activeTool, setActiveTool] = useState<ToolSpec | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pageOrder, setPageOrder] = useState('1');
  const [rotateAngle, setRotateAngle] = useState<90 | 180 | 270>(90);
  const [watermarkText, setWatermarkText] = useState('');
  const [outputName, setOutputName] = useState('');
  const [running, setRunning] = useState(false);
  const [renameAfterDoc, setRenameAfterDoc] = useState<DocumentRecord | null>(null);

  const editsCount = useMemo(
    () =>
      allDocuments.filter(
        (d) => d.sourceFolder === 'Edits' || d.sourceFolder === 'Created'
      ).length,
    [allDocuments]
  );

  // Only show the 6 most recent eligible files until the user searches (saves memory & keeps picker fast)
  const { visibleDocs: eligibleDocs, totalEligibleCount } = useMemo(() => {
    if (!activeTool) return { visibleDocs: [] as DocumentRecord[], totalEligibleCount: 0 };
    const allEligible = allDocuments
      .filter((d) => activeTool.filter(d))
      .sort(
        (a, b) =>
          (b.lastOpenedAt ?? b.modifiedAt) - (a.lastOpenedAt ?? a.modifiedAt)
      );

    const q = pickerSearch.trim().toLowerCase();
    if (!q) {
      const selectedSet = new Set(selectedIds);
      const recentSix = allEligible.slice(0, 6);
      const extraSelected = allEligible.filter(
        (d) => selectedSet.has(d.id) && !recentSix.some((r) => r.id === d.id)
      );
      return {
        visibleDocs: [...extraSelected, ...recentSix],
        totalEligibleCount: allEligible.length,
      };
    }

    const matched = allEligible.filter(
      (d) =>
        cleanTitleWithoutExt(d.displayName).toLowerCase().includes(q) ||
        d.extension.toLowerCase().includes(q)
    );
    return {
      visibleDocs: matched.slice(0, 30),
      totalEligibleCount: allEligible.length,
    };
  }, [activeTool, allDocuments, pickerSearch, selectedIds]);

  const saveResultFile = async (
    fileName: string,
    bytesOrText: Uint8Array | string,
    options?: {
      addToRecents?: boolean;
      subfolder?: string;
      sourceFolder?: string;
      skipRefresh?: boolean;
    }
  ): Promise<DocumentRecord> => {
    await ensureAppDirectories();
    const safeName = fileName.replace(/[/\\:*?"<>|]/g, '_');
    let dirUri = APP_DIRS.created;
    if (options?.subfolder) {
      const safeSub = options.subfolder.replace(/[/\\:*?"<>|]/g, '_');
      dirUri = `${APP_DIRS.created}${safeSub}/`;
      await FileSystem.makeDirectoryAsync(dirUri, { intermediates: true });
    }
    const destUri = `${dirUri}${Date.now()}_${safeName}`;
    let sizeBytes = 0;

    if (typeof bytesOrText === 'string') {
      await FileSystem.writeAsStringAsync(destUri, bytesOrText, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      sizeBytes = bytesOrText.length;
    } else {
      const { writeUint8ArrayToFile } = await import('../../src/services/documentCreator');
      await writeUint8ArrayToFile(destUri, bytesOrText);
      sizeBytes = bytesOrText.length;
    }

    const meta = categorizeFile(safeName);
    const created = await upsertDocument({
      uri: destUri,
      displayName: cleanDisplayName(safeName),
      extension: meta.extension,
      category: meta.category,
      mimeType: meta.mimeType,
      sizeBytes,
      modifiedAt: Date.now(),
      lastOpenedAt: options?.addToRecents === false ? null : Date.now(),
      sourceFolder: options?.sourceFolder ?? 'Edits',
      contentHash: null,
      extractedPreview: null,
    });
    if (!options?.skipRefresh) {
      await refreshDocuments();
    }
    return created;
  };

  const handleCameraScanToPdf = async () => {
    try {
      const ImagePicker = await import('expo-image-picker');
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        showDialog('Camera Permission', 'Allow camera access to scan a document.');
        return;
      }

      const capture = await ImagePicker.launchCameraAsync({
        quality: 0.85,
        allowsEditing: true,
      });
      if (capture.canceled || !capture.assets?.[0]) return;

      setRunning(true);
      const ImageManipulator = await import('expo-image-manipulator');
      const normalized = await ImageManipulator.manipulateAsync(
        capture.assets[0].uri,
        [{ resize: { width: 1400 } }],
        { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG }
      );

      const { readFileAsUint8Array } = await import('../../src/services/documentCreator');
      const { imagesToPdfBytes } = await import('../../src/engines/pdfEngine');
      const jpgBytes = await readFileAsUint8Array(normalized.uri);
      const pdfBytes = await imagesToPdfBytes([{ bytes: jpgBytes, type: 'jpg' }]);

      const stamp = new Date().toISOString().slice(0, 10);
      const created = await saveResultFile(`Scan_${stamp}.pdf`, pdfBytes);
      router.push(`/viewer/${created.id}`);
    } catch (err) {
      showDialog('Scan Failed', err instanceof Error ? err.message : 'Unable to scan document');
    } finally {
      setRunning(false);
    }
  };

  const openTool = (tool: ToolSpec) => {
    if (tool.id === 'camera_to_pdf') {
      void handleCameraScanToPdf();
      return;
    }
    setActiveTool(tool);
    setSelectedIds([]);
    setPickerSearch('');
    setPageOrder('1');
    setRotateAngle(90);
    setWatermarkText('');
    setOutputName('');
  };

  // Auto-open tool when launched directly from Dashboard Quick Tools FAB
  useEffect(() => {
    if (!launchTool) return;
    const key = `${launchTool}:${ts ?? ''}`;
    if (lastHandledLaunch.current === key) return;
    lastHandledLaunch.current = key;

    for (const group of TOOL_GROUPS) {
      const found = group.tools.find((t) => t.id === launchTool);
      if (found) {
        openTool(found);
        break;
      }
    }
  }, [launchTool, ts]);

  const toggleSelect = (id: string) => {
    if (!activeTool) return;
    if (!activeTool.multiSelect) {
      setSelectedIds([id]);
      return;
    }
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleRunTool = async () => {
    if (!activeTool) return;
    const picked = selectedIds
      .map((id) => allDocuments.find((d) => d.id === id))
      .filter((d): d is DocumentRecord => Boolean(d));

    if (activeTool.id === 'pdf_merge' && picked.length < 2) {
      showDialog('Select at least 2 PDFs', 'Pick 2 or more PDFs to merge.');
      return;
    }
    if (picked.length === 0) {
      showDialog('Select a File', 'Choose at least one file to continue.');
      return;
    }

    // Visual Adobe-Scan-style organizer opens directly on the selected PDF!
    if (activeTool.id === 'pdf_reorder') {
      const targetId = picked[0].id;
      setActiveTool(null);
      router.push(`/pdf-organizer/${targetId}` as Href);
      return;
    }

    // Pre-flight mobile memory guardrails to prevent Android OOM kills on massive files
    const MAX_SINGLE_BYTES = 35 * 1024 * 1024;
    const MAX_TOTAL_BYTES = 60 * 1024 * 1024;
    const oversized = picked.find((d) => d.sizeBytes > MAX_SINGLE_BYTES);
    if (oversized) {
      showDialog(
        'File Too Large',
        `"${cleanTitleWithoutExt(oversized.displayName)}" is ${formatFileSize(
          oversized.sizeBytes
        )}. Mobile offline processing is capped at 35 MB per file to keep your phone responsive.`
      );
      return;
    }
    const totalPickedBytes = picked.reduce((s, d) => s + Math.max(0, d.sizeBytes), 0);
    if (totalPickedBytes > MAX_TOTAL_BYTES) {
      showDialog(
        'Selection Too Large',
        `Selected files total ${formatFileSize(
          totalPickedBytes
        )}. Please keep batch operations under 60 MB at once.`
      );
      return;
    }

    setRunning(true);
    try {
      const { readFileAsUint8Array } = await import('../../src/services/documentCreator');
      const baseTitle =
        outputName.trim() || cleanTitleWithoutExt(picked[0].displayName);
      let created: DocumentRecord | null = null;
      let resultTitle = 'Saved in Exports';
      let resultDetail = '';

      if (activeTool.id === 'pdf_merge') {
        const { mergePdfSequential } = await import('../../src/engines/pdfEngine');
        const { bytes: merged, pageCount } = await mergePdfSequential(
          picked.map((d) => () => readFileAsUint8Array(d.uri))
        );
        created = await saveResultFile(`${baseTitle}_merged.pdf`, merged);
        resultTitle = 'Merged PDF Ready';
        resultDetail = `Combined ${picked.length} PDFs (${pageCount} total pages).`;
      } else if (activeTool.id === 'pdf_compress') {
        const { compressPdfBytes } = await import('../../src/engines/pdfEngine');
        const bytes = await readFileAsUint8Array(picked[0].uri);
        const out = await compressPdfBytes(bytes);
        created = await saveResultFile(`${baseTitle}_compressed.pdf`, out);
        resultTitle = 'Compressed PDF';
        resultDetail = `${formatFileSize(bytes.length)} → ${formatFileSize(out.length)}`;
      } else if (activeTool.id === 'pdf_rotate') {
        const { rotatePdfPages } = await import('../../src/engines/pdfEngine');
        const bytes = await readFileAsUint8Array(picked[0].uri);
        const out = await rotatePdfPages(bytes, rotateAngle);
        created = await saveResultFile(`${baseTitle}_rotated.pdf`, out);
        resultTitle = 'Rotated PDF Ready';
      } else if (activeTool.id === 'pdf_watermark') {
        const { watermarkPdfBytes } = await import('../../src/engines/pdfEngine');
        const bytes = await readFileAsUint8Array(picked[0].uri);
        const out = await watermarkPdfBytes(bytes, watermarkText, true);
        created = await saveResultFile(`${baseTitle}_marked.pdf`, out);
        resultTitle = 'PDF Marked';
      } else if (activeTool.id === 'images_to_pdf') {
        const { imagesToPdfBytes } = await import('../../src/engines/pdfEngine');
        const ImageManipulator = await import('expo-image-manipulator');
        // Resize & normalize photos sequentially so 12MP camera shots don't OOM or create 80MB PDFs
        const imgs: { bytes: Uint8Array; type: 'png' | 'jpg' }[] = [];
        for (const d of picked) {
          const normalized = await ImageManipulator.manipulateAsync(
            d.uri,
            [{ resize: { width: 1600 } }],
            { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG }
          );
          const bytes = await readFileAsUint8Array(normalized.uri);
          imgs.push({ bytes, type: 'jpg' });
        }
        const out = await imagesToPdfBytes(imgs);
        created = await saveResultFile(`${baseTitle}.pdf`, out);
        resultTitle = 'PDF Created';
      } else if (activeTool.id === 'image_compress') {
        const ImageManipulator = await import('expo-image-manipulator');
        const origBytes = await readFileAsUint8Array(picked[0].uri);
        const compressed = await ImageManipulator.manipulateAsync(
          picked[0].uri,
          [{ resize: { width: 1280 } }],
          { compress: 0.65, format: ImageManipulator.SaveFormat.JPEG }
        );
        const outBytes = await readFileAsUint8Array(compressed.uri);
        created = await saveResultFile(`${baseTitle}_compressed.jpg`, outBytes);
        resultTitle = 'Compressed Image';
        resultDetail = `${formatFileSize(origBytes.length)} → ${formatFileSize(outBytes.length)}`;
      } else if (activeTool.id === 'image_convert') {
        const ImageManipulator = await import('expo-image-manipulator');
        const toPng = picked[0].extension !== 'png';
        const converted = await ImageManipulator.manipulateAsync(picked[0].uri, [], {
          compress: 0.9,
          format: toPng
            ? ImageManipulator.SaveFormat.PNG
            : ImageManipulator.SaveFormat.JPEG,
        });
        const outBytes = await readFileAsUint8Array(converted.uri);
        created = await saveResultFile(
          `${baseTitle}.${toPng ? 'png' : 'jpg'}`,
          outBytes
        );
        resultTitle = 'Image Converted';
      } else if (activeTool.id === 'zip_create') {
        const { createZipSequential } = await import('../../src/engines/archiveEngine');
        const zipBytes = await createZipSequential(
          picked.map((d) => ({
            name: cleanDisplayName(d.displayName),
            loadBytes: () => readFileAsUint8Array(d.uri),
          }))
        );
        created = await saveResultFile(`${baseTitle}.zip`, zipBytes);
        resultTitle = 'ZIP Archive Created';
      } else if (activeTool.id === 'zip_extract') {
        const { extractZipStreaming } = await import('../../src/engines/archiveEngine');
        const zipBytes = await readFileAsUint8Array(picked[0].uri);

        // Create a dedicated folder (Collection + disk subfolder) named after the ZIP
        const rawFolderBase = cleanTitleWithoutExt(picked[0].displayName) || 'Extracted';
        const existingNames = new Set(collections.map((c) => c.name.toLowerCase()));
        let folderName = rawFolderBase;
        let suffixNum = 2;
        while (existingNames.has(folderName.toLowerCase())) {
          folderName = `${rawFolderBase} (${suffixNum})`;
          suffixNum += 1;
        }
        const folder = await addCollection(folderName);

        const streamRes = await extractZipStreaming(zipBytes, async (entry) => {
          const extractedDoc = await saveResultFile(entry.name, entry.bytes, {
            addToRecents: false,
            subfolder: folderName,
            sourceFolder: folderName,
            skipRefresh: true,
          });
          await assignDocToCollection(extractedDoc.id, folder.id);
        });
        await refreshDocuments();
        setActiveTool(null);
        showDialog(
          'Extracted to Folder',
          `Extracted ${streamRes.extractedCount} ${
            streamRes.extractedCount === 1 ? 'file' : 'files'
          } into folder "${folderName}".${
            streamRes.skippedCount > 0
              ? `\n(${streamRes.skippedCount} oversized/extra entries skipped for memory safety.)`
              : ''
          }`,
          [
            { text: 'Done', style: 'cancel' },
            {
              text: 'Open Folder',
              onPress: () => {
                setActiveCollection(folder.id);
                router.push('/(tabs)');
              },
            },
          ]
        );
        return;
      } else if (activeTool.id === 'csv_to_xlsx') {
        const { parseCsvText, serializeToXlsxBytes } = await import(
          '../../src/engines/spreadsheetEngine'
        );
        const raw = await FileSystem.readAsStringAsync(picked[0].uri, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        const parsed = parseCsvText(raw, picked[0].extension === 'tsv' ? '\t' : undefined);
        const out = serializeToXlsxBytes(parsed.data);
        created = await saveResultFile(`${baseTitle}.xlsx`, out);
        resultTitle = 'Excel File Ready';
      } else if (activeTool.id === 'xlsx_to_csv') {
        const { parseXlsxBytes, serializeToCsv } = await import(
          '../../src/engines/spreadsheetEngine'
        );
        const bytes = await readFileAsUint8Array(picked[0].uri);
        const parsed = parseXlsxBytes(bytes);
        const csv = serializeToCsv(parsed.data.sheets[0]?.rows ?? [['']]);
        created = await saveResultFile(`${baseTitle}.csv`, csv);
        resultTitle = 'CSV File Ready';
      } else if (activeTool.id === 'csv_dedup') {
        const { deduplicateCsvRows, parseCsvText, serializeToCsv } = await import(
          '../../src/engines/spreadsheetEngine'
        );
        const raw = await FileSystem.readAsStringAsync(picked[0].uri, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        const parsed = parseCsvText(raw, picked[0].extension === 'tsv' ? '\t' : undefined);
        const dedup = deduplicateCsvRows(parsed.data.sheets[0]?.rows ?? []);
        const outCsv = serializeToCsv(dedup.rows);
        created = await saveResultFile(`${baseTitle}_clean.csv`, outCsv);
        resultTitle = 'Cleaned CSV Ready';
        resultDetail = `Removed ${dedup.removedCount} duplicate row(s).`;
      } else if (activeTool.id === 'json_csv_convert') {
        const { csvRowsToJsonText, jsonTextToCsv, parseCsvText } = await import(
          '../../src/engines/spreadsheetEngine'
        );
        const raw = await FileSystem.readAsStringAsync(picked[0].uri, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        if (picked[0].extension === 'json') {
          const csv = jsonTextToCsv(raw);
          created = await saveResultFile(`${baseTitle}.csv`, csv);
          resultTitle = 'Converted to CSV';
        } else {
          const parsed = parseCsvText(raw);
          const json = csvRowsToJsonText(parsed.data.sheets[0]?.rows ?? []);
          created = await saveResultFile(`${baseTitle}.json`, json);
          resultTitle = 'Converted to JSON';
        }
      } else if (activeTool.id === 'doc_to_pdf') {
        const { createPdfFromText } = await import('../../src/engines/pdfEngine');
        let body = '';
        if (picked[0].extension === 'docx') {
          const { parseDocxBytes } = await import('../../src/engines/docxEngine');
          const bytes = await readFileAsUint8Array(picked[0].uri);
          const parsed = await parseDocxBytes(bytes);
          body = parsed.plainText;
        } else {
          body = await FileSystem.readAsStringAsync(picked[0].uri, {
            encoding: FileSystem.EncodingType.UTF8,
          });
        }
        const out = await createPdfFromText(baseTitle, body);
        created = await saveResultFile(`${baseTitle}.pdf`, out);
        resultTitle = 'PDF Created';
      }

      setActiveTool(null);
      if (created) {
        const savedDoc = created;
        const msg = [
          resultDetail,
          `Saved as "${cleanDisplayName(savedDoc.displayName)}" in Exports.`,
        ]
          .filter(Boolean)
          .join('\n');
        showDialog(resultTitle, msg, [
          {
            text: 'Rename',
            style: 'cancel',
            onPress: () => setRenameAfterDoc(savedDoc),
          },
          {
            text: 'Open',
            onPress: () => router.push(`/viewer/${savedDoc.id}`),
          },
        ]);
      }
    } catch (err) {
      showDialog(
        'Conversion Failed',
        err instanceof Error ? err.message : 'Unable to process file'
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.headerRow}>
          <Text style={[styles.title, { color: theme.text }]}>Tools</Text>
          <TouchableOpacity
            onPress={() => {
              setCategory('edits');
              router.push('/(tabs)');
            }}
            style={[
              styles.editsBtn,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <FolderCheck size={14} color={theme.text} />
            <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
              Exports ({editsCount})
            </Text>
          </TouchableOpacity>
        </View>

        {TOOL_GROUPS.map((group, groupIdx) => (
          <FadeSlideIn
            key={group.heading}
            index={groupIdx}
            style={styles.group}
          >
            <Text style={[styles.groupHeading, { color: theme.textMuted }]}>
              {group.heading}
            </Text>
            <View style={styles.groupList}>
              {group.tools.map((tool) => {
                const isPinned = pinnedToolIds.includes(tool.id);
                return (
                  <SpringPressable
                    key={tool.id}
                    scaleTo={0.97}
                    onPress={() => openTool(tool)}
                    style={[
                      styles.toolCard,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View
                      style={[
                        styles.iconWrap,
                        { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                      ]}
                    >
                      <ToolIcon id={tool.id} color={theme.text} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.toolTitle, { color: theme.text }]}>
                        {tool.title}
                      </Text>
                      <Text style={[styles.toolSub, { color: theme.textMuted }]}>
                        {tool.subtitle}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => void togglePinnedTool(tool.id)}
                      hitSlop={10}
                      style={{ padding: 6 }}
                    >
                      <AnimatedPopIcon active={isPinned}>
                        <Pin
                          size={15}
                          color={isPinned ? theme.text : theme.textMuted}
                          fill={isPinned ? theme.text : 'transparent'}
                        />
                      </AnimatedPopIcon>
                    </TouchableOpacity>
                  </SpringPressable>
                );
              })}
            </View>
          </FadeSlideIn>
        ))}
      </ScrollView>

      {/* File Selection & Run Modal (keyboard-safe so inputs never hide behind keyboard) */}
      <Modal
        visible={Boolean(activeTool)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setActiveTool(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'padding'}
          style={styles.modalBackdrop}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setActiveTool(null)}
          />
          <SpringSheet
            style={[
              styles.modalCard,
              { backgroundColor: theme.bg, borderColor: theme.border },
            ]}
          >
            <View style={[styles.modalHeader, { borderBottomColor: theme.border }]}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                {activeTool?.title}
              </Text>
              <TouchableOpacity onPress={() => setActiveTool(null)}>
                <X size={20} color={theme.text} />
              </TouchableOpacity>
            </View>

            <View
              style={[
                styles.searchBox,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <Search size={15} color={theme.textMuted} />
              <TextInput
                value={pickerSearch}
                onChangeText={setPickerSearch}
                placeholder={`Search all ${totalEligibleCount} eligible files…`}
                placeholderTextColor={theme.textMuted}
                style={[styles.searchInput, { color: theme.text }]}
              />
            </View>
            {!pickerSearch.trim() && totalEligibleCount > 6 && (
              <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                Showing 6 recent · Search above to find all {totalEligibleCount} files
              </Text>
            )}

            <ScrollView style={{ maxHeight: 200 }} keyboardShouldPersistTaps="handled">
              {eligibleDocs.length === 0 ? (
                <Text style={{ color: theme.textMuted, textAlign: 'center', padding: 20 }}>
                  No matching files in your library yet.
                </Text>
              ) : (
                eligibleDocs.map((doc) => {
                  const idx = selectedIds.indexOf(doc.id);
                  const selected = idx !== -1;
                  return (
                    <TouchableOpacity
                      key={doc.id}
                      onPress={() => toggleSelect(doc.id)}
                      style={[styles.fileRow, { borderBottomColor: theme.border }]}
                    >
                      <FileTypeIcon category={doc.category} color={theme.text} size={16} />
                      <Text
                        numberOfLines={1}
                        style={{ flex: 1, color: theme.text, fontSize: 14, fontWeight: '600' }}
                      >
                        {cleanTitleWithoutExt(doc.displayName)}
                      </Text>
                      <View
                        style={[
                          styles.checkbox,
                          {
                            backgroundColor: selected ? theme.accent : 'transparent',
                            borderColor: selected ? theme.accent : theme.border,
                          },
                        ]}
                      >
                        {selected &&
                          (activeTool?.multiSelect ? (
                            <Text
                              style={{
                                color: theme.accentText,
                                fontSize: 11,
                                fontWeight: '800',
                              }}
                            >
                              {idx + 1}
                            </Text>
                          ) : (
                            <Check size={13} color={theme.accentText} />
                          ))}
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>

            {activeTool?.needsPageOrder && (
              <TextInput
                value={pageOrder}
                onChangeText={setPageOrder}
                placeholder="Page order (e.g. 2,1,3)"
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.fieldInput,
                  {
                    backgroundColor: theme.surface,
                    color: theme.text,
                    borderColor: theme.border,
                  },
                ]}
              />
            )}

            {activeTool?.needsRotation && (
              <View style={styles.angleRow}>
                {([90, 180, 270] as const).map((deg) => (
                  <TouchableOpacity
                    key={deg}
                    onPress={() => setRotateAngle(deg)}
                    style={[
                      styles.angleBtn,
                      {
                        backgroundColor:
                          rotateAngle === deg ? theme.accent : theme.surface,
                        borderColor:
                          rotateAngle === deg ? theme.accent : theme.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: rotateAngle === deg ? theme.accentText : theme.text,
                        fontWeight: '700',
                        fontSize: 13,
                      }}
                    >
                      {deg}°
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {activeTool?.needsWatermark && (
              <TextInput
                value={watermarkText}
                onChangeText={setWatermarkText}
                placeholder="Watermark text (optional, e.g. CONFIDENTIAL)"
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.fieldInput,
                  {
                    backgroundColor: theme.surface,
                    color: theme.text,
                    borderColor: theme.border,
                  },
                ]}
              />
            )}

            {activeTool?.id !== 'zip_extract' && activeTool?.id !== 'pdf_reorder' && (
              <TextInput
                value={outputName}
                onChangeText={setOutputName}
                placeholder="Output name (optional)"
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.fieldInput,
                  {
                    backgroundColor: theme.surface,
                    color: theme.text,
                    borderColor: theme.border,
                  },
                ]}
              />
            )}

            <SpringPressable
              scaleTo={0.97}
              onPress={handleRunTool}
              disabled={running}
              style={[styles.runBtn, { backgroundColor: theme.accent }]}
            >
              {running ? (
                <ActivityIndicator size="small" color={theme.accentText} />
              ) : (
                <Text style={{ color: theme.accentText, fontWeight: '700', fontSize: 14 }}>
                  {activeTool?.id === 'pdf_reorder' ? 'Open Page Organizer' : 'Run Tool'}
                </Text>
              )}
            </SpringPressable>
          </SpringSheet>
        </KeyboardAvoidingView>
      </Modal>

      {/* Post-Conversion Rename Modal */}
      <RenameModal
        visible={Boolean(renameAfterDoc)}
        initialName={renameAfterDoc ? cleanTitleWithoutExt(renameAfterDoc.displayName) : ''}
        extension={renameAfterDoc?.extension ?? ''}
        title="Rename Exported File"
        theme={theme}
        onClose={() => {
          const target = renameAfterDoc;
          setRenameAfterDoc(null);
          if (target) router.push(`/viewer/${target.id}`);
        }}
        onSave={async (finalName) => {
          if (!renameAfterDoc) return;
          const targetId = renameAfterDoc.id;
          await renameDoc(targetId, finalName);
          setRenameAfterDoc(null);
          router.push(`/viewer/${targetId}`);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 16, gap: 18, paddingBottom: 40 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  editsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  title: { fontSize: 22, fontWeight: '800' },
  group: { gap: 8 },
  groupHeading: { fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  groupList: { gap: 8 },
  toolCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 12,
    borderWidth: 1,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolTitle: { fontSize: 14, fontWeight: '700' },
  toolSub: { fontSize: 12, marginTop: 2 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  modalTitle: { fontSize: 16, fontWeight: '800' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
  },
  searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: 0.5,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  angleRow: { flexDirection: 'row', gap: 8 },
  angleBtn: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldInput: {
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13,
  },
  runBtn: {
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
});
