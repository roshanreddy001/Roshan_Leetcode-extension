# LeetCode AutoSync — Cross-Browser Extension (MV3)

Automatically organizes every accepted LeetCode solution into your central GitHub repository across **29 DSA categories** and **3 difficulty levels** (`Easy`, `Medium`, `Hard`).

## Supported Browsers
- **Google Chrome** / **Brave** / **Opera** / **Vivaldi** / **Arc** (`dist/chrome/`)
- **Microsoft Edge** (`dist/edge/`)
- **Mozilla Firefox** Desktop & Android MV3 (`dist/firefox/` & `dist/packages/leetcode-autosync-firefox.xpi`)
- **Apple Safari** macOS & iOS via Xcode Web Extension Converter (`dist/safari/`)

## Build & Verify
```bash
npm run verify
```
This runs:
1. `npm run icons` — Generates `assets/icons/icon-{16,32,48,128}.png` + `icon.svg`.
2. `npm run build` — Produces browser-specific MV3 bundles in `dist/<browser>/` and packaged `.zip`/`.xpi` files in `dist/packages/`.
3. `npm test` — Runs the automated test suite covering classification, duplicate detection, formatting, analytics, GitHub sync orchestration, and cross-browser manifest validation.

## Loading Locally
- **Chrome / Edge / Brave / Opera / Vivaldi**:
  1. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`).
  2. Enable **Developer mode**.
  3. Click **Load unpacked** and select `dist/chrome` (or `dist/edge`).
- **Firefox**:
  1. Open `about:debugging#/runtime/this-firefox`.
  2. Click **Load Temporary Add-on...** and select `dist/firefox/manifest.json`.
- **Safari (macOS)**:
  1. Run `xcrun safari-web-extension-converter dist/safari --app-name "LeetCode AutoSync"`.
  2. Build and enable the extension in Safari Settings → Extensions.

## GitHub Setup
1. Open the extension **Dashboard** → **GitHub Sync**.
2. Create a **Fine-Grained Personal Access Token** scoped to your target repository with `Contents: Read and Write` and `Metadata: Read`.
3. Verify the token, select an existing repository or create a new one, and optionally click **Initialize 29 DSA Folders & README**.
