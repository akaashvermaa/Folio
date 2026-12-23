import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { ChevronLeft, ChevronRight, Plus, Save, Trash2 } from 'lucide-react-native';
import { DocumentRecord } from '../types/document';
import { ThemeColors } from '../theme/colors';
import {
  SlideElement,
  SlideModel,
  createPptxBytes,
  parsePptxBytes,
} from '../engines/pptxEngine';
import {
  readFileAsUint8Array,
  saveBinaryDocument,
} from '../services/documentCreator';
import { showDialog } from '../store/useDialogStore';

interface Props {
  document: DocumentRecord;
  theme: ThemeColors;
  isEditing: boolean;
  onSaved?: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSlideElementHtml(el: SlideElement): string {
  const pos = `left:${el.xPct.toFixed(2)}%;top:${el.yPct.toFixed(2)}%;width:${el.wPct.toFixed(2)}%;height:${el.hPct.toFixed(2)}%;`;

  if (el.kind === 'image') {
    return `<div class="el" style="${pos}"><img src="${el.dataUri}" class="el-img" /></div>`;
  }

  if (el.kind === 'table') {
    const trs = el.rows
      .map(
        (r, rIdx) =>
          `<tr class="${rIdx === 0 ? 'tbl-hdr' : ''}">${r
            .map((c) => `<td>${escapeHtml(c)}</td>`)
            .join('')}</tr>`
      )
      .join('');
    return `<div class="el" style="${pos}overflow:hidden;"><table class="el-tbl">${trs}</table></div>`;
  }

  const bg = el.fillColor ? `background:${el.fillColor};` : '';
  const ps = el.paragraphs
    .map((p) => {
      // Scale PowerPoint pt to responsive slide vw (on 960px virtual 16:9 canvas)
      const px = Math.max(8, Math.min(44, Math.round((p.fontSizePt ?? 16) * 0.56)));
      const weight = p.bold ? '700' : '400';
      const color = p.color ?? '#111111';
      const align = p.align ?? 'left';
      return `<p style="font-size:${px}px;font-weight:${weight};color:${color};text-align:${align};line-height:1.25;margin-bottom:3px;">${escapeHtml(
        p.text
      )}</p>`;
    })
    .join('');

  return `<div class="el el-shape" style="${pos}${bg}">${ps}</div>`;
}

export function PptxViewer({ document, theme, isEditing, onSaved }: Props) {
  const [slides, setSlides] = useState<SlideModel[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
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
        const parsed = await parsePptxBytes(bytes);
        if (!mounted) return;
        if (parsed.error) {
          setError(parsed.error);
        } else {
          setSlides(parsed.slides);
          setCurrentIdx(0);
        }
      } catch (err) {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Unable to open PPTX file');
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

  const currentSlide = slides[currentIdx];

  const updateCurrentSlide = (patch: Partial<SlideModel>) => {
    setSlides((prev) =>
      prev.map((s, idx) => (idx === currentIdx ? { ...s, ...patch } : s))
    );
  };

  const handleAddSlide = () => {
    const next: SlideModel = {
      index: slides.length,
      title: `Slide ${slides.length + 1}`,
      bullets: ['Key point 1'],
      images: [],
      notes: '',
    };
    setSlides((prev) => [...prev, next]);
    setCurrentIdx(slides.length);
  };

  const handleDeleteSlide = () => {
    if (slides.length <= 1) return;
    const filtered = slides.filter((_, idx) => idx !== currentIdx);
    setSlides(filtered);
    setCurrentIdx(Math.max(0, currentIdx - 1));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const bytes = await createPptxBytes(slides, document.displayName);
      const base = document.displayName.replace(/\.[^.]+$/, '');
      const savedCopy = await saveBinaryDocument(
        `${base}_edited.pptx`,
        bytes,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'Edits'
      );
      showDialog(
        'Saved Edited Copy',
        `Saved as "${savedCopy.displayName}" in Exports so your original slide layout stays intact.`
      );
      onSaved?.();
    } catch (err) {
      showDialog('Save Failed', err instanceof Error ? err.message : 'Could not save PPTX');
    } finally {
      setSaving(false);
    }
  };

  // True 16:9 / 4:3 positioned slide deck with real X/Y coordinates, shapes, tables & images + pinch-to-zoom
  const fullDeckHtml = useMemo(() => {
    if (slides.length === 0) return '';
    const slidesHtml = slides
      .map((s, idx) => {
        const ratio = s.aspectRatio && s.aspectRatio > 0.5 ? s.aspectRatio : 16 / 9;
        const padBottomPct = (100 / ratio).toFixed(2);
        const bg = s.backgroundColor || '#FFFFFF';
        const hasPositioned = (s.elements?.length ?? 0) > 0;

        let inner = '';
        if (hasPositioned) {
          inner = (s.elements ?? []).map(renderSlideElementHtml).join('');
        } else {
          const imgs = (s.images ?? [])
            .map((src) => `<img src="${src}" class="fallback-img" />`)
            .join('');
          const bullets = s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('');
          inner = `<div class="fallback">
            <h1>${escapeHtml(s.title)}</h1>
            ${bullets ? `<ul>${bullets}</ul>` : ''}
            ${imgs}
          </div>`;
        }

        const notes = s.notes
          ? `<div class="notes"><strong>Notes:</strong> ${escapeHtml(s.notes)}</div>`
          : '';

        return `<div class="slide-outer">
          <div class="slide-label">Slide ${idx + 1} / ${slides.length}</div>
          <div class="canvas" style="padding-bottom:${padBottomPct}%;background:${bg};">
            <div class="canvas-inner">${inner}</div>
          </div>
          ${notes}
        </div>`;
      })
      .join('');

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=0.5, maximum-scale=5.0, user-scalable=yes" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #1A1D24;
    padding: 10px 8px 40px 8px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .slide-outer {
    width: 100%;
  }
  .slide-label {
    color: #94A3B8;
    font-size: 10px;
    font-weight: 700;
    margin-bottom: 4px;
    padding-left: 2px;
  }
  .canvas {
    position: relative;
    width: 100%;
    border-radius: 4px;
    overflow: hidden;
    box-shadow: 0 3px 12px rgba(0, 0, 0, 0.45);
  }
  .canvas-inner {
    position: absolute;
    inset: 0;
  }
  .el {
    position: absolute;
  }
  .el-shape {
    padding: 3px 5px;
    overflow: hidden;
    word-wrap: break-word;
  }
  .el-img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .el-tbl {
    width: 100%;
    border-collapse: collapse;
    font-size: 9px;
    color: #111111;
    background: #FFFFFF;
  }
  .el-tbl td {
    border: 1px solid #CBD5E1;
    padding: 3px 4px;
  }
  .el-tbl .tbl-hdr td {
    background: #F1F5F9;
    font-weight: 700;
  }
  .fallback {
    padding: 14px;
    color: #111111;
    overflow: auto;
    height: 100%;
  }
  .fallback h1 { font-size: 16px; margin-bottom: 8px; }
  .fallback ul { padding-left: 16px; font-size: 12px; }
  .fallback-img { max-width: 100%; margin-top: 8px; }
  .notes {
    margin-top: 6px;
    background: #FFFFFF;
    color: #334155;
    padding: 8px 10px;
    border-radius: 4px;
    font-size: 11px;
    line-height: 1.4;
  }
</style>
</head>
<body>${slidesHtml}</body>
</html>`;
  }, [slides]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.accent} />
      </View>
    );
  }

  if (error || !currentSlide) {
    return (
      <View style={styles.center}>
        <Text style={{ color: theme.danger, fontWeight: '700', textAlign: 'center' }}>
          {error || 'No slides available'}
        </Text>
      </View>
    );
  }

  if (!isEditing) {
    return (
      <View style={styles.container}>
        <WebView
          originWhitelist={['*']}
          source={{ html: fullDeckHtml }}
          scalesPageToFit
          style={{ flex: 1, backgroundColor: '#1A1D24' }}
        />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      <View style={[styles.editBar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <TouchableOpacity
          style={[styles.smallBtn, { backgroundColor: theme.surfaceAlt }]}
          onPress={handleAddSlide}
        >
          <Plus size={14} color={theme.text} />
          <Text style={{ color: theme.text, fontSize: 12 }}>Add Slide</Text>
        </TouchableOpacity>
        {slides.length > 1 && (
          <TouchableOpacity
            style={[styles.smallBtn, { backgroundColor: theme.surfaceAlt }]}
            onPress={handleDeleteSlide}
          >
            <Trash2 size={14} color={theme.text} />
            <Text style={{ color: theme.text, fontSize: 12 }}>Delete</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.smallBtn, { backgroundColor: theme.accent, marginLeft: 'auto' }]}
          onPress={handleSave}
          disabled={saving}
        >
          <Save size={14} color={theme.accentText} />
          <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
            {saving ? 'Saving…' : 'Save PPTX'}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.slideScroll}>
        <View
          style={[
            styles.slideCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Text style={[styles.label, { color: theme.textMuted, marginTop: 0 }]}>
            Slide Title
          </Text>
          <TextInput
            value={currentSlide.title}
            onChangeText={(title) => updateCurrentSlide({ title })}
            style={[styles.titleInput, { color: theme.text, borderColor: theme.border }]}
            placeholder="Slide Title"
            placeholderTextColor={theme.textMuted}
          />
          <Text style={[styles.label, { color: theme.textMuted }]}>
            Bullet Points (one per line)
          </Text>
          <TextInput
            multiline
            value={currentSlide.bullets.join('\n')}
            onChangeText={(txt) =>
              updateCurrentSlide({
                bullets: txt.split('\n').filter((l) => l.length > 0),
              })
            }
            style={[styles.bulletsInput, { color: theme.text, borderColor: theme.border }]}
            placeholder="Add slide bullet points…"
            placeholderTextColor={theme.textMuted}
          />
          <Text style={[styles.label, { color: theme.textMuted }]}>Speaker Notes</Text>
          <TextInput
            multiline
            value={currentSlide.notes}
            onChangeText={(notes) => updateCurrentSlide({ notes })}
            style={[styles.notesInput, { color: theme.text, borderColor: theme.border }]}
            placeholder="Optional speaker notes…"
            placeholderTextColor={theme.textMuted}
          />
        </View>
      </ScrollView>

      <View style={[styles.navBar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <TouchableOpacity
          disabled={currentIdx === 0}
          onPress={() => setCurrentIdx((i) => Math.max(0, i - 1))}
          style={[styles.navBtn, { opacity: currentIdx === 0 ? 0.35 : 1 }]}
        >
          <ChevronLeft size={20} color={theme.text} />
          <Text style={{ color: theme.text, fontWeight: '600' }}>Prev</Text>
        </TouchableOpacity>
        <Text style={{ color: theme.textMuted, fontWeight: '700' }}>
          {currentIdx + 1} / {slides.length}
        </Text>
        <TouchableOpacity
          disabled={currentIdx >= slides.length - 1}
          onPress={() => setCurrentIdx((i) => Math.min(slides.length - 1, i + 1))}
          style={[styles.navBtn, { opacity: currentIdx >= slides.length - 1 ? 0.35 : 1 }]}
        >
          <Text style={{ color: theme.text, fontWeight: '600' }}>Next</Text>
          <ChevronRight size={20} color={theme.text} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1A1D24' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  editBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderBottomWidth: 1,
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  slideScroll: { padding: 16, flexGrow: 1 },
  slideCard: { borderRadius: 14, borderWidth: 1, padding: 16 },
  label: { fontSize: 12, fontWeight: '600', marginTop: 12, marginBottom: 4 },
  titleInput: {
    fontSize: 17,
    fontWeight: '700',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  bulletsInput: {
    minHeight: 110,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  notesInput: {
    minHeight: 60,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  navBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 6 },
});
