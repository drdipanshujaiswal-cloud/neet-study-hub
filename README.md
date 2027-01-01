# MedSutra Core

Locked Midnight Indigo (`#06060d`) study workspace with Violet / Cyan accents, single-source `catalog.json`, offline-ready `sw.js` (`medsutra-core-v16`), and Blogger parity XML (`medsutra-blogger-parity.xml`).

## Locked Scope
- **Top bar:** logo + `MedSutra Core` + `Home` + `Resume`
- **Bottom bar:** `कक्षा 12` (active by default)
- **Biology Class 12 (`bio12`):** `CH20`–`CH32` (`13` chapters, `18` items total) inside openable `क्लास नोट्स` folders (zero pre-checked marks on initial load)
  - **`CH20` (`BIO12_CH01` — अध्याय 1: पुष्पी पादपों में लैंगिक जनन):** `Class Notes (PDF)` + `5` bundled offline HTML modules under `Chapters/bio12_ch01/` (`BookTrack`, `RevisionTrack`, `ExamArena`, `PYQVault`, `BIOCODE`).
  - `CH21`–`CH32`: read-only Google Drive `/preview` PDFs.
- **Live tracker:** `X / 720 अंक कवर (अनुमानित)`
- **Reader:** single-line bar (`Back` + title | Zoom `−` / `%` / `+` / `Fit W`↔`Fit P`, `Annotate`, `Reload`, `Full Screen`), Annotate toolbar (`DRAW`, 5 color dots, `Pen`, `Hi`, `~2.2s` non-saved `Laser`, `Erase`, `Undo`, `Clear`), active visible reading timer (pauses when tab hidden), manual `सबमिट करें` button saving under `localStorage["medsutra_auto_tracker_v1"]`, and fullscreen Congratulations overlay when a chapter finishes.
- **Content governance:** chapters and links are added/deleted **solely inside Antigravity** (zero runtime add/delete UI or AI Studio sync).

## Files
- `index.html` — Main app shell
- `hub.css` — Midnight Indigo design system
- `hub.js` — SPA router (default `जीव विज्ञान 12`, `Home`, `क्लास नोट्स` folder, stale localStorage eviction, `medsutra_auto_tracker_v1`)
- `pdf_viewer.js` — Reader, Zoom (`transform-origin: top center`), Annotate, ~2.2s Laser, Reload, Full Screen, active reading timer
- `chapter_runtime.js` — Minimal `hi-IN`/`en-IN` TTS enhancer & Service Worker registration
- `catalog.json` — Single source of truth (13 Biology Class 12 chapters, 18 items)
- `Chapters/bio12_ch01/` — 5 self-contained offline HTML modules for `BIO12_CH01`
- `manifest.json` / `sw.js` — PWA & cache (`medsutra-core-v16`)
- `medsutra-blogger-parity.xml` — Blogger parity theme generated from the same build
