const { app, BrowserWindow, dialog } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const net = require("node:net");
const { pathToFileURL } = require("node:url");

let mainWindow = null;

function loadEnvFile(envPath) {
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
    if (key && !process.env[key]) {
      process.env[key] = val;
    }
  }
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
  const rootDir = app.isPackaged ? process.resourcesPath : path.join(__dirname, "..");
  const exeDir = path.dirname(app.getPath("exe"));

  // Permite editar o .env ao lado do .exe sem precisar recompilar
  loadEnvFile(path.join(exeDir, ".env"));
  loadEnvFile(path.join(rootDir, ".env"));

  const distDir = path.join(rootDir, "dist");
  const serverScript = path.join(rootDir, "dist-server", "server.mjs");

  if (!fs.existsSync(serverScript)) {
    throw new Error(`Servidor empacotado nao encontrado: ${serverScript}`);
  }

  const port = await findFreePort();
  process.env.NODE_ENV = "production";
  process.env.PORT = String(port);
  process.env.WEBTOON_DIST_DIR = distDir;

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
