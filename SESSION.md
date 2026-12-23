# Folio (`Phone-Utility`) — Agent Session & Handoff Context

> Living handoff document for AI agents and developers working on **Folio** (`phone-utility-doc-command`). Update the **Session Log** at the bottom when completing meaningful changes.

---

## 1. Project Overview & Non-Negotiable Design Rules

**Folio** is an offline-first Android document hub & utility suite built with **Expo SDK 58**, **React Native 0.88**, **React 19**, **Expo Router**, **Zustand**, and **SQLite (WAL + FTS5)**.

### Core Constraints
- **Pure Monochrome UI**: Day Mode (`#FFFFFF` bg / `#000000` text) and Night Mode (`#000000` bg / `#FFFFFF` text) defined in `src/theme/colors.ts`. No blue accents, no colored badges, no emojis.
- **Crisp White Paper Rendering**: Documents (PDF, DOCX, PPTX, CSV/XLSX) must always render on clean white paper—never inverted in dark mode.
- **120Hz Native-Driver Motion**: Use React Native `Animated` with `useNativeDriver: true` for gestures, tab pill, drawer, card presses, and dialogs.
- **Mobile RAM & Safety Guardrails**:
  - Lazy-load heavy document viewers (`React.lazy` in `app/viewer/[id].tsx`).
  - Process PDFs, ZIPs, and images sequentially (avoid `Promise.all` memory spikes).
  - Enforce zip-bomb / file-size caps and WinAnsi PDF text safety.
- **Non-Destructive UX**:
  - Dismissing items from **Recents** or **Exports** is interface-only (never deletes files from disk/DB).
  - Deleting documents uses **14-day soft-delete Trash** (`deleted_at` column) with an **Undo** toast (`UndoToast.tsx`); expired items are purged on `hydrate()`.

---

## 2. Architecture & Key Files

```text
app/
├── _layout.tsx                 # Root stack, WelcomeSplash, AppDialog, UndoToast, ThemeTransitionOverlay, OS Intent listener
├── +native-intent.tsx          # Android OS "Open With" deep-link bridge
├── storage.tsx                 # Storage breakdown, Cleanup, Smart Duplicates & 14-day Trash
├── (tabs)/
│   ├── _layout.tsx             # Custom 120Hz gliding-pill monochrome tab bar (Folio, Tools, Settings; collections hidden)
│   ├── index.tsx               # Editorial Dashboard (Pinned, Folders, Recents, Search, Swipe actions, Batch multi-select dock)
│   ├── tools.tsx               # Categorized offline tools + Pin toggle + Smart Picker
│   ├── settings.tsx            # Minimal Settings (Storage, Device Scan, Cloud Sync, OTA Updates)
│   └── collections.tsx         # Hidden tab route for collections
├── viewer/[id].tsx             # Universal lazy-loaded viewer + inline RenameModal + Export/Share
└── pdf-organizer/[id].tsx      # Visual 2-column PDF page reorder / delete / extract

modules/native-pdf-renderer/    # Custom Expo native module wrapping Android PdfRenderer
plugins/withFileHandlers.js     # Expo config plugin for Android/iOS ACTION_VIEW, ACTION_SEND & MIME filters

src/
├── types/document.ts           # DocumentRecord, CollectionRecord, TagRecord, FileCapabilities
├── db/
│   ├── schema.ts               # SQLite WAL schema (documents, collections, tags, app_meta, documents_fts FTS5)
│   └── repository.ts           # All SQLite queries, FTS5 search, soft-delete/restore, recents/exports helpers
├── store/
│   ├── useDocumentStore.ts     # Main Zustand store (documents, trash, collections, tags, pinned tools, prefs)
│   ├── useDialogStore.ts       # Monochrome custom alert/confirm dialogs
│   ├── useToastStore.ts        # Undo toast queue
│   └── useThemeTransitionStore.ts # Radial ink-drop theme transition state
├── theme/colors.ts             # DARK_THEME / LIGHT_THEME monochrome tokens
├── constants/toolsCatalog.ts   # ToolId union, DEFAULT_PINNED_TOOLS, ALL_TOOLS_META
├── components/                 # CategoryDrawer, EclipseToggle, SwipeableDocRow, UndoToast, AppDialog, RenameModal, Motion, etc.
├── viewers/                    # PdfViewer, DocxViewer, PptxViewer, SpreadsheetViewer, TextCodeViewer, ImageViewer, ArchiveViewer
├── engines/                    # pdfEngine, docxEngine, pptxEngine, spreadsheetEngine, archiveEngine
├── services/                   # fileScanner, fileCategorizer, intentHandler, magicBytes, contentHasher, duplicateFinder, documentCreator, fileExporter
├── cloud/                      # CloudProvider, googleAuth, googleDriveSync, localFolderSync, syncManifest
└── __tests__/                  # 8 Jest unit test suites (35 tests)
```

