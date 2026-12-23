/**
 * Intercepts incoming OS "Open With" / "Share" URLs (content://, file://, or
 * provider paths like com.whatsapp.provider.media/...) BEFORE Expo Router tries
 * to match them as screen routes — preventing "Unmatched Route" screens.
 * Actual file opening is handled by the Linking listener in app/_layout.tsx.
 */
export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}): string {
  const lower = (path || '').toLowerCase();
  if (
    !lower ||
    lower.startsWith('content://') ||
    lower.startsWith('file://') ||
    lower.includes('provider') ||
    lower.includes('.documents/') ||
    lower.includes('.sapi/') ||
    lower.includes('.storage/') ||
    lower.includes('/item/') ||
    lower.includes('/external/')
  ) {
    return '/';
  }
  return path;
}
