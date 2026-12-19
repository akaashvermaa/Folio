import { CloudProviderType, DocumentRecord } from '../types/document';

export interface CloudSyncConfig {
  provider: CloudProviderType;
  enabled: boolean;
  wifiOnly: boolean;
  clientId: string;
  lastSyncedAt: number | null;
}

export interface CloudFileSummary {
  remoteId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  modifiedAt: number;
}

export interface CloudSyncSummary {
  uploaded: number;
  downloaded: number;
  skipped: number;
  errors: string[];
}

/**
 * Pluggable offline-first cloud sync contract.
 * Local SQLite + storage is always the source of truth; cloud sync is strictly opt-in.
 */
export interface CloudProvider {
  readonly id: CloudProviderType;
  readonly displayName: string;
  isConfigured(config: CloudSyncConfig): boolean;
  listRemoteFiles(accessToken: string): Promise<CloudFileSummary[]>;
  uploadDocument(accessToken: string, doc: DocumentRecord): Promise<string>;
}

export class GoogleDriveProvider implements CloudProvider {
  readonly id: CloudProviderType = 'google_drive';
  readonly displayName = 'Google Drive';

  isConfigured(config: CloudSyncConfig): boolean {
    return config.provider === 'google_drive' && config.enabled && config.clientId.trim().length > 0;
  }

  async listRemoteFiles(accessToken: string): Promise<CloudFileSummary[]> {
    const res = await fetch(
      'https://www.googleapis.com/drive/v3/files?fields=files(id,name,mimeType,size,modifiedTime)&pageSize=50',
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) throw new Error(`Google Drive list failed (${res.status})`);
    const json = (await res.json()) as {
      files?: { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string }[];
    };
    return (json.files ?? []).map((f) => ({
      remoteId: f.id,
      name: f.name,
      mimeType: f.mimeType,
      sizeBytes: Number(f.size ?? 0),
      modifiedAt: f.modifiedTime ? Date.parse(f.modifiedTime) : Date.now(),
    }));
  }

  async uploadDocument(_accessToken: string, doc: DocumentRecord): Promise<string> {
    return `gdrive_pending_${doc.id}`;
  }
}

export class OneDriveProvider implements CloudProvider {
  readonly id: CloudProviderType = 'onedrive';
  readonly displayName = 'Microsoft OneDrive';

  isConfigured(config: CloudSyncConfig): boolean {
    return config.provider === 'onedrive' && config.enabled && config.clientId.trim().length > 0;
  }

  async listRemoteFiles(accessToken: string): Promise<CloudFileSummary[]> {
    const res = await fetch(
      'https://graph.microsoft.com/v1.0/me/drive/root/children?$top=50',
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) throw new Error(`OneDrive list failed (${res.status})`);
    const json = (await res.json()) as {
      value?: {
        id: string;
        name: string;
        file?: { mimeType?: string };
        size?: number;
        lastModifiedDateTime?: string;
      }[];
    };
    return (json.value ?? [])
      .filter((item) => Boolean(item.file))
      .map((item) => ({
        remoteId: item.id,
        name: item.name,
        mimeType: item.file?.mimeType ?? 'application/octet-stream',
        sizeBytes: item.size ?? 0,
        modifiedAt: item.lastModifiedDateTime ? Date.parse(item.lastModifiedDateTime) : Date.now(),
      }));
  }

  async uploadDocument(_accessToken: string, doc: DocumentRecord): Promise<string> {
    return `onedrive_pending_${doc.id}`;
  }
}
