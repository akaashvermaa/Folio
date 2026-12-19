export type ToolId =
  | 'pdf_merge'
  | 'pdf_reorder'
  | 'pdf_compress'
  | 'pdf_rotate'
  | 'pdf_watermark'
  | 'camera_to_pdf'
  | 'images_to_pdf'
  | 'image_compress'
  | 'image_convert'
  | 'zip_create'
  | 'zip_extract'
  | 'csv_to_xlsx'
  | 'xlsx_to_csv'
  | 'csv_dedup'
  | 'json_csv_convert'
  | 'doc_to_pdf';

export interface QuickToolMeta {
  id: ToolId;
  title: string;
  subtitle: string;
}

export const DEFAULT_PINNED_TOOLS: ToolId[] = [
  'pdf_merge',
  'pdf_reorder',
  'images_to_pdf',
  'pdf_compress',
];

export const ALL_TOOLS_META: Record<ToolId, QuickToolMeta> = {
  pdf_merge: {
    id: 'pdf_merge',
    title: 'Merge PDFs',
    subtitle: 'Combine 2 or more PDFs into one',
  },
  pdf_reorder: {
    id: 'pdf_reorder',
    title: 'Organize & Extract Pages',
    subtitle: 'Visually reorder, delete, or extract pages',
  },
  pdf_compress: {
    id: 'pdf_compress',
    title: 'Compress PDF',
    subtitle: 'Strip metadata and optimize streams',
  },
  pdf_rotate: {
    id: 'pdf_rotate',
    title: 'Rotate PDF Pages',
    subtitle: 'Fix sideways scans (90°, 180°, 270°)',
  },
  pdf_watermark: {
    id: 'pdf_watermark',
    title: 'Page Numbers & Watermark',
    subtitle: 'Stamp page numbers and optional watermark text',
  },
  camera_to_pdf: {
    id: 'camera_to_pdf',
    title: 'Camera Scan to PDF',
    subtitle: 'Snap a document and save as PDF',
  },
  images_to_pdf: {
    id: 'images_to_pdf',
    title: 'Images to PDF',
    subtitle: 'Combine photos into one PDF',
  },
  image_compress: {
    id: 'image_compress',
    title: 'Compress Image',
    subtitle: 'Shrink photo file size cleanly',
  },
  image_convert: {
    id: 'image_convert',
    title: 'Convert PNG / JPG',
    subtitle: 'Switch between PNG and JPG offline',
  },
  zip_create: {
    id: 'zip_create',
    title: 'Create ZIP Archive',
    subtitle: 'Bundle multiple files into one ZIP',
  },
  zip_extract: {
    id: 'zip_extract',
    title: 'Extract ZIP',
    subtitle: 'Unzip into its own named folder',
  },
  csv_to_xlsx: {
    id: 'csv_to_xlsx',
    title: 'CSV to Excel (.xlsx)',
    subtitle: 'Convert CSV/TSV into an Excel workbook',
  },
  xlsx_to_csv: {
    id: 'xlsx_to_csv',
    title: 'Excel to CSV',
    subtitle: 'Export first sheet to plain CSV',
  },
  csv_dedup: {
    id: 'csv_dedup',
    title: 'Remove CSV Duplicates',
    subtitle: 'Strip duplicate rows cleanly',
  },
  json_csv_convert: {
    id: 'json_csv_convert',
    title: 'JSON ↔ CSV',
    subtitle: 'Convert between JSON arrays and CSV',
  },
  doc_to_pdf: {
    id: 'doc_to_pdf',
    title: 'Doc / Text to PDF',
    subtitle: 'Export DOCX or text notes as PDF',
  },
};
