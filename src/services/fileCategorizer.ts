import { CategoryMeta, DocumentCategory, FileCapabilities } from '../types/document';

export const CATEGORY_META: Record<DocumentCategory, CategoryMeta> = {
  pdf: {
    id: 'pdf',
    label: 'PDF Documents',
    shortLabel: 'PDF',
    color: '#EF4444',
    bgColor: 'rgba(239, 68, 68, 0.14)',
    iconName: 'FileText',
  },
  doc: {
    id: 'doc',
    label: 'Word & Docs',
    shortLabel: 'Docs',
    color: '#3B82F6',
    bgColor: 'rgba(59, 130, 246, 0.14)',
    iconName: 'FileType',
  },
  sheet: {
    id: 'sheet',
    label: 'Sheets & CSV',
    shortLabel: 'Sheets',
    color: '#10B981',
    bgColor: 'rgba(16, 185, 129, 0.14)',
    iconName: 'Table',
  },
  slide: {
    id: 'slide',
    label: 'Presentations',
    shortLabel: 'Slides',
    color: '#F59E0B',
    bgColor: 'rgba(245, 158, 11, 0.14)',
    iconName: 'Presentation',
  },
  text: {
    id: 'text',
    label: 'Text & Code',
    shortLabel: 'Text',
    color: '#8B5CF6',
    bgColor: 'rgba(139, 92, 246, 0.14)',
    iconName: 'Code2',
  },
  archive: {
    id: 'archive',
    label: 'Archives',
    shortLabel: 'ZIP',
    color: '#EC4899',
    bgColor: 'rgba(236, 72, 153, 0.14)',
    iconName: 'Archive',
  },
  image: {
    id: 'image',
    label: 'Images',
    shortLabel: 'Images',
    color: '#06B6D4',
    bgColor: 'rgba(6, 182, 212, 0.14)',
    iconName: 'Image',
  },
  other: {
    id: 'other',
    label: 'Other Files',
    shortLabel: 'Other',
    color: '#64748B',
    bgColor: 'rgba(100, 116, 139, 0.14)',
    iconName: 'File',
  },
};

export const CATEGORY_ORDER: DocumentCategory[] = [
  'pdf',
  'doc',
  'sheet',
  'slide',
  'text',
  'archive',
  'image',
  'other',
];

interface ExtensionSpec {
  category: DocumentCategory;
  mimeType: string;
  capabilities: FileCapabilities;
}

