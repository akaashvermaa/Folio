import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { ArrowLeft, Download, Edit3, Eye, Pencil, Share2, Star } from 'lucide-react-native';
import { DocumentRecord } from '../../src/types/document';
import { getDocumentById, markDocumentOpened } from '../../src/db/repository';
import {
  categorizeFile,
  cleanDisplayName,
  cleanTitleWithoutExt,
} from '../../src/services/fileCategorizer';
import { exportDocumentToDevice } from '../../src/services/fileExporter';
import { useDocumentStore } from '../../src/store/useDocumentStore';
import { showDialog } from '../../src/store/useDialogStore';
import { getTheme } from '../../src/theme/colors';
import { ViewerErrorBoundary } from '../../src/components/ViewerErrorBoundary';
import { RenameModal } from '../../src/components/RenameModal';

// Lazy-load heavy document engines so idle RAM stays minimal
const SpreadsheetViewer = lazy(() =>
  import('../../src/viewers/SpreadsheetViewer').then((m) => ({ default: m.SpreadsheetViewer }))
);
const DocxViewer = lazy(() =>
  import('../../src/viewers/DocxViewer').then((m) => ({ default: m.DocxViewer }))
);
const PptxViewer = lazy(() =>
  import('../../src/viewers/PptxViewer').then((m) => ({ default: m.PptxViewer }))
);
const PdfViewer = lazy(() =>
  import('../../src/viewers/PdfViewer').then((m) => ({ default: m.PdfViewer }))
);
const TextCodeViewer = lazy(() =>
  import('../../src/viewers/TextCodeViewer').then((m) => ({ default: m.TextCodeViewer }))
);
const ArchiveViewer = lazy(() =>
  import('../../src/viewers/ArchiveViewer').then((m) => ({ default: m.ArchiveViewer }))
);
const ImageViewer = lazy(() =>
  import('../../src/viewers/ImageViewer').then((m) => ({ default: m.ImageViewer }))
);

