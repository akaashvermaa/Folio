import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Updates from 'expo-updates';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import {
  ChevronRight,
  Cloud,
  DownloadCloud,
  FolderPlus,
  FolderSearch,
  FolderSync,
  HardDrive,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react-native';
import {
  PdfQualityMode,
  RecentsWindowDays,
  useDocumentStore,
} from '../../src/store/useDocumentStore';
import { showDialog } from '../../src/store/useDialogStore';
import { getTheme } from '../../src/theme/colors';
import {
  ScanProgress,
  StorageBreakdown,
  clearDocumentCache,
  getStorageBreakdown,
  openAllFilesAccessSettings,
  scanAllDeviceDocuments,
} from '../../src/services/fileScanner';
import { getIndexedLibraryStats, getMetaValue } from '../../src/db/repository';
import { formatFileSize } from '../../src/services/fileCategorizer';
import { FadeSlideIn, SpringPressable } from '../../src/components/Motion';
import { SyncProgress } from '../../src/cloud/syncManifest';
import {
  getSavedSyncFolder,
  pickSyncFolder,
  runLocalFolderSync,
} from '../../src/cloud/localFolderSync';
import { runGoogleDriveSync } from '../../src/cloud/googleDriveSync';
import {
  GOOGLE_DRIVE_SCOPES,
  GoogleAccountState,
  clearGoogleSession,
  fetchGoogleAccountEmail,
  loadGoogleAccountState,
  saveGoogleClientId,
  saveGoogleSession,
} from '../../src/cloud/googleAuth';

WebBrowser.maybeCompleteAuthSession();

const RECENTS_OPTIONS: RecentsWindowDays[] = [3, 7, 14, 30];
const PDF_QUALITY_OPTIONS: { id: PdfQualityMode; label: string }[] = [
  { id: 'eco', label: 'Eco' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'sharp', label: 'Sharp' },
];

export default function SettingsScreen() {
  const router = useRouter();
  const {
    darkMode,
    recentsWindowDays,
    pdfQuality,
    setRecentsWindowDays,
    setPdfQuality,
    addAndroidFolderAndScan,
    refreshDocuments,
    clearAllRecents,
    clearExportsView,
  } = useDocumentStore();
  const theme = getTheme(darkMode);

  const [scanningAll, setScanningAll] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [libraryStats, setLibraryStats] = useState<{
    fileCount: number;
    totalBytes: number;
  }>({ fileCount: 0, totalBytes: 0 });
  const [storage, setStorage] = useState<StorageBreakdown | null>(null);
  const [syncFolder, setSyncFolder] = useState<{
    uri: string | null;
    name: string | null;
    lastSyncedAt: number | null;
  }>({ uri: null, name: null, lastSyncedAt: null });
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [showDirectDrive, setShowDirectDrive] = useState(false);
  const [driveFolderInput, setDriveFolderInput] = useState('');
  const [googleAccount, setGoogleAccount] = useState<GoogleAccountState>({
    email: null,
    accessToken: null,
    clientId: '',
    lastSyncedAt: null,
  });
  const [clientIdDraft, setClientIdDraft] = useState('');

  const [authRequest, authResponse, promptGoogleSignIn] = Google.useAuthRequest({
    androidClientId: googleAccount.clientId || 'unconfigured-android-client-id',
    scopes: GOOGLE_DRIVE_SCOPES,
  });

  const refreshStats = useCallback(async () => {
    const [lib, disk, savedFolder, savedDriveId, gAccount] = await Promise.all([
      getIndexedLibraryStats(),
      getStorageBreakdown(),
      getSavedSyncFolder(),
      getMetaValue('drive_root_folder_id'),
      loadGoogleAccountState(),
    ]);
    setLibraryStats(lib);
    setStorage(disk);
    setSyncFolder(savedFolder);
    setGoogleAccount(gAccount);
    setClientIdDraft((prev) => prev || gAccount.clientId);
    if (savedDriveId && !driveFolderInput) {
      setDriveFolderInput(savedDriveId);
    }
  }, [driveFolderInput]);

  useEffect(() => {
    if (authResponse?.type === 'success' && authResponse.authentication?.accessToken) {
      const token = authResponse.authentication.accessToken;
      void (async () => {
        const email = await fetchGoogleAccountEmail(token);
        await saveGoogleSession(token, email);
        await refreshStats();
        showDialog(
          'Google Drive Connected',
          `Signed in as ${email}. Tap "Sync with Google Drive" to create your Folio/ folder and sync your library.`
        );
      })();
    }
  }, [authResponse, refreshStats]);

  useEffect(() => {
    void refreshStats();
  }, [refreshStats]);

  const handleScanAllDevice = async () => {
    setScanningAll(true);
    setScanProgress({ folder: 'Starting…', found: 0, progress: 0.05 });
    try {
      const res = await scanAllDeviceDocuments((state) => {
        setScanProgress(state);
      });
      await refreshDocuments();
      await refreshStats();

      if (res.needsAllFilesPermission) {
        showDialog(
          'Storage Permission Needed',
          'Tap "Grant Access" to open Android\'s All files access screen, turn Folio ON, then tap Scan again.',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Grant Access',
              onPress: () => void openAllFilesAccessSettings(),
            },
          ]
        );
      } else {
        const secs = (res.durationMs / 1000).toFixed(1);
        const folderLines = Object.entries(res.byFolder)
          .map(([folder, count]) => `• ${folder}: ${count}`)
          .join('\n');
        const summary =
          res.added > 0
            ? `Synced ${res.added} ${res.added === 1 ? 'file' : 'files'} in ${secs}s.${
                folderLines ? `\n\n${folderLines}` : ''
              }`
            : `Your library is up to date (${secs}s).`;
        showDialog('Device Scan Complete', summary);
      }
    } finally {
      setScanningAll(false);
      setScanProgress(null);
    }
  };

  const handleLinkFolder = async () => {
    setScanningAll(true);
    setScanProgress({ folder: 'Selected Folder', found: 0, progress: 0.4 });
    try {
      const res = await addAndroidFolderAndScan();
      await refreshStats();
      if (res.added > 0) {
        showDialog('Folder Imported', `Added ${res.added} files to Folio.`);
      }
    } finally {
      setScanningAll(false);
      setScanProgress(null);
    }
  };

  const handleClearCache = async () => {
    const freed = await clearDocumentCache();
    await refreshStats();
    showDialog('Cache Cleared', `Freed ${formatFileSize(freed)}.`);
  };

  const handlePickSyncFolder = async () => {
    try {
      const picked = await pickSyncFolder();
      if (!picked) return;
      await refreshStats();
      showDialog(
        'Sync Folder Connected',
        `"${picked.name}" is ready. Tap "Sync & Restore Now" to mirror your categories or restore files from it.`
      );
    } catch (err) {
      showDialog(
        'Folder Error',
        err instanceof Error ? err.message : 'Unable to select sync folder'
      );
    }
  };

  const handleRunLocalSync = async () => {
    setSyncing(true);
    setSyncProgress({ phase: 'Starting sync…', current: 0, total: 1, progress: 0.05 });
    try {
      const res = await runLocalFolderSync((p) => setSyncProgress(p));
      await refreshDocuments();
      await refreshStats();
      const secs = (res.durationMs / 1000).toFixed(1);
      showDialog(
        'Folder Sync Complete',
        `Folder: ${res.folderName} (${secs}s)\n• Uploaded: ${res.uploaded}\n• Restored: ${res.downloaded}\n• Pins/Folders restored: ${res.restoredMetadata}${
          res.errors.length ? `\n• Skipped/Errors: ${res.errors.length}` : ''
        }`
      );
    } catch (err) {
      showDialog('Sync Failed', err instanceof Error ? err.message : 'Unable to sync folder');
    } finally {
      setSyncing(false);
      setSyncProgress(null);
    }
  };

  const handleGoogleSignInPress = async () => {
    const activeClientId = clientIdDraft.trim() || googleAccount.clientId;
    if (!activeClientId) {
      setShowDirectDrive(true);
      showDialog(
        'One-Time Google Client ID',
        'To enable 1-tap Gmail Sign-In, paste your free Google Cloud Android OAuth Client ID below (package: com.phoneutility.folio), then tap Sign in with Google.'
      );
      return;
    }
    if (activeClientId !== googleAccount.clientId) {
      await saveGoogleClientId(activeClientId);
      await refreshStats();
    }
    if (!authRequest) {
      showDialog('Please Wait', 'Initializing Google Sign-In… tap again in a second.');
      return;
    }
    await promptGoogleSignIn();
  };

  const handleGoogleSignOut = async () => {
    await clearGoogleSession();
    await refreshStats();
  };

  const handleRunGoogleDriveSync = async () => {
    const token = googleAccount.accessToken;
    if (!token) {
      await handleGoogleSignInPress();
      return;
    }
    setSyncing(true);
    setSyncProgress({ phase: 'Connecting to Google Drive…', current: 0, total: 1, progress: 0.05 });
    try {
      const res = await runGoogleDriveSync({
        accessToken: token,
        folderUrlOrId: driveFolderInput.trim(),
        onProgress: (p) => setSyncProgress(p),
      });
      await refreshDocuments();
      await refreshStats();
      const secs = (res.durationMs / 1000).toFixed(1);
      showDialog(
        'Google Drive Sync Complete',
        `Drive Folder: ${res.folderName} (${secs}s)\n• Uploaded: ${res.uploaded}\n• Downloaded: ${res.downloaded}\n• Pins/Folders restored: ${res.restoredMetadata}${
          res.errors.length ? `\n• Errors: ${res.errors.length}` : ''
        }`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sync with Google Drive';
      if (msg.includes('(401)')) {
        await clearGoogleSession();
        await refreshStats();
        showDialog('Session Expired', 'Please tap "Sign in with Google" to refresh your Gmail session.');
      } else {
        showDialog('Drive Sync Failed', msg);
      }
    } finally {
      setSyncing(false);
      setSyncProgress(null);
    }
  };

  const handleCheckForUpdates = async () => {
    if (__DEV__) {
      showDialog(
        'Development Mode',
        'OTA update checks run on the installed Folio APK (not in Expo Go dev mode).'
      );
      return;
    }
    setCheckingUpdate(true);
    setUpdateStatus('Checking server for updates…');
    try {
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable) {
        setUpdateStatus('You are on the latest version');
        showDialog('Up to Date', 'Folio is already running the latest version.');
        return;
      }

      setUpdateStatus('Downloading update…');
      await Updates.fetchUpdateAsync();
      setUpdateStatus('Update ready');
      showDialog(
        'Update Ready',
        'A new version of Folio has been downloaded. Restart now to apply?',
        [
          { text: 'Later', style: 'cancel' },
          {
            text: 'Restart & Update',
            onPress: () => void Updates.reloadAsync(),
          },
        ]
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach update server';
      setUpdateStatus(null);
      showDialog('Update Check Failed', msg);
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'padding'}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={[styles.title, { color: theme.text }]}>Settings</Text>

        {/* Total Storage Occupied by Files */}
        <Text style={[styles.section, { color: theme.textMuted }]}>STORAGE</Text>
        <FadeSlideIn
          index={0}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          <View style={styles.row}>
            <View style={styles.rowLeft}>
              <HardDrive size={19} color={theme.text} />
              <View>
                <Text style={{ color: theme.text, fontWeight: '800', fontSize: 18 }}>
                  {formatFileSize(libraryStats.totalBytes)}
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                  Total across {libraryStats.fileCount}{' '}
                  {libraryStats.fileCount === 1 ? 'file' : 'files'}
                </Text>
              </View>
            </View>
            <SpringPressable
              scaleTo={0.94}
              onPress={handleClearCache}
              style={[
                styles.smallBtn,
                { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
              ]}
            >
              <Trash2 size={14} color={theme.text} />
              <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>
                Cache ({storage ? formatFileSize(storage.cacheBytes) : '0 B'})
              </Text>
            </SpringPressable>
          </View>
          <TouchableOpacity
            onPress={() => router.push('/storage' as any)}
            style={[styles.secondaryBtn, { borderTopColor: theme.border, justifyContent: 'space-between' }]}
          >
            <Text style={{ color: theme.text, fontSize: 13, fontWeight: '700' }}>
              View Category Breakdown & Duplicates
            </Text>
            <ChevronRight size={16} color={theme.textMuted} />
          </TouchableOpacity>
        </FadeSlideIn>

        {/* Scan & Import Device Files */}
        <Text style={[styles.section, { color: theme.textMuted }]}>DEVICE FILES</Text>
        <FadeSlideIn
          index={1}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          <SpringPressable
            scaleTo={0.97}
            onPress={handleScanAllDevice}
            disabled={scanningAll}
            style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
          >
            {scanningAll ? (
              <ActivityIndicator size="small" color={theme.accentText} />
            ) : (
              <FolderSearch size={17} color={theme.accentText} />
            )}
            <Text style={{ color: theme.accentText, fontSize: 14, fontWeight: '700' }}>
              {scanningAll ? 'Scanning Device…' : 'Scan & Import All Device Files'}
            </Text>
          </SpringPressable>

          {scanningAll && scanProgress && (
            <FadeSlideIn index={0} offsetY={6} style={styles.progressWrap}>
              <View style={styles.progressRow}>
                <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>
                  Scanning {scanProgress.folder}…
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '700' }}>
                  {scanProgress.found} found
                </Text>
              </View>
              <View
                style={[styles.progressTrack, { backgroundColor: theme.surfaceAlt }]}
              >
                <View
                  style={[
                    styles.progressFill,
                    {
                      backgroundColor: theme.text,
                      width: `${Math.round(scanProgress.progress * 100)}%`,
                    },
                  ]}
                />
              </View>
            </FadeSlideIn>
          )}

          <Text style={{ color: theme.textMuted, fontSize: 11, marginTop: 8 }}>
            Scans Downloads, Documents, WhatsApp & Telegram for PDFs, CSVs, Docs, Slides & Images.
          </Text>

          {Platform.OS === 'android' && (
            <>
              <TouchableOpacity
                onPress={() => void openAllFilesAccessSettings()}
                style={[styles.secondaryBtn, { borderTopColor: theme.border }]}
              >
                <ShieldCheck size={16} color={theme.text} />
                <Text style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}>
                  Grant All Files Access Permission
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleLinkFolder}
                disabled={scanningAll}
                style={[styles.secondaryBtn, { borderTopColor: theme.border }]}
              >
                <FolderPlus size={16} color={theme.text} />
                <Text style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}>
                  Pick a Specific Folder
                </Text>
              </TouchableOpacity>
            </>
          )}
        </FadeSlideIn>

        {/* Simple Preferences */}
        <Text style={[styles.section, { color: theme.textMuted }]}>PREFERENCES</Text>
        <FadeSlideIn
          index={2}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          <Text style={[styles.prefLabel, { color: theme.text }]}>
            Recents Window
          </Text>
          <View style={styles.pillRow}>
            {RECENTS_OPTIONS.map((days) => {
              const active = recentsWindowDays === days;
              return (
                <SpringPressable
                  key={days}
                  scaleTo={0.94}
                  onPress={() => void setRecentsWindowDays(days)}
                  style={[
                    styles.segPill,
                    {
                      backgroundColor: active ? theme.accent : theme.surfaceAlt,
                      borderColor: active ? theme.accent : theme.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? theme.accentText : theme.text,
                      fontSize: 12,
                      fontWeight: '700',
                    }}
                  >
                    {days}d
                  </Text>
                </SpringPressable>
              );
            })}
          </View>

          <View style={[styles.divider, { backgroundColor: theme.border }]} />

          <Text style={[styles.prefLabel, { color: theme.text }]}>
            PDF Render Quality
          </Text>
          <View style={styles.pillRow}>
            {PDF_QUALITY_OPTIONS.map((opt) => {
              const active = pdfQuality === opt.id;
              return (
                <SpringPressable
                  key={opt.id}
                  scaleTo={0.94}
                  onPress={() => void setPdfQuality(opt.id)}
                  style={[
                    styles.segPill,
                    {
                      backgroundColor: active ? theme.accent : theme.surfaceAlt,
                      borderColor: active ? theme.accent : theme.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? theme.accentText : theme.text,
                      fontSize: 12,
                      fontWeight: '700',
                    }}
                  >
                    {opt.label}
                  </Text>
                </SpringPressable>
              );
            })}
          </View>

          <View style={[styles.divider, { backgroundColor: theme.border }]} />

          <Text style={[styles.prefLabel, { color: theme.text }]}>
            Clean Workspace
          </Text>
          <View style={styles.pillRow}>
            <SpringPressable
              scaleTo={0.95}
              onPress={() =>
                showDialog(
                  'Clear Recent',
                  'Remove all items from Recent? Your files stay untouched in your library.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Clear Recent',
                      onPress: () => void clearAllRecents(),
                    },
                  ]
                )
              }
              style={[
                styles.segPill,
                { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
              ]}
            >
              <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
                Clear Recent
              </Text>
            </SpringPressable>
            <SpringPressable
              scaleTo={0.95}
              onPress={() =>
                showDialog(
                  'Clear Exports List',
                  'Clear all items from the Exports view? Your files stay intact in Categories and on your device.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Clear Exports',
                      onPress: () => void clearExportsView(),
                    },
                  ]
                )
              }
              style={[
                styles.segPill,
                { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
              ]}
            >
              <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
                Clear Exports
              </Text>
            </SpringPressable>
          </View>
          <Text style={{ color: theme.textMuted, fontSize: 11, marginTop: 8 }}>
            Clears lists from the interface only — no files are deleted.
          </Text>
        </FadeSlideIn>

        {/* Google Drive Sync (Sign in with Gmail) */}
        <Text style={[styles.section, { color: theme.textMuted }]}>GOOGLE DRIVE SYNC</Text>
        <FadeSlideIn
          index={3}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          {googleAccount.email && googleAccount.accessToken ? (
            <>
              <View style={styles.row}>
                <View style={styles.rowLeft}>
                  <Cloud size={18} color={theme.text} />
                  <View style={{ flex: 1 }}>
                    <Text
                      numberOfLines={1}
                      style={{ color: theme.text, fontWeight: '700', fontSize: 14 }}
                    >
                      {googleAccount.email}
                    </Text>
                    <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                      {googleAccount.lastSyncedAt
                        ? `Last synced ${new Date(googleAccount.lastSyncedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}`
                        : 'Folio/ folder auto-managed in your Google Drive'}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  onPress={handleGoogleSignOut}
                  disabled={syncing}
                  style={[
                    styles.smallBtn,
                    { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                  ]}
                >
                  <LogOut size={13} color={theme.text} />
                  <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>
                    Sign Out
                  </Text>
                </TouchableOpacity>
              </View>

              <SpringPressable
                scaleTo={0.97}
                onPress={handleRunGoogleDriveSync}
                disabled={syncing}
                style={[styles.primaryBtn, { backgroundColor: theme.accent, marginTop: 10 }]}
              >
                {syncing ? (
                  <ActivityIndicator size="small" color={theme.accentText} />
                ) : (
                  <RefreshCw size={16} color={theme.accentText} />
                )}
                <Text style={{ color: theme.accentText, fontSize: 14, fontWeight: '700' }}>
                  {syncing ? 'Syncing Drive…' : 'Sync with Google Drive'}
                </Text>
              </SpringPressable>
            </>
          ) : (
            <SpringPressable
              scaleTo={0.97}
              onPress={handleGoogleSignInPress}
              disabled={syncing}
              style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
            >
              <Cloud size={17} color={theme.accentText} />
              <Text style={{ color: theme.accentText, fontSize: 14, fontWeight: '700' }}>
                Sign in with Google
              </Text>
            </SpringPressable>
          )}

          {syncing && syncProgress && (
            <View style={styles.progressWrap}>
              <View style={styles.progressRow}>
                <Text
                  numberOfLines={1}
                  style={{ color: theme.text, fontSize: 12, fontWeight: '600', flex: 1 }}
                >
                  {syncProgress.phase}
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '700' }}>
                  {Math.round(syncProgress.progress * 100)}%
                </Text>
              </View>
              <View style={[styles.progressTrack, { backgroundColor: theme.surfaceAlt }]}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      backgroundColor: theme.text,
                      width: `${Math.round(syncProgress.progress * 100)}%`,
                    },
                  ]}
                />
              </View>
            </View>
          )}

          <Text style={{ color: theme.textMuted, fontSize: 11, marginTop: 8 }}>
            Sign in with Gmail and Folio automatically creates Folio/PDF, Docs, Sheets, Slides & restores everything on any device.
          </Text>

          <TouchableOpacity
            onPress={() => setShowDirectDrive((v) => !v)}
            style={[styles.secondaryBtn, { borderTopColor: theme.border }]}
          >
            <FolderSync size={16} color={theme.text} />
            <Text style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}>
              {showDirectDrive ? 'Hide Sync Options' : 'Drive Client ID & Offline Sync Folder'}
            </Text>
          </TouchableOpacity>

          {showDirectDrive && (
            <View style={{ gap: 8, marginTop: 10 }}>
              <TextInput
                value={clientIdDraft}
                onChangeText={setClientIdDraft}
                onEndEditing={() => void saveGoogleClientId(clientIdDraft)}
                placeholder="Google Android OAuth Client ID (one-time setup)"
                placeholderTextColor={theme.textMuted}
                autoCapitalize="none"
                style={[
                  styles.syncInput,
                  {
                    backgroundColor: theme.surfaceAlt,
                    color: theme.text,
                    borderColor: theme.border,
                  },
                ]}
              />
              <TextInput
                value={driveFolderInput}
                onChangeText={setDriveFolderInput}
                placeholder="Custom Drive folder URL (optional — defaults to Folio/)"
                placeholderTextColor={theme.textMuted}
                autoCapitalize="none"
                style={[
                  styles.syncInput,
                  {
                    backgroundColor: theme.surfaceAlt,
                    color: theme.text,
                    borderColor: theme.border,
                  },
                ]}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <SpringPressable
                  scaleTo={0.96}
                  onPress={handlePickSyncFolder}
                  disabled={syncing}
                  style={[
                    styles.segPill,
                    { backgroundColor: theme.surfaceAlt, borderColor: theme.border, height: 40 },
                  ]}
                >
                  <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
                    {syncFolder.name ? `Folder: ${syncFolder.name}` : 'Pick Offline Sync Folder'}
                  </Text>
                </SpringPressable>
                {Boolean(syncFolder.uri) && (
                  <SpringPressable
                    scaleTo={0.96}
                    onPress={handleRunLocalSync}
                    disabled={syncing}
                    style={[
                      styles.segPill,
                      { backgroundColor: theme.accent, borderColor: theme.accent, height: 40 },
                    ]}
                  >
                    <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                      Sync Folder
                    </Text>
                  </SpringPressable>
                )}
              </View>
            </View>
          )}
        </FadeSlideIn>

        {/* App Updates */}
        <Text style={[styles.section, { color: theme.textMuted }]}>APP UPDATES</Text>
        <FadeSlideIn
          index={4}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          <SpringPressable
            scaleTo={0.97}
            onPress={handleCheckForUpdates}
            disabled={checkingUpdate}
            style={styles.row}
          >
            <View style={styles.rowLeft}>
              {checkingUpdate ? (
                <ActivityIndicator size="small" color={theme.text} />
              ) : (
                <DownloadCloud size={18} color={theme.text} />
              )}
              <View>
                <Text style={{ color: theme.text, fontWeight: '700', fontSize: 14 }}>
                  {checkingUpdate ? 'Checking for Updates…' : 'Check for Updates'}
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                  {updateStatus ?? 'Folio v1.0.0 · Pull latest fixes over-the-air'}
                </Text>
              </View>
            </View>
          </SpringPressable>
        </FadeSlideIn>
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 16, gap: 10, paddingBottom: 40 },
  title: { fontSize: 22, fontWeight: '800', marginBottom: 4 },
  section: { fontSize: 10, fontWeight: '800', letterSpacing: 1, marginTop: 8 },
  card: { padding: 14, borderRadius: 12, borderWidth: 1 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  primaryBtn: {
    height: 44,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  progressWrap: { marginTop: 12, gap: 6 },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressTrack: {
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  prefLabel: { fontSize: 13, fontWeight: '700', marginBottom: 8 },
  pillRow: { flexDirection: 'row', gap: 8 },
  segPill: {
    flex: 1,
    height: 36,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: { height: 1, marginVertical: 14 },
  syncInput: {
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13,
  },
});
