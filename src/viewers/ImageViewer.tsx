import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { DocumentRecord } from '../types/document';
import { ThemeColors } from '../theme/colors';
import { readFileAsUint8Array } from '../services/documentCreator';
import { uint8ArrayToBase64 } from '../utils/base64';

interface Props {
  document: DocumentRecord;
  theme: ThemeColors;
}

/**
 * Full pinch-to-zoom and pan image viewer (1x to 6x zoom).
 */
export function ImageViewer({ document, theme }: Props) {
  const [dataUri, setDataUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        const bytes = await readFileAsUint8Array(document.uri);
        const mime = document.mimeType || `image/${document.extension || 'png'}`;
        if (mounted) {
          setDataUri(`data:${mime};base64,${uint8ArrayToBase64(bytes)}`);
        }
      } catch (err) {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Unable to load image');
        }
      }
    }
    void load();
    return () => {
      mounted = false;
    };
  }, [document.uri, document.mimeType, document.extension]);

  if (error) {
    return (
      <View style={[styles.center, { backgroundColor: theme.bg }]}>
        <Text style={{ color: theme.danger, fontWeight: '600' }}>{error}</Text>
      </View>
    );
  }

  if (!dataUri) {
    return (
      <View style={[styles.center, { backgroundColor: '#111111' }]}>
        <ActivityIndicator size="large" color="#FFFFFF" />
      </View>
    );
  }

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=0.5, maximum-scale=6.0, user-scalable=yes" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: #111111;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    display: block;
  }
</style>
</head>
<body><img src="${dataUri}" /></body>
</html>`;

  return (
    <View style={styles.container}>
      <WebView
        originWhitelist={['*']}
        source={{ html }}
        scalesPageToFit
        style={{ flex: 1, backgroundColor: '#111111' }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#111111' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