---

## 3. Current Repo State & Git History

Working baseline as of `25ec967`:

1. **`b3d8717` (Dec 18)** — Initial scaffold, SQLite schema, `fileCategorizer`, and `withFileHandlers.js`.
2. **`827873b` (Dec 19)** — Full Folio document hub, universal offline viewers, offline tools suite, storage/duplicates, and Google Drive / SAF sync.
3. **`3580c86` (Dec 20)** — Editorial Dashboard, Bento Side Navbar (`CategoryDrawer`), Morphing Eclipse toggle (`EclipseToggle`), simplified Settings, and mobile tool optimizations (`v1.0.0`).
4. **`4455876` (Dec 20)** — Updated `README.md` with `v1.0.0` status and roadmap.
5. **`25ec967` (Dec 20)** — Smart content-hash duplicates (`contentHasher.ts`, `duplicateFinder.ts`), 14-day Trash with Undo (`UndoToast.tsx`, `useToastStore.ts`), Storage Cleanup (`storage.tsx`), swipe actions (`SwipeableDocRow.tsx`), and batch multi-select dock (`index.tsx`).

---

## 4. Local Development & Build Setup (Windows)

### Installed Toolchain
- **Node.js**: `v24.21.0` / **npm**: `11.19.0` (`.npmrc` sets `legacy-peer-deps=true`)
- **JDK 17**: `C:\Program Files\Java\jdk-17` (`JAVA_HOME` configured in User env)
- **Android SDK**: `C:\Users\User\AppData\Local\Android\Sdk` (`ANDROID_HOME` configured in User env; `platform-tools` + `%JAVA_HOME%\bin` added to User `Path`)
  - Installed components: `platform-tools` (`adb` 37.0.3), `build-tools/36.0.0`, `platforms/android-37.0`, `emulator`, `licenses`
  - Note: Gradle will auto-download any required NDK/CMake/compileSdk platform on first Android build using the existing SDK licenses.

### Verification Commands
```powershell
npm run typecheck   # tsc --noEmit (passing, 0 errors)
npm test            # jest (passing, 8/8 suites, 35/35 tests)
```

### Local Android Builds on Windows
> **Important**: `eas build --local` (`npm run build:apk:local`) only supports macOS/Linux. On Windows, generate the native Android project and build with Gradle directly:

```powershell
# 1. Generate android/ native project (applies withFileHandlers plugin & native-pdf-renderer)
npx expo prebuild --platform android

# 2a. Debug build & install on connected device/emulator
npm run android

# 2b. Local Release APK
cd android
.\gradlew.bat assembleRelease
# Output: android\app\build\outputs\apk\release\app-release.apk
```

### EAS Cloud & OTA Updates
- Package ID: `com.phoneutility.folio`
- EAS Project ID: `cb9ff7d3-b24d-4003-af30-0720662c442a`
- OTA Update command:
  ```powershell
  npx eas-cli update --branch preview --environment preview --message "Update summary" --non-interactive
  ```

