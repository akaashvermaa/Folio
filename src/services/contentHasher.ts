import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { DocumentRecord } from '../types/document';
import { updateDocumentContentHash } from '../db/repository';

const MAX_HASHABLE_BYTES = 20 * 1024 * 1024; // 20 MB mobile safety cap

export interface HashScanProgress {
  done: number;
  total: number;
}

/**
 * 2-Stage Fast Content Fingerprinting:
 * Stage 1: Bucket by exact byte size (zero disk I/O).
 * Stage 2: Only for size collisions (2+ files with identical sizeBytes) missing
 * a cached contentHash, compute SHA-256 sequentially and cache in SQLite.
 * Catches renamed exact copies (e.g. WhatsApp DOC-WA0014.pdf vs Downloads Resume.pdf).
 */
export async function scanCollisionContentHashes(
  documents: DocumentRecord[],
  onProgress?: (progress: HashScanProgress) => void
): Promise<number> {
  const bySize = new Map<number, DocumentRecord[]>();
  for (const doc of documents) {
    if (doc.sizeBytes <= 0 || doc.sizeBytes > MAX_HASHABLE_BYTES) continue;
    const list = bySize.get(doc.sizeBytes) ?? [];
    list.push(doc);
    bySize.set(doc.sizeBytes, list);
  }

  const candidates: DocumentRecord[] = [];
  for (const bucket of bySize.values()) {
    if (bucket.length < 2) continue;
    for (const doc of bucket) {
      if (!doc.contentHash) {
        candidates.push(doc);
      }
    }
  }

  if (candidates.length === 0) return 0;

  let hashedCount = 0;
  for (let i = 0; i < candidates.length; i++) {
    const doc = candidates[i];
    onProgress?.({ done: i, total: candidates.length });
    try {
      const base64 = await FileSystem.readAsStringAsync(doc.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      // Prefix with exact byte size to make collisions virtually impossible
      const digest = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        `${doc.sizeBytes}:${base64}`
      );
      await updateDocumentContentHash(doc.id, digest);
      hashedCount += 1;
    } catch {
      // Skip unreadable or moved files gracefully
    }
    // Yield to UI thread so animations remain 120Hz smooth
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  onProgress?.({ done: candidates.length, total: candidates.length });
  return hashedCount;
}
