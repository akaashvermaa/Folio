# Folio — Offline-First Android Document Hub & Utility Suite

**Folio** is a fast, ad-free, offline-first Android document command centre built with **Expo SDK 58 (React Native 0.88 + TypeScript)** and native Android modules. It organizes every document type on your phone in one clean monochrome workspace, opens files cleanly via Android's **Open With** (WhatsApp, Gmail, Files), and includes a full offline PDF/Image/Archive/Data utility toolkit and optional Google Drive folder sync.

---

## Core Design Principles

- **Pure Monochrome UI**: Day Mode (`#FFFFFF` background / `#000000` text) and Night Mode (`#000000` background / `#FFFFFF` text) with a smooth 750ms diagonal bottom-left → top-right sweep. Zero blue accents, zero colored badges, zero emojis.
- **Crisp Paper Rendering**: Documents (PDF, DOCX, PPTX, CSV/XLSX) always render on clean white paper—never inverted into unreadable dark mode.
- **120Hz Native UI-Thread Motion**: Built with React Native's native-driver `Animated` (`useNativeDriver: true`) for spring card presses, gliding tab bar indicator, pin micro-pops, spring drawer, and custom monochrome dialogs.
- **Low Idle RAM**: Heavy document viewers and tool engines are lazy-loaded on demand; PDFs render lazily with configurable quality (`Eco / Balanced / Sharp`).

---

## Implemented Features

### 1. Dashboard & Organization (`app/(tabs)/index.tsx`, `src/components/CategoryDrawer.tsx`)
- **Pinned Cards**: Horizontal quick-access strip with monochrome file-type icons, clean extension-free titles, top-right pin toggle, date, and compact extension tag.
- **Folders Strip**: Displays Collections and extracted ZIP folders directly on the Dashboard; tap any folder to view its contents cleanly.
- **Categorized Recents**: Grouped by category (PDF, Docs, Sheets, Slides, Images, Notes, Archives) over a configurable window (`3d / 7d / 14d / 30d`). Dismissing (`×`) or tapping **Clear All** removes items from Recents **only**—never deletes files from disk or the database.
- **Quick Pinned Tools FAB (`⚡`)**: Launch your top pinned tools directly from the Dashboard (customizable from the Tools tab), plus quick **New Note** and **Import Files** actions.
- **Collapsible Side Drawer**: Navigate Dashboard, **Exports**, **Storage & Duplicates**, all Categories with live counts, and **Collections** with inline `+` creation and expandable dropdown file lists.
- **Instant Full-Text Search (FTS5)**: Debounced SQLite FTS5 search across filenames, extensions, and folders.
- **Multi-Select Batch Delete**: Long-press any file in any Category, Exports, Folder, Search, or Recent list to select multiple files and delete them in one batch.

### 2. Universal Offline Viewers (`app/viewer/[id].tsx`, `src/viewers/`)
- **PDF (`PdfViewer.tsx` + `modules/native-pdf-renderer`)**: Native Android `PdfRenderer` module for razor-sharp fonts + pinch-to-zoom, with PDF.js fallback and 1-tap **Organize Pages**.
- **Word (`DocxViewer.tsx`)**: Offline DOCX rendering via `docx-preview` / `mammoth` on white paper with pinch-to-zoom.
- **PowerPoint (`PptxViewer.tsx`)**: Offline PPTX slide parser extracting slide text, embedded images, and speaker notes on crisp white slide cards.
- **Spreadsheets (`SpreadsheetViewer.tsx`)**: Fast CSV, TSV, and XLSX viewer/editor via `papaparse` + `xlsx`.
- **Notes & Code (`TextCodeViewer.tsx`)**: Obsidian-style note editor with editable title, debounced auto-save, Markdown preview, and 1-tap Collection assignment.
- **Images (`ImageViewer.tsx`)**: Pinch-to-zoom & pan image viewer (PNG, JPG, WEBP, GIF, BMP).
- **Archives (`ArchiveViewer.tsx`)**: Browse ZIP contents offline and preview entries.
- **Rename Anywhere**: Tap the document title (or pencil icon) in the Viewer top bar, or rename immediately right after any tool export using the keyboard-safe `RenameModal`.

