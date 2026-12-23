import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { Href, useRouter } from 'expo-router';
import { WebView, WebViewMessageEvent, WebViewProps } from 'react-native-webview';
import { LayoutGrid, StickyNote } from 'lucide-react-native';
import { DocumentRecord } from '../types/document';
import { ThemeColors } from '../theme/colors';
import { annotatePdfPage } from '../engines/pdfEngine';
import {
  normalizeLocalFileUri,
  readFileAsUint8Array,
  saveBinaryDocument,
  writeUint8ArrayToFile,
} from '../services/documentCreator';
import { isManagedAppFile } from '../services/fileScanner';
import { updateDocumentFileMeta } from '../db/repository';
import { uint8ArrayToBase64 } from '../utils/base64';
import { PDFJS_SCRIPT, PDFJS_WORKER_SCRIPT } from './pdfjsInline';
import { PDFJS_STANDARD_FONTS } from './pdfjsStandardFonts';
import { useDocumentStore } from '../store/useDocumentStore';
import { showDialog } from '../store/useDialogStore';
import { formatFileSize } from '../services/fileCategorizer';

const MAX_SAFE_PDF_BYTES = 40 * 1024 * 1024; // 40 MB guard

interface Props {
  document: DocumentRecord;
  theme: ThemeColors;
  isEditing: boolean;
  onSaved?: () => void;
}

async function readPdfBase64Safely(uri: string): Promise<string> {
  const candidates = uri.startsWith('file://')
    ? Array.from(new Set([uri, normalizeLocalFileUri(uri)]))
    : [uri];

  let lastErr: unknown = null;
  for (const candidate of candidates) {
    try {
      return await FileSystem.readAsStringAsync(candidate, {
        encoding: FileSystem.EncodingType.Base64,
      });
    } catch (err) {
      lastErr = err;
    }
  }

  try {
    const res = await fetch(uri);
    const buf = await res.arrayBuffer();
    return uint8ArrayToBase64(new Uint8Array(buf));
  } catch {
    throw lastErr instanceof Error ? lastErr : new Error('Could not read PDF file');
  }
}

