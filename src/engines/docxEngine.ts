import mammoth from 'mammoth';
import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';

export interface DocxParseResult {
  html: string;
  plainText: string;
  warnings: string[];
  error?: string;
}

export interface DocxBlock {
  type: 'heading1' | 'heading2' | 'paragraph' | 'bullet';
  text: string;
  bold?: boolean;
  italic?: boolean;
}

/**
 * Parses a .docx binary offline into styled HTML + plain text.
 * Never throws on malformed files; returns a structured error message instead.
 */
export async function parseDocxBytes(bytes: Uint8Array): Promise<DocxParseResult> {
  try {
    const arrayBuffer = bytes.slice().buffer as ArrayBuffer;
    const input =
      typeof Buffer !== 'undefined'
        ? { buffer: Buffer.from(bytes) }
        : { arrayBuffer };
    const [htmlRes, textRes] = await Promise.all([
      mammoth.convertToHtml(input),
      mammoth.extractRawText(input),
    ]);

    return {
      html: htmlRes.value || '<p><em>Empty document</em></p>',
      plainText: textRes.value || '',
      warnings: htmlRes.messages.map((m) => m.message),
    };
  } catch (err) {
    return {
      html: '',
      plainText: '',
      warnings: [],
      error:
        err instanceof Error
          ? err.message
          : 'Could not read DOCX file (file may be corrupted or legacy binary .doc)',
    };
  }
}

/**
 * Converts plain text (with simple markdown-like prefixes `# `, `## `, `- `) into DocxBlocks.
 */
export function textToDocxBlocks(text: string): DocxBlock[] {
  const lines = text.split(/\r?\n/);
  return lines.map((line) => {
    if (line.startsWith('# ')) {
      return { type: 'heading1', text: line.slice(2).trim() };
    }
    if (line.startsWith('## ')) {
      return { type: 'heading2', text: line.slice(3).trim() };
    }
    if (line.startsWith('- ') || line.startsWith('* ')) {
      return { type: 'bullet', text: line.slice(2).trim() };
    }
    return { type: 'paragraph', text: line };
  });
}

/**
 * Generates a valid, standards-compliant .docx file offline from structured blocks.
 */
export async function createDocxBytes(
  blocks: DocxBlock[],
  title = 'Untitled Document'
): Promise<Uint8Array> {
  const children = blocks.map((block) => {
    const run = new TextRun({
      text: block.text,
      bold: block.bold,
      italics: block.italic,
    });

    switch (block.type) {
      case 'heading1':
        return new Paragraph({
          heading: HeadingLevel.HEADING_1,
          children: [run],
        });
      case 'heading2':
        return new Paragraph({
          heading: HeadingLevel.HEADING_2,
          children: [run],
        });
      case 'bullet':
        return new Paragraph({
          bullet: { level: 0 },
          children: [run],
        });
      default:
        return new Paragraph({
          children: [run],
        });
    }
  });

  const doc = new Document({
    title,
    creator: 'Folio',
    sections: [
      {
        properties: {},
        children: children.length ? children : [new Paragraph('')],
      },
    ],
  });

  const base64 = await Packer.toBase64String(doc);
  return base64ToUint8Array(base64);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length;
  let pad = 0;
  if (clean.endsWith('==')) pad = 2;
  else if (clean.endsWith('=')) pad = 1;

  const byteLength = (len * 3) / 4 - pad;
  const bytes = new Uint8Array(byteLength);
  let p = 0;

  for (let i = 0; i < len; i += 4) {
    const a = chars.indexOf(clean[i]);
    const b = chars.indexOf(clean[i + 1]);
    const c = chars.indexOf(clean[i + 2]);
    const d = chars.indexOf(clean[i + 3]);

    const n = (a << 18) | (b << 12) | ((c & 63) << 6) | (d & 63);
    if (p < byteLength) bytes[p++] = (n >> 16) & 255;
    if (p < byteLength) bytes[p++] = (n >> 8) & 255;
    if (p < byteLength) bytes[p++] = n & 255;
  }
  return bytes;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const a = bytes[i];
    const b = i + 1 < len ? bytes[i + 1] : 0;
    const c = i + 2 < len ? bytes[i + 2] : 0;

    const triplet = (a << 16) | (b << 8) | c;
    result += chars[(triplet >> 18) & 63];
    result += chars[(triplet >> 12) & 63];
    result += i + 1 < len ? chars[(triplet >> 6) & 63] : '=';
    result += i + 2 < len ? chars[triplet & 63] : '=';
  }
  return result;
}