### 3. Offline Tools Suite (`app/(tabs)/tools.tsx`, `app/pdf-organizer/[id].tsx`, `src/engines/`)
- **PDF Tools**:
  - **Merge PDFs**: Combine 2+ PDFs into one file.
  - **Organize & Extract Pages**: Visual Adobe-Scan-style 2-column thumbnail grid to reorder (`←`/`→`), delete (`×`), or extract selected pages.
  - **Compress PDF**, **Rotate PDF Pages** (`90° / 180° / 270°`), **Page Numbers & Watermark**, **Camera Scan to PDF**.
- **Image Tools**: **Images to PDF**, **Compress Image**, **Convert PNG ↔ JPG**.
- **Archive Tools**: **Create ZIP Archive**, **Extract ZIP** (automatically extracts into a dedicated folder named after the ZIP and adds that folder to the Dashboard without flooding Recents).
- **Data & Document Tools**: **CSV ↔ Excel (.xlsx)**, **Remove CSV Duplicates**, **JSON ↔ CSV**, **Doc / Text to PDF**.
- **Smart Picker**: Loads only the 6 most recent eligible files by default (with search across the full library) to keep memory usage low.
- **Exports Management**: All tool outputs save to **Exports**, with **Clear All** (interface-only—preserves files in Categories/disk across rescans).

### 4. Storage & Duplicates Analyzer (`app/storage.tsx`, `src/services/duplicateFinder.ts`)
- **Total Storage Overview**: Displays total indexed library size, file count, and cache size with 1-tap cache cleanup.
- **Per-Category Breakdown**: Monochrome horizontal storage bars sorted largest-first; tap any category to inspect its files.
- **Exact Duplicates & Similar Files**: Groups exact duplicates (same size + normalized name) and similar names (e.g. `Resume.pdf`, `Resume (1).pdf`, `Resume_copy.pdf`), calculates reclaimable space, and provides 1-tap **Select Duplicates** (keeps newest copy) + batch delete.

