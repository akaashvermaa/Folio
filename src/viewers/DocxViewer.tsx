import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebView, WebViewMessageEvent, WebViewProps } from 'react-native-webview';
import { FileDown, Save } from 'lucide-react-native';
import { DocumentRecord } from '../types/document';
import { ThemeColors } from '../theme/colors';
import {
  createDocxBytes,
  parseDocxBytes,
  textToDocxBlocks,
} from '../engines/docxEngine';
import { createPdfFromText } from '../engines/pdfEngine';
import { APP_DIRS, ensureAppDirectories } from '../services/fileScanner';
import {
  readFileAsUint8Array,
  saveBinaryDocument,
  writeUint8ArrayToFile,
} from '../services/documentCreator';
import { upsertDocument } from '../db/repository';
import { showDialog } from '../store/useDialogStore';
import { uint8ArrayToBase64 } from '../utils/base64';
import { DOCX_PREVIEW_SCRIPT, JSZIP_MIN_SCRIPT } from './docxPreviewInline';

interface Props {
  document: DocumentRecord;
  theme: ThemeColors;
  darkMode: boolean;
  isEditing: boolean;
  onSaved?: () => void;
}

export function DocxViewer({ document, theme, isEditing, onSaved }: Props) {
  const webViewRef = useRef<WebView<WebViewProps> | null>(null);
  const [docxBase64, setDocxBase64] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const bytes = await readFileAsUint8Array(document.uri);
        if (!mounted) return;
        setDocxBase64(uint8ArrayToBase64(bytes));

        // Also extract plain text lazily for Edit Mode / PDF export
        const parsed = await parseDocxBytes(bytes);
        if (mounted && !parsed.error) {
          setDraftText(parsed.plainText);
        }
      } catch (err) {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Unable to open DOCX file');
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

  const sendDocxToWebView = () => {
    if (!docxBase64 || !webViewRef.current) return;
    webViewRef.current.injectJavaScript(`
      window.renderDocxBase64 && window.renderDocxBase64(${JSON.stringify(docxBase64)});
      true;
    `);
  };

  useEffect(() => {
    if (!isEditing && docxBase64) {
      sendDocxToWebView();
    }
  }, [docxBase64, isEditing]);

  // Real Word page renderer via offline docx-preview with full two-finger pinch-to-zoom
  const viewerHtml = useMemo(
    () => `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=0.35, maximum-scale=5.0, user-scalable=yes" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #1A1D24;
    width: 100%;
    min-height: 100%;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
  }
  #status {
    color: #94A3B8;
    font-family: -apple-system, Roboto, sans-serif;
    font-size: 13px;
    text-align: center;
    padding: 40px 16px;
  }
  #mount {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 8px 0 36px 0;
  }
  .docx-wrapper {
    background: #1A1D24 !important;
    padding: 8px 6px !important;
    width: 100% !important;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }
  .docx-wrapper > section.docx {
    background: #FFFFFF !important;
    color: #111111 !important;
    width: 100% !important;
    max-width: 100% !important;
    min-height: auto !important;
    padding: 20px 16px !important;
    box-shadow: 0 3px 12px rgba(0, 0, 0, 0.4) !important;
    margin-bottom: 0 !important;
    border-radius: 3px;
    font-family: -apple-system, BlinkMacSystemFont, "Roboto", "Noto Sans", sans-serif !important;
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
  }
  .docx-wrapper > section.docx * {
    font-family: -apple-system, BlinkMacSystemFont, "Roboto", "Noto Sans", sans-serif !important;
  }
  .docx-wrapper img {
    max-width: 100% !important;
    height: auto !important;
  }
  .docx-wrapper table {
    max-width: 100% !important;
    table-layout: auto !important;
  }
</style>
</head>
<body>
  <div id="status">Rendering Word document…</div>
  <div id="mount"></div>
  <script>${JSZIP_MIN_SCRIPT}</script>
  <script>${DOCX_PREVIEW_SCRIPT}</script>
  <script>
    (function() {
      var mount = document.getElementById('mount');
      var statusEl = document.getElementById('status');

      function post(msg) {
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify(msg));
        }
      }

      function base64ToBytes(b64) {
        var bin = atob(b64);
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
      }

      window.renderDocxBase64 = async function(b64) {
        try {
          mount.innerHTML = '';
          statusEl.style.display = 'block';
          statusEl.textContent = 'Rendering Word document…';
          var bytes = base64ToBytes(b64);
          await window.docx.renderAsync(bytes, mount, null, {
            inWrapper: true,
            ignoreWidth: true,
            ignoreHeight: true,
            ignoreFonts: true,
            breakPages: true,
            useBase64URL: true,
            experimental: false
          });
          statusEl.style.display = 'none';
        } catch (err) {
          statusEl.style.display = 'block';
          statusEl.textContent = 'Unable to render Word document: ' + (err && err.message ? err.message : String(err));
        }
      };

      post({ type: 'ready' });
    })();
  </script>
</body>
</html>`,
    []
  );

  const handleSaveDocx = async () => {
    setSaving(true);
    try {
      const blocks = textToDocxBlocks(draftText);
      const bytes = await createDocxBytes(blocks, document.displayName);
      const base = document.displayName.replace(/\.[^.]+$/, '');
      const savedCopy = await saveBinaryDocument(
        `${base}_edited.docx`,
        bytes,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Edits'
      );
      setDocxBase64(uint8ArrayToBase64(bytes));
      showDialog(
        'Saved Edited Copy',
        `Saved as "${savedCopy.displayName}" in Exports so your original formatting stays intact.`
      );
      onSaved?.();
    } catch (err) {
      showDialog('Save Failed', err instanceof Error ? err.message : 'Could not save DOCX');
    } finally {
      setSaving(false);
    }
  };

  const handleExportPdf = async () => {
    try {
      await ensureAppDirectories();
      const baseName = document.displayName
        .replace(/\.[^.]+$/, '')
        .replace(/[/\\:*?"<>|#%]/g, '_');
      const pdfName = `${baseName}.pdf`;
      const pdfUri = `${APP_DIRS.created}${Date.now()}_${encodeURIComponent(pdfName)}`;
      const pdfBytes = await createPdfFromText(baseName, draftText);
      await writeUint8ArrayToFile(pdfUri, pdfBytes);
      await upsertDocument({
        uri: pdfUri,
        displayName: pdfName,
        extension: 'pdf',
        category: 'pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdfBytes.length,
        modifiedAt: Date.now(),
        lastOpenedAt: null,
        sourceFolder: 'Edits',
        contentHash: null,
        extractedPreview: draftText.slice(0, 200),
      });
      showDialog('Exported to PDF', `Saved as ${pdfName} in Exports.`);
      onSaved?.();
    } catch (err) {
      showDialog('Export Failed', err instanceof Error ? err.message : 'Could not export PDF');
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
        <Text style={{ color: theme.danger, fontWeight: '700', textAlign: 'center' }}>
          {error}
        </Text>
      </View>
    );
  }

  if (isEditing) {
    return (
      <View style={[styles.container, { backgroundColor: theme.bg }]}>
        <View style={[styles.bar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={{ color: theme.textMuted, fontSize: 12 }}>
            # Heading · ## Subheading · - Bullet
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: theme.surfaceAlt }]}
              onPress={handleExportPdf}
            >
              <FileDown size={14} color={theme.text} />
              <Text style={{ color: theme.text, fontSize: 12 }}>PDF</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: theme.accent }]}
              onPress={handleSaveDocx}
              disabled={saving}
            >
              <Save size={14} color={theme.accentText} />
              <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                {saving ? 'Saving…' : 'Save DOCX'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
        <TextInput
          multiline
          value={draftText}
          onChangeText={setDraftText}
          textAlignVertical="top"
          style={[styles.editor, { color: theme.text, backgroundColor: theme.bg }]}
          placeholder="Write your document…"
          placeholderTextColor={theme.textMuted}
        />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: '#1A1D24' }]}>
      <WebView
        ref={webViewRef}
        originWhitelist={['*']}
        source={{ html: viewerHtml }}
        javaScriptEnabled
        domStorageEnabled
        scalesPageToFit
        style={{ flex: 1, backgroundColor: '#1A1D24' }}
        onMessage={(event: WebViewMessageEvent) => {
          try {
            const msg = JSON.parse(event.nativeEvent.data) as { type: string };
            if (msg.type === 'ready') sendDocxToWebView();
          } catch {
            // Ignore non-JSON
          }
        }}
      />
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
  editor: {
    flex: 1,
    padding: 16,
    fontSize: 15,
    lineHeight: 24,
  },
});
