<div align="center">
  <img src="public/icon.png" alt="Webtoon Studio icon" width="96" height="96" />

  <h1>Webtoon Studio</h1>
  <p><strong>An end-to-end studio for turning manhwa &amp; webtoon chapters into narrated, ready-to-publish videos.</strong></p>

  <p>
    <img alt="React 19" src="https://img.shields.io/badge/React-19-20232a?style=flat-square&logo=react&logoColor=61dafb" />
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5+-3178c6?style=flat-square&logo=typescript&logoColor=white" />
    <img alt="Vite" src="https://img.shields.io/badge/Vite-8-646cff?style=flat-square&logo=vite&logoColor=white" />
    <img alt="Electron Windows" src="https://img.shields.io/badge/Desktop-Windows%20.exe-ee6d00?style=flat-square&logo=electron&logoColor=white" />
  </p>
</div>

---

## Demo Walkthrough

A step-by-step walkthrough recorded directly from the real **Webtoon Studio** interface — covering chapter import, per-scene manual cropping, safe bubble cleaning (`Before / After`), Script & Director, Voice Preview, Narration, drag-and-drop Timeline, and video rendering.

<div align="center">
  <a href="public/promo/webtoon-studio-comercial-16x9.mp4">
    <img src="public/promo/webtoon-studio-demo.gif" alt="Webtoon Studio workflow walkthrough" width="100%" />
  </a>
  <p><sub>Animated preview (2x speed, auto-plays on GitHub). Click the preview or <a href="public/promo/webtoon-studio-comercial-16x9.mp4">download the full HD MP4 (44.5s · 1280×720 · with audio)</a>.</sub></p>
</div>

---

## Overview

**Webtoon Studio** streamlines the repetitive production work behind narrated manhwa/webtoon videos — slicing chapters, adjusting individual panel crops, cleaning speech-bubble text, syncing scenes and audio on a timeline, and exporting ready-to-publish videos — **while keeping your creative identity front and center**.

Write your own scripts and record/import your own narration whenever you want; optional AI tools (Story Bible, script drafts, translation, bubble detection, and TTS voices) are there solely to speed up the workflow when you need them.

It runs as a **full-stack web application** (React + Express) and can be packaged as a **standalone Windows desktop executable (`.exe`)** with Electron using a single script.

---

## Key Features

### 1. Chapter Import, Scene Slicing & Per-Scene Manual Crop
- Import **`.zip` / `.cbz`**, **`.pdf`**, or multiple **image files** in natural reading order.
- **Automatic variance-based slicing** that splits tall vertical strips into individual panels while keeping a reference to each **uncut original source page** and exact crop coordinates (`sourceCrop`).
- **Interactive per-scene manual crop adjuster**: open the full uncut source page from any scene card, drag or resize the crop box (with neighboring cuts shown as dashed guides), fine-tune pixel coordinates (`X / Y / Width / Height`), view a live preview, and either **apply only to that scene** (preserving scripts, audio, order, and timeline) or **create a new scene from the same page**.
- Manual horizontal split, scene reordering, image replacement, include/skip toggles, and deletion.
- Built-in **demo chapter** so you can test the full pipeline right away.
- Silent **IndexedDB auto-save** plus full **JSON backup export/import**.

### 2. Speech Bubble Cleaning (Inpainting)
- **AI Vision-assisted detector** locates dialogue inside speech bubbles, thought bubbles, and caption boxes while ignoring SFX, signage, and artwork.
- **Safe automatic & batch cleaning** uses the same enclosed-stroke logic as the manual Magic Wand — checking border uniformity, ignoring artwork connected to box edges, skipping floating text over faces/scenery, and **preserving scenes you already cleaned manually** (with full **Undo / Redo** support).
- **Improved offline local detector** requires low-saturation white regions with multiple small enclosed dark strokes to prevent false positives on skin, skies, or clothing.
- Manual retouch toolkit: **Magic Wand**, **Rectangle Wipe**, **AI Brush**, **Color Brush** (`Alt + Click` eyedropper), **Restore Brush**, **Edge Trimming**, **Before / After** split slider, Zoom, and Undo / Redo.

