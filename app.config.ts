import { ExpoConfig, ConfigContext } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Folio',
  slug: 'folio-document-hub',
  owner: 'akashvermaa',
  version: '1.0.0',
  orientation: 'default',
  icon: './assets/icon.png',
  backgroundColor: '#000000',
  scheme: 'folio',
  userInterfaceStyle: 'automatic',
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.phoneutility.folio',
    infoPlist: {
      UIFileSharingEnabled: true,
      LSSupportsOpeningDocumentsInPlace: true,
      UISupportsDocumentBrowser: true,
    },
  },
  android: {
    package: 'com.phoneutility.folio',
    versionCode: 2,
    adaptiveIcon: {
      foregroundImage: './assets/icon.png',
      backgroundColor: '#000000',
    },
    permissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.MANAGE_EXTERNAL_STORAGE',
    ],
  },
  web: {
    bundler: 'metro',
    output: 'single',
  },
  plugins: [
    'expo-router',
    'expo-sqlite',
    'expo-web-browser',
    './plugins/withFileHandlers.js',
  ],
  experiments: {
    typedRoutes: true,
  },
  runtimeVersion: {
    policy: 'appVersion',
  },
  updates: {
    url: 'https://u.expo.dev/cb9ff7d3-b24d-4003-af30-0720662c442a',
  },
  extra: {
    eas: {
      projectId: 'cb9ff7d3-b24d-4003-af30-0720662c442a',
    },
  },
});
