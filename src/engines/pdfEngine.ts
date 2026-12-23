import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';

/**
 * Sanitizes text for PDF StandardFonts (WinAnsi / Latin-1) so symbols like ₹,
 * smart quotes, em-dashes, bullets, or emojis never crash pdf-lib.
 */
export function sanitizeForWinAnsi(input: string): string {
  return input
    .replace(/₹/g, 'Rs.')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-')
    .replace(/…/g, '...')
    .replace(/•/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
}

export interface PdfMetadata {
  pageCount: number;
  title?: string;
  author?: string;
  subject?: string;
  error?: string;
}

/**
 * Loads a PDF for editing/modification and throws a clear error if it is password-protected,
 * preventing silent blank/corrupted output from pdf-lib's ignoreEncryption mode.
 */
async function loadEditablePdf(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
    if (doc.isEncrypted) {
      throw new Error('This PDF is password-protected and cannot be modified offline.');
    }
    return doc;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('encrypt') || msg.toLowerCase().includes('password')) {
      throw new Error('This PDF is password-protected and cannot be modified offline.');
    }
    throw err;
  }
}
export async function inspectPdfBytes(bytes: Uint8Array): Promise<PdfMetadata> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    return {
      pageCount: doc.getPageCount(),
      title: doc.getTitle(),
      author: doc.getAuthor(),
      subject: doc.getSubject(),
    };
  } catch (err) {
    return {
      pageCount: 0,
      error: err instanceof Error ? err.message : 'Invalid or corrupted PDF file',
    };
  }
}

/**
 * Creates a clean multi-page PDF offline from a title and plain text body.
 */
export async function createPdfFromText(
  title: string,
  body: string
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('Folio');

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const margin = 50;
  const maxWidth = pageWidth - margin * 2;
  const lineHeight = 16;

  let page = doc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - margin;

  // Title
  const safeTitle = sanitizeForWinAnsi(title).slice(0, 120) || 'Document';
  page.drawText(safeTitle, {
    x: margin,
    y: cursorY,
    size: 18,
    font: boldFont,
    color: rgb(0.08, 0.12, 0.2),
  });
  cursorY -= 30;

  const paragraphs = sanitizeForWinAnsi(body).split(/\r?\n/);
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      cursorY -= lineHeight;
      if (cursorY < margin) {
        page = doc.addPage([pageWidth, pageHeight]);
        cursorY = pageHeight - margin;
      }
      continue;
    }

    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      const width = font.widthOfTextAtSize(candidate, 11);
      if (width > maxWidth && line) {
        page.drawText(line, {
          x: margin,
          y: cursorY,
          size: 11,
          font,
          color: rgb(0.15, 0.18, 0.24),
        });
        cursorY -= lineHeight;
        if (cursorY < margin) {
          page = doc.addPage([pageWidth, pageHeight]);
          cursorY = pageHeight - margin;
        }
        line = word;
      } else {
        line = candidate;
      }
    }

    if (line) {
      page.drawText(line, {
        x: margin,
        y: cursorY,
        size: 11,
        font,
        color: rgb(0.15, 0.18, 0.24),
      });
      cursorY -= lineHeight;
      if (cursorY < margin) {
        page = doc.addPage([pageWidth, pageHeight]);
        cursorY = pageHeight - margin;
      }
    }
  }

  return doc.save();
}

/**
 * Merges 2+ PDFs sequentially (one file in memory at a time) and returns
 * both output bytes and total pageCount without re-parsing the result.
 */
export async function mergePdfSequential(
  loaders: (() => Promise<Uint8Array>)[]
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const merged = await PDFDocument.create();
  for (const loadBytes of loaders) {
    const bytes = await loadBytes();
    const src = await loadEditablePdf(bytes);
    const copiedPages = await merged.copyPages(src, src.getPageIndices());
    for (const page of copiedPages) {
      merged.addPage(page);
    }
  }
  const pageCount = merged.getPageCount();
  const outBytes = await merged.save({ useObjectStreams: true });
  return { bytes: outBytes, pageCount };
}

/**
 * Merges 2+ PDF byte arrays into a single PDF offline.
 */
export async function mergePdfBytes(pdfList: Uint8Array[]): Promise<Uint8Array> {
  const { bytes } = await mergePdfSequential(pdfList.map((b) => async () => b));
  return bytes;
}

/**
 * Extracts specific 1-based page numbers from a PDF into a new PDF.
 */
export async function extractPdfPages(
  bytes: Uint8Array,
  oneBasedPages: number[]
): Promise<Uint8Array> {
  const src = await loadEditablePdf(bytes);
  const total = src.getPageCount();
  const zeroBased = oneBasedPages
    .map((p) => p - 1)
    .filter((idx) => idx >= 0 && idx < total);

  if (zeroBased.length === 0) {
    throw new Error(`No valid pages selected (document has ${total} pages)`);
  }

  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, zeroBased);
  for (const p of pages) out.addPage(p);
  return out.save();
}

