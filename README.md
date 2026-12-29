# MedSutra Core

Locked Midnight Indigo (`#06060d`) study workspace with Violet / Cyan accents, single-source `catalog.json`, offline-ready `sw.js` (`medsutra-core-v10`), and Blogger parity XML (`medsutra-blogger-parity.xml`).

## Architecture
- **Top bar:** logo + `MedSutra Core` + `Resume`
- **Bottom bar:** `Home | CCH | NEET | MBBS`
- **NEET (6 sections):** `भौतिकी 11` (default), `रसायन विज्ञान 11`, `जीव विज्ञान 11` (`CH01`–`CH04`), `भौतिकी 12`, `रसायन विज्ञान 12`, `जीव विज्ञान 12` (`CH20`–`CH32` read-only `/preview` PDFs)
- **Live tracker:** `X / 720 अंक कवर (अनुमानित)` synced across all 6 NEET sections
- **Chapter folder:** openable `क्लास नोट्स` folder showing per-item `duration`, `completionCount`, chapter completed count, and `बाक़ी:` remaining items
- **Reader:** single-line bar (`Back` + title | `Annotate`, `Reload`, `Full Screen`), Annotate toolbar (`DRAW`, 5 color dots, `Pen`, `Hi`, `~2.2s` non-saved `Laser`, `Erase`, `Undo`, `Clear`), active visible reading timer (pauses when tab hidden), manual `सबमिट करें` button saving under `localStorage["medsutra_auto_tracker_v1"]`, and fullscreen Congratulations overlay when a chapter is completed.
- **Content governance:** chapters and links are added/deleted **solely inside Antigravity** (zero runtime add/delete UI or AI Studio sync).

## Files
- `index.html` — Main app shell
- `hub.css` — Midnight Indigo design system
- `hub.js` — SPA router, 6 NEET sections, `क्लास नोट्स` folder, `medsutra_auto_tracker_v1`
- `pdf_viewer.js` — Reader, Annotate, ~2.2s Laser, Reload, Full Screen, active reading timer
- `chapter_runtime.js` — Minimal `hi-IN`/`en-IN` TTS enhancer for standalone chapter HTML tools
- `catalog.json` — Single source of truth (19 chapters, 75 items)
- `manifest.json` / `sw.js` — PWA & cache (`medsutra-core-v10`)
- `medsutra-blogger-parity.xml` — Blogger parity theme generated from the same build
- `Chapters/` — 29 local interactive HTML study tools
