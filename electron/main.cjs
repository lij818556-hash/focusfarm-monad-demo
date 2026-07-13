const { app, BrowserWindow, ipcMain, Notification, screen, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const http = require("http");

const qaMode = process.argv.includes("--smoke-test") || process.argv.includes("--capture-window");
if (qaMode) {
  const qaProfile = path.join(os.tmpdir(), `focus-farm-electron-qa-${process.pid}`);
  app.setPath("userData", qaProfile);
  app.setPath("cache", path.join(qaProfile, "cache"));
  app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");
}

const HEIGHTS = { idle: 152, water: 236, harvest: 168, manage: 236 };
let farmWindow;

function requestedState() {
  const arg = process.argv.find((value) => value.startsWith("--state="));
  const state = arg?.split("=")[1] || "idle";
  return Object.hasOwn(HEIGHTS, state) ? state : "idle";
}

function boundsFor(state) {
  const workArea = screen.getPrimaryDisplay().workArea;
  const width = Math.min(workArea.width, Math.max(960, Math.round(workArea.width * 0.9)));
  const height = HEIGHTS[state] || HEIGHTS.idle;
  return {
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + workArea.height - height,
    width,
    height,
  };
}

function applyState(state) {
  if (!farmWindow || farmWindow.isDestroyed()) return;
  const next = Object.hasOwn(HEIGHTS, state) ? state : "idle";
  farmWindow.setBounds(boundsFor(next), true);
}

function createFarmWindow() {
  const state = requestedState();
  farmWindow = new BrowserWindow({
    ...boundsFor(state),
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    show: false,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  farmWindow.setAlwaysOnTop(true, "floating");
  farmWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
  farmWindow.setIgnoreMouseEvents(true, { forward: true });
  farmWindow.loadFile(path.join(__dirname, "..", "desktop-farm", "index.html"), {
    query: { state, desktop: "1" },
  });

  farmWindow.once("ready-to-show", () => {
    farmWindow.showInactive();
    if (process.argv.includes("--capture-window")) {
      setTimeout(async () => {
        const image = await farmWindow.webContents.capturePage();
        const outputDir = path.join(__dirname, "..", "artifacts", "screenshots");
        fs.mkdirSync(outputDir, { recursive: true });
        fs.writeFileSync(path.join(outputDir, "electron-window-capture.png"), image.toPNG());
        app.quit();
      }, 700);
      return;
    }
    if (process.argv.includes("--smoke-test")) {
      setTimeout(() => app.quit(), 700);
    }
  });
}

ipcMain.on("farm:set-ignore-mouse", (_event, ignore) => {
  if (!farmWindow || farmWindow.isDestroyed()) return;
  farmWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
});

ipcMain.on("farm:set-state", (_event, state) => applyState(state));
ipcMain.on("farm:notify", (_event, payload) => {
  if (!Notification.isSupported()) return;
  const title = String(payload?.title || "Focus Farm").slice(0, 80);
  const body = String(payload?.body || "").slice(0, 180);
  new Notification({ title, body }).show();
});
function loginLauncherPath() {
  return app.isPackaged ? process.execPath : path.join(__dirname, "..", "FocusFarmLauncher.exe");
}
ipcMain.handle("farm:get-auto-launch", () => {
  const launcher = loginLauncherPath();
  return app.getLoginItemSettings({ path: launcher }).openAtLogin;
});
ipcMain.handle("farm:set-auto-launch", (_event, enabled) => {
  const launcher = loginLauncherPath();
  app.setLoginItemSettings({ openAtLogin: Boolean(enabled), path: launcher });
  return app.getLoginItemSettings({ path: launcher }).openAtLogin;
});
let chainServer = null;
let chainServerBaseUrl = null;

function startChainServer() {
  if (chainServerBaseUrl) {
    return Promise.resolve(chainServerBaseUrl);
  }

  return new Promise((resolve, reject) => {
    const webRoot = path.join(__dirname, "..", "desktop-farm");

    chainServer = http.createServer((request, response) => {
      const requestUrl = new URL(
        request.url || "/",
        "http://127.0.0.1"
      );

      const allowedFiles = {
        "/chain-wallet.html": {
          filename: "chain-wallet.html",
          contentType: "text/html; charset=utf-8",
        },
        "/ethers.min.js": {
          filename: "ethers.min.js",
          contentType: "text/javascript; charset=utf-8",
        },
      };

      const selected = allowedFiles[requestUrl.pathname];

      if (!selected) {
        response.writeHead(404, {
          "Content-Type": "text/plain; charset=utf-8",
        });
        response.end("Not found");
        return;
      }

      const filePath = path.join(webRoot, selected.filename);

      fs.readFile(filePath, (error, content) => {
        if (error) {
          response.writeHead(500, {
            "Content-Type": "text/plain; charset=utf-8",
          });
          response.end("Unable to load chain page");
          return;
        }

        response.writeHead(200, {
          "Content-Type": selected.contentType,
          "Cache-Control": "no-store",
        });

        response.end(content);
      });
    });

    chainServer.once("error", reject);

    chainServer.listen(0, "127.0.0.1", () => {
      const address = chainServer.address();

      if (!address || typeof address === "string") {
        reject(new Error("Unable to start local chain server."));
        return;
      }

      chainServerBaseUrl = `http://127.0.0.1:${address.port}`;
      resolve(chainServerBaseUrl);
    });
  });
}

ipcMain.handle(
  "farm:open-chain-page",
  async (_event, payload) => {
    const baseUrl = await startChainServer();
    const targetUrl = new URL("/chain-wallet.html", baseUrl);

    const requestedPlotId = Number.parseInt(payload?.plotId, 10);
    const plotId = Number.isInteger(requestedPlotId)
      ? Math.max(0, Math.min(3, requestedPlotId))
      : 0;

    targetUrl.searchParams.set(
      "contract",
      "0x11C2B1610276e54A8DB15Cd1676093688A1ED029"
    );

    targetUrl.searchParams.set(
      "action",
      String(payload?.action || "harvest").slice(0, 24)
    );

    targetUrl.searchParams.set("plotId", String(plotId));

    await shell.openExternal(targetUrl.toString());

    return {
      ok: true,
      url: targetUrl.toString(),
    };
  }
);

app.on("before-quit", () => {
  if (chainServer) {
    chainServer.close();
    chainServer = null;
    chainServerBaseUrl = null;
  }
});

ipcMain.on("farm:close", () => app.quit());

app.whenReady().then(() => {
  app.setAppUserModelId("FocusFarm.Desktop");
  createFarmWindow();
});
app.on("window-all-closed", () => app.quit());