const EXTENSION_MAP: Record<string, ExtensionSpec> = {
  // PDF
  pdf: {
    category: 'pdf',
    mimeType: 'application/pdf',
    capabilities: { canView: true, canEdit: true, canExportPdf: true, viewerType: 'pdf' },
  },

  // Word & Rich Docs
  docx: {
    category: 'doc',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    capabilities: { canView: true, canEdit: true, canExportPdf: true, viewerType: 'docx' },
  },
  doc: {
    category: 'doc',
    mimeType: 'application/msword',
    capabilities: { canView: false, canEdit: false, canExportPdf: false, viewerType: 'unsupported' },
  },
  rtf: {
    category: 'doc',
    mimeType: 'application/rtf',
    capabilities: { canView: true, canEdit: false, canExportPdf: false, viewerType: 'text' },
  },
  odt: {
    category: 'doc',
    mimeType: 'application/vnd.oasis.opendocument.text',
    capabilities: { canView: false, canEdit: false, canExportPdf: false, viewerType: 'unsupported' },
  },

  // Spreadsheets & Delimited
  csv: {
    category: 'sheet',
    mimeType: 'text/csv',
    capabilities: { canView: true, canEdit: true, canExportPdf: true, viewerType: 'spreadsheet' },
  },
  tsv: {
    category: 'sheet',
    mimeType: 'text/tab-separated-values',
    capabilities: { canView: true, canEdit: true, canExportPdf: true, viewerType: 'spreadsheet' },
  },
  xlsx: {
    category: 'sheet',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    capabilities: { canView: true, canEdit: true, canExportPdf: true, viewerType: 'spreadsheet' },
  },
  xls: {
    category: 'sheet',
    mimeType: 'application/vnd.ms-excel',
    capabilities: { canView: true, canEdit: false, canExportPdf: true, viewerType: 'spreadsheet' },
  },
  ods: {
    category: 'sheet',
    mimeType: 'application/vnd.oasis.opendocument.spreadsheet',
    capabilities: { canView: true, canEdit: false, canExportPdf: false, viewerType: 'spreadsheet' },
  },

  // Presentations
  pptx: {
    category: 'slide',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    capabilities: { canView: true, canEdit: true, canExportPdf: true, viewerType: 'pptx' },
  },
  ppt: {
    category: 'slide',
    mimeType: 'application/vnd.ms-powerpoint',
    capabilities: { canView: false, canEdit: false, canExportPdf: false, viewerType: 'unsupported' },
  },
  odp: {
    category: 'slide',
    mimeType: 'application/vnd.oasis.opendocument.presentation',
    capabilities: { canView: false, canEdit: false, canExportPdf: false, viewerType: 'unsupported' },
  },

  // Text, Markdown, Config & Code
  txt: {
    category: 'text',
    mimeType: 'text/plain',
    capabilities: { canView: true, canEdit: true, canExportPdf: true, viewerType: 'text' },
  },
  md: {
    category: 'text',
    mimeType: 'text/markdown',
    capabilities: { canView: true, canEdit: true, canExportPdf: true, viewerType: 'text' },
  },
  markdown: {
    category: 'text',
    mimeType: 'text/markdown',
    capabilities: { canView: true, canEdit: true, canExportPdf: true, viewerType: 'text' },
  },
  json: {
    category: 'text',
    mimeType: 'application/json',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  xml: {
    category: 'text',
    mimeType: 'application/xml',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  yaml: {
    category: 'text',
    mimeType: 'application/x-yaml',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  yml: {
    category: 'text',
    mimeType: 'application/x-yaml',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  log: {
    category: 'text',
    mimeType: 'text/plain',
    capabilities: { canView: true, canEdit: false, canExportPdf: false, viewerType: 'text' },
  },
  html: {
    category: 'text',
    mimeType: 'text/html',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  css: {
    category: 'text',
    mimeType: 'text/css',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  js: {
    category: 'text',
    mimeType: 'text/javascript',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  ts: {
    category: 'text',
    mimeType: 'text/typescript',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  tsx: {
    category: 'text',
    mimeType: 'text/typescript',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  jsx: {
    category: 'text',
    mimeType: 'text/javascript',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  py: {
    category: 'text',
    mimeType: 'text/x-python',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  java: {
    category: 'text',
    mimeType: 'text/x-java-source',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  kt: {
    category: 'text',
    mimeType: 'text/x-kotlin',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  sql: {
    category: 'text',
    mimeType: 'application/sql',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  sh: {
    category: 'text',
    mimeType: 'application/x-sh',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  ini: {
    category: 'text',
    mimeType: 'text/plain',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },
  env: {
    category: 'text',
    mimeType: 'text/plain',
    capabilities: { canView: true, canEdit: true, canExportPdf: false, viewerType: 'text' },
  },

  // Archives
  zip: {
    category: 'archive',
    mimeType: 'application/zip',
    capabilities: { canView: true, canEdit: false, canExportPdf: false, viewerType: 'archive' },
  },
  epub: {
    category: 'archive',
    mimeType: 'application/epub+zip',
    capabilities: { canView: true, canEdit: false, canExportPdf: false, viewerType: 'archive' },
  },

  // Images
  png: {
    category: 'image',
    mimeType: 'image/png',
    capabilities: { canView: true, canEdit: false, canExportPdf: true, viewerType: 'image' },
  },
  jpg: {
    category: 'image',
    mimeType: 'image/jpeg',
    capabilities: { canView: true, canEdit: false, canExportPdf: true, viewerType: 'image' },
  },
  jpeg: {
    category: 'image',
    mimeType: 'image/jpeg',
    capabilities: { canView: true, canEdit: false, canExportPdf: true, viewerType: 'image' },
  },
  webp: {
    category: 'image',
    mimeType: 'image/webp',
    capabilities: { canView: true, canEdit: false, canExportPdf: true, viewerType: 'image' },
  },
  gif: {
    category: 'image',
    mimeType: 'image/gif',
    capabilities: { canView: true, canEdit: false, canExportPdf: false, viewerType: 'image' },
  },
};

const MIME_TO_EXTENSION: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
  'text/csv': 'csv',
  'text/comma-separated-values': 'csv',
  'application/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.ms-powerpoint': 'ppt',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'application/json': 'json',
  'application/xml': 'xml',
  'text/xml': 'xml',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export function extractExtension(filename: string, mimeType?: string): string {
  const cleanName = filename.split('?')[0].split('#')[0].trim();
  const lastDot = cleanName.lastIndexOf('.');
  if (lastDot > 0 && lastDot < cleanName.length - 1) {
    return cleanName.slice(lastDot + 1).toLowerCase();
  }
  if (mimeType) {
    const normalized = mimeType.split(';')[0].trim().toLowerCase();
    if (MIME_TO_EXTENSION[normalized]) {
      return MIME_TO_EXTENSION[normalized];
    }
  }
  return '';
}

export function categorizeFile(filename: string, mimeType?: string): {
  extension: string;
  category: DocumentCategory;
  mimeType: string;
  capabilities: FileCapabilities;
} {
  const ext = extractExtension(filename, mimeType);
  const spec = EXTENSION_MAP[ext];
  if (spec) {
    return {
      extension: ext,
      category: spec.category,
      mimeType: mimeType || spec.mimeType,
      capabilities: spec.capabilities,
    };
  }
  return {
    extension: ext || 'bin',
    category: 'other',
    mimeType: mimeType || 'application/octet-stream',
    capabilities: {
      canView: false,
      canEdit: false,
      canExportPdf: false,
      viewerType: 'unsupported',
    },
  };
}

export function inferSourceFolder(uriOrPath: string): string {
  let decoded = (uriOrPath || '').toLowerCase();
  try {
    decoded = decodeURIComponent(uriOrPath || '').toLowerCase();
  } catch {
    // Keep raw lowercased URI if it contains an unescaped '%'
  }
  if (decoded.includes('whatsapp')) return 'WhatsApp';
  if (decoded.includes('telegram')) return 'Telegram';
  if (decoded.includes('download')) return 'Downloads';
  if (decoded.includes('documents') || decoded.includes('document')) return 'Documents';
  if (decoded.includes('doccommand/created')) return 'Created';
  if (decoded.includes('doccommand/imports')) return 'Imported';
  if (decoded.includes('dcim') || decoded.includes('pictures')) return 'Pictures';
  return 'Device';
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function isSupportedDocumentExtension(ext: string): boolean {
  return Boolean(EXTENSION_MAP[ext.toLowerCase()]);
}

/**
 * Cleans internal timestamps, UUIDs, and long auto-generated numeric/hex blobs
 * while preserving meaningful trailing numbers like "resume2.pdf" or "resume3.docx".
 */
export function cleanDisplayName(rawName: string): string {
  const trimmed = (rawName || '').trim();
  if (!trimmed) return 'Untitled';

  const lastDot = trimmed.lastIndexOf('.');
  const hasExt = lastDot > 0 && lastDot < trimmed.length - 1;
  const ext = hasExt ? trimmed.slice(lastDot) : '';
  let base = hasExt ? trimmed.slice(0, lastDot) : trimmed;

  // 1. Strip leading timestamps / long numeric prefixes (e.g. "1797602195317_", "20261218_193232_")
  base = base.replace(/^(\d{6,}[_-])+/, '');

  // 2. Strip standard UUIDs anywhere in the name
  base = base.replace(
    /[_-]?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
    ''
  );

  // 3. Strip long auto-generated hex/digit blobs (8+ chars containing at least 4 digits, e.g. "_00000000bd58720ba651")
  base = base.replace(/[_-\s]*[0-9a-f]{8,}/gi, (match) => {
    const digitCount = (match.match(/\d/g) || []).length;
    return digitCount >= 4 ? '' : match;
  });

  // 4. Strip standalone long digit runs (6+ digits) like "_202612181932" while keeping short numbers (resume2, Q4, 2026)
  base = base.replace(/[_-\s]*\d{6,}/g, '');

  // Clean dangling separators
  base = base.replace(/^[_-\s]+|[_-\s]+$/g, '').replace(/\s{2,}/g, ' ');

  if (!base) {
    return `document${ext}`;
  }

  return `${base}${ext}`;
}

/**
 * Returns the cleaned document title without its file extension (use when the
 * UI already displays a separate extension badge like PDF / CSV / PNG).
 */
export function cleanTitleWithoutExt(rawName: string): string {
  const cleaned = cleanDisplayName(rawName);
  const lastDot = cleaned.lastIndexOf('.');
  if (lastDot > 0 && lastDot < cleaned.length - 1) {
    return cleaned.slice(0, lastDot);
  }
  return cleaned;
}