### 5. Android System Integration (`plugins/withFileHandlers.js`, `src/services/`)
- **Whole-Phone Document Scanning (`fileScanner.ts`)**: Scans Downloads, Documents, WhatsApp Documents, and Telegram Documents using Android `MANAGE_EXTERNAL_STORAGE` (jumping directly to Folio's exact Android All Files Access toggle) with a live progress bar.
- **OS "Open With" Intent Handler (`intentHandler.ts`, `magicBytes.ts`)**: Handles `ACTION_VIEW` and `ACTION_SEND` `content://` URIs (including extensionless WhatsApp UUID URIs) using `ContentResolver` + magic-bytes header sniffing (`%PDF-`, PNG/JPG/WEBP, ZIP/OOXML `word/`/`xl/`/`ppt/`).
- **Clean Display Names (`fileCategorizer.ts`)**: Automatically strips noisy timestamps, UUIDs, and hex prefixes while preserving meaningful suffixes like `resume2`.

### 6. Cloud & Google Drive Sync (`src/cloud/`, `app/(tabs)/settings.tsx`)
- **Google Sign-In (`googleAuth.ts`, `googleDriveSync.ts`)**: Sign in with Gmail via `expo-auth-session` (`drive.file` scope). Folio automatically creates and syncs a self-describing folder tree in your Drive:
  ```text
  Folio/
  ├── PDF/
  ├── Docs/
  ├── Sheets/
  ├── Slides/
  ├── Notes/
  ├── Archives/
  ├── Images/
  ├── Other/
  └── .folio-manifest.json   # Pins, Collections, clean display names
  ```
- **Offline / SAF Sync Folder (`localFolderSync.ts`)**: Zero-OAuth 30-second setup—pick any local or cloud-synced folder (DriveSync, FolderSync, Syncthing) to mirror categories and `.folio-manifest.json`, and restore everything on a new phone in 1 tap.

---

## Project Structure

```text
├── app/
│   ├── _layout.tsx                 # Root stack, WelcomeSplash, AppDialog, ThemeTransitionOverlay, Intent listener
│   ├── +native-intent.tsx          # Android OS "Open With" deep-link bridge
│   ├── storage.tsx                 # Storage by Category & Duplicate/Similar Files screen
│   ├── (tabs)/
│   │   ├── _layout.tsx             # Custom 120Hz gliding-indicator monochrome tab bar
│   │   ├── index.tsx               # Dashboard (Pinned, Folders, Recents, Search, Multi-Select, Quick Tools FAB)
│   │   ├── tools.tsx               # Categorized offline tools + Pin toggle + keyboard-safe picker
│   │   └── settings.tsx            # Storage, Device Scan, Preferences, Workspace Clean, Google Drive Sync, OTA Updates
│   ├── viewer/[id].tsx             # Universal lazy-loaded document viewer + inline Rename
│   └── pdf-organizer/[id].tsx      # Visual Adobe-Scan-style PDF page reorder/extract screen
├── modules/
│   └── native-pdf-renderer/        # Custom Expo Kotlin native module wrapping android.graphics.pdf.PdfRenderer
├── plugins/
│   └── withFileHandlers.js         # Expo config plugin for Android FileProvider, MANAGE_EXTERNAL_STORAGE & MIME intents
├── src/
│   ├── cloud/                      # Google Auth, Google Drive v3 sync, SAF local folder sync, syncManifest
│   ├── components/                 # Motion primitives, CategoryDrawer, AppDialog, RenameModal, WelcomeSplash, ThemeTransitionOverlay
│   ├── constants/                  # Shared tools catalog & default pinned tools
│   ├── db/                         # SQLite WAL + FTS5 schema & repository
│   ├── engines/                    # Offline PDF, DOCX, PPTX, Spreadsheet, and Archive engines
│   ├── services/                   # Categorizer, Scanner, Intent handler, Magic bytes, Duplicate finder, Creator, Exporter
│   ├── store/                      # Zustand stores (documents + custom dialog)
│   ├── theme/                      # Pure monochrome Day/Night palette
│   ├── viewers/                    # PDF, DOCX, PPTX, Spreadsheet, Text/Note, Image, Archive viewers
│   └── __tests__/                  # Jest unit test suites (28 tests across 7 suites)
├── app.config.ts                   # Expo SDK 58 config (com.phoneutility.folio, EAS Updates channel: preview)
└── eas.json                        # EAS build profiles (development, preview APK, production AAB)
```

---

## Development, Testing & Builds

### Typecheck & Unit Tests
```bash
npm run typecheck
npm test
```

### Local Android Release APK (Zero Cloud Queue)
Requires JDK 17 (`JAVA_HOME`) and Android SDK 35 (`ANDROID_HOME`):
```bash
npm run build:apk:local
```
Outputs signed release APK to `./folio.apk` (uses `org.gradle.daemon=false` to keep host RAM clean).

### Over-the-Air (OTA) JS Updates
Push UI/JS updates directly to installed `preview` APKs (pull via **Settings → Check for Updates**):
```bash
npx eas-cli update --branch preview --environment preview --message "Your update summary" --non-interactive
```

### Google Drive OAuth Setup (One-Time)
1. Open [Google Cloud Console](https://console.cloud.google.com/) → create a project → enable **Google Drive API**.
2. Create an **Android OAuth 2.0 Client ID** with package name `com.phoneutility.folio` and your release keystore SHA-1.
3. Paste the Client ID into **Folio → Settings → Google Drive Sync → Drive Client ID** (or set `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` before building), then tap **Sign in with Google**.
