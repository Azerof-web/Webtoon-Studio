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

## Overview

**Webtoon Studio** automates the entire workflow behind narrated manhwa/webtoon recap videos — from importing raw chapters and erasing speech-bubble text to directing the script, translating into 7 languages, synthesizing expressive voiceovers, and editing on a drag-and-drop timeline.

It runs as a **full-stack web application** (React + Express) and can be packaged as a **standalone Windows desktop executable (`.exe`)** with Electron using a single script.

> **Demo commercial included:** `public/promo/webtoon-studio-comercial-16x9.mp4` (also playable and downloadable inside the in-app **Settings** modal).

---

## Key Features

### 1. Chapter Import & Scene Slicing
- Import **`.zip` / `.cbz`**, **`.pdf`**, or multiple **image files** in natural reading order.
- **Automatic variance-based slicing** that splits tall vertical strips into individual panels.
- Manual horizontal split, scene reordering, image replacement, include/skip toggles, and deletion.
- Built-in **demo chapter** so you can test the full pipeline right away.
- Silent **IndexedDB auto-save** plus full **JSON backup export/import**.

### 2. Speech Bubble Cleaning (Inpainting)
- **AI Vision-assisted detector** locates speech bubbles, thought bubbles, and caption boxes while preserving background signage.
- **Local harmonic/diffusion inpainting engine** samples bubble background color automatically (light, dark, and colored bubbles) and erases glyphs without damaging black bubble borders.
- Manual retouch toolkit: **Magic Wand**, **Rectangle Wipe**, **AI Brush**, **Color Brush** (`Alt + Click` eyedropper), **Restore Brush**, **Edge Trimming**, **Batch Clean**, **Before / After** split slider, Zoom, and Undo / Redo.
- Offline local detector fallback when no Vision API is available.

### 3. Script Generation, Director & Multi-Language Translation
- **Two-pass AI storytelling**:
  - *Pass 1 (Story Bible)* reads the chapter in order to maintain consistent **characters**, **glossary**, **running summary**, and **open questions**.
  - *Pass 2 (Narration Script)* writes scene-by-scene narration strictly grounded in the panels and Story Bible.
- **Narration Director**: take full creative control over how the narrator writes and performs.
  - Built-in presets: **Cronista de Impacto** (default high-momentum storytelling identity), **Cinema Sombrio**, and **Ágil para Shorts**.
  - Custom **script instructions** and dedicated **voice direction** (sent directly to TTS models to steer delivery).
  - Import and export custom Director profiles as **`.txt` / `.md`** files.
- Quick emotion tags (`[serious]`, `[low voice]`, `[tense]`, `[whispering]`, `[dramatic]`, `[surprised]`, `[short pause]`, `[long pause]`).
- Per-scene **AI rewrite** respecting your active Director profile.
- Incremental **SHA-1 cached translation** into **7 languages**: Portuguese (`PT`), English (`EN`), Spanish (`ES`), French (`FR`), Italian (`IT`), German (`DE`), and Japanese (`JA`).

### 4. Narration & Voice Engines
- **Gemini TTS (built-in, free tier)** via `gemini-3.8-flash-lite-tts` (`Kore`, `Puck`, `Charon`, `Fenrir`, `Zephyr`).
- Optional **ElevenLabs** (`ELEVENLABS_API_KEY`) — automatically loads your account voices with configurable stability and seed.
- Optional **OpenAI TTS** (`OPENAI_API_KEY`) — `gpt-4o-mini-tts` honoring your active **voice direction**.
- **SHA-1 audio cache** skips unchanged lines during batch synthesis.
- **Manual audio import** per scene (always takes priority over generated audio).

### 5. Timeline Editor & Video Export
- Real-time preview and Canvas export in **`16:9` (YouTube)** or **`9:16` (Shorts / Reels)**.
- Mirrored blurred backdrop, vertical strip scroll, alternating Ken Burns motion, and smooth transitions (`variadas`, `suave`, `corte`).
- **Drag-and-drop timeline**: reorder video clips, resize clip durations from the right edge, and freely drag narration audio clips horizontally with **magnetic snap**.
- **Overlap detection** highlights colliding audio segments in red with a one-click **Align without overlap** button.
- Add extra **music / SFX tracks** with per-track start time and volume, mixed through a soft limiter (`DynamicsCompressorNode`).
- Draggable playhead scrubbing and direct video export from the browser.

