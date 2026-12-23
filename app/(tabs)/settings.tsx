import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Updates from 'expo-updates';
import {
  ChevronRight,
  Cloud,
  DownloadCloud,
  FolderSearch,
  HardDrive,
  ShieldCheck,
} from 'lucide-react-native';
import { useDocumentStore } from '../../src/store/useDocumentStore';
import { showDialog } from '../../src/store/useDialogStore';
import { getTheme } from '../../src/theme/colors';
import {
  ScanProgress,
  openAllFilesAccessSettings,
  scanAllDeviceDocuments,
} from '../../src/services/fileScanner';
import { getIndexedLibraryStats } from '../../src/db/repository';
import { formatFileSize } from '../../src/services/fileCategorizer';
import { FadeSlideIn, SpringPressable } from '../../src/components/Motion';

export default function SettingsScreen() {
  const router = useRouter();
  const { darkMode, refreshDocuments } = useDocumentStore();
  const theme = getTheme(darkMode);

  const [scanningAll, setScanningAll] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [libraryStats, setLibraryStats] = useState<{
    fileCount: number;
    totalBytes: number;
  }>({ fileCount: 0, totalBytes: 0 });

  const refreshStats = useCallback(async () => {
    const lib = await getIndexedLibraryStats();
    setLibraryStats(lib);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshStats();
    }, [refreshStats])
  );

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
        const detail = res.errors.length > 0 ? `\n\nDetails: ${res.errors[0]}` : '';
        showDialog(
          'Storage Permission Needed',
          `Tap "Grant Access" to open Android's All files access screen, turn Folio ON, then fully close and reopen Folio before scanning again.${detail}`,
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
            ? `Added ${res.added} new ${res.added === 1 ? 'file' : 'files'}${
                res.updated > 0 ? ` (${res.updated} updated)` : ''
              } in ${secs}s.${folderLines ? `\n\n${folderLines}` : ''}`
            : res.updated > 0
            ? `Updated ${res.updated} modified ${
                res.updated === 1 ? 'file' : 'files'
              } in ${secs}s.`
            : `Your library is up to date (${secs}s).`;
        showDialog('Device Scan Complete', summary);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected error while scanning device files.';
      console.error('[Folio Scan]', err);
      showDialog('Device Scan Failed', msg);
    } finally {
      setScanningAll(false);
      setScanProgress(null);
    }
  };

  const handleCheckForUpdates = async () => {
    if (__DEV__) {
      showDialog(
        'Development Mode',
        'OTA update checks run on the installed Folio APK.'
      );
      return;
    }
    setCheckingUpdate(true);
    setUpdateStatus('Checking for updates…');
    try {
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable) {
        setUpdateStatus('Up to date');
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
            onPress: async () => {
              try {
                await Updates.reloadAsync();
              } catch (err) {
                showDialog(
                  'Restart Failed',
                  err instanceof Error ? err.message : 'Please close and reopen Folio to apply the update.'
                );
              }
            },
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
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={[styles.title, { color: theme.text }]}>Settings</Text>

        {/* Storage & Duplicates */}
        <Text style={[styles.section, { color: theme.textMuted }]}>STORAGE</Text>
        <FadeSlideIn
          index={0}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          <SpringPressable
            scaleTo={0.98}
            onPress={() => router.push('/storage' as any)}
            style={styles.row}
          >
            <View style={styles.rowLeft}>
              <View
                style={[
                  styles.iconTile,
                  { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                ]}
              >
                <HardDrive size={18} color={theme.text} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.text, fontWeight: '800', fontSize: 17 }}>
                  {formatFileSize(libraryStats.totalBytes)}
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                  {libraryStats.fileCount} {libraryStats.fileCount === 1 ? 'file' : 'files'} · Categories & Duplicates
                </Text>
              </View>
            </View>
            <ChevronRight size={18} color={theme.textMuted} />
          </SpringPressable>
        </FadeSlideIn>

        {/* Device Files */}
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
              {scanningAll ? 'Scanning Device…' : 'Scan & Import All Files'}
            </Text>
          </SpringPressable>

          {scanningAll && scanProgress && (
            <View style={styles.progressWrap}>
              <View style={styles.progressRow}>
                <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>
                  Scanning {scanProgress.folder}…
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '700' }}>
                  {scanProgress.found} found
                </Text>
              </View>
              <View style={[styles.progressTrack, { backgroundColor: theme.surfaceAlt }]}>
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
            </View>
          )}

          {Platform.OS === 'android' && (
            <TouchableOpacity
              onPress={() => void openAllFilesAccessSettings()}
              style={[styles.secondaryRow, { borderTopColor: theme.border }]}
            >
              <ShieldCheck size={16} color={theme.text} />
              <Text style={{ color: theme.text, fontSize: 13, fontWeight: '600', flex: 1 }}>
                All Files Access Permission
              </Text>
              <ChevronRight size={15} color={theme.textMuted} />
            </TouchableOpacity>
          )}
        </FadeSlideIn>

        {/* Cloud Sync Roadmap */}
        <Text style={[styles.section, { color: theme.textMuted }]}>CLOUD SYNC</Text>
        <FadeSlideIn
          index={2}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          <View style={styles.row}>
            <View style={styles.rowLeft}>
              <View
                style={[
                  styles.iconTile,
                  { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                ]}
              >
                <Cloud size={18} color={theme.text} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.text, fontWeight: '700', fontSize: 14 }}>
                  Google Drive Sync
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 11.5 }}>
                  1-tap Gmail folder sync & device restore
                </Text>
              </View>
            </View>
            <View
              style={[
                styles.soonPill,
                { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
              ]}
            >
              <Text style={{ color: theme.textMuted, fontSize: 10.5, fontWeight: '800' }}>
                v1.1
              </Text>
            </View>
          </View>
        </FadeSlideIn>

        {/* App Updates */}
        <Text style={[styles.section, { color: theme.textMuted }]}>UPDATES</Text>
        <FadeSlideIn
          index={3}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          <SpringPressable
            scaleTo={0.98}
            onPress={handleCheckForUpdates}
            disabled={checkingUpdate}
            style={styles.row}
          >
            <View style={styles.rowLeft}>
              <View
                style={[
                  styles.iconTile,
                  { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                ]}
              >
                {checkingUpdate ? (
                  <ActivityIndicator size="small" color={theme.text} />
                ) : (
                  <DownloadCloud size={17} color={theme.text} />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.text, fontWeight: '700', fontSize: 14 }}>
                  {checkingUpdate ? 'Checking for Updates…' : 'Check for Updates'}
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 11.5 }}>
                  {updateStatus ?? 'Folio v1.0.0'}
                </Text>
              </View>
            </View>
            <ChevronRight size={17} color={theme.textMuted} />
          </SpringPressable>
        </FadeSlideIn>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 48 },
  title: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.7,
    marginBottom: 8,
  },
  section: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginTop: 18,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  iconTile: {
    width: 38,
    height: 38,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  soonPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  primaryBtn: {
    height: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  progressWrap: {
    marginTop: 12,
    gap: 6,
  },
  progressRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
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
  secondaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
