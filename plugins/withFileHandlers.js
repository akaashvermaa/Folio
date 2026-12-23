const { withAndroidManifest, withInfoPlist } = require('@expo/config-plugins');

const SUPPORTED_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text',
  'application/rtf',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.presentation',
  'text/csv',
  'application/csv',
  'text/comma-separated-values',
  'text/tab-separated-values',
  'text/plain',
  'text/markdown',
  'application/json',
  'application/xml',
  'text/xml',
  'application/zip',
  'application/x-zip-compressed',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/octet-stream',
];

const SUPPORTED_EXTENSIONS = [
  'pdf',
  'doc',
  'docx',
  'odt',
  'rtf',
  'xls',
  'xlsx',
  'ods',
  'csv',
  'tsv',
  'ppt',
  'pptx',
  'odp',
  'txt',
  'md',
  'json',
  'xml',
  'zip',
  'png',
  'jpg',
  'jpeg',
  'webp',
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
      (filter) => filter.$?.['android:label'] === 'Open in Folio'
    );

    if (!alreadyRegistered) {
      // ACTION_VIEW by MIME type (content:// and file://)
      mainActivity['intent-filter'].push({
        $: { 'android:label': 'Open in Folio' },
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

      // ACTION_VIEW by file extension fallback (lowercase & uppercase for generic MIME senders)
      mainActivity['intent-filter'].push({
        $: { 'android:label': 'Folio File Handler' },
        action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
        category: [
          { $: { 'android:name': 'android.intent.category.DEFAULT' } },
        ],
        data: SUPPORTED_EXTENSIONS.flatMap((ext) => [
          {
            $: {
              'android:scheme': 'file',
              'android:host': '*',
              'android:pathPattern': `.*\\.${ext}`,
            },
          },
          {
            $: {
              'android:scheme': 'file',
              'android:host': '*',
              'android:pathPattern': `.*\\.${ext.toUpperCase()}`,
            },
          },
        ]),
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
