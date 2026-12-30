# MedSutra Core

Locked Midnight Indigo (`#06060d`) study workspace with Violet / Cyan accents, single-source `catalog.json`, offline-ready `sw.js` (`medsutra-core-v13`), and Blogger parity XML (`medsutra-blogger-parity.xml`).

## Locked Scope
- **Top bar:** logo + `MedSutra Core` + `Resume`
- **Bottom bar:** `Home | कक्षा 11 | कक्षा 12`
- **Class 11 (`bio11`, CH01–CH04 only):** `CH01 · जीव जगत`, `CH02 · जीव जगत का वर्गीकरण`, `CH03 · वनस्पति जगत`, `CH04 · प्राणी जगत`
- **Class 12 Biology (`bio12`, 13 read-only `/preview` PDFs):** `CH20`–`CH32` inside openable `क्लास नोट्स` folders (zero pre-checked marks on initial load)
- **Live tracker:** `X / 720 अंक कवर (अनुमानित)` synced across Class 11 & Class 12
- **Reader:** single-line bar (`Back` + title | Zoom `−` / `%` / `+` / `Fit W`↔`Fit P`, `Annotate`, `Reload`, `Full Screen`), Annotate toolbar (`DRAW`, 5 color dots, `Pen`, `Hi`, `~2.2s` non-saved `Laser`, `Erase`, `Undo`, `Clear`), active visible reading timer (pauses when tab hidden), manual `सबमिट करें` button saving under `localStorage["medsutra_auto_tracker_v1"]`, and fullscreen Congratulations overlay when a chapter finishes.
- **Content governance:** chapters and links are added/deleted **solely inside Antigravity** (zero runtime add/delete UI or AI Studio sync).

## Files
- `index.html` — Main app shell
- `hub.css` — Midnight Indigo design system
- `hub.js` — SPA router (Home, Class 11, Class 12, Chapter `क्लास नोट्स` folder), `medsutra_auto_tracker_v1`
- `pdf_viewer.js` — Reader, Zoom (`transform-origin: top center`), Annotate, ~2.2s Laser, Reload, Full Screen, active reading timer
- `chapter_runtime.js` — Minimal `hi-IN`/`en-IN` TTS enhancer for standalone chapter HTML tools
- `catalog.json` — Single source of truth (17 chapters: 4 Class 11 + 13 Class 12)
- `manifest.json` / `sw.js` — PWA & cache (`medsutra-core-v13`)
- `medsutra-blogger-parity.xml` — Blogger parity theme generated from the same build
- `Chapters/` — 24 local interactive HTML study tools (`01_jeev_jagat` through `04_prani_jagat`)