### 3. Script Generation, Director & Multi-Language Translation
- **Write freely or use optional two-pass AI storytelling** (optimized for free-tier API quotas):
  - *Pass 1 (Story Bible)* reads the **full uncut original pages** in **batches of up to 4 pages** (minimal reasoning) to track **characters**, **glossary**, **running summary**, and **open questions**.
  - *Pass 2 (Narration Script)* writes up to **6 scenes per request** using the Story Bible context and cropped scenes (without duplicating full-page images to save tokens).
  - **Incremental resume & rate-limit protection**: automatically skips pages already read and scenes that already have a PT-BR script, paces requests safely between batches, distinguishes per-minute limits from daily quota exhaustion (no blind retry storms), prevents double-clicks, and includes a **Cancel** button during processing.
- **Narration Director**: keep your channel's own voice and storytelling identity.
  - Built-in presets: **Cronista de Impacto** (default high-momentum storytelling identity), **Cinema Sombrio**, and **Ágil para Shorts**.
  - Custom **script instructions** and dedicated **voice direction** (sent directly to TTS models to steer delivery).
  - Import and export custom Director profiles as **`.txt` / `.md`** files.
- Quick emotion tags (`[serious]`, `[low voice]`, `[tense]`, `[whispering]`, `[dramatic]`, `[surprised]`, `[short pause]`, `[long pause]`).
- Per-scene **AI rewrite** respecting your active Director profile.
- Incremental **SHA-1 cached translation** into **7 languages**: Portuguese (`PT`), English (`EN`), Spanish (`ES`), French (`FR`), Italian (`IT`), German (`DE`), and Japanese (`JA`).

### 4. Narration, Voice Preview & Voice Engines
- **Live Voice Preview** button next to the voice selector in both **Narration** and **Settings**:
  - Plays a cinematic sample line in the active language using your current **Director** voice direction.
  - Caches generated samples in memory for instant replay without extra API calls, uses free native ElevenLabs `preview_url` clips when available, and stops automatically when switching voices.
- **Gemini TTS (built-in, free tier)** via `gemini-3.8-flash-lite-tts` (`Kore`, `Puck`, `Charon`, `Fenrir`, `Zephyr`).
- Optional **ElevenLabs** (`ELEVENLABS_API_KEY`) — automatically loads your account voices with configurable stability and seed.
- Optional **OpenAI TTS** (`OPENAI_API_KEY`) — `gpt-4o-mini-tts` honoring your active **voice direction**.
- **SHA-1 audio cache** skips unchanged lines during batch synthesis.
- **Manual audio import** per scene (always takes priority over generated audio — ideal when recording your own voice).

### 5. Timeline Editor & Video Export
- Real-time preview and Canvas export in **`16:9` (YouTube)** or **`9:16` (Shorts / Reels)**.
- Mirrored blurred backdrop, vertical strip scroll, alternating Ken Burns motion, and smooth transitions (`variadas`, `suave`, `corte`).
- **Drag-and-drop timeline**: reorder video clips, resize clip durations from the right edge, and freely drag narration audio clips horizontally with **magnetic snap**.
- **Overlap detection** highlights colliding audio segments in red with a one-click **Align without overlap** button.
- Add extra **music / SFX tracks** with per-track start time and volume, mixed through a soft limiter (`DynamicsCompressorNode`).
- Draggable playhead scrubbing and direct video export from the browser.

