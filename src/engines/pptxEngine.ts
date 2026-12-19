import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import PptxGenJS from 'pptxgenjs';
import { base64ToUint8Array } from '../utils/base64';

export interface SlideParagraph {
  text: string;
  fontSizePt?: number;
  bold?: boolean;
  color?: string;
  align?: 'left' | 'center' | 'right';
}

export type SlideElement =
  | {
      kind: 'shape';
      xPct: number;
      yPct: number;
      wPct: number;
      hPct: number;
      fillColor?: string;
      paragraphs: SlideParagraph[];
    }
  | {
      kind: 'image';
      xPct: number;
      yPct: number;
      wPct: number;
      hPct: number;
      dataUri: string;
    }
  | {
      kind: 'table';
      xPct: number;
      yPct: number;
      wPct: number;
      hPct: number;
      rows: string[][];
    };

export interface SlideModel {
  index: number;
  title: string;
  bullets: string[];
  images?: string[];
  elements?: SlideElement[];
  aspectRatio?: number; // width / height (e.g. 16/9 = 1.777)
  notes: string;
  backgroundColor?: string;
}

export interface PptxParseResult {
  slides: SlideModel[];
  error?: string;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
});

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val == null) return [];
  return Array.isArray(val) ? val : [val];
}

function collectTextNodes(node: unknown, out: string[]): void {
  if (node == null) return;
  if (typeof node === 'string' || typeof node === 'number') {
    const text = String(node).trim();
    if (text) out.push(text);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectTextNodes(item, out);
    return;
  }
  if (typeof node === 'object') {
    const record = node as Record<string, unknown>;
    if ('t' in record) collectTextNodes(record.t, out);
    if ('p' in record) {
      for (const p of asArray(record.p)) {
        const lineParts: string[] = [];
        collectTextNodes(p, lineParts);
        const joined = lineParts.join(' ').trim();
        if (joined) out.push(joined);
      }
      return;
    }
    for (const [key, val] of Object.entries(record)) {
      if (key === 't' || key === 'p' || key.startsWith('@_')) continue;
      collectTextNodes(val, out);
    }
  }
}

function extractHexColor(fillNode: unknown): string | undefined {
  if (!fillNode || typeof fillNode !== 'object') return undefined;
  const rec = fillNode as Record<string, unknown>;
  const solid = (rec.solidFill ?? rec) as Record<string, unknown> | undefined;
  if (!solid || typeof solid !== 'object') return undefined;
  const srgb = solid.srgbClr as Record<string, unknown> | undefined;
  if (srgb && typeof srgb['@_val'] === 'string') {
    return `#${srgb['@_val']}`;
  }
  return undefined;
}

function extractBoxPct(
  xfrmNode: unknown,
  slideW: number,
  slideH: number
): { xPct: number; yPct: number; wPct: number; hPct: number } | null {
  if (!xfrmNode || typeof xfrmNode !== 'object') return null;
  const xfrm = xfrmNode as Record<string, unknown>;
  const off = xfrm.off as Record<string, unknown> | undefined;
  const ext = xfrm.ext as Record<string, unknown> | undefined;
  if (!off || !ext) return null;

  const x = Number(off['@_x'] ?? 0);
  const y = Number(off['@_y'] ?? 0);
  const cx = Number(ext['@_cx'] ?? 0);
  const cy = Number(ext['@_cy'] ?? 0);
  if (cx <= 0 || cy <= 0) return null;

  return {
    xPct: Math.max(0, Math.min(98, (x / slideW) * 100)),
    yPct: Math.max(0, Math.min(98, (y / slideH) * 100)),
    wPct: Math.max(2, Math.min(100, (cx / slideW) * 100)),
    hPct: Math.max(2, Math.min(100, (cy / slideH) * 100)),
  };
}

function extractParagraphs(txBody: unknown): SlideParagraph[] {
  if (!txBody || typeof txBody !== 'object') return [];
  const rec = txBody as Record<string, unknown>;
  const paragraphs: SlideParagraph[] = [];

  for (const pNode of asArray(rec.p as Record<string, unknown> | Record<string, unknown>[])) {
    if (!pNode || typeof pNode !== 'object') continue;
    const pPr = pNode.pPr as Record<string, unknown> | undefined;
    const algnRaw = pPr?.['@_algn'];
    const align: 'left' | 'center' | 'right' =
      algnRaw === 'ctr' ? 'center' : algnRaw === 'r' ? 'right' : 'left';

    const runs = asArray(pNode.r as Record<string, unknown> | Record<string, unknown>[]);
    const parts: string[] = [];
    let fontSizePt: number | undefined;
    let bold = false;
    let color: string | undefined;

    for (const r of runs) {
      if (!r || typeof r !== 'object') continue;
      if (r.t != null) parts.push(String(r.t));
      const rPr = r.rPr as Record<string, unknown> | undefined;
      if (rPr) {
        if (!fontSizePt && rPr['@_sz']) {
          fontSizePt = Number(rPr['@_sz']) / 100;
        }
        if (rPr['@_b'] === '1' || rPr['@_b'] === true) bold = true;
        if (!color) color = extractHexColor(rPr);
      }
    }

    const joined = parts.join('').trim();
    if (joined) {
      paragraphs.push({ text: joined, fontSizePt, bold, color, align });
    }
  }
  return paragraphs;
}

