import { app, BrowserWindow, ipcMain, nativeImage, Menu, screen, shell, Tray } from "electron";
import { execFile } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { ActionResult, QuotaSnapshot } from "../shared/types";
import { getUsagePaths } from "./appPaths";
import { ensureTapScript, installClaudeTap, restoreClaudeTap } from "./claudeSettings";
import { QuotaManager } from "./quotaManager";

let tray: Tray | null = null;
let popup: BrowserWindow | null = null;
let badgeWindow: BrowserWindow | null = null;
let foregroundTimer: NodeJS.Timeout | null = null;
let foregroundAllowed = false;
let foregroundSignature = "";
let badgeLoaded = false;
let badgeVisible = false;
const manager = new QuotaManager();
const badgeWidth = 236;
const badgeHeight = 26;

function createWindow(): BrowserWindow {
  const workArea = screen.getPrimaryDisplay().workArea;
  const height = Math.max(560, Math.min(760, workArea.height - 56));
  const window = new BrowserWindow({
    width: 430,
    height,
    minWidth: 390,
    minHeight: 520,
    type: process.platform === "darwin" ? "panel" : undefined,
    show: false,
    frame: false,
    resizable: true,
    movable: true,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: "#f8fafc",
    vibrancy: "under-window",
    visualEffectState: "active",
    webPreferences: {
      preload: join(__dirname, "../preload/index.mjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  prepareFloatingWindow(window);

  window.on("blur", () => {
    if (window.isVisible() && !window.webContents.isDevToolsOpened()) {
      window.hide();
      updateBadgeWindow();
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void window.loadFile(join(__dirname, "../renderer/index.html"));
  }

  return window;
}

function createTray(): void {
  const image = createTrayImage();
  tray = new Tray(image);
  tray.setToolTip("Usage Visualization");
  applyTrayTitle();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Show Usage", click: togglePopup },
      { type: "separator" },
      { label: "Refresh", click: () => void manager.refreshAll() },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
  tray.on("click", togglePopup);
  tray.on("right-click", togglePopup);
  logDebug(`tray created title="${formatTrayTitle()}" bounds=${JSON.stringify(tray.getBounds())}`);
  createBadgeWindow();
}

function createTrayImage(): Electron.NativeImage {
  if (process.platform === "darwin") {
    const named = nativeImage.createFromNamedImage("NSStatusAvailable");
    if (!named.isEmpty()) {
      named.setTemplateImage(true);
      return named;
    }
  }

  const png =
    "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAByklEQVR4Ae2XgU3EQBBFTwUqABVABaACoAKgAqACoAKgAqACoAKgAqAC8H6amJ2c7N67N3Z3SW5e5T7b2Znd2Z0xQkhJydHc3BwyMzM1OTmpt7dXZ2dnjYyMaGtr09raqr29XU9Pj8bGRk1NTXp7e/X09CgtLdXQ0KC6ulpXV5f+/n6VlZXa2tr09fVpaGjQ2tqqq6tLZWVlZWVldXd3a2pq0tPTQ39/v6mpKR0dHRoZGdHd3a2rq0t7e7u+vj6VlZV6enq0traqq6vT0dGhvb1df3+/rq4uBQUFampqTE1N2dra0t3d7e3tTUNDg6OjI8fHx9bW1gAAAAAAwF8G6AGYz+f9B9AjoAawWCy+DWDYbLZ/Lpfr++12u//JZDJ/U6vV/ifJRLKfTqf7r9fr/XK5XP9UKtXv9Xo9/0qlUv9wOBz/VKvV/nK5XP9cLtf/KZVK/VqtVv+5XC7/Op1O/7lcLv/TarX+fD6f/8/n8/8Hg8H/BwAAAAC4X8QG0KfT6V8Acrnc/x6A4/F4/xcAHo/H/7cAfL/f/80AuN/v/48A9Pv9/1cAisVi/0sAw+Gw/1Qq1e+1Wi3/bDbbf7/f7/8QBAIB/6nVav9cLtf/yWTy/1ar1f+z2ez/HA6H/yeTyf8AAAAAAIAfDzED5kJvUqQAAAAASUVORK5CYII=";
  const image = nativeImage.createFromDataURL(`data:image/png;base64,${png}`);
  image.setTemplateImage(true);
  return image.resize({ width: 18, height: 18 });
}

function formatTrayTitle(): string {
  return `UV ${manager.trayTitle()}`;
}

function togglePopup(): void {
  if (!popup) {
    popup = createWindow();
  }
  if (popup.isVisible()) {
    popup.hide();
    updateBadgeWindow();
    return;
  }

  const bounds = getAnchorBounds();
  const windowBounds = popup.getBounds();
  const display = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y });
  const workArea = display.workArea;
  const x = clamp(
    Math.round(bounds.x + bounds.width / 2 - windowBounds.width / 2),
    workArea.x + 8,
    workArea.x + workArea.width - windowBounds.width - 8,
  );
  const y = clamp(
    Math.round(bounds.y + bounds.height + 6),
    workArea.y + 8,
    workArea.y + workArea.height - windowBounds.height - 8,
  );
  popup.setPosition(x, y, false);
  prepareFloatingWindow(popup);
  popup.show();
  popup.focus();
  popup.webContents.send("quota:snapshot", manager.getSnapshot());
  updateBadgeWindow();
}

function getAnchorBounds(): Electron.Rectangle {
  const trayBounds = tray?.getBounds();
  if (trayBounds && trayBounds.width > 0 && trayBounds.height > 0) {
    return trayBounds;
  }
  const badgeBounds = badgeWindow?.getBounds();
  if (badgeBounds && badgeBounds.width > 0 && badgeBounds.height > 0) {
    return badgeBounds;
  }
  const display = screen.getPrimaryDisplay();
  return {
    x: Math.round(display.bounds.width / 2),
    y: display.bounds.y,
    width: 160,
    height: 32,
  };
}

function broadcast(snapshot: QuotaSnapshot): void {
  applyTrayTitle();
  if (tray) {
    logDebug(`tray updated title="${formatTrayTitle()}" bounds=${JSON.stringify(tray.getBounds())}`);
  }
  updateBadgeWindow();
  popup?.webContents.send("quota:snapshot", snapshot);
}

function createBadgeWindow(): void {
  if (process.platform !== "darwin" || badgeWindow) {
    return;
  }
  badgeWindow = new BrowserWindow({
    width: badgeWidth,
    height: badgeHeight,
    type: "panel",
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    transparent: true,
    hasShadow: false,
    acceptFirstMouse: true,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      sandbox: false,
    },
  });
  prepareFloatingWindow(badgeWindow);
  badgeWindow.setFocusable(false);
  badgeWindow.on("closed", () => {
    badgeWindow = null;
    badgeLoaded = false;
    badgeVisible = false;
  });
  badgeWindow.webContents.once("did-finish-load", () => {
    badgeLoaded = true;
    updateBadgeWindow();
  });
  void badgeWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(createBadgeHtml())}`);
  startForegroundWatcher();
  updateBadgeWindow();
}

function updateBadgeWindow(): void {
  if (!badgeWindow) {
    return;
  }
  const hideReason = getBadgeHideReason();
  if (hideReason) {
    badgeWindow.hide();
    logBadgeVisible(false, hideReason);
    return;
  }
  const bounds = tray?.getBounds();
  const display = screen.getPrimaryDisplay();
  const x = clamp(
    bounds && bounds.width > 0 && bounds.height > 0
      ? Math.round(bounds.x - Math.max(0, (badgeWidth - bounds.width) / 2))
      : Math.round(display.bounds.x + display.bounds.width / 2 - badgeWidth / 2),
    display.bounds.x + 8,
    display.bounds.x + display.bounds.width - badgeWidth - 8,
  );
  const y = bounds && bounds.height > 0 ? Math.round(bounds.y + 3) : Math.round(display.bounds.y + 3);

  badgeWindow.setAlwaysOnTop(true, "screen-saver");
  badgeWindow.setBounds({ x, y, width: badgeWidth, height: badgeHeight }, false);
  badgeWindow.moveTop();
  if (badgeLoaded) {
    badgeWindow.webContents.send("badge:title", formatTrayTitle());
  }
  badgeWindow.showInactive();
  logBadgeVisible(true, `x=${x} y=${y}`);
}

function getBadgeHideReason(): string {
  if (!foregroundAllowed) {
    return "foreground-not-allowed";
  }
  if (popup?.isVisible() && popup.isFocused()) {
    return "popup-focused";
  }
  return "";
}

function createBadgeHtml(): string {
  return `<!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <style>
          html, body {
            margin: 0;
            width: 100%;
            height: 100%;
            background: transparent;
            overflow: hidden;
            font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
          }
          button {
            width: 100%;
            height: 24px;
            padding: 0 10px;
            color: white;
            background: rgba(0, 0, 0, 0.24);
            border: 0;
            border-radius: 7px;
            font-size: 12px;
            line-height: 24px;
            font-weight: 600;
            letter-spacing: 0;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: clip;
            text-align: center;
          }
        </style>
      </head>
      <body>
        <button title="Usage Visualization">${escapeHtml(formatTrayTitle())}</button>
        <script>
          const { ipcRenderer } = require("electron");
          ipcRenderer.on("badge:title", (_event, title) => {
            const button = document.querySelector("button");
            if (button) button.textContent = title;
          });
          document.body.addEventListener("click", () => ipcRenderer.invoke("badge:togglePopup"));
        </script>
      </body>
    </html>`;
}

function prepareFloatingWindow(window: BrowserWindow): void {
  window.setAlwaysOnTop(true, "screen-saver");
  if (process.platform === "darwin") {
    window.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });
  }
}

function logBadgeVisible(visible: boolean, reason: string): void {
  if (badgeVisible === visible) {
    return;
  }
  badgeVisible = visible;
  logDebug(`badge ${visible ? "shown" : "hidden"} ${reason}`);
}

function startForegroundWatcher(): void {
  if (foregroundTimer) {
    return;
  }
  void refreshForegroundAllowed();
  foregroundTimer = setInterval(() => void refreshForegroundAllowed(), 1000);
}

async function refreshForegroundAllowed(): Promise<void> {
  const { allowed, signature } = await getForegroundAllowedState();
  if (signature !== foregroundSignature) {
    foregroundSignature = signature;
    logDebug(`foreground app="${signature}" allowed=${allowed}`);
  }
  if (allowed === foregroundAllowed) {
    return;
  }
  foregroundAllowed = allowed;
  logDebug(`foreground allowed=${allowed}`);
  applyTrayTitle();
  updateBadgeWindow();
}

function applyTrayTitle(): void {
  tray?.setTitle(foregroundAllowed ? formatTrayTitle() : "");
}

async function getForegroundAllowedState(): Promise<{ allowed: boolean; signature: string }> {
  const appInfo = await getForegroundAppInfo();
  if (!appInfo) {
    return { allowed: false, signature: "unknown" };
  }

  const appText = `${appInfo.bundleId}\n${appInfo.appName}`;
  if (containsQuotaContext(appText)) {
    return { allowed: true, signature: `${appInfo.bundleId}/${appInfo.appName}` };
  }

  const pageOrWindowContext = await getForegroundPageOrWindowContext(appInfo);
  return {
    allowed: containsQuotaContext(pageOrWindowContext),
    signature: `${appInfo.bundleId}/${appInfo.appName}${pageOrWindowContext ? "/context" : ""}`,
  };
}

function getForegroundAppInfo(): Promise<{ bundleId: string; appName: string } | null> {
  const script = [
    "set frontApp to path to frontmost application as text",
    "set bundleId to id of application frontApp",
    "set appName to name of application frontApp",
    'return bundleId & "\\n" & appName',
  ].join("\n");

  return runAppleScript(script, 1200).then((stdout) => {
    if (!stdout) {
      return null;
    }
    const [bundleId = "", appName = ""] = stdout.trim().split("\n");
    if (!bundleId && !appName) {
      return null;
    }
    return { bundleId, appName };
  });
}

function getForegroundPageOrWindowContext(appInfo: { bundleId: string; appName: string }): Promise<string> {
  const bundleId = appInfo.bundleId.toLowerCase();
  const appName = appInfo.appName.toLowerCase();

  if (bundleId === "com.google.chrome") {
    return getChromiumContext("Google Chrome");
  }
  if (bundleId === "com.brave.browser") {
    return getChromiumContext("Brave Browser");
  }
  if (bundleId === "com.microsoft.edgemac") {
    return getChromiumContext("Microsoft Edge");
  }
  if (bundleId === "company.thebrowser.browser" || appName === "arc") {
    return getChromiumContext("Arc");
  }
  if (bundleId === "com.apple.safari") {
    return runAppleScript(
      [
        'tell application "Safari"',
        "if (count of windows) is 0 then return \"\"",
        "set tabTitle to name of current tab of front window",
        "set tabUrl to URL of current tab of front window",
        'return tabTitle & "\\n" & tabUrl',
        "end tell",
      ].join("\n"),
      1200,
    );
  }
  if (bundleId === "com.apple.terminal") {
    return runAppleScript(
      [
        'tell application "Terminal"',
        "if (count of windows) is 0 then return \"\"",
        "return name of front window",
        "end tell",
      ].join("\n"),
      1200,
    );
  }
  if (bundleId === "com.googlecode.iterm2") {
    return runAppleScript(
      [
        'tell application "iTerm2"',
        "if (count of windows) is 0 then return \"\"",
        "return name of current window",
        "end tell",
      ].join("\n"),
      1200,
    );
  }

  return Promise.resolve("");
}

function getChromiumContext(appName: string): Promise<string> {
  return runAppleScript(
    [
      `tell application "${appName}"`,
      "if (count of windows) is 0 then return \"\"",
      "set tabTitle to title of active tab of front window",
      "set tabUrl to URL of active tab of front window",
      'return tabTitle & "\\n" & tabUrl',
      "end tell",
    ].join("\n"),
    1200,
  );
}

function containsQuotaContext(value: string): boolean {
  const normalized = value.toLowerCase();
  return (
    normalized.includes("com.openai.codex") ||
    normalized.includes("codex") ||
    normalized.includes("com.anthropic.claude") ||
    normalized.includes("anthropic") ||
    normalized.includes("claude")
  );
}

function runAppleScript(script: string, timeout: number): Promise<string> {
  return new Promise((resolve) => {
    execFile("osascript", ["-e", script], { timeout }, (error, stdout) => {
      resolve(error ? "" : stdout.trim());
    });
  });
}

function registerIpc(): void {
  ipcMain.handle("quota:getSnapshot", () => manager.getSnapshot());
  ipcMain.handle("quota:refresh", async () => manager.refreshAll());
  ipcMain.handle("claude:installTap", () => installClaudeTap());
  ipcMain.handle("claude:restoreTap", () => restoreClaudeTap());
  ipcMain.handle("settings:openDataDir", async (): Promise<ActionResult> => {
    const { dataDir } = getUsagePaths();
    const error = await shell.openPath(dataDir);
    return error ? { ok: false, message: error } : { ok: true, message: "Opened data directory." };
  });
  ipcMain.handle("app:quit", () => app.quit());
  ipcMain.handle("badge:togglePopup", () => togglePopup());
}

void app.whenReady().then(() => {
  logDebug("app ready");
  if (process.platform === "darwin") {
    app.setActivationPolicy("accessory");
  }
  ensureTapScript(getUsagePaths());
  registerIpc();
  createTray();
  manager.on("snapshot", (snapshot) => broadcast(snapshot as QuotaSnapshot));
  manager.start();
});

app.on("activate", () => {
  togglePopup();
});

app.on("before-quit", () => {
  if (foregroundTimer) {
    clearInterval(foregroundTimer);
    foregroundTimer = null;
  }
  manager.dispose();
});

app.on("window-all-closed", () => {
  // Keep the tray process alive until the user explicitly quits.
});

function logDebug(message: string): void {
  try {
    const { dataDir } = getUsagePaths();
    mkdirSync(dataDir, { recursive: true });
    appendFileSync(join(dataDir, "app.log"), `${new Date().toISOString()} ${message}\n`, "utf8");
  } catch {
    // Logging must never break tray startup.
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