---

## 5. Roadmap & Potential Next Work

From `README.md`:
- **v1.1 — 1-Tap Google Drive Sync**: Finish wiring Gmail Sign-In & Drive v3 auto-organized backup/restore UI (core sync & `.folio-manifest.json` logic already exists and is tested in `src/cloud/`).
- **v1.2 — Privacy & PDF Signing**: Biometric/Fingerprint Vault for sensitive documents; offline monochrome PDF signature & annotation.
- **v1.3 — Offline Intelligence**: On-device OCR to index text from scanned PDFs and photos into SQLite FTS5.
- **v2.0 — Ultra-Light Native Engine Exploration**: Native Kotlin + Jetpack Compose exploration.

---

## 6. Session Log

### 2026-12-23 — External File Rename, Incremental Rescan Dedup, Full Pre-Release Audit & Local APK Build
- **External File Rename (WhatsApp / Third-Party Apps)**:
  - Tagged OS intent opens with `source=external` in `app/_layout.tsx` and added a monochrome **Opened from WhatsApp / External App + Rename** bar in `app/viewer/[id].tsx`, plus an inline extension badge and filename sanitization in `src/components/RenameModal.tsx`.
  - Added `renameManagedFileIfOwned` in `src/services/fileScanner.ts` and updated `renameDocumentRecord` (`src/db/repository.ts`) + `renameDoc` (`src/store/useDocumentStore.ts`) so managed imports are physically renamed on disk (preserving subfolders, avoiding collisions and SQLite `UNIQUE(uri)` conflicts) so Share/Export uses the new filename.
- **Incremental Rescan Deduplication**:
  - Added `getAllIndexedUriMeta()` in `src/db/repository.ts` and normalized URI lookup in `src/services/fileScanner.ts` so `scanAllDeviceDocuments`, `runIncrementalScan`, and `scanSafDirectoryUri` skip unchanged/trashed files (zero DB writes), track modified files as `updated`, and only add genuinely new files. Updated `app/(tabs)/settings.tsx` scan summary accordingly.
- **Full Pre-Release Audit Fixes (Critical, High & Medium)**:
  - **SQLite & Store**: Safe FTS5 token quoting + `LIKE` fallback, folder/favorites/tag/sort-aware search with sequence cancellation, transactional `upsertDocument` (`withExclusiveTransactionAsync(async (txn) => ...)`), `updateDocumentFileMeta` on edits, `clearExportsFromView` FTS sync, and persisted `darkMode`.
  - **Intents, Scanner & Sharing**: Safe `decodeURIComponent` in `inferSourceFolder`, copy instead of move for external `file://` intents, `#`/`%` filename sanitization + percent-encoding, case-insensitive `+native-intent.tsx` provider matching, auto-scan on `AppState` resume after granting All Files Access, `Download/Telegram/` scan path, `shareDocumentSafely` (stages SAF `content://` URIs to cache), and read-before-create SAF exports.
  - **Viewers & Engines**: Encrypted PDF guard + WinAnsi sanitization in `annotatePdfPage`, non-destructive `Edits/` saves for DOCX/PPTX and external/read-only files, streamed CSV truncation guard, active formula-bar commit before save, clean unsupported-format UX for legacy `.doc`/`.ppt`/`.odt`/`.odp`, WebView hardening (`isEvalSupported: false`, scroll/observer cleanup, Markdown HTML sanitization), and 35 MB cap + thumbnail race fix in `app/pdf-organizer/[id].tsx`.
  - **Storage & UI**: Fixed infinite Duplicates deep-scan loop (exclude `>20 MB` from `unhashedCollisionCount` + ref guard), 35 MB cap on Cleanup 1-tap Compress, deselect on "Keep Both", `useFocusEffect` stats refresh in Settings, recycled `SwipeableDocRow` reset, and async error handling in dialogs/toasts/folder creation.
  - **Native / APK Prep**: Added `android.versionCode: 2` and dark root `backgroundColor` in `app.config.ts`, `arm64-v8a,armeabi-v7a` in `package.json`, expanded MIME types & uppercase extensions (and removed unhandled `ACTION_SEND`) in `plugins/withFileHandlers.js`, and hardened `NativePdfRendererModule.kt` (URL-decoding, `content://`, 0-page check, bitmap bounds, `finally { recycle() }`, thread lock).
