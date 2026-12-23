import React, { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useDocumentStore } from '../src/store/useDocumentStore';
import { showDialog } from '../src/store/useDialogStore';
import { handleIncomingFileUrl } from '../src/services/intentHandler';
import {
  hasDeviceStorageAccess,
  openAllFilesAccessSettings,
} from '../src/services/fileScanner';
import { getMetaValue, setMetaValue } from '../src/db/repository';
import { getTheme } from '../src/theme/colors';
import { ThemeTransitionOverlay } from '../src/components/ThemeTransitionOverlay';
import { WelcomeSplash } from '../src/components/WelcomeSplash';
import { AppDialog } from '../src/components/AppDialog';
import { UndoToast } from '../src/components/UndoToast';

export default function RootLayout() {
  const router = useRouter();
  const hydrate = useDocumentStore((s) => s.hydrate);
  const refreshDocuments = useDocumentStore((s) => s.refreshDocuments);
  const darkMode = useDocumentStore((s) => s.darkMode);
  const theme = getTheme(darkMode);
  const [showWelcome, setShowWelcome] = useState(true);

  useEffect(() => {
    void hydrate();

    let lastHandledUrl: string | null = null;
    let lastHandledAt = 0;

    const processUrl = async (url: string | null) => {
      if (!url) return;
      if (!url.startsWith('content://') && !url.startsWith('file://')) return;

      const now = Date.now();
      if (url === lastHandledUrl && now - lastHandledAt < 1500) return;
      lastHandledUrl = url;
      lastHandledAt = now;

      try {
        const doc = await handleIncomingFileUrl(url);
        if (doc) {
          setShowWelcome(false);
          await refreshDocuments();
          // Defer slightly so expo-router's +native-intent '/' redirect settles first
          setTimeout(() => {
            router.push(`/viewer/${doc.id}`);
          }, 180);
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to open the shared file.';
        console.error('[Folio Intent]', url, err);
        showDialog('Could Not Open File', message);
      }
    };

    void Linking.getInitialURL().then(processUrl);
    const sub = Linking.addEventListener('url', ({ url }) => {
      void processUrl(url);
    });
    return () => sub.remove();
  }, [hydrate, refreshDocuments, router]);

  // Ask once for Android All Files Access after welcome splash finishes
  useEffect(() => {
    if (showWelcome || Platform.OS !== 'android') return;
    let cancelled = false;
    async function maybePromptStorage() {
      try {
        const prompted = await getMetaValue('storage_prompt_shown');
        if (prompted === '1') return;
        const granted = await hasDeviceStorageAccess();
        if (granted || cancelled) return;
        await setMetaValue('storage_prompt_shown', '1');
        showDialog(
          'Allow Storage Access',
          'Grant "All files access" so Folio can automatically find your PDFs, sheets, docs, and downloads. You can also re-enable this anytime in Settings.',
          [
            { text: 'Not Now', style: 'cancel' },
            {
              text: 'Grant Access',
              onPress: () => void openAllFilesAccessSettings(),
            },
          ]
        );
      } catch {
        // Non-fatal
      }
    }
    void maybePromptStorage();
    return () => {
      cancelled = true;
    };
  }, [showWelcome]);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: theme.bg }}>
      <SafeAreaProvider>
        <StatusBar style={darkMode ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: theme.bg },
            animation: 'ios_from_right',
            animationDuration: 240,
          }}
        >
          <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
          <Stack.Screen name="viewer/[id]" options={{ animation: 'ios_from_right' }} />
          <Stack.Screen name="pdf-organizer/[id]" options={{ animation: 'fade_from_bottom' }} />
          <Stack.Screen name="storage" options={{ animation: 'ios_from_right' }} />
        </Stack>
        <ThemeTransitionOverlay />
        <UndoToast />
        <AppDialog />
        {showWelcome && (
          <WelcomeSplash theme={theme} onFinish={() => setShowWelcome(false)} />
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
