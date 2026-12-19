import { getMetaValue, setMetaValue } from '../db/repository';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
];

export interface GoogleAccountState {
  email: string | null;
  accessToken: string | null;
  clientId: string;
  lastSyncedAt: number | null;
}

export async function loadGoogleAccountState(): Promise<GoogleAccountState> {
  const envClientId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '';
  const [email, accessToken, savedClientId, lastSynced] = await Promise.all([
    getMetaValue('drive_gmail_email'),
    getMetaValue('drive_access_token'),
    getMetaValue('drive_android_client_id'),
    getMetaValue('drive_last_synced_at'),
  ]);
  return {
    email: email || null,
    accessToken: accessToken || null,
    clientId: (savedClientId || envClientId).trim(),
    lastSyncedAt: lastSynced ? Number(lastSynced) : null,
  };
}

export async function saveGoogleClientId(clientId: string): Promise<void> {
  await setMetaValue('drive_android_client_id', clientId.trim());
}

export async function saveGoogleSession(accessToken: string, email: string): Promise<void> {
  await Promise.all([
    setMetaValue('drive_access_token', accessToken),
    setMetaValue('drive_gmail_email', email),
  ]);
}

export async function clearGoogleSession(): Promise<void> {
  await Promise.all([
    setMetaValue('drive_access_token', ''),
    setMetaValue('drive_gmail_email', ''),
  ]);
}

export async function fetchGoogleAccountEmail(accessToken: string): Promise<string> {
  const res = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return 'Google Account';
  const json = (await res.json()) as { email?: string };
  return json.email || 'Google Account';
}
