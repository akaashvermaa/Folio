export type DocumentCategory =
  | 'pdf'
  | 'doc'
  | 'sheet'
  | 'slide'
  | 'text'
  | 'archive'
  | 'image'
  | 'other';

export type SyncStatus = 'local' | 'pending' | 'synced' | 'error';

export type CloudProviderType = 'none' | 'google_drive' | 'onedrive';

export interface DocumentRecord {
  id: string;
  uri: string;
  displayName: string;
  extension: string;
  category: DocumentCategory;
  mimeType: string;
  sizeBytes: number;
  modifiedAt: number;
  lastOpenedAt: number | null;
  sourceFolder: string;
  isFavorite: boolean;
  contentHash: string | null;
  extractedPreview: string | null;
  cloudProvider: CloudProviderType;
  cloudSyncStatus: SyncStatus;
  createdAt: number;
  deletedAt?: number | null;
}

export interface CollectionRecord {
  id: string;
  name: string;
  color: string;
  icon: string;
  createdAt: number;
  documentCount?: number;
}

export interface TagRecord {
  id: string;
  name: string;
  color: string;
  documentCount?: number;
}

export interface CategoryMeta {
  id: DocumentCategory;
  label: string;
  shortLabel: string;
  color: string;
  bgColor: string;
  iconName: string;
}

export interface ScanResult {
  added: number;
  updated: number;
  skipped: number;
  errors: string[];
  durationMs: number;
}

export interface FileCapabilities {
  canView: boolean;
  canEdit: boolean;
  canExportPdf: boolean;
  viewerType:
    | 'pdf'
    | 'spreadsheet'
    | 'docx'
    | 'pptx'
    | 'text'
    | 'archive'
    | 'image'
    | 'unsupported';
}