/**
 * Stamps a text note / highlight banner onto a 1-based page of an existing PDF.
 */
export async function annotatePdfPage(
  bytes: Uint8Array,
  oneBasedPage: number,
  noteText: string
): Promise<Uint8Array> {
  const doc = await loadEditablePdf(bytes);
  const pageIdx = Math.max(0, Math.min(doc.getPageCount() - 1, oneBasedPage - 1));
  const page = doc.getPage(pageIdx);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);

  const { width } = page.getSize();
  const boxHeight = 36;
  page.drawRectangle({
    x: 24,
    y: 24,
    width: Math.max(120, width - 48),
    height: boxHeight,
    color: rgb(1, 0.95, 0.7),
    borderColor: rgb(0.95, 0.65, 0.1),
    borderWidth: 1,
  });

  const safeNote = sanitizeForWinAnsi(noteText).slice(0, 90);
  page.drawText(`Note: ${safeNote}`, {
    x: 34,
    y: 38,
    size: 11,
    font,
    color: rgb(0.2, 0.15, 0.05),
  });

  return doc.save();
}

/**
 * Reorders or deletes pages based on a 1-based page order array (e.g. [3, 1, 2]).
 */
export async function reorderPdfPages(
  bytes: Uint8Array,
  oneBasedOrder: number[]
): Promise<Uint8Array> {
  return extractPdfPages(bytes, oneBasedOrder);
}

/**
 * Optimizes & compresses a PDF offline by stripping non-essential metadata
 * and packing objects into compressed object streams.
 */
export async function compressPdfBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const src = await loadEditablePdf(bytes);
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, src.getPageIndices());
  for (const p of pages) out.addPage(p);
  return out.save({ useObjectStreams: true, addDefaultPage: false });
}

/**
 * Combines 1+ PNG/JPG images into a single clean PDF offline (one image per page,
 * auto-fitted to A4 with margins).
 */
export async function imagesToPdfBytes(
  images: { bytes: Uint8Array; type: 'png' | 'jpg' }[]
): Promise<Uint8Array> {
  if (images.length === 0) {
    throw new Error('Select at least one PNG or JPG image');
  }

  const doc = await PDFDocument.create();
  doc.setCreator('Folio');

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const margin = 24;
  const maxW = pageWidth - margin * 2;
  const maxH = pageHeight - margin * 2;

  for (const img of images) {
    const embedded =
      img.type === 'png'
        ? await doc.embedPng(img.bytes)
        : await doc.embedJpg(img.bytes);

    const dims = embedded.scale(1);
    const scale = Math.min(maxW / dims.width, maxH / dims.height, 1);
    const drawW = dims.width * scale;
    const drawH = dims.height * scale;

    const page = doc.addPage([pageWidth, pageHeight]);
    page.drawImage(embedded, {
      x: (pageWidth - drawW) / 2,
      y: (pageHeight - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  return doc.save({ useObjectStreams: true });
}

/**
 * Rotates every page of a PDF by 90, 180, or 270 degrees clockwise.
 */
export async function rotatePdfPages(
  bytes: Uint8Array,
  angle: 90 | 180 | 270 = 90
): Promise<Uint8Array> {
  const doc = await loadEditablePdf(bytes);
  for (const page of doc.getPages()) {
    const current = page.getRotation().angle;
    page.setRotation(degrees((current + angle) % 360));
  }
  return doc.save({ useObjectStreams: true });
}

/**
 * Stamps optional diagonal watermark text and/or bottom-center page numbers
 * ("Page 1 / N") onto every page of a PDF offline.
 */
export async function watermarkPdfBytes(
  bytes: Uint8Array,
  watermarkText: string,
  addPageNumbers = true
): Promise<Uint8Array> {
  const doc = await loadEditablePdf(bytes);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  const total = pages.length;
  const cleanWatermark = sanitizeForWinAnsi(watermarkText).trim();

  pages.forEach((page, index) => {
    const { width, height } = page.getSize();

    if (cleanWatermark) {
      const fontSize = Math.min(44, Math.max(20, Math.floor(width / 14)));
      const textWidth = font.widthOfTextAtSize(cleanWatermark, fontSize);
      page.drawText(cleanWatermark, {
        x: Math.max(24, (width - textWidth * 0.7) / 2),
        y: height * 0.45,
        size: fontSize,
        font,
        color: rgb(0.55, 0.55, 0.55),
        opacity: 0.25,
        rotate: degrees(35),
      });
    }

    if (addPageNumbers) {
      const label = `${index + 1} / ${total}`;
      const labelW = font.widthOfTextAtSize(label, 10);
      page.drawText(label, {
        x: (width - labelW) / 2,
        y: 18,
        size: 10,
        font,
        color: rgb(0.35, 0.35, 0.35),
      });
    }
  });

  return doc.save({ useObjectStreams: true });
}
