import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { WebView } from 'react-native-webview';
import { marked } from 'marked';
import { Check, Eye, FolderPlus, Save, WrapText, X } from 'lucide-react-native';
import { DocumentRecord } from '../types/document';
import { ThemeColors } from '../theme/colors';
import { cleanTitleWithoutExt } from '../services/fileCategorizer';
import { useDocumentStore } from '../store/useDocumentStore';
import { showDialog } from '../store/useDialogStore';
import { updateDocumentFileMeta } from '../db/repository';
import { isManagedAppFile } from '../services/fileScanner';
import { saveBinaryDocument } from '../services/documentCreator';

function sanitizeMarkdownHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<(script|iframe|object|embed|form)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|iframe|object|embed|meta|link)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
}

interface Props {
  document: DocumentRecord;
  theme: ThemeColors;
  darkMode: boolean;
  isEditing: boolean;
  onSaved?: () => void;
}

export function TextCodeViewer({ document, theme, darkMode, isEditing, onSaved }: Props) {
  const {
    collections,
    collectionDocsMap,
    renameDoc,
    assignDocToCollection,
    unassignDocFromCollection,
  } = useDocumentStore();

  const initialTitle = cleanTitleWithoutExt(document.displayName);
  const [title, setTitle] = useState(initialTitle === 'Untitled' ? '' : initialTitle);
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [collectionModalOpen, setCollectionModalOpen] = useState(false);
  const loadedRef = useRef(false);
  const latestContentRef = useRef('');
  const latestTitleRef = useRef(initialTitle === 'Untitled' ? '' : initialTitle);
  const isDirtyRef = useRef(false);
  const [renderMd, setRenderMd] = useState(
    document.extension === 'md' || document.extension === 'markdown'
  );
  const [prettyJson, setPrettyJson] = useState(document.extension === 'json');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const next = cleanTitleWithoutExt(document.displayName);
    setTitle(next === 'Untitled' ? '' : next);
  }, [document.displayName]);

  useEffect(() => {
    let mounted = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const raw = await FileSystem.readAsStringAsync(document.uri, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        if (mounted) {
          setContent(raw);
          latestContentRef.current = raw;
          loadedRef.current = true;
          isDirtyRef.current = false;
        }
      } catch (err) {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Unable to read text file');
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

  const displayContent = useMemo(() => {
    if (document.extension === 'json' && prettyJson) {
      try {
        return JSON.stringify(JSON.parse(content), null, 2);
      } catch {
        return content;
      }
    }
    return content;
  }, [content, document.extension, prettyJson]);

  const persistChanges = useCallback(
    async (nextTitle: string, nextContent: string, showAlert = false) => {
      setSaving(true);
      setAutoSaveState('saving');
      try {
        if (isManagedAppFile(document.uri)) {
          await FileSystem.writeAsStringAsync(document.uri, nextContent, {
            encoding: FileSystem.EncodingType.UTF8,
          });
          await updateDocumentFileMeta(document.id, nextContent.length);
        } else if (showAlert) {
          const ext = document.extension || 'txt';
          const base = (nextTitle.trim() || cleanTitleWithoutExt(document.displayName)).replace(
            /\.[^.]+$/,
            ''
          );
          const encoded = new TextEncoder().encode(nextContent);
          const savedCopy = await saveBinaryDocument(
            `${base}_edited.${ext}`,
            encoded,
            document.mimeType,
            'Edits'
          );
          isDirtyRef.current = false;
          setAutoSaveState('saved');
          showDialog(
            'Saved Edited Copy',
            `Original external file was preserved. Saved "${savedCopy.displayName}" to Exports.`
          );
          onSaved?.();
          return;
        } else {
          setAutoSaveState('idle');
          return;
        }

        const trimmedTitle = nextTitle.trim();
        const currentClean = cleanTitleWithoutExt(document.displayName);
        if (trimmedTitle && trimmedTitle !== currentClean) {
          const ext = document.extension ? `.${document.extension}` : '.txt';
          const nextName = trimmedTitle.toLowerCase().endsWith(ext.toLowerCase())
            ? trimmedTitle
            : `${trimmedTitle}${ext}`;
          await renameDoc(document.id, nextName);
        }

        isDirtyRef.current = false;
        setAutoSaveState('saved');
        if (showAlert) {
          showDialog('Saved', `"${trimmedTitle || currentClean}" saved.`);
        }
        onSaved?.();
      } catch (err) {
        setAutoSaveState('idle');
        if (showAlert) {
          showDialog('Save Failed', err instanceof Error ? err.message : 'Could not save file');
        }
      } finally {
        setSaving(false);
      }
    },
    [document.displayName, document.extension, document.id, document.uri, onSaved, renameDoc]
  );

  // Debounced auto-save (~800ms after typing stops)
  useEffect(() => {
    const contentChanged = content !== latestContentRef.current;
    const titleChanged = title !== latestTitleRef.current;
    latestTitleRef.current = title;
    latestContentRef.current = content;
    if (!isEditing || !loadedRef.current || (!contentChanged && !titleChanged)) return;
    isDirtyRef.current = true;

    const timer = setTimeout(() => {
      void persistChanges(title, content, false);
    }, 800);

    return () => clearTimeout(timer);
  }, [title, content, isEditing, persistChanges]);

  // Flush any pending unsaved edits when navigating away (managed files only)
  useEffect(() => {
    return () => {
      if (isDirtyRef.current && loadedRef.current && isManagedAppFile(document.uri)) {
        void FileSystem.writeAsStringAsync(document.uri, latestContentRef.current, {
          encoding: FileSystem.EncodingType.UTF8,
        }).catch(() => {});
      }
    };
  }, [document.uri]);

  const handleSave = async (silent = false) => {
    await persistChanges(title, content, !silent);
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

  const isMarkdown = document.extension === 'md' || document.extension === 'markdown';

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      <View style={[styles.bar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={{ color: theme.textMuted, fontSize: 12 }}>
          {isEditing
            ? autoSaveState === 'saving'
              ? 'Saving…'
              : autoSaveState === 'saved'
              ? 'Saved'
              : `${content.split('\n').length} lines`
            : `${content.split('\n').length} lines`}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {isMarkdown && !isEditing && (
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: theme.surfaceAlt }]}
              onPress={() => setRenderMd((v) => !v)}
            >
              <Eye size={14} color={theme.text} />
              <Text style={{ color: theme.text, fontSize: 12 }}>
                {renderMd ? 'Source' : 'Preview'}
              </Text>
            </TouchableOpacity>
          )}
          {document.extension === 'json' && !isEditing && (
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: theme.surfaceAlt }]}
              onPress={() => setPrettyJson((v) => !v)}
            >
              <WrapText size={14} color={theme.text} />
              <Text style={{ color: theme.text, fontSize: 12 }}>
                {prettyJson ? 'Raw' : 'Pretty'}
              </Text>
            </TouchableOpacity>
          )}
          {isEditing && (
            <>
              <TouchableOpacity
                style={[
                  styles.btn,
                  { backgroundColor: theme.surfaceAlt, borderColor: theme.border, borderWidth: 1 },
                ]}
                onPress={async () => {
                  await handleSave(true);
                  setCollectionModalOpen(true);
                }}
                disabled={saving}
              >
                <FolderPlus size={14} color={theme.text} />
                <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>
                  Collection
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: theme.accent }]}
                onPress={() => void handleSave(false)}
                disabled={saving}
              >
                <Save size={14} color={theme.accentText} />
                <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                  {saving ? 'Saving…' : 'Save'}
                </Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>

      {isEditing ? (
        <View style={{ flex: 1 }}>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Title"
            placeholderTextColor={theme.textMuted}
            style={[
              styles.titleInput,
              { color: theme.text, borderBottomColor: theme.border },
            ]}
          />
          <TextInput
            multiline
            value={content}
            onChangeText={setContent}
            textAlignVertical="top"
            placeholder="Start writing…"
            placeholderTextColor={theme.textMuted}
            style={[styles.editor, { color: theme.text, backgroundColor: theme.bg }]}
          />
        </View>
      ) : isMarkdown && renderMd ? (
        <WebView
          originWhitelist={['*']}
          source={{
            html: `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1.0"/><style>body{font-family:-apple-system,Roboto,sans-serif;padding:18px;line-height:1.65;background:${
              darkMode ? '#000000' : '#FFFFFF'
            };color:${darkMode ? '#FFFFFF' : '#000000'};}code,pre{background:${
              darkMode ? '#171717' : '#F2F2F2'
            };padding:2px 6px;border-radius:6px;}</style></head><body>${sanitizeMarkdownHtml(
              String(marked.parse(content))
            )}</body></html>`,
          }}
          style={{ flex: 1, backgroundColor: theme.bg }}
        />
      ) : (
        <ScrollView contentContainerStyle={styles.codeScroll}>
          <Text style={[styles.readTitle, { color: theme.text }]}>{title}</Text>
          <Text selectable style={[styles.codeText, { color: theme.text }]}>
            {displayContent}
          </Text>
        </ScrollView>
      )}

      {/* Save to Collection Modal */}
      <Modal visible={collectionModalOpen} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.bg, borderColor: theme.border },
            ]}
          >
            <View style={[styles.modalHeader, { borderBottomColor: theme.border }]}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>
                Save to Collection
              </Text>
              <TouchableOpacity onPress={() => setCollectionModalOpen(false)}>
                <X size={20} color={theme.text} />
              </TouchableOpacity>
            </View>
            {collections.length === 0 ? (
              <Text style={{ color: theme.textMuted, padding: 16, textAlign: 'center' }}>
                No collections yet. Create one in the side menu, or tap Done to keep it saved normally.
              </Text>
            ) : (
              <ScrollView style={{ maxHeight: 280 }}>
                {collections.map((col) => {
                  const inCol = (collectionDocsMap[col.id] ?? []).some(
                    (d) => d.id === document.id
                  );
                  return (
                    <TouchableOpacity
                      key={col.id}
                      onPress={async () => {
                        if (inCol) {
                          await unassignDocFromCollection(document.id, col.id);
                        } else {
                          await assignDocToCollection(document.id, col.id);
                        }
                      }}
                      style={[styles.colRow, { borderBottomColor: theme.border }]}
                    >
                      <Text style={{ flex: 1, color: theme.text, fontSize: 14, fontWeight: '600' }}>
                        {col.name}
                      </Text>
                      <View
                        style={[
                          styles.checkbox,
                          {
                            backgroundColor: inCol ? theme.accent : 'transparent',
                            borderColor: inCol ? theme.accent : theme.border,
                          },
                        ]}
                      >
                        {inCol && <Check size={13} color={theme.accentText} />}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
            <TouchableOpacity
              onPress={() => setCollectionModalOpen(false)}
              style={[styles.doneBtn, { backgroundColor: theme.accent }]}
            >
              <Text style={{ color: theme.accentText, fontWeight: '700', fontSize: 14 }}>
                Done
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  titleInput: {
    fontSize: 20,
    fontWeight: '800',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  editor: {
    flex: 1,
    padding: 16,
    fontSize: 15,
    lineHeight: 24,
  },
  codeScroll: { padding: 16, gap: 10 },
  readTitle: { fontSize: 20, fontWeight: '800', marginBottom: 4 },
  codeText: { fontSize: 15, lineHeight: 23 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  modalTitle: { fontSize: 16, fontWeight: '800' },
  colRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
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
  doneBtn: {
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