export function PdfViewer({ document, theme, isEditing, onSaved }: Props) {
  const router = useRouter();
  const pdfQuality = useDocumentStore((s) => s.pdfQuality);
  const webViewRef = useRef<WebView<WebViewProps> | null>(null);
  const [pdfBase64, setPdfBase64] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [largeFileConfirmed, setLargeFileConfirmed] = useState(false);
  const [oversizedBytes, setOversizedBytes] = useState<number | null>(null);
  const [pageInfo, setPageInfo] = useState<{ current: number; total: number } | null>(null);

  const maxDpr = pdfQuality === 'eco' ? 1.75 : pdfQuality === 'sharp' ? 3.25 : 2.6;

  // Edit tools state
  const [noteText, setNoteText] = useState('');
  const [pageSpec, setPageSpec] = useState('1');
  const [busy, setBusy] = useState(false);

  const loadPdf = async (forceLarge = false) => {
    setLoading(true);
    setRenderError(null);
    try {
      if (!forceLarge && !largeFileConfirmed) {
        try {
          const info = await FileSystem.getInfoAsync(document.uri);
          const size = info.exists && 'size' in info ? info.size : document.sizeBytes;
          if (size > MAX_SAFE_PDF_BYTES) {
            setOversizedBytes(size);
            setLoading(false);
            return;
          }
        } catch {
          // Proceed if size cannot be inspected
        }
      }
      setOversizedBytes(null);
      const b64 = await readPdfBase64Safely(document.uri);
      setPdfBase64(b64);
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : 'Could not open PDF');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPdf(false);
  }, [document.uri]);

  // Send PDF bytes to WebView once loaded
  const sendPdfToWebView = () => {
    if (!pdfBase64 || !webViewRef.current) return;
    webViewRef.current.injectJavaScript(`
      window.renderPdfBase64 && window.renderPdfBase64(${JSON.stringify(pdfBase64)}, ${maxDpr});
      true;
    `);
  };

  useEffect(() => {
    if (pdfBase64) {
      sendPdfToWebView();
    }
  }, [pdfBase64, maxDpr]);

  const viewerHtml = useMemo(
    () => `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=5.0, user-scalable=yes" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    min-height: 100%;
    background: #1A1D24;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
  }
  #pages {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 8px 6px 40px 6px;
    gap: 10px;
  }
  .page-wrap {
    width: 100%;
    background: #FFFFFF;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
    border-radius: 2px;
    overflow: hidden;
  }
  canvas {
    display: block;
    width: 100%;
    height: auto;
  }
  #status {
    color: #94A3B8;
    font-family: -apple-system, Roboto, sans-serif;
    font-size: 13px;
    text-align: center;
    padding: 40px 16px;
  }
</style>
</head>
<body>
  <div id="status">Opening PDF…</div>
  <div id="pages"></div>
  <script>
    (function() {
      var STANDARD_FONTS = ${JSON.stringify(PDFJS_STANDARD_FONTS)};
      var FONT_PREFIX = 'https://folio.local/standard_fonts/';

      function b64ToUint8(b64) {
        var bin = atob(b64);
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
      }

      // Serve all 14 pdf.js standard fonts 100% offline from memory
      var origFetch = window.fetch;
      window.fetch = function(input, init) {
        var url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        if (url.indexOf(FONT_PREFIX) === 0) {
          var name = url.slice(FONT_PREFIX.length);
          var b64 = STANDARD_FONTS[name];
          if (b64) {
            var bytes = b64ToUint8(b64);
            return Promise.resolve(new Response(bytes.buffer, { status: 200 }));
          }
          return Promise.resolve(new Response(new ArrayBuffer(0), { status: 404 }));
        }
        return origFetch ? origFetch.apply(window, arguments) : Promise.reject(new Error('offline'));
      };
    })();
  </script>
  <script>${PDFJS_WORKER_SCRIPT}</script>
  <script>${PDFJS_SCRIPT}</script>
  <script>
    (function() {
      var pagesEl = document.getElementById('pages');
      var statusEl = document.getElementById('status');

      function post(msg) {
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify(msg));
        }
      }

      function base64ToBytes(b64) {
        var bin = atob(b64);
        var len = bin.length;
        var out = new Uint8Array(len);
        for (var i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
        return out;
      }

      window.renderPdfBase64 = async function(b64, maxDpr) {
        try {
          if (window.__folioObserver) {
            window.__folioObserver.disconnect();
            window.__folioObserver = null;
          }
          if (window.__folioScrollHandler) {
            window.removeEventListener('scroll', window.__folioScrollHandler);
            window.__folioScrollHandler = null;
          }
          pagesEl.innerHTML = '';
          statusEl.style.display = 'block';
          statusEl.textContent = 'Rendering…';

          var bytes = base64ToBytes(b64);
          var loadingTask = pdfjsLib.getDocument({
            data: bytes,
            disableWorker: true,
            standardFontDataUrl: 'https://folio.local/standard_fonts/',
            useSystemFonts: true,
            disableFontFace: false,
            fontExtraProperties: true,
            isEvalSupported: false
          });
          var pdf = await loadingTask.promise;
          var total = pdf.numPages;
          statusEl.style.display = 'none';
          post({ type: 'loaded', total: total });

          var containerWidth = Math.max(window.innerWidth - 12, 300);
          var dpr = Math.min(Math.max(window.devicePixelRatio || 2.5, 2.0), maxDpr || 2.6);

          // Measure page 1 for crisp placeholder sizing
          var firstPage = await pdf.getPage(1);
          var firstVp = firstPage.getViewport({ scale: 1 });
          var estHeight = Math.round((containerWidth / firstVp.width) * firstVp.height);

          var renderedPages = new Set();
          var queuedPages = new Set();
          var renderChain = Promise.resolve();

          function enqueuePageRender(wrap, num) {
            if (renderedPages.has(num) || queuedPages.has(num)) return;
            queuedPages.add(num);
            renderChain = renderChain.then(async function() {
              if (!queuedPages.has(num) || renderedPages.has(num)) return;
              try {
                var page = await pdf.getPage(num);
                var baseVp = page.getViewport({ scale: 1 });
                var cssScale = containerWidth / baseVp.width;
                var cssHeight = Math.round(baseVp.height * cssScale);
                var renderVp = page.getViewport({ scale: cssScale * dpr });
                wrap.style.minHeight = cssHeight + 'px';

                var canvas = wrap.querySelector('canvas');
                if (!canvas) {
                  canvas = document.createElement('canvas');
                  wrap.appendChild(canvas);
                }
                canvas.width = Math.floor(renderVp.width);
                canvas.height = Math.floor(renderVp.height);
                canvas.style.width = containerWidth + 'px';
                canvas.style.height = cssHeight + 'px';
                var ctx = canvas.getContext('2d', { alpha: false });
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                await page.render({ canvasContext: ctx, viewport: renderVp, intent: 'display' }).promise;
                renderedPages.add(num);
              } catch (e) {
                // Keep queue alive even if one page has a malformed stream
              } finally {
                queuedPages.delete(num);
              }
            });
          }

          function releasePageCanvas(wrap, num) {
            queuedPages.delete(num);
            if (!renderedPages.has(num)) return;
            var canvas = wrap.querySelector('canvas');
            if (canvas) {
              canvas.width = 0;
              canvas.height = 0;
              canvas.remove();
            }
            renderedPages.delete(num);
          }

          // Create lightweight page placeholders
          var wraps = [];
          for (var num = 1; num <= total; num++) {
            var wrap = document.createElement('div');
            wrap.className = 'page-wrap';
            wrap.dataset.page = String(num);
            wrap.style.minHeight = estHeight + 'px';
            pagesEl.appendChild(wrap);
            wraps.push(wrap);
          }

          // Viewport-lazy serial rendering + offscreen canvas recycling
          if (typeof IntersectionObserver !== 'undefined') {
            var observer = new IntersectionObserver(function(entries) {
              entries.forEach(function(entry) {
                var pNum = parseInt(entry.target.dataset.page, 10);
                if (entry.isIntersecting) {
                  enqueuePageRender(entry.target, pNum);
                } else {
                  releasePageCanvas(entry.target, pNum);
                }
              });
            }, { rootMargin: '600px 0px' });

            wraps.forEach(function(w) { observer.observe(w); });
            window.__folioObserver = observer;
          } else {
            for (var k = 0; k < Math.min(total, 15); k++) {
              enqueuePageRender(wraps[k], k + 1);
            }
          }

          window.__folioScrollHandler = function() {
            var mid = window.innerHeight * 0.4;
            for (var i = 0; i < wraps.length; i++) {
              var rect = wraps[i].getBoundingClientRect();
              if (rect.top <= mid && rect.bottom >= mid) {
                post({ type: 'page', current: i + 1, total: total });
                break;
              }
            }
          };
          window.addEventListener('scroll', window.__folioScrollHandler, { passive: true });
        } catch (err) {
          statusEl.style.display = 'block';
          statusEl.textContent = 'Unable to render PDF: ' + (err && err.message ? err.message : String(err));
          post({ type: 'error', message: err && err.message ? err.message : String(err) });
        }
      };

      post({ type: 'ready' });
    })();
  </script>
</body>
</html>`,
    []
  );

  const handleAnnotate = async () => {
    if (!noteText.trim()) {
      showDialog('Note Required', 'Enter a note to add to the page.');
      return;
    }
    setBusy(true);
    try {
      const bytes = await readFileAsUint8Array(document.uri);
      const pageNum = Math.max(1, parseInt(pageSpec, 10) || 1);
      const updated = await annotatePdfPage(bytes, pageNum, noteText.trim());
      if (isManagedAppFile(document.uri)) {
        await writeUint8ArrayToFile(document.uri, updated);
        await updateDocumentFileMeta(document.id, updated.length);
        setNoteText('');
        await loadPdf(true);
      } else {
        const base = document.displayName.replace(/\.[^.]+$/, '');
        const savedCopy = await saveBinaryDocument(
          `${base}_annotated.pdf`,
          updated,
          'application/pdf',
          'Edits'
        );
        setNoteText('');
        showDialog(
          'Saved Annotated Copy',
          `Original external file was preserved. Saved "${savedCopy.displayName}" to Exports.`
        );
      }
      onSaved?.();
    } catch (err) {
      showDialog('Error', err instanceof Error ? err.message : 'Annotation failed');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.accent} />
      </View>
    );
  }

  if (oversizedBytes !== null) {
    return (
      <View style={[styles.center, { backgroundColor: theme.bg, gap: 12 }]}>
        <Text style={{ color: theme.text, fontSize: 16, fontWeight: '700', textAlign: 'center' }}>
          Large PDF ({formatFileSize(oversizedBytes)})
        </Text>
        <Text style={{ color: theme.textMuted, fontSize: 13, textAlign: 'center' }}>
          Opening very large PDFs may use extra memory. Pages will render lazily as you scroll.
        </Text>
        <TouchableOpacity
          onPress={() => {
            setLargeFileConfirmed(true);
            void loadPdf(true);
          }}
          style={[styles.toolBtn, { backgroundColor: theme.accent, paddingHorizontal: 18 }]}
        >
          <Text style={{ color: theme.accentText, fontWeight: '700', fontSize: 13 }}>
            Open Anyway
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (renderError) {
    return (
      <View style={styles.center}>
        <Text style={{ color: theme.danger, fontWeight: '600', textAlign: 'center' }}>
          {renderError}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {isEditing && (
        <View style={[styles.toolsBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <TouchableOpacity
            style={[
              styles.toolBtn,
              { backgroundColor: theme.accent, justifyContent: 'center', marginBottom: 4 },
            ]}
            onPress={() => router.push(`/pdf-organizer/${document.id}` as Href)}
          >
            <LayoutGrid size={14} color={theme.accentText} />
            <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: '700' }}>
              Organize / Reorder / Extract Pages Visually
            </Text>
          </TouchableOpacity>
          <View style={styles.toolRow}>
            <TextInput
              value={pageSpec}
              onChangeText={setPageSpec}
              placeholder="Page #"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { flex: 0.3, color: theme.text, backgroundColor: theme.surfaceAlt }]}
            />
            <TextInput
              value={noteText}
              onChangeText={setNoteText}
              placeholder="Add note on page…"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, backgroundColor: theme.surfaceAlt }]}
            />
            <TouchableOpacity
              style={[styles.toolBtn, { backgroundColor: theme.surfaceAlt }]}
              onPress={handleAnnotate}
              disabled={busy}
            >
              <StickyNote size={14} color={theme.text} />
              <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>Stamp</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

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
            const msg = JSON.parse(event.nativeEvent.data) as {
              type: string;
              current?: number;
              total?: number;
              message?: string;
            };
            if (msg.type === 'ready') {
              sendPdfToWebView();
            } else if (msg.type === 'loaded' && msg.total) {
              setPageInfo({ current: 1, total: msg.total });
            } else if (msg.type === 'page' && msg.current && msg.total) {
              setPageInfo({ current: msg.current, total: msg.total });
            }
          } catch {
            // Ignore non-JSON messages
          }
        }}
      />

      {pageInfo && (
        <View style={styles.pagePill} pointerEvents="none">
          <Text style={styles.pagePillText}>
            {pageInfo.current} / {pageInfo.total}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1A1D24' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  toolsBox: {
    padding: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  toolRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    flex: 1,
    height: 36,
    borderRadius: 8,
    paddingHorizontal: 10,
    fontSize: 13,
  },
  toolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 8,
  },
  pagePill: {
    position: 'absolute',
    bottom: 16,
    alignSelf: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.82)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
  },
  pagePillText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '700',
  },
});