- **Verification, OTA & Local Release APK**:
  - Verified `npm run typecheck` (0 errors) and `npm test` (8/8 suites, 35/35 tests passing).
  - Published Android OTA update to EAS `preview` branch (`9ccc2aba-9989-47ae-aaeb-a1d0df240cbb`).
  - Built fresh local signed Android APK (`folio.apk`, 59.4 MB, `versionCode: 2`, `arm64-v8a` + `armeabi-v7a`, `preview` channel).

### 2026-12-23 — SQLite `deleted_at` Migration Fix, WhatsApp `content://` Intent & Scan Hardening
- **Root Cause Fixed**: Existing installs created before `25ec967` failed on every SQLite call with `no such column: deleted_at` because `SCHEMA_SQL` in `src/db/schema.ts` ran `CREATE INDEX IF NOT EXISTS idx_documents_deleted ON documents(deleted_at)` before `getDatabase()` ran the `ALTER TABLE documents ADD COLUMN deleted_at INTEGER` migration.
  - Removed `idx_documents_deleted` from `SCHEMA_SQL` (`src/db/schema.ts`).
  - Updated `getDatabase()` in `src/db/repository.ts` to use a shared init promise (preventing startup race conditions), check `PRAGMA table_info(documents)`, add `deleted_at` if missing, and then create `idx_documents_deleted`.
- **Intent & File Scanner Hardening**:
  - Updated `src/services/intentHandler.ts` with safe URL decoding, disk-safe temp filenames, and a 3-step `content://` copy fallback (`copyAsync` → `readAsStringAsync(Base64)` → `fetch`).
  - Updated `src/services/fileScanner.ts` to percent-encode `WhatsApp Documents` / `Telegram Documents` paths and scanned filename segments (`encodeURIComponent`), and record directory/entry errors instead of silently ignoring them.
  - Added `normalizeLocalFileUri` fallback in `src/services/documentCreator.ts` and `src/viewers/PdfViewer.tsx` so previously-indexed `file://` URIs with spaces/`#`/`?` still open cleanly.
- **No More Silent Failures**:
  - Surfaced errors via `showDialog` + `console.error` in `app/_layout.tsx` (incoming OS intents, plus 180ms navigation defer so `+native-intent.tsx` doesn't override `/viewer/[id]`), `app/(tabs)/settings.tsx` (device scan `catch`), and `app/viewer/[id].tsx` (`loadDoc` `catch`).
- **Verification & OTA**:
  - Verified `npm run typecheck` (0 errors) and `npm test` (8/8 suites, 35/35 tests passing).
  - Published Android OTA update to EAS `preview` branch (`ec622f2c-c4b3-4760-8025-e58c83a3117b`). Note: use `--platform android` + `$env:EAS_SKIP_AUTO_FINGERPRINT="1"` for faster Android-only OTA pushes.

### 2026-12-23 — Initial Local Environment Setup & Handoff Doc
- Audited full repository structure and git history (clean at `25ec967`).
- Installed npm dependencies (`npm install`, 779 packages).
- Verified `npm run typecheck` (0 errors) and `npm test` (8/8 suites, 35/35 tests passing).
- Configured Windows User environment variables for local Android builds (`JAVA_HOME`, `ANDROID_HOME`, `Path` entries for JDK 17 and `platform-tools`).
- Created `SESSION.md` for future agent handoffs.
