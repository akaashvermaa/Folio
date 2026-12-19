import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { showDialog } from '../store/useDialogStore';
import { FlashList } from '@shopify/flash-list';
import { File, Folder } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { DocumentRecord } from '../types/document';
import { ThemeColors } from '../theme/colors';
import {
  ArchiveEntry,
  extractZipEntryBytes,
  inspectZipBytes,
} from '../engines/archiveEngine';
import {
  readFileAsUint8Array,
  writeUint8ArrayToFile,
} from '../services/documentCreator';
import { APP_DIRS, ensureAppDirectories } from '../services/fileScanner';
import { categorizeFile } from '../services/fileCategorizer';
import { upsertDocument } from '../db/repository';

interface Props {
  document: DocumentRecord;
  theme: ThemeColors;
}

export function ArchiveViewer({ document, theme }: Props) {
  const router = useRouter();
  const [entries, setEntries] = useState<ArchiveEntry[]>([]);
  const [zipBytes, setZipBytes] = useState<Uint8Array | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const bytes = await readFileAsUint8Array(document.uri);
        const res = await inspectZipBytes(bytes);
        if (!mounted) return;
        if (res.error) setError(res.error);
        setZipBytes(bytes);
        setEntries(res.entries);
      } catch (err) {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Unable to open ZIP archive');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void load();
    return () => {
      mounted = false;
    };
  }, [document.uri]);

  const handleOpenEntry = async (entry: ArchiveEntry) => {
    if (entry.isDirectory || !zipBytes) return;
    try {
      const extracted = await extractZipEntryBytes(zipBytes, entry.path);
      if (!extracted) return;
      await ensureAppDirectories();
      const safeName = entry.name.replace(/[/\\:*?"<>|]/g, '_');
      const cacheUri = `${APP_DIRS.cache}${Date.now()}_${safeName}`;
      await writeUint8ArrayToFile(cacheUri, extracted);

      const meta = categorizeFile(safeName);
      const doc = await upsertDocument({
        uri: cacheUri,
        displayName: safeName,
        extension: meta.extension,
        category: meta.category,
        mimeType: meta.mimeType,
        sizeBytes: extracted.length,
        modifiedAt: Date.now(),
        lastOpenedAt: Date.now(),
        sourceFolder: `ZIP:${document.displayName}`,
        contentHash: null,
        extractedPreview: null,
      });
      router.push(`/viewer/${doc.id}`);
    } catch (err) {
      showDialog('Extraction Failed', err instanceof Error ? err.message : 'Unable to extract');
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.accent} />
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={{ color: theme.danger, fontWeight: '700' }}>{error}</Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      <View style={[styles.header, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={{ color: theme.textMuted, fontSize: 12 }}>
          {entries.filter((e) => !e.isDirectory).length} files in archive • Tap any file to preview
        </Text>
      </View>
      <FlashList
        data={entries}
        keyExtractor={(item) => item.path}
        renderItem={({ item }) => (
          <TouchableOpacity
            disabled={item.isDirectory}
            onPress={() => handleOpenEntry(item)}
            style={[styles.row, { borderColor: theme.border }]}
          >
            {item.isDirectory ? (
              <Folder size={18} color="#F59E0B" />
            ) : (
              <File size={18} color={theme.accent} />
            )}
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ color: theme.text, fontWeight: '600', fontSize: 14 }}>
                {item.name}
              </Text>
              <Text numberOfLines={1} style={{ color: theme.textMuted, fontSize: 11 }}>
                {item.path}
              </Text>
            </View>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  header: { padding: 12, borderBottomWidth: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 0.5,
  },
});
