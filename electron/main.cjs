const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const net = require("node:net");
const { pathToFileURL } = require("node:url");

let mainWindow = null;

const ALLOWED_KEY_NAMES = new Set([
  "GEMINI_API_KEY",
  "ELEVENLABS_API_KEY",
  "OPENAI_API_KEY",
]);

const DEFAULT_KEYS_TEMPLATE = `# Webtoon Studio - Chaves de API (Uso Local e Pessoal)
# -----------------------------------------------------
# Cole sua chave logo apos o sinal de "=" (sem espacos extras).
# Depois salve este arquivo (Ctrl+S), volte no Webtoon Studio e clique em "Atualizar status".
# Nao compartilhe este arquivo com outras pessoas.

# Obrigatoria para Roteiro, Visao e Vozes gratis (Gemini):
GEMINI_API_KEY=

# Opcionais (somente se quiser usar vozes pagas externas):
ELEVENLABS_API_KEY=
OPENAI_API_KEY=
`;

function loadEnvFile(envPath, { overwriteKeys = false } = {}) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!key) continue;
    if (overwriteKeys && ALLOWED_KEY_NAMES.has(key)) {
      if (val) process.env[key] = val;
      else delete process.env[key];
    } else if (!process.env[key] && val) {
      process.env[key] = val;
    }
  }
}

function getKeyPaths() {
  const rootDir = app.isPackaged ? process.resourcesPath : path.join(__dirname, "..");
  const exeDir = app.isPackaged ? path.dirname(app.getPath("exe")) : path.join(__dirname, "..");
  return {
    rootDir,
    exeDir,
    userKeysTxt: path.join(exeDir, "chaves_api.txt"),
    userEnv: path.join(exeDir, ".env"),
    rootKeysTxt: path.join(rootDir, "chaves_api.txt"),
    rootEnv: path.join(rootDir, ".env"),
    exampleTxt: path.join(rootDir, "chaves_api.example.txt"),
  };
}

function ensureKeysFileExists() {
  const { userKeysTxt, exampleTxt } = getKeyPaths();
  if (!fs.existsSync(userKeysTxt)) {
    if (fs.existsSync(exampleTxt)) {
      fs.copyFileSync(exampleTxt, userKeysTxt);
    } else {
      fs.writeFileSync(userKeysTxt, DEFAULT_KEYS_TEMPLATE, "utf8");
    }
  }
  return userKeysTxt;
}

function loadAllKeyFiles({ overwriteKeys = false } = {}) {
  const { userKeysTxt, userEnv, rootKeysTxt, rootEnv } = getKeyPaths();
  // Carrega fallback (.env / root) primeiro e depois deixa chaves_api.txt ao lado do .exe vencer
  if (overwriteKeys) {
    loadEnvFile(rootEnv, { overwriteKeys: true });
    loadEnvFile(rootKeysTxt, { overwriteKeys: true });
    loadEnvFile(userEnv, { overwriteKeys: true });
    loadEnvFile(userKeysTxt, { overwriteKeys: true });
  } else {
    loadEnvFile(userKeysTxt);
    loadEnvFile(userEnv);
    loadEnvFile(rootKeysTxt);
    loadEnvFile(rootEnv);
  }
}

function registerIpcHandlers() {
  ipcMain.handle("open-api-keys-file", async () => {
    const filePath = ensureKeysFileExists();
    const errMsg = await shell.openPath(filePath);
    return {
      ok: !errMsg,
      path: filePath,
      error: errMsg || undefined,
    };
  });

  ipcMain.handle("reload-api-keys-file", () => {
    loadAllKeyFiles({ overwriteKeys: true });
    return { ok: true };
  });
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = addr && typeof addr === "object" ? addr.port : 3000;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // aguardando inicializacao
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("O servidor interno nao respondeu a tempo.");
}

async function createWindow() {
  const { rootDir } = getKeyPaths();

  // Cria automaticamente chaves_api.txt ao lado do .exe na primeira abertura
  ensureKeysFileExists();
  loadAllKeyFiles();

  const distDir = path.join(rootDir, "dist");
  const serverScript = path.join(rootDir, "dist-server", "server.mjs");

  if (!fs.existsSync(serverScript)) {
    throw new Error(`Servidor empacotado nao encontrado: ${serverScript}`);
  }

  const port = await findFreePort();
  process.env.NODE_ENV = "production";
  process.env.PORT = String(port);
  process.env.WEBTOON_DIST_DIR = distDir;
  process.env.WEBTOON_DESKTOP_MODE = "1";

  // Carrega o servidor Express embutido diretamente no processo principal (sem spawn fragil)
  await import(pathToFileURL(serverScript).href);

  const url = `http://127.0.0.1:${port}`;
  await waitForServer(`${url}/api/capabilities`);

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 720,
    title: "Webtoon Studio",
    icon: path.join(__dirname, process.platform === "win32" ? "icon.ico" : "icon.png"),
    backgroundColor: "#e7e9ed",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  await mainWindow.loadURL(url);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow().catch((err) => {
    dialog.showErrorBox(
      "Webtoon Studio - Erro ao iniciar",
      err instanceof Error ? err.message : String(err)
    );
    app.quit();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