### 6. Studio Settings
- Live server-side status check for Gemini, ElevenLabs, and OpenAI TTS.
- Copyable `.env` template (placeholder names only — no secrets exposed).
- Adjustable **Gemini reasoning depth** (`low` / `minimal`), **image analysis resolution** (`720px` / `900px` / `1200px`), default video format, default pause between scenes, default voice provider/voice, and ElevenLabs stability & seed.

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
   ```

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
| `npm run lint` | Runs TypeScript type checking (`tsc --noEmit`). |
| `npm run dist:win` | Builds frontend + server and packages the Windows `.exe` via Electron Builder. |

---

## Building the Windows Executable (`.exe`)

On a Windows PC with **Node.js 22 LTS** installed:

1. Extract or clone the repository into a folder (e.g., `Desktop\WebtoonStudio`).
2. Double-click **`criar_exe.bat`**.
   - Installs dependencies, `electron`, and `electron-builder`.
   - Builds the web UI (`dist/`) and bundles the embedded Express server (`dist-server/server.mjs`).
   - Outputs both the **portable `.exe`** and the **NSIS installer** into `release\`, and copies `.env` to `release\.env`.
3. Open **`release\.env`** in Notepad and add your `GEMINI_API_KEY` (and optional `ELEVENLABS_API_KEY` / `OPENAI_API_KEY`). No rebuild is needed when changing keys.
4. Launch **`Webtoon Studio 1.0.0.exe`** (or run the installer).

If any step fails on Windows, check **`build_exe.log`** in the project root (the script also prints the last 30 lines automatically).

---

## How to Use

1. **Chapter** — Import a `.zip`/`.cbz`, `.pdf`, or images (or click the demo chapter button). Adjust slice sensitivity if needed, split/reorder panels, and toggle which scenes are active.
2. **Clean** — Run AI bubble detection + batch clean, or touch up any speech bubble manually with the Magic Wand, Rectangle, AI Brush, Color Brush (`Alt+Click` eyedropper), or Restore Brush. Verify results with the **Before / After** slider.
3. **Script** — Open **Director** to choose a preset or write/upload your own narration style and voice direction. Click **Generate story bible and script**, review the Story Bible and lines, apply emotion tags or per-scene AI rewrites, and translate pending lines to any of the 7 languages.
4. **Narration** — Pick your language and voice (Gemini TTS, ElevenLabs, or OpenAI TTS), click **Narrate all active scenes**, preview clips, or upload custom audio files to override specific scenes.
5. **Editor** — Choose `16:9` or `9:16`, drag video clips to reorder, drag right edges to adjust durations, drag narration clips horizontally to fix timing or click **Align without overlap**, add optional background music/SFX, preview playback, and export your final video.

---

## Security & Privacy

- All API keys stay strictly on the server (`process.env` in web hosting, or `release\.env` next to the Windows `.exe`).
- Private keys are **never** stored in browser storage or rendered inside UI input fields.
- `.gitignore` excludes `.env*` (except `.env.example`), `*.pem`, `*.key`, `*.log`, `dist/`, `dist-server/`, and `release/`.
- Incoming API parameters (reasoning level, stability, seed, text lengths) are validated and clamped on the server.

---

## Project Structure

```text
├── electron/             # Electron main process, preload script, and app icons (.png / .ico)
├── public/               # Static icon and included promo video (16:9 MP4)
├── scripts/              # Cross-platform server bundler (build-server.mjs)
├── src/
│   ├── components/       # Workflow stages, Settings modal, and shared UI controls
│   ├── lib/              # Import/slicing, local inpainting engine, storage, video exporter
│   ├── types/            # Shared TypeScript types, Director presets, and defaults
│   ├── App.tsx           # App shell and navigation
│   └── index.css         # Tailwind CSS v4 industrial design tokens
├── server.ts             # Express backend & AI / TTS proxy routes
├── criar_exe.bat         # One-click Windows executable builder
├── electron-builder.json # Electron Builder configuration (portable + NSIS)
└── .env.example          # Environment variable template (no secrets)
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
