import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as FileSystem from 'expo-file-system/legacy';
import { WebView, WebViewMessageEvent, WebViewProps } from 'react-native-webview';
import { ArrowLeft, Check, Scissors } from 'lucide-react-native';
import { DocumentRecord } from '../../src/types/document';
import { getDocumentById, upsertDocument } from '../../src/db/repository';
import {
  categorizeFile,
  cleanDisplayName,
  cleanTitleWithoutExt,
} from '../../src/services/fileCategorizer';
import { APP_DIRS, ensureAppDirectories } from '../../src/services/fileScanner';
import {
  readFileAsUint8Array,
  writeUint8ArrayToFile,
} from '../../src/services/documentCreator';
import { useDocumentStore } from '../../src/store/useDocumentStore';
import { showDialog } from '../../src/store/useDialogStore';
import { getTheme } from '../../src/theme/colors';
import { uint8ArrayToBase64 } from '../../src/utils/base64';
import { PDFJS_SCRIPT, PDFJS_WORKER_SCRIPT } from '../../src/viewers/pdfjsInline';
import { RenameModal } from '../../src/components/RenameModal';

async function readBase64Safely(uri: string): Promise<string> {
  try {
    return await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
  } catch {
    const res = await fetch(uri);
    const buf = await res.arrayBuffer();
    return uint8ArrayToBase64(new Uint8Array(buf));
  }
}

