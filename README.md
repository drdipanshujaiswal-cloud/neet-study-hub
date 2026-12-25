# NEET Study Hub (`neet-study-hub`)

Offline-ready NEET UG Biology study hub designed for **GitHub Pages** sub-path deployment (`https://<OWNER>.github.io/neet-study-hub/`).

## 📁 Folder Structure

All chapter directories and tool files inside `Chapters/` use lowercase `snake_case` without spaces or hidden Unicode characters (prevents case-sensitive 404 errors on GitHub Pages):

```text
neet-study-hub/
├── index.html                  # Main PWA Study Hub portal
├── hub.css                     # Warm academic daylight theme + dark mode
├── hub.js                      # Catalog, resume card, filters, TTS test, backup/restore
├── chapter_runtime.js          # Shared localStorage resume tracking + hi-IN/en-IN TTS enhancer
├── manifest.json               # Relative-path PWA manifest (start_url: ./index.html)
├── sw.js                       # Offline-first Service Worker precaching all 24 HTML tools
├── catalog.json                # Chapter & tool metadata (relative ./Chapters/... links)
├── drive_links.json            # Placeholder slots for heavy .zip backups & videos on Google Drive
├── assets/
│   ├── favicon.svg
│   ├── icon_192.png
│   └── icon_512.png
├── .github/workflows/pages.yml # Automated GitHub Pages deployment (main branch)
└── Chapters/
    ├── 01_jeev_jagat/                (जीव जगत — from CH01)
    ├── 02_jeev_jagat_ka_vargikaran/  (जीव जगत का वर्गीकरण — from CH02)
    ├── 03_vanaspati_jagat/           (वनस्पति जगत — from CH03)
    └── 04_prani_jagat/               (प्राणि जगत — from CH04)
        ├── cbt_flow.html             # CBT_FLOW (ExamArena)
        ├── pyq_vault.html            # CBT_FLOW (PYQVault)
        ├── bio_hack_flow.html        # BIO_HACK_FLOW (BioCode)
        ├── ncert_flow.html           # NCERT_FLOW (LineLens)
        ├── memokey_flow.html         # NCERT_FLOW (MemoKey)
        └── chapter_sonic_book.html   # BOOK_FLOW (SonicBook)
```

## ✅ Key Guarantees

- **Relative paths everywhere:** `./Chapters/...` from root, `../../index.html` and `../../chapter_runtime.js` from chapters — works seamlessly under `/neet-study-hub/` sub-path.
- **`localStorage` resume tracking:** Saves last-opened chapter/tool, scroll %, and completion state under namespaced keys (`neet_study_hub_v1:*`). Includes JSON Export/Import backup.
- **`hi-IN` / `en-IN` `speechSynthesis`:** Shared runtime automatically selects the best Hindi / Indian English voice (including for older SonicBook/BioCode decks that lacked `voiceschanged` fallback) and persists the user's mode preference.
- **No heavy binaries in Git:** `.gitignore` blocks `.zip`, `.mp4`, `.mkv`, `.avi`, `.mov`, etc. Add your Google Drive share links inside `drive_links.json`.

## 🚀 Deploying to GitHub Pages

1. Push this repository to `main` on GitHub (`drdipanshujaiswal-cloud/neet-study-hub`).
2. In **Settings → Pages**, set **Source** to **GitHub Actions** (the included `.github/workflows/pages.yml` builds and publishes automatically on every push to `main`).
3. Verify the live site at `https://<OWNER>.github.io/neet-study-hub/`.