### 6. Studio Settings
- Live server-side status check for Gemini, ElevenLabs, and OpenAI TTS.
- **Easy local API key file (`chaves_api.txt`)** for the Windows desktop `.exe`: one-click **Open `chaves_api.txt` (Notepad)** button inside Settings, automatic hot-reload when clicking **Refresh status** (no app restart needed), and copyable placeholder template.
- Adjustable **Gemini reasoning depth** (`low` / `minimal`), **image analysis resolution** (`720px` / `900px` / `1200px`), default video format, default pause between scenes, default voice provider/voice (with inline **Preview**), and ElevenLabs stability & seed.

---

## Requirements

- **Node.js 22 LTS** or newer (`node -v`)
- A **Google Gemini API key** (`GEMINI_API_KEY`) — required for Story Bible, script generation, translation, AI bubble detection, and Gemini TTS.
- *(Optional)* **ElevenLabs API key** (`ELEVENLABS_API_KEY`) and/or **OpenAI API key** (`OPENAI_API_KEY`) for additional TTS voices.

---

## Installation (Web App)

1. **Clone the repository**
   ```bash
   git clone https://github.com/YOUR_USERNAME/webtoon-studio.git
   cd webtoon-studio
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure environment variables**
   Copy `.env.example` to `.env` and fill in your keys:
   ```bash
   cp .env.example .env
   ```
   ```env
   GEMINI_API_KEY="your-gemini-api-key"
   ELEVENLABS_API_KEY=""
   OPENAI_API_KEY=""
   APP_URL="http://localhost:3000"
   ALLOW_WEB_API_KEYS="true"
   ```
   *(Set `ALLOW_WEB_API_KEYS="true"` only on your private local/self-hosted server. Leave it unset on public websites so visitors cannot use your API keys.)*

4. **Start the development server**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000` in your browser.

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts Express + Vite middleware dev server on port `3000`. |
| `npm run build` | Builds the frontend bundle into `dist/`. |
| `npm run build:server` | Bundles `server.ts` into `dist-server/server.mjs` via `esbuild`. |
| `npm start` | Runs the compiled production server (`dist-server/server.mjs`). |
| `npm run lint` | Runs TypeScript type checking (`tsc --noEmit`). |
| `npm run dist:win` | Builds frontend + server and packages the Windows `.exe` via Electron Builder. |

---

## Building the Windows Executable (`.exe`)

On a Windows PC with **Node.js 22 LTS** installed:

