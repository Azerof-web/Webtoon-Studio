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

**Webtoon Studio** streamlines the repetitive production work behind narrated manhwa/webtoon videos — slicing chapters, adjusting individual panel crops, cleaning speech-bubble text, syncing scenes and audio on a timeline, and exporting ready-to-publish videos — **while keeping your creative identity front and center**.

Write your own scripts and record/import your own narration whenever you want; optional AI tools (Story Bible, script drafts, translation, bubble detection, and TTS voices) are there solely to speed up the workflow when you need them.

It runs as a **full-stack web application** (React + Express) and can be packaged as a **standalone Windows desktop executable (`.exe`)** with Electron using a single script.

> **Demo walkthrough video included:** `public/promo/webtoon-studio-comercial-16x9.mp4` (44.5s · 16:9 · 1280×720 · no narration — also playable and downloadable inside the in-app **Settings** modal).

---

## Demo Walkthrough

A step-by-step screen walkthrough recorded directly from the real **Webtoon Studio** interface — covering chapter import, per-scene manual cropping, safe bubble cleaning (`Before / After`), Script & Director, Voice Preview, Narration, drag-and-drop Timeline, and video rendering:

<p align="center">
  <!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate" />
    <meta http-equiv="Pragma" content="no-cache" />
    <meta http-equiv="Expires" content="0" />
    <title>Cookie check</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
    <style>
      :root {
        color-scheme: light dark;
      }

      body {
        font-family: 'Inter', Helvetica, Arial, sans-serif;
        background: light-dark(#F8F8F7, #191919);
        color: light-dark(#1f1f1f, #e3e3e3);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        min-height: 100vh;
        margin: 0;
        padding: 20px;
        text-align: center;
      }

      .container {
        background: light-dark(#FFFFFF, #1F1F1F);
        padding: 32px;
        border-radius: 16px;
        border: 1px solid light-dark(#E2E3E4, #3E3E3E);
        max-width: min(80%, 500px);
        width: 100%;
        color: light-dark(#2B2D31, #D4D4D4);
      }

      h1 {
        font-size: 20px;
        font-weight: 500;
        margin-top: 1rem;
        margin-bottom: 1rem;
        color: light-dark(#2B2D31, #D4D4D4);
      }

      p {
        font-size: 14px;
        color: light-dark(#2B2D31, #D4D4D4);
        line-height: 21px;
        margin: 0 0 1.5rem 0;
      }

      .icon {
        margin-bottom: 1rem;
        line-height: 0;
      }

      .button-container {
        display: flex;
        justify-content: flex-end;
        gap: 10px;
        margin-top: 2rem;
      }

      button {
        background-color: light-dark(#fff, #323232);
        color: light-dark(#2B2D31, #FCFCFC);
        border: 1px solid light-dark(#E2E3E4, #3E3E3E);
        border-radius: 12px;
        padding: 8px 12px;
        font-size: 14px;
        line-height: 21px;
        cursor: pointer;
        transition: background-color 0.2s;
        font-weight: 400;
        font-family: 'Inter', Helvetica, Arial, sans-serif;
        width: 100%;
      }

      button:hover {
        background-color: light-dark(#EAEAEB, #424242);
      }

      .hidden {
        display: none;
      }

      /* Loading Spinner Animation */
      .spinner {
        margin: 0 auto 1.5rem auto;
        width: 40px;
        height: 40px;
        border: 4px solid light-dark(#f0f0f0, #262626);
        border-top: 4px solid light-dark(#076eff, #87a9ff); /* Blue color */
        border-radius: 50%;
        animation: spin 1s linear infinite;
      }

      .logo {
        border-radius: 10px;
        display: block;
        margin: 0 auto 2rem auto;
      }

      .logo.hidden {
        display: none;
      }

      @keyframes spin {
        0% {
          transform: rotate(0deg);
        }
        100% {
          transform: rotate(360deg);
        }
      }
    </style>
  </head>
  <body>
    <div class="container">
      <img
        class="logo"
        src="https://www.gstatic.com/images/branding/productlogos/ai_studio/v1/web-512dp/logo_ai_studio_color_1x_web_512dp.png"
        alt="AI Studio Logo"
        width="256"
        height="256"
      />
      <div class="spinner"></div>
      <div id="error-ui" class="hidden">
        <div class="icon">
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            width="48px"
            height="48px"
            fill="#D73A49"
          >
            <path
              d="M12,2C6.486,2,2,6.486,2,12s4.486,10,10,10s10-4.486,10-10S17.514,2,12,2z M13,17h-2v-2h2V17z M13,13h-2V7h2V13z"
            />
          </svg>
        </div>
        <div id="stepOne" class="text-container">
          <h1>Action required to load your app</h1>
          <p>
            It looks like your browser is blocking a required security cookie, which is common on
            older versions of iOS and Safari.
          </p>
          <div class="button-container">
            <button id="authInSeparateWindowButton" onclick="redirectToReturnUrl(true)">Authenticate in new window</button>
          </div>
        </div>
        <div id="stepTwo" class="text-container hidden">
          <h1>Action required to load your app</h1>
          <p>
            It looks like your browser is blocking a required security cookie, which is common on
            older versions of iOS and Safari.
          </p>
          <div class="button-container">
            <button id="interactButton" onclick="redirectToReturnUrl(false)">Close and continue</button>
          </div>
        </div>
        <div id="stepThree" class="text-container hidden">
          <h1>Almost there!</h1>
          <p>
            Grant permission for the required security cookie below.
          </p>
          <div class="button-container">
            <button id="grantPermissionButton" onclick="grantStorageAccess()">Grant permission</button>
          </div>
        </div>
      </div>
    </div>
    <script>
      const AUTH_FLOW_TEST_COOKIE_NAME = '__SECURE-aistudio_auth_flow_may_set_cookies';
      const COOKIE_VALUE = 'true';

      function getCookie(name) {
        const cookies = document.cookie.split(';');
        for (let i = 0; i < cookies.length; i++) {
          let cookie = cookies[i].trim();
          if (cookie.startsWith(name + '=')) {
            return cookie.substring(name.length + 1);
          }
        }
        return null;
      }

      function setAuthFlowTestCookie() {
        // Set the cookie's TTL to 1 minute. This is a short lived cookie because it is only used
        // when the user does not have an auth token or their auth token needs to be reset.
        // Making this cookie too long-lived allows the user to get into a state where they can't
        // mint a new auth token.
        document.cookie = `${AUTH_FLOW_TEST_COOKIE_NAME}=${COOKIE_VALUE}; Path=/; Secure; SameSite=None; Domain=${window.location.hostname}; Partitioned; Max-Age=60;`;
      }

      /**
       * Returns true if the test cookie is set, false otherwise.
       */
      function authFlowTestCookieIsSet() {
        return getCookie(AUTH_FLOW_TEST_COOKIE_NAME) === COOKIE_VALUE;
      }

      /**
       * Returns the return_url query param as a URL if it has the same scheme and origin as this
       * page, or null otherwise. The auth script only sends users here with a return url on the
       * applet's own origin, so any other url (another site, or a scheme such as javascript:,
       * data: or blob:) is rejected.
       */
      function getSameOriginReturnUrl() {
        const returnUrlStr = new URLSearchParams(window.location.search).get('return_url');
        if (!returnUrlStr) {
          return null;
        }
        let returnUrl;
        try {
          returnUrl = new URL(returnUrlStr);
        } catch (err) {
          return null;
        }
        if (
          returnUrl.protocol !== window.location.protocol ||
          returnUrl.origin !== window.location.origin
        ) {
          return null;
        }
        return returnUrl;
      }

      /**
       * Redirects to the return url. If autoClose is true, then the return url will be opened in a
       * new window, and it will be closed automatically when the page loads.
       * Options:
       *   storageAccessGranted: if true, appends __storage_access_granted=1 to
       *   the return url so the Lua auth script can set the test cookie
       *   server-side (needed for Safari/iOS where document.cookie is blocked).
       */
      async function redirectToReturnUrl(autoClose, storageAccessGranted = false) {
        const returnUrl = getSameOriginReturnUrl();
        if (!returnUrl) {
          console.error('Return URL blocked: it must be on the same origin as this page');
          return;
        }

        if (storageAccessGranted) {
          returnUrl.searchParams.set('__storage_access_granted', '1');
        }

        if (autoClose) {
          returnUrl.searchParams.set('__auto_close', '1');
          const url = new URL(window.location.href);
          url.searchParams.set('return_url', returnUrl.toString());
          // Land on the cookie check page first, so the user can interact with it before proceeding
          // to the return url where cookies can be set.
          window.open(url.toString(), '_blank');
          const hasAccess = await document.hasStorageAccess();
          document.querySelector('#stepOne').classList.add('hidden');
          if (!hasAccess) {
            document.querySelector('#stepThree').classList.remove('hidden');
          } else {
            window.location.reload();
          }
        } else {
          window.location.href = returnUrl.toString();
        }
      }

      /**
       * Grants the browser permission to set cookies. If successful, then it redirects to the
       * return url.
       */
      async function grantStorageAccess() {
        try {
          await document.requestStorageAccess();
          // Recent Safari/iOS versions block document.cookie entirely in
          // cross-site iframes, even after requestStorageAccess(). Only
          // server-side Set-Cookie headers work. Signal to the Lua auth script
          // via query param so it can set the test cookie server-side.
          redirectToReturnUrl(false, /* storageAccessGranted= */ true);
        } catch (err) {
          console.log('error after button click: ', err);
        }
      }

      /**
       * Verifies that the browser can set cookies. If it can, then it redirects to the return url.
       * If it can't, then it shows the error UI.
       */
      function verifyCanSetCookies() {
        setAuthFlowTestCookie();
        if (authFlowTestCookieIsSet()) {
          // Check if we are on the auto-close flow, and if so show the interact button.
          const returnUrl = getSameOriginReturnUrl();
          const autoClose = returnUrl !== null && returnUrl.searchParams.has('__auto_close');
          if (autoClose) {
            document.querySelector('#stepOne').classList.add('hidden');
            document.querySelector('#stepTwo').classList.remove('hidden');
          } else {
            redirectToReturnUrl(false);
            return;
          }
        }
        // The cookie could not be set, so initiate the recovery flow.
        document.querySelector('.logo').classList.add('hidden');
        document.querySelector('.spinner').classList.add('hidden');
        document.querySelector('#error-ui').classList.remove('hidden');
      }

      // Start the cookie verification process.
      verifyCanSetCookies();
    </script>
  </body>
</html>


https://github.com/user-attachments/assets/d1dc0fcd-2e85-4883-a01c-8fd87e4c7dc1


</p>

> Direct file: **[`public/promo/webtoon-studio-comercial-16x9.mp4`](public/promo/webtoon-studio-comercial-16x9.mp4)** *(on GitHub, click **View raw** or download if your browser does not play repo MP4 files inline).*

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
- **Write freely or use optional two-pass AI storytelling**:
  - *Pass 1 (Story Bible)* reads the **full uncut original pages** in order to track **characters**, **glossary**, **running summary**, and **open questions**.
  - *Pass 2 (Narration Script)* receives both the full page context and the original cropped scenes (before bubble cleaning) so dialogue remains readable.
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
   - Outputs both the **portable `.exe`** and the **NSIS installer** into `release\`, and copies `chaves_api.txt` (from `chaves_api.example.txt`) into `release\`.
3. Open **`release\chaves_api.txt`** in Notepad (or click **Settings → Open `chaves_api.txt` (Notepad)** inside the app) and paste your `GEMINI_API_KEY` (and optional `ELEVENLABS_API_KEY` / `OPENAI_API_KEY`).
4. Save (`Ctrl+S`) and click **Refresh status** — keys hot-reload immediately with **no rebuild or restart required**.
5. Launch **`Webtoon Studio 1.0.0.exe`** (or run the installer).

If any step fails on Windows, check **`build_exe.log`** in the project root (the script also prints the last 30 lines automatically).

---

## How to Use

1. **Chapter** — Import a `.zip`/`.cbz`, `.pdf`, or images (or click the demo chapter button). Use the crop icon (**Adjust crop**) on any scene card to re-frame from its uncut original page without affecting other scenes, split/reorder panels, and toggle which scenes are active.
2. **Clean** — Run safe **Auto-clean** / **Batch clean** (preserves already-cleaned scenes and protects faces/scenery), or touch up any speech bubble manually with the Magic Wand, Rectangle, AI Brush, Color Brush (`Alt+Click` eyedropper), or Restore Brush. Verify results with the **Before / After** slider.
3. **Script** — Write your own script directly, or open **Director** to choose a preset / upload a `.txt` style guide and run the optional **Generate story bible and script**. Add emotion tags, rewrite individual scenes, or translate pending lines to any of the 7 languages.
4. **Narration** — Pick your language and voice (Gemini TTS, ElevenLabs, or OpenAI TTS), click **Preview** to audition the voice with your active Director tone, click **Narrate all active scenes**, or upload your own recorded audio files to override specific scenes.
5. **Editor** — Choose `16:9` or `9:16`, drag video clips to reorder, drag right edges to adjust durations, drag narration clips horizontally to fix timing or click **Align without overlap**, add optional background music/SFX, preview playback, and export your final video.

---

## Security & Privacy

- All API keys stay strictly on the server (`process.env` in web hosting, or local `chaves_api.txt` / `.env` next to the Windows `.exe`).
- Private keys are **never** stored in browser storage, sent to the renderer, or rendered inside UI input fields.
- `.gitignore` excludes `.env*` (except `.env.example`), `chaves_api.txt`, `*.pem`, `*.key`, `*.log`, `dist/`, `dist-server/`, and `release/`.
- Incoming API parameters (reasoning level, stability, seed, text lengths) and detected bubble bounding boxes are validated and clamped on the server.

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
