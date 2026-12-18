const { withAndroidManifest, withInfoPlist } = require('@expo/config-plugins');

const SUPPORTED_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/csv',
  'text/comma-separated-values',
  'text/tab-separated-values',
  'text/plain',
  'text/markdown',
  'application/json',
  'application/xml',
  'application/zip',
  'application/x-zip-compressed',
];

const SUPPORTED_EXTENSIONS = [
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'csv',
  'tsv',
  'ppt',
  'pptx',
  'txt',
  'md',
  'json',
  'xml',
  'zip',
];

/**
 * Expo Config Plugin that registers DocCommand as a native OS "Open With"
 * and "Share To" handler for all supported document formats on Android & iOS.
 */
function withFileHandlers(config) {
  // 1. Android: Register ACTION_VIEW and ACTION_SEND intent filters on MainActivity
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    const application = manifest.application?.[0];
    if (!application) return modConfig;

    const mainActivity = application.activity?.find(
      (activity) =>
        activity.$?.['android:name'] === '.MainActivity' ||
        activity.$?.['android:name']?.endsWith('.MainActivity')
    );

    if (!mainActivity) return modConfig;
    if (!mainActivity['intent-filter']) {
      mainActivity['intent-filter'] = [];
    }

    const alreadyRegistered = mainActivity['intent-filter'].some(
      (filter) => filter.$?.['android:label'] === 'Open in DocCommand'
    );

    if (!alreadyRegistered) {
      // ACTION_VIEW by MIME type (content:// and file://)
      mainActivity['intent-filter'].push({
        $: { 'android:label': 'Open in DocCommand' },
        action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
        category: [
          { $: { 'android:name': 'android.intent.category.DEFAULT' } },
          { $: { 'android:name': 'android.intent.category.BROWSABLE' } },
        ],
        data: [
          { $: { 'android:scheme': 'content' } },
          { $: { 'android:scheme': 'file' } },
          ...SUPPORTED_MIME_TYPES.map((mime) => ({
            $: { 'android:mimeType': mime },
          })),
        ],
      });

      // ACTION_VIEW by file extension fallback (for apps sending generic MIME types)
      mainActivity['intent-filter'].push({
        $: { 'android:label': 'DocCommand File Handler' },
        action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
        category: [
          { $: { 'android:name': 'android.intent.category.DEFAULT' } },
        ],
        data: SUPPORTED_EXTENSIONS.map((ext) => ({
          $: {
            'android:scheme': 'file',
            'android:host': '*',
            'android:pathPattern': `.*\\.${ext}`,
          },
        })),
      });

      // ACTION_SEND (Share Sheet from WhatsApp, Telegram, Gmail, Files)
      mainActivity['intent-filter'].push({
        $: { 'android:label': 'Save & Open in DocCommand' },
        action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
        category: [
          { $: { 'android:name': 'android.intent.category.DEFAULT' } },
        ],
        data: SUPPORTED_MIME_TYPES.map((mime) => ({
          $: { 'android:mimeType': mime },
        })),
      });
    }

    return modConfig;
  });

  // 2. iOS: Register CFBundleDocumentTypes so Files app / Mail / AirDrop offer "Open in DocCommand"
  config = withInfoPlist(config, (modConfig) => {
    modConfig.modResults.CFBundleDocumentTypes = [
      {
        CFBundleTypeName: 'PDF Document',
        LSHandlerRank: 'Alternate',
        LSItemContentTypes: ['com.adobe.pdf'],
      },
      {
        CFBundleTypeName: 'Microsoft Word Document',
        LSHandlerRank: 'Alternate',
        LSItemContentTypes: [
          'org.openxmlformats.wordprocessingml.document',
          'com.microsoft.word.doc',
        ],
      },
      {
        CFBundleTypeName: 'Spreadsheet Document',
        LSHandlerRank: 'Alternate',
        LSItemContentTypes: [
          'org.openxmlformats.spreadsheetml.sheet',
          'com.microsoft.excel.xls',
          'public.comma-separated-values-text',
          'public.tab-separated-values-text',
        ],
      },
      {
        CFBundleTypeName: 'Presentation Document',
        LSHandlerRank: 'Alternate',
        LSItemContentTypes: [
          'org.openxmlformats.presentationml.presentation',
          'com.microsoft.powerpoint.ppt',
        ],
      },
      {
        CFBundleTypeName: 'Text & Archive Documents',
        LSHandlerRank: 'Alternate',
        LSItemContentTypes: [
          'public.plain-text',
          'public.json',
          'public.xml',
          'public.zip-archive',
        ],
      },
    ];
    return modConfig;
  });

  return config;
}

module.exports = withFileHandlers;