/**
 * Parses a .pptx OOXML archive offline into positioned 16:9 slide elements
 * (shapes, text boxes with styles, positioned images, tables) + speaker notes.
 */
export async function parsePptxBytes(bytes: Uint8Array): Promise<PptxParseResult> {
  try {
    const zip = await JSZip.loadAsync(bytes);

    // 1. Read exact slide canvas size from ppt/presentation.xml (default 16:9)
    let slideW = 12192000;
    let slideH = 6858000;
    if (zip.files['ppt/presentation.xml']) {
      try {
        const presXml = await zip.files['ppt/presentation.xml'].async('string');
        const pres = xmlParser.parse(presXml) as {
          presentation?: { sldSz?: { '@_cx'?: string; '@_cy'?: string } };
        };
        const cx = Number(pres?.presentation?.sldSz?.['@_cx']);
        const cy = Number(pres?.presentation?.sldSz?.['@_cy']);
        if (cx > 0 && cy > 0) {
          slideW = cx;
          slideH = cy;
        }
      } catch {
        // Keep 16:9 default
      }
    }
    const aspectRatio = slideW / slideH;

    const slidePaths = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const numA = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
        const numB = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
        return numA - numB;
      });

    if (slidePaths.length === 0) {
      return { slides: [], error: 'No slides found inside PPTX archive' };
    }

    const slides: SlideModel[] = [];

    for (let i = 0; i < slidePaths.length; i++) {
      const slidePath = slidePaths[i];
      const slideNum = parseInt(slidePath.match(/slide(\d+)\.xml/i)?.[1] || String(i + 1), 10);
      const xml = await zip.files[slidePath].async('string');
      const parsed = xmlParser.parse(xml) as { sld?: Record<string, unknown> };

      // Build rId -> dataUri map for this slide's relationships
      const relImageMap: Record<string, string> = {};
      const allSlideImages: string[] = [];
      const relsPath = `ppt/slides/_rels/slide${slideNum}.xml.rels`;
      if (zip.files[relsPath]) {
        try {
          const relsXml = await zip.files[relsPath].async('string');
          const relsParsed = xmlParser.parse(relsXml) as {
            Relationships?: {
              Relationship?:
                | { '@_Id'?: string; '@_Type'?: string; '@_Target'?: string }
                | { '@_Id'?: string; '@_Type'?: string; '@_Target'?: string }[];
            };
          };
          for (const rel of asArray(relsParsed?.Relationships?.Relationship)) {
            const id = rel['@_Id'] || '';
            const target = rel['@_Target'] || '';
            const type = rel['@_Type'] || '';
            if (!type.includes('image') && !target.includes('media/')) continue;

            const normalized = target.replace(/^\.\.\//, 'ppt/').replace(/^\//, '');
            const fileName = target.split('/').pop() || '';
            const resolvedPath = zip.files[normalized]
              ? normalized
              : `ppt/media/${fileName}`;
            const mediaEntry = zip.files[resolvedPath];
            if (!mediaEntry) continue;

            const ext = (resolvedPath.split('.').pop() || 'png').toLowerCase();
            if (!['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) continue;
            const mime =
              ext === 'jpg' || ext === 'jpeg'
                ? 'image/jpeg'
                : ext === 'svg'
                ? 'image/svg+xml'
                : `image/${ext}`;
            const dataUri = `data:${mime};base64,${await mediaEntry.async('base64')}`;
            if (id) relImageMap[id] = dataUri;
            allSlideImages.push(dataUri);
          }
        } catch {
          // Ignore malformed rels
        }
      }

      const cSld = parsed?.sld?.cSld as Record<string, unknown> | undefined;
      const bgColor =
        extractHexColor((cSld?.bg as Record<string, unknown> | undefined)?.bgPr) || '#FFFFFF';

      const elements: SlideElement[] = [];

      const walkShapeTree = (tree: Record<string, unknown> | undefined) => {
        if (!tree || typeof tree !== 'object') return;

        // Shapes & Text boxes
        for (const sp of asArray(tree.sp as Record<string, unknown> | Record<string, unknown>[])) {
          if (!sp || typeof sp !== 'object') continue;
          const spPr = sp.spPr as Record<string, unknown> | undefined;
          const box = extractBoxPct(spPr?.xfrm, slideW, slideH);
          const paragraphs = extractParagraphs(sp.txBody);
          const fillColor = extractHexColor(spPr);
          if (box && (paragraphs.length > 0 || fillColor)) {
            elements.push({
              kind: 'shape',
              ...box,
              fillColor,
              paragraphs,
            });
          }
        }

        // Positioned Pictures
        for (const pic of asArray(tree.pic as Record<string, unknown> | Record<string, unknown>[])) {
          if (!pic || typeof pic !== 'object') continue;
          const spPr = pic.spPr as Record<string, unknown> | undefined;
          const box = extractBoxPct(spPr?.xfrm, slideW, slideH);
          const blipFill = pic.blipFill as Record<string, unknown> | undefined;
          const blip = blipFill?.blip as Record<string, unknown> | undefined;
          const embedId = String(blip?.['@_embed'] ?? '');
          const dataUri = relImageMap[embedId];
          if (box && dataUri) {
            elements.push({
              kind: 'image',
              ...box,
              dataUri,
            });
          }
        }

        // Tables inside graphicFrame
        for (const gf of asArray(
          tree.graphicFrame as Record<string, unknown> | Record<string, unknown>[]
        )) {
          if (!gf || typeof gf !== 'object') continue;
          const box = extractBoxPct(gf.xfrm, slideW, slideH);
          const graphic = gf.graphic as Record<string, unknown> | undefined;
          const graphicData = graphic?.graphicData as Record<string, unknown> | undefined;
          const tbl = graphicData?.tbl as Record<string, unknown> | undefined;
          if (box && tbl) {
            const rows: string[][] = [];
            for (const tr of asArray(tbl.tr as Record<string, unknown> | Record<string, unknown>[])) {
              const cells: string[] = [];
              for (const tc of asArray(tr?.tc as Record<string, unknown> | Record<string, unknown>[])) {
                const cellLines: string[] = [];
                collectTextNodes(tc?.txBody, cellLines);
                cells.push(cellLines.join(' ').trim());
              }
              if (cells.length > 0) rows.push(cells);
            }
            if (rows.length > 0) {
              elements.push({ kind: 'table', ...box, rows });
            }
          }
        }

        // Recurse into grouped shapes (<p:grpSp>)
        for (const grp of asArray(tree.grpSp as Record<string, unknown> | Record<string, unknown>[])) {
          walkShapeTree(grp);
        }
      };

      walkShapeTree(cSld?.spTree as Record<string, unknown> | undefined);

      // Fallback plain text lines (for Edit Mode & slides with non-positioned placeholders)
      const lines: string[] = [];
      collectTextNodes(parsed, lines);
      const cleanLines = lines.filter((line, idx) => idx === 0 || line !== lines[idx - 1]);
      const title = cleanLines[0] || `Slide ${i + 1}`;
      const bullets = cleanLines.slice(1);

      let notes = '';
      const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
      if (zip.files[notesPath]) {
        const notesXml = await zip.files[notesPath].async('string');
        const notesParsed = xmlParser.parse(notesXml);
        const noteLines: string[] = [];
        collectTextNodes(notesParsed, noteLines);
        notes = noteLines.join('\n').trim();
      }

      slides.push({
        index: i,
        title,
        bullets,
        images: allSlideImages,
        elements,
        aspectRatio,
        notes,
        backgroundColor: bgColor,
      });
    }

    return { slides };
  } catch (err) {
    return {
      slides: [],
      error:
        err instanceof Error
          ? err.message
          : 'Failed to parse PPTX presentation (file may be corrupted)',
    };
  }
}

/**
 * Generates a valid .pptx presentation offline from SlideModel[].
 */
export async function createPptxBytes(
  slides: SlideModel[],
  deckTitle = 'Presentation'
): Promise<Uint8Array> {
  const pptx = new PptxGenJS();
  pptx.title = deckTitle;
  pptx.author = 'Folio';
  pptx.layout = 'LAYOUT_16x9';

  const safeSlides =
    slides.length > 0
      ? slides
      : [{ index: 0, title: deckTitle, bullets: ['Created offline with Folio'], notes: '' }];

  for (const s of safeSlides) {
    const slide = pptx.addSlide();
    if (s.backgroundColor) {
      slide.background = { color: s.backgroundColor.replace('#', '') };
    }

    slide.addText(s.title || 'Untitled Slide', {
      x: 0.6,
      y: 0.5,
      w: 8.8,
      h: 0.9,
      fontSize: 28,
      bold: true,
      color: '1E293B',
    });

    if (s.bullets.length > 0) {
      slide.addText(
        s.bullets.map((text) => ({
          text,
          options: { bullet: true, breakLine: true },
        })),
        {
          x: 0.7,
          y: 1.6,
          w: 8.6,
          h: 3.6,
          fontSize: 18,
          color: '334155',
          valign: 'top',
        }
      );
    }

    if (s.notes) {
      slide.addNotes(s.notes);
    }
  }

  const base64 = (await pptx.write({ outputType: 'base64' })) as string;
  return base64ToUint8Array(base64);
}