export default function UniversalViewerScreen() {
  const { id, mode } = useLocalSearchParams<{ id: string; mode?: string }>();
  const router = useRouter();
  const darkMode = useDocumentStore((s) => s.darkMode);
  const toggleDocFavorite = useDocumentStore((s) => s.toggleDocFavorite);
  const renameDoc = useDocumentStore((s) => s.renameDoc);
  const refreshDocuments = useDocumentStore((s) => s.refreshDocuments);
  const theme = getTheme(darkMode);

  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(mode === 'edit');
  const [renameOpen, setRenameOpen] = useState(false);

  const loadDoc = async () => {
    if (!id) return;
    setLoading(true);
    setLoadError(null);
    try {
      const record = await getDocumentById(id);
      setDoc(record);
      if (record) {
        await markDocumentOpened(record.id);
        void refreshDocuments();
      }
    } catch (err) {
      console.error('[Folio Viewer]', id, err);
      setLoadError(err instanceof Error ? err.message : 'Unable to load document');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDoc();
  }, [id]);

  if (loading) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: theme.bg }]}>
        <ActivityIndicator size="large" color={theme.accent} />
      </SafeAreaView>
    );
  }

  if (loadError || !doc) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: theme.bg }]}>
        <Text style={{ color: theme.text, fontWeight: '700', textAlign: 'center' }}>
          {loadError || 'Document not found'}
        </Text>
        <TouchableOpacity
          style={[styles.backPill, { backgroundColor: theme.accent }]}
          onPress={() => router.back()}
        >
          <Text style={{ color: theme.accentText, fontWeight: '700' }}>Go Back</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const { capabilities } = categorizeFile(doc.displayName, doc.mimeType);

  const renderViewer = () => {
    switch (capabilities.viewerType) {
      case 'spreadsheet':
        return (
          <SpreadsheetViewer
            document={doc}
            theme={theme}
            isEditing={isEditing}
            onSaved={() => void refreshDocuments()}
          />
        );
      case 'docx':
        return (
          <DocxViewer
            document={doc}
            theme={theme}
            darkMode={darkMode}
            isEditing={isEditing}
            onSaved={() => void refreshDocuments()}
          />
        );
      case 'pptx':
        return (
          <PptxViewer
            document={doc}
            theme={theme}
            isEditing={isEditing}
            onSaved={() => void refreshDocuments()}
          />
        );
      case 'pdf':
        return (
          <PdfViewer
            document={doc}
            theme={theme}
            isEditing={isEditing}
            onSaved={() => void refreshDocuments()}
          />
        );
      case 'text':
        return (
          <TextCodeViewer
            document={doc}
            theme={theme}
            darkMode={darkMode}
            isEditing={isEditing}
            onSaved={async () => {
              const updated = await getDocumentById(doc.id);
              if (updated) setDoc(updated);
              await refreshDocuments();
            }}
          />
        );
      case 'archive':
        return <ArchiveViewer document={doc} theme={theme} />;
      case 'image':
        return <ImageViewer document={doc} theme={theme} />;
      default:
        return (
          <View style={styles.center}>
            <Text style={{ color: theme.text, fontWeight: '700', fontSize: 16 }}>
              Unsupported extension (.{doc.extension})
            </Text>
            <TouchableOpacity
              style={[styles.backPill, { backgroundColor: theme.accent }]}
              onPress={() => void Sharing.shareAsync(doc.uri)}
            >
              <Text style={{ color: theme.accentText, fontWeight: '700' }}>
                Open With External App
              </Text>
            </TouchableOpacity>
          </View>
        );
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top']}>
      {/* Top Document Bar */}
      <View style={[styles.topBar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <ArrowLeft size={20} color={theme.text} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setRenameOpen(true)}
          activeOpacity={0.7}
          style={{ flex: 1 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Text numberOfLines={1} style={[styles.docTitle, { color: theme.text, flexShrink: 1 }]}>
              {cleanDisplayName(doc.displayName)}
            </Text>
            <Pencil size={12} color={theme.textMuted} />
          </View>
          <Text style={{ color: theme.textMuted, fontSize: 11 }}>
            .{doc.extension.toUpperCase()} • {doc.sourceFolder}
          </Text>
        </TouchableOpacity>
        {capabilities.canEdit && (
          <TouchableOpacity
            onPress={() => setIsEditing((e) => !e)}
            style={[
              styles.modeBtn,
              { backgroundColor: isEditing ? theme.accent : theme.surfaceAlt },
            ]}
          >
            {isEditing ? (
              <Eye size={14} color={theme.accentText} />
            ) : (
              <Edit3 size={14} color={theme.text} />
            )}
            <Text
              style={{
                color: isEditing ? theme.accentText : theme.text,
                fontSize: 12,
                fontWeight: '700',
              }}
            >
              {isEditing ? 'View' : 'Edit'}
            </Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={async () => {
            await toggleDocFavorite(doc.id);
            setDoc((prev) => (prev ? { ...prev, isFavorite: !prev.isFavorite } : prev));
          }}
          style={styles.iconBtn}
        >
          <Star
            size={18}
            color={doc.isFavorite ? theme.text : theme.textMuted}
            fill={doc.isFavorite ? theme.text : 'transparent'}
          />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={async () => {
            try {
              const res = await exportDocumentToDevice(doc);
              if (res.saved && res.method === 'saf') {
                showDialog('Saved to Device', res.message);
              }
            } catch (err) {
              showDialog(
                'Export Failed',
                err instanceof Error ? err.message : 'Unable to save file to device'
              );
            }
          }}
          style={styles.iconBtn}
        >
          <Download size={18} color={theme.textMuted} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => void Sharing.shareAsync(doc.uri)} style={styles.iconBtn}>
          <Share2 size={18} color={theme.textMuted} />
        </TouchableOpacity>
      </View>

      <ViewerErrorBoundary documentName={doc.displayName}>
        <Suspense
          fallback={
            <View style={styles.center}>
              <ActivityIndicator size="large" color={theme.accent} />
              <Text style={{ color: theme.textMuted, marginTop: 8 }}>Loading viewer…</Text>
            </View>
          }
        >
          {renderViewer()}
        </Suspense>
      </ViewerErrorBoundary>

      <RenameModal
        visible={renameOpen}
        initialName={cleanTitleWithoutExt(doc.displayName)}
        extension={doc.extension}
        theme={theme}
        onClose={() => setRenameOpen(false)}
        onSave={async (finalName) => {
          await renameDoc(doc.id, finalName);
          setDoc((prev) => (prev ? { ...prev, displayName: finalName } : prev));
          setRenameOpen(false);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  iconBtn: { padding: 6 },
  docTitle: { fontSize: 15, fontWeight: '700' },
  modeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  backPill: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 10,
  },
});