export default function PdfOrganizerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const darkMode = useDocumentStore((s) => s.darkMode);
  const refreshDocuments = useDocumentStore((s) => s.refreshDocuments);
  const renameDoc = useDocumentStore((s) => s.renameDoc);
  const theme = getTheme(darkMode);

  const webViewRef = useRef<WebView<WebViewProps> | null>(null);
  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const [renameCreated, setRenameCreated] = useState<DocumentRecord | null>(null);
  const [pdfBase64, setPdfBase64] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Live visual state synced from thumbnail grid
  const [pageOrder, setPageOrder] = useState<number[]>([]);
  const [selectedPages, setSelectedPages] = useState<number[]>([]);

  useEffect(() => {
    let mounted = true;
    async function load() {
      if (!id) return;
      setLoading(true);
      try {
        const record = await getDocumentById(id);
        if (!mounted || !record) return;
        setDoc(record);
        const MAX_ORGANIZER_BYTES = 35 * 1024 * 1024;
        if (record.sizeBytes > MAX_ORGANIZER_BYTES) {
          showDialog(
            'PDF Too Large',
            `PDF Organizer supports files up to 35 MB to keep memory safe (this file is ${(
              record.sizeBytes /
              (1024 * 1024)
            ).toFixed(1)} MB).`
          );
          return;
        }
        const b64 = await readBase64Safely(record.uri);
        if (mounted) setPdfBase64(b64);
      } catch (err) {
        if (mounted) {
          showDialog(
            'Unable to Open PDF',
            err instanceof Error ? err.message : 'Could not load PDF pages'
          );
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void load();
    return () => {
      mounted = false;
    };
  }, [id]);

  const sendPdf = () => {
    if (!pdfBase64 || !webViewRef.current) return;
    webViewRef.current.injectJavaScript(`
      window.loadPdfThumbnails && window.loadPdfThumbnails(${JSON.stringify(pdfBase64)});
      true;
    `);
  };

  useEffect(() => {
    if (pdfBase64) sendPdf();
  }, [pdfBase64]);

  const html = useMemo(
    () => `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, Roboto, sans-serif;
    background: ${darkMode ? '#000000' : '#FFFFFF'};
    color: ${darkMode ? '#FFFFFF' : '#000000'};
    padding: 12px 12px 80px 12px;
  }
  #status {
    text-align: center;
    padding: 40px 16px;
    color: #888;
    font-size: 13px;
  }
  #grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 12px;
  }
  .card {
    background: ${darkMode ? '#0E0E0E' : '#F6F6F6'};
    border: 1.5px solid ${darkMode ? '#262626' : '#DFDFDF'};
    border-radius: 12px;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    transition: border-color 120ms ease;
  }
  .card.selected {
    border-color: ${darkMode ? '#FFFFFF' : '#000000'};
    border-width: 2px;
  }
  .thumb-wrap {
    position: relative;
    background: #FFFFFF;
    border-radius: 6px;
    overflow: hidden;
    min-height: 150px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .thumb-wrap canvas {
    width: 100%;
    height: auto;
    display: block;
  }
  .check-badge {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 24px;
    height: 24px;
    border-radius: 12px;
    background: rgba(0, 0, 0, 0.55);
    border: 1.5px solid #FFFFFF;
    color: #FFFFFF;
    font-size: 12px;
    font-weight: 800;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .card.selected .check-badge {
    background: #000000;
  }
  .controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
  }
  .page-num {
    font-size: 11px;
    font-weight: 800;
    color: ${darkMode ? '#A3A3A3' : '#555555'};
  }
  .btn-group {
    display: flex;
    gap: 4px;
  }
  button {
    border: 1px solid ${darkMode ? '#2E2E2E' : '#D4D4D4'};
    background: ${darkMode ? '#1A1A1A' : '#FFFFFF'};
    color: ${darkMode ? '#FFFFFF' : '#000000'};
    border-radius: 6px;
    width: 28px;
    height: 26px;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
  }
</style>
</head>
<body>
  <div id="status">Loading page thumbnails…</div>
  <div id="grid"></div>
  <script>${PDFJS_WORKER_SCRIPT}</script>
  <script>${PDFJS_SCRIPT}</script>
  <script>
    (function() {
      var grid = document.getElementById('grid');
      var statusEl = document.getElementById('status');
      var state = { items: [] }; // { origPage: number, selected: boolean, dataUrl: string }

      function post(msg) {
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify(msg));
        }
      }

      function syncToRN() {
        post({
          type: 'state',
          order: state.items.map(function(i) { return i.origPage; }),
          selected: state.items.filter(function(i) { return i.selected; }).map(function(i) { return i.origPage; })
        });
      }

      function renderGrid() {
        grid.innerHTML = '';
        state.items.forEach(function(item, idx) {
          var card = document.createElement('div');
          card.className = 'card' + (item.selected ? ' selected' : '');

          var thumb = document.createElement('div');
          thumb.className = 'thumb-wrap';
          thumb.onclick = function() {
            item.selected = !item.selected;
            renderGrid();
            syncToRN();
          };

          if (item.dataUrl) {
            var img = document.createElement('img');
            img.src = item.dataUrl;
            img.style.width = '100%';
            img.style.display = 'block';
            thumb.appendChild(img);
          }

          var badge = document.createElement('div');
          badge.className = 'check-badge';
          badge.textContent = item.selected ? '✓' : '';
          thumb.appendChild(badge);
          card.appendChild(thumb);

          var ctrl = document.createElement('div');
          ctrl.className = 'controls';

          var num = document.createElement('span');
          num.className = 'page-num';
          num.textContent = 'P' + (idx + 1);
          ctrl.appendChild(num);

          var btns = document.createElement('div');
          btns.className = 'btn-group';

          var leftBtn = document.createElement('button');
          leftBtn.textContent = '←';
          leftBtn.disabled = idx === 0;
          leftBtn.style.opacity = idx === 0 ? '0.3' : '1';
          leftBtn.onclick = function(e) {
            e.stopPropagation();
            if (idx === 0) return;
            var tmp = state.items[idx - 1];
            state.items[idx - 1] = state.items[idx];
            state.items[idx] = tmp;
            renderGrid();
            syncToRN();
          };

          var rightBtn = document.createElement('button');
          rightBtn.textContent = '→';
          rightBtn.disabled = idx === state.items.length - 1;
          rightBtn.style.opacity = idx === state.items.length - 1 ? '0.3' : '1';
          rightBtn.onclick = function(e) {
            e.stopPropagation();
            if (idx >= state.items.length - 1) return;
            var tmp = state.items[idx + 1];
            state.items[idx + 1] = state.items[idx];
            state.items[idx] = tmp;
            renderGrid();
            syncToRN();
          };

          var delBtn = document.createElement('button');
          delBtn.textContent = '×';
          delBtn.disabled = state.items.length <= 1;
          delBtn.style.opacity = state.items.length <= 1 ? '0.3' : '1';
          delBtn.onclick = function(e) {
            e.stopPropagation();
            if (state.items.length <= 1) return;
            state.items.splice(idx, 1);
            renderGrid();
            syncToRN();
          };

          btns.appendChild(leftBtn);
          btns.appendChild(rightBtn);
          btns.appendChild(delBtn);
          ctrl.appendChild(btns);
          card.appendChild(ctrl);
          grid.appendChild(card);
        });
      }

      function base64ToBytes(b64) {
        var bin = atob(b64);
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
      }

      window.loadPdfThumbnails = async function(b64) {
        try {
          var bytes = base64ToBytes(b64);
          var pdf = await pdfjsLib.getDocument({
            data: bytes,
            disableWorker: true,
            useSystemFonts: true,
            isEvalSupported: false
          }).promise;

          var total = pdf.numPages;
          statusEl.style.display = 'none';
          state.items = [];
          for (var n = 1; n <= total; n++) {
            state.items.push({ origPage: n, selected: false, dataUrl: '' });
          }
          renderGrid();
          syncToRN();

          // Render thumbnails serially and match by origPage so reordering/deleting mid-render is safe
          var offCanvas = document.createElement('canvas');
          for (var i = 0; i < total; i++) {
            var pageNum = i + 1;
            var targetItem = state.items.find(function(it) { return it.origPage === pageNum; });
            if (!targetItem) continue;
            var page = await pdf.getPage(pageNum);
            var vp1 = page.getViewport({ scale: 1 });
            var scale = 260 / vp1.width;
            var vp = page.getViewport({ scale: scale });
            offCanvas.width = Math.floor(vp.width);
            offCanvas.height = Math.floor(vp.height);
            var ctx = offCanvas.getContext('2d', { alpha: false });
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, offCanvas.width, offCanvas.height);
            await page.render({ canvasContext: ctx, viewport: vp, intent: 'display' }).promise;
            var liveItem = state.items.find(function(it) { return it.origPage === pageNum; });
            if (liveItem) {
              liveItem.dataUrl = offCanvas.toDataURL('image/jpeg', 0.72);
            }
            if ((i + 1) % 4 === 0 || i === total - 1) {
              renderGrid();
            }
          }
          renderGrid();
          offCanvas.width = 0;
          offCanvas.height = 0;
        } catch (err) {
          statusEl.style.display = 'block';
          statusEl.textContent = 'Failed to load PDF pages: ' + (err && err.message ? err.message : String(err));
        }
      };

      post({ type: 'ready' });
    })();
  </script>
</body>
</html>`,
    [darkMode]
  );

  const savePages = async (pagesToSave: number[], suffix: string) => {
    if (!doc || pagesToSave.length === 0) return;
    setSaving(true);
    try {
      const { extractPdfPages } = await import('../../src/engines/pdfEngine');
      const bytes = await readFileAsUint8Array(doc.uri);
      const outBytes = await extractPdfPages(bytes, pagesToSave);

      await ensureAppDirectories();
      const base = cleanTitleWithoutExt(doc.displayName).replace(/[/\\:*?"<>|#%]/g, '_');
      const fileName = `${base}_${suffix}.pdf`;
      const destUri = `${APP_DIRS.created}${Date.now()}_${encodeURIComponent(fileName)}`;
      await writeUint8ArrayToFile(destUri, outBytes);

      const meta = categorizeFile(fileName);
      const created = await upsertDocument({
        uri: destUri,
        displayName: cleanDisplayName(fileName),
        extension: meta.extension,
        category: meta.category,
        mimeType: meta.mimeType,
        sizeBytes: outBytes.length,
        modifiedAt: Date.now(),
        lastOpenedAt: Date.now(),
        sourceFolder: 'Edits',
        contentHash: null,
        extractedPreview: null,
      });
      await refreshDocuments();

      showDialog(
        'Saved to Exports',
        `Created "${cleanTitleWithoutExt(created.displayName)}" (${pagesToSave.length} ${
          pagesToSave.length === 1 ? 'page' : 'pages'
        }).`,
        [
          {
            text: 'Rename',
            style: 'cancel',
            onPress: () => setRenameCreated(created),
          },
          {
            text: 'Open PDF',
            onPress: () => router.replace(`/viewer/${created.id}`),
          },
        ]
      );
    } catch (err) {
      showDialog('Error', err instanceof Error ? err.message : 'Unable to save PDF');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top', 'bottom']}>
      {/* Top Bar */}
      <View style={[styles.topBar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={20} color={theme.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: theme.text, fontSize: 15, fontWeight: '800' }}>
            Organize Pages
          </Text>
          <Text numberOfLines={1} style={{ color: theme.textMuted, fontSize: 11 }}>
            Tap pages to select · Use ← → to reorder · × to remove
          </Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.accent} />
        </View>
      ) : (
        <WebView
          ref={webViewRef}
          originWhitelist={['*']}
          source={{ html }}
          javaScriptEnabled
          style={{ flex: 1, backgroundColor: theme.bg }}
          onMessage={(event: WebViewMessageEvent) => {
            try {
              const msg = JSON.parse(event.nativeEvent.data) as {
                type: string;
                order?: number[];
                selected?: number[];
              };
              if (msg.type === 'ready') {
                sendPdf();
              } else if (msg.type === 'state') {
                if (msg.order) setPageOrder(msg.order);
                if (msg.selected) setSelectedPages(msg.selected);
              }
            } catch {
              // Ignore non-JSON
            }
          }}
        />
      )}

      {/* Bottom Action Bar */}
      <View style={[styles.footer, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <TouchableOpacity
          disabled={saving || selectedPages.length === 0}
          onPress={() => void savePages(selectedPages, 'extracted')}
          style={[
            styles.footerBtn,
            {
              backgroundColor: theme.surfaceAlt,
              borderColor: theme.border,
              opacity: selectedPages.length === 0 ? 0.45 : 1,
            },
          ]}
        >
          <Scissors size={15} color={theme.text} />
          <Text style={{ color: theme.text, fontSize: 13, fontWeight: '700' }}>
            Extract ({selectedPages.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          disabled={saving || pageOrder.length === 0}
          onPress={() => void savePages(pageOrder, 'reordered')}
          style={[
            styles.footerBtn,
            {
              backgroundColor: theme.accent,
              borderColor: theme.accent,
              opacity: pageOrder.length === 0 ? 0.45 : 1,
            },
          ]}
        >
          {saving ? (
            <ActivityIndicator size="small" color={theme.accentText} />
          ) : (
            <>
              <Check size={15} color={theme.accentText} />
              <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: '700' }}>
                Save Order ({pageOrder.length})
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      <RenameModal
        visible={Boolean(renameCreated)}
        initialName={renameCreated ? cleanTitleWithoutExt(renameCreated.displayName) : ''}
        extension={renameCreated?.extension ?? 'pdf'}
        title="Rename Exported PDF"
        theme={theme}
        onClose={() => {
          const target = renameCreated;
          setRenameCreated(null);
          if (target) router.replace(`/viewer/${target.id}`);
        }}
        onSave={async (finalName) => {
          if (!renameCreated) return;
          const targetId = renameCreated.id;
          await renameDoc(targetId, finalName);
          setRenameCreated(null);
          router.replace(`/viewer/${targetId}`);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  backBtn: { padding: 6 },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  footerBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
});
