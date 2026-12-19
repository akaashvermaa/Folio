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
  if (
    !path ||
    path.startsWith('content://') ||
    path.startsWith('file://') ||
    path.includes('provider') ||
    path.includes('/item/')
  ) {
    return '/';
  }
  return path;
}