1. Extract or clone the repository into a folder (e.g., `Desktop\WebtoonStudio`).
2. Double-click **`criar_exe.bat`**.
   - Installs dependencies, `electron`, and `electron-builder`.
   - Builds the web UI (`dist/`) and bundles the embedded Express server (`dist-server/server.mjs`).
   - Outputs both the **portable `.exe`** and the **NSIS installer** into `release\`, and copies `chaves_api.txt` (from `chaves_api.example.txt`) into `release\`.
3. Open **`release\chaves_api.txt`** in Notepad (or click **Settings → Open `chaves_api.txt` (Notepad)** inside the app) and paste your `GEMINI_API_KEY` (and optional `ELEVENLABS_API_KEY` / `OPENAI_API_KEY`).
   - The portable `.exe` reads `chaves_api.txt` directly from the folder where the `.exe` lives (`PORTABLE_EXECUTABLE_DIR`), ignores UTF-8 BOM marks, and falls back to `%APPDATA%\Webtoon Studio\chaves_api.txt` if installed in a read-only folder.
4. Save (`Ctrl+S`) and click **Refresh status** — keys hot-reload immediately with **no rebuild or restart required**.
5. Launch **`Webtoon Studio 1.0.0.exe`** (or run the installer).

If any step fails on Windows, check **`build_exe.log`** in the project root (the script also prints the last 30 lines automatically).

---

## How to Use

1. **Chapter** — Import a `.zip`/`.cbz`, `.pdf`, or images (or click the demo chapter button). Use the crop icon (**Adjust crop**) on any scene card to re-frame from its uncut original page without affecting other scenes, split/reorder panels, and toggle which scenes are active.
2. **Clean** — Run safe **Auto-clean** / **Batch clean** (preserves already-cleaned scenes and protects faces/scenery), or touch up any speech bubble manually with the Magic Wand, Rectangle, AI Brush, Color Brush (`Alt+Click` eyedropper), or Restore Brush. Verify results with the **Before / After** slider.
3. **Script** — Write your own script directly, or open **Director** to choose a preset / upload a `.txt` style guide and run the optional **Generate story bible and script** (batched with automatic resume if interrupted). Add emotion tags, rewrite individual scenes, or translate pending lines to any of the 7 languages.
4. **Narration** — Pick your language and voice (Gemini TTS, ElevenLabs, or OpenAI TTS), click **Preview** to audition the voice with your active Director tone, click **Narrate all active scenes**, or upload your own recorded audio files to override specific scenes.
5. **Editor** — Choose `16:9` or `9:16`, drag video clips to reorder, drag right edges to adjust durations, drag narration clips horizontally to fix timing or click **Align without overlap**, add optional background music/SFX, preview playback, and export your final video.

---

## Security & Privacy

- All API keys stay strictly on the server (`process.env` in private web hosting, or local `chaves_api.txt` / `.env` next to the Windows `.exe`).
- **Public-web protection**: server AI/TTS endpoints are blocked (`HTTP 403`) by default on web deployments unless `ALLOW_WEB_API_KEYS=true` is explicitly set (or running inside the Electron desktop `.exe`), so public visitors can still use all manual/local tools without consuming your keys.
- API error details shown to the user sanitize any key-like tokens (`AIza...`, `sk-...`).
- Private keys are **never** stored in browser storage, sent to the renderer, or rendered inside UI input fields.
- `.gitignore` excludes `.env*` (except `.env.example`), `chaves_api.txt`, `*.pem`, `*.key`, `*.log`, `dist/`, `dist-server/`, and `release/`.
- Incoming API parameters (reasoning level, stability, seed, text lengths) and detected bubble bounding boxes are validated and clamped on the server.

---

## Project Structure

```text
├── electron/             # Electron main process, preload script, and app icons (.png / .ico)
├── public/               # Static icon, favicon.ico, and promo assets (demo GIF & full HD 16:9 MP4)
├── scripts/              # Cross-platform server bundler (build-server.mjs)
├── src/
│   ├── components/       # Workflow stages, Settings modal, and shared UI controls
│   ├── lib/              # Import/slicing, local inpainting engine, storage, video exporter
│   ├── types/            # Shared TypeScript types, Director presets, and defaults
│   ├── App.tsx           # App shell and navigation
│   └── index.css         # Tailwind CSS v4 industrial design tokens
├── server.ts             # Express backend & AI / TTS proxy routes
├── criar_exe.bat          # One-click Windows executable builder
├── electron-builder.json  # Electron Builder configuration (portable + NSIS)
├── chaves_api.example.txt # Plain-text API keys template for Windows (no secrets)
└── .env.example           # Environment variable template (no secrets)
```

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, JSZip, PDF.js, IndexedDB, HTML5 Canvas, Web Audio API, MediaRecorder
- **Backend:** Node.js 22, Express 4, `@google/genai`, `dotenv`
- **Desktop Packaging:** Electron, `electron-builder`, `esbuild`

---

## Support the Project

If **Webtoon Studio** helped you and you would like to support the development of more free tools, you can contribute using any of the wallets below:

- **Ethereum:** `0x933A7114E944717687365f644094E36e7ffD4B0C`
- **Bitcoin:** `bc1qsudugrr045h0qewf3z5hqrwda32zyz6r4kfke3`
- **Arbitrum:** `0x933A7114E944717687365f644094E36e7ffD4B0C`
- **BNB Chain:** `0x933A7114E944717687365f644094E36e7ffD4B0C`
- **Polygon:** `0x933A7114E944717687365f644094E36e7ffD4B0C`

Thank you for your support!
