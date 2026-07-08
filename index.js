import { app, ipcMain, shell, Tray, nativeImage, BrowserWindow } from "electron";
import { join, dirname, delimiter } from "node:path";
import { homedir } from "node:os";
import { readFileSync, mkdirSync, writeFileSync, renameSync, existsSync, copyFileSync, watch, accessSync, constants } from "node:fs";
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import __cjs_mod__ from "node:module";
const __filename = import.meta.filename;
const __dirname = import.meta.dirname;
const require2 = __cjs_mod__.createRequire(import.meta.url);
function getUsagePaths(options = {}) {
  const homeDir = options.homeDir ?? homedir();
  const dataDir = options.dataDir ?? join(homeDir, "Library", "Application Support", "usage-visualization");
  const claudeDir = options.claudeDir ?? join(homeDir, ".claude");
  return {
    homeDir,
    dataDir,
    backupsDir: join(dataDir, "backups"),
    claudeDir,
    claudeSettingsPath: join(claudeDir, "settings.json"),
    claudeStatusPath: join(dataDir, "claude-status.json"),
    claudeTapPath: join(dataDir, "claude-statusline-tap.cjs"),
    claudeInstallStatePath: join(dataDir, "claude-statusline-install-state.json")
  };
}
function emptyProvider(provider, displayName, error = null) {
  return {
    provider,
    displayName,
    connected: false,
    updatedAt: null,
    stale: true,
    windows: [],
    error
  };
}
function disconnectedProvider(provider, displayName, error) {
  return {
    provider,
    displayName,
    connected: false,
    updatedAt: Date.now(),
    stale: false,
    windows: [],
    error: errorToMessage(error)
  };
}
function errorToMessage(error) {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  return "Unknown error";
}
function clampPercent(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.min(100, value));
}
function windowFromParts(id, label, usedPercent, resetsAt, windowDurationMins) {
  const used = clampPercent(usedPercent);
  return {
    id,
    label,
    usedPercent: used,
    remainingPercent: used === null ? null : Math.max(0, 100 - used),
    resetsAt: typeof resetsAt === "number" && Number.isFinite(resetsAt) ? resetsAt : null,
    windowDurationMins: typeof windowDurationMins === "number" && Number.isFinite(windowDurationMins) ? windowDurationMins : null
  };
}
function labelForDuration(minutes, fallback) {
  if (!minutes || !Number.isFinite(minutes)) {
    return fallback;
  }
  if (minutes % 10080 === 0) {
    const weeks = minutes / 10080;
    return weeks === 1 ? "7d" : `${weeks}w`;
  }
  if (minutes % 1440 === 0) {
    return `${minutes / 1440}d`;
  }
  if (minutes % 60 === 0) {
    return `${minutes / 60}h`;
  }
  return `${minutes}m`;
}
function applyStaleness(snapshot, staleAfterMs, now = Date.now()) {
  if (!snapshot.updatedAt || !snapshot.connected) {
    return { ...snapshot, stale: true };
  }
  return {
    ...snapshot,
    stale: now - snapshot.updatedAt > staleAfterMs
  };
}
function criticalRemainingPercent(snapshot) {
  const values = snapshot.windows.map((window) => window.remainingPercent).filter((value) => typeof value === "number" && Number.isFinite(value));
  if (values.length === 0) {
    return null;
  }
  return Math.min(...values);
}
function normalizeClaudeTapSnapshot(snapshot, now = Date.now()) {
  if (!snapshot) {
    return {
      provider: "claude",
      displayName: "Claude Code",
      connected: false,
      updatedAt: null,
      stale: true,
      windows: [],
      error: "Claude Code statusLine tap has not reported yet."
    };
  }
  const windows = [];
  const fiveHour = snapshot.rateLimits?.fiveHour;
  const sevenDay = snapshot.rateLimits?.sevenDay;
  if (fiveHour) {
    windows.push(windowFromParts("five_hour", "5h", fiveHour.usedPercentage, fiveHour.resetsAt, 300));
  }
  if (sevenDay) {
    windows.push(windowFromParts("seven_day", "7d", sevenDay.usedPercentage, sevenDay.resetsAt, 10080));
  }
  return {
    provider: "claude",
    displayName: snapshot.model ? `Claude Code (${snapshot.model})` : "Claude Code",
    connected: windows.length > 0,
    updatedAt: snapshot.updatedAt ?? now,
    stale: false,
    windows,
    error: windows.length > 0 ? null : "Claude Code did not provide rate limit fields."
  };
}
function buildClaudeTapScript(options) {
  const statusPath = JSON.stringify(options.statusPath);
  const statePath = JSON.stringify(options.statePath);
  return `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const STATUS_PATH = ${statusPath};
const STATE_PATH = ${statePath};

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

function asNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function atomicWriteJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, filePath);
}

function buildSnapshot(input) {
  return {
    updatedAt: Date.now(),
    version: typeof input.version === "string" ? input.version : null,
    model: typeof input.model?.display_name === "string" ? input.model.display_name : null,
    rateLimits: {
      fiveHour: {
        usedPercentage: asNumber(input.rate_limits?.five_hour?.used_percentage),
        resetsAt: asNumber(input.rate_limits?.five_hour?.resets_at),
      },
      sevenDay: {
        usedPercentage: asNumber(input.rate_limits?.seven_day?.used_percentage),
        resetsAt: asNumber(input.rate_limits?.seven_day?.resets_at),
      },
    },
  };
}

function fallbackLine(snapshot) {
  const five = snapshot.rateLimits.fiveHour.usedPercentage;
  const seven = snapshot.rateLimits.sevenDay.usedPercentage;
  const fiveRemain = five === null ? "--" : String(Math.max(0, Math.round(100 - five)));
  const sevenRemain = seven === null ? "--" : String(Math.max(0, Math.round(100 - seven)));
  return "Claude " + fiveRemain + "% 5h · " + sevenRemain + "% 7d";
}

function readOriginalCommand() {
  try {
    const state = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
    const original = state && state.originalStatusLine;
    if (original && original.type === "command" && typeof original.command === "string") {
      return original.command;
    }
  } catch {}
  return null;
}

function runOriginal(command, input, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const child = spawn(command, { shell: true, stdio: ["pipe", "pipe", "ignore"] });
    let output = "";
    const timeout = setTimeout(() => {
      child.kill("SIGTERM");
      resolve("");
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.on("error", () => {
      clearTimeout(timeout);
      resolve("");
    });
    child.on("exit", () => {
      clearTimeout(timeout);
      resolve(output.trimEnd());
    });
    child.stdin.end(input);
  });
}

(async () => {
  const raw = await readStdin();
  let parsed = {};
  try {
    parsed = raw.trim() ? JSON.parse(raw) : {};
  } catch {}

  const snapshot = buildSnapshot(parsed);
  try {
    atomicWriteJson(STATUS_PATH, snapshot);
  } catch {}

  const originalCommand = readOriginalCommand();
  if (originalCommand) {
    const originalOutput = await runOriginal(originalCommand, raw);
    if (originalOutput) {
      process.stdout.write(originalOutput + "\\n");
      return;
    }
  }
  process.stdout.write(fallbackLine(snapshot) + "\\n");
})();
`;
}
function readJsonFile(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}
function writeJsonFileAtomic(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(value, null, 2)}
`, "utf8");
  renameSync(tmpPath, filePath);
}
function getClaudeTapCommand(paths) {
  return `node "${paths.claudeTapPath.replaceAll('"', '\\"')}"`;
}
function installClaudeTap(options = {}) {
  const paths = getUsagePaths(options);
  const settings = readJsonFile(paths.claudeSettingsPath) ?? {};
  const tapCommand = getClaudeTapCommand(paths);
  if (isInstalledStatusLine(settings.statusLine, tapCommand)) {
    ensureTapScript(paths);
    return { ok: true, message: "Claude statusLine tap is already installed." };
  }
  mkdirSync(paths.backupsDir, { recursive: true });
  mkdirSync(dirname(paths.claudeSettingsPath), { recursive: true });
  const backupPath = `${paths.backupsDir}/claude-settings-${timestampForFile()}.json`;
  if (existsSync(paths.claudeSettingsPath)) {
    copyFileSync(paths.claudeSettingsPath, backupPath);
  } else {
    writeFileSync(backupPath, "{}\n", "utf8");
  }
  const state = {
    installedAt: (/* @__PURE__ */ new Date()).toISOString(),
    backupPath,
    originalStatusLine: settings.statusLine ?? null,
    tapCommand
  };
  ensureTapScript(paths);
  writeJsonFileAtomic(paths.claudeInstallStatePath, state);
  settings.statusLine = {
    type: "command",
    command: tapCommand,
    padding: statusLineNumber(settings.statusLine, "padding") ?? 0,
    refreshInterval: statusLineNumber(settings.statusLine, "refreshInterval") ?? 30,
    hideVimModeIndicator: statusLineBoolean(settings.statusLine, "hideVimModeIndicator") ?? void 0
  };
  writeJsonFileAtomic(paths.claudeSettingsPath, settings);
  return { ok: true, message: "Claude statusLine tap installed. It updates after the next Claude Code interaction." };
}
function restoreClaudeTap(options = {}) {
  const paths = getUsagePaths(options);
  const settings = readJsonFile(paths.claudeSettingsPath) ?? {};
  const state = readJsonFile(paths.claudeInstallStatePath);
  if (!state) {
    return { ok: false, message: "No Claude statusLine tap install state was found." };
  }
  if (!isInstalledStatusLine(settings.statusLine, state.tapCommand)) {
    return {
      ok: false,
      message: "Claude settings no longer point at this tap. Refusing to overwrite current statusLine."
    };
  }
  mkdirSync(paths.backupsDir, { recursive: true });
  const backupPath = `${paths.backupsDir}/claude-settings-before-restore-${timestampForFile()}.json`;
  if (existsSync(paths.claudeSettingsPath)) {
    copyFileSync(paths.claudeSettingsPath, backupPath);
  }
  if (state.originalStatusLine === null || state.originalStatusLine === void 0) {
    delete settings.statusLine;
  } else {
    settings.statusLine = state.originalStatusLine;
  }
  writeJsonFileAtomic(paths.claudeSettingsPath, settings);
  return { ok: true, message: "Claude statusLine settings restored." };
}
function ensureTapScript(paths) {
  mkdirSync(paths.dataDir, { recursive: true });
  const script = buildClaudeTapScript({
    statusPath: paths.claudeStatusPath,
    statePath: paths.claudeInstallStatePath
  });
  writeFileSync(paths.claudeTapPath, script, { encoding: "utf8", mode: 493 });
}
function isInstalledStatusLine(statusLine, tapCommand) {
  return typeof statusLine === "object" && statusLine !== null && statusLine.type === "command" && statusLine.command === tapCommand;
}
function statusLineNumber(statusLine, key) {
  if (typeof statusLine !== "object" || statusLine === null) {
    return null;
  }
  const value = statusLine[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function statusLineBoolean(statusLine, key) {
  if (typeof statusLine !== "object" || statusLine === null) {
    return null;
  }
  const value = statusLine[key];
  return typeof value === "boolean" ? value : null;
}
function timestampForFile() {
  return (/* @__PURE__ */ new Date()).toISOString().replaceAll(":", "-").replaceAll(".", "-");
}
class ClaudeSource extends EventEmitter {
  watcher = null;
  debounceTimer = null;
  paths;
  constructor(options = {}) {
    super();
    this.paths = getUsagePaths(options);
  }
  start() {
    mkdirSync(this.paths.dataDir, { recursive: true });
    if (this.watcher) {
      return;
    }
    this.watcher = watch(this.paths.dataDir, (event, fileName) => {
      if (fileName?.toString() !== "claude-status.json") {
        return;
      }
      this.scheduleRead();
    });
  }
  refresh() {
    return this.readSnapshot();
  }
  dispose() {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }
  scheduleRead() {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.emit("snapshot", this.readSnapshot());
    }, 100);
  }
  readSnapshot() {
    if (!existsSync(this.paths.claudeStatusPath)) {
      return normalizeClaudeTapSnapshot(null);
    }
    return normalizeClaudeTapSnapshot(readJsonFile(this.paths.claudeStatusPath));
  }
}
function normalizeCodexRateLimits(response, updatedAt = Date.now()) {
  const snapshot = response.rateLimitsByLimitId?.codex ?? firstDefined(response.rateLimitsByLimitId) ?? response.rateLimits ?? null;
  if (!snapshot) {
    return {
      provider: "codex",
      displayName: "Codex",
      connected: false,
      updatedAt,
      stale: false,
      windows: [],
      error: "Codex did not return rate limit data."
    };
  }
  const windows = [];
  if (snapshot.primary) {
    windows.push(toWindow("primary", "Primary", snapshot.primary));
  }
  if (snapshot.secondary) {
    windows.push(toWindow("secondary", "Secondary", snapshot.secondary));
  }
  if (windows.length === 0) {
    return {
      provider: "codex",
      displayName: "Codex",
      connected: false,
      updatedAt,
      stale: false,
      windows: [],
      error: "Codex returned a rate limit bucket without windows."
    };
  }
  return {
    provider: "codex",
    displayName: snapshot.limitName ? `Codex (${snapshot.limitName})` : "Codex",
    connected: true,
    updatedAt,
    stale: false,
    windows,
    error: null
  };
}
function toWindow(id, fallback, window) {
  const used = clampPercent(window.usedPercent);
  const duration = window.windowDurationMins ?? null;
  return windowFromParts(
    id,
    labelForDuration(duration, fallback),
    used,
    window.resetsAt ?? null,
    duration
  );
}
function firstDefined(buckets) {
  if (!buckets) {
    return null;
  }
  return Object.values(buckets).find((value) => Boolean(value)) ?? null;
}
class JsonRpcStdioClient extends EventEmitter {
  constructor(command, args) {
    super();
    this.command = command;
    this.args = args;
  }
  command;
  args;
  child = null;
  nextId = 1;
  pending = /* @__PURE__ */ new Map();
  stdoutBuffer = "";
  stderrTail = "";
  start() {
    if (this.child) {
      return;
    }
    const child = spawn(this.command, this.args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: process.env
    });
    this.child = child;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => this.handleStdout(chunk));
    child.stderr.on("data", (chunk) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-4e3);
    });
    child.on("error", (error) => this.failAll(error));
    child.on("exit", (code, signal) => {
      const suffix = this.stderrTail.trim() ? `: ${this.stderrTail.trim()}` : "";
      this.child = null;
      this.failAll(new Error(`Codex app-server exited (${signal ?? code ?? "unknown"})${suffix}`));
      this.emit("exit", { code, signal });
    });
  }
  async request(method, params, timeoutMs = 1e4) {
    this.start();
    const child = this.child;
    if (!child || child.killed) {
      throw new Error("Codex app-server is not running.");
    }
    const id = this.nextId++;
    const payload = { jsonrpc: "2.0", id, method };
    if (params !== void 0) {
      payload.params = params;
    }
    const promise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`JSON-RPC request timed out: ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => resolve(value),
        reject,
        timeout
      });
    });
    child.stdin.write(`${JSON.stringify(payload)}
`);
    return promise;
  }
  dispose() {
    const child = this.child;
    this.child = null;
    if (child && !child.killed) {
      child.kill("SIGTERM");
    }
    this.failAll(new Error("JSON-RPC client disposed."));
  }
  handleStdout(chunk) {
    this.stdoutBuffer += chunk;
    let newlineIndex = this.stdoutBuffer.indexOf("\n");
    while (newlineIndex >= 0) {
      const line = this.stdoutBuffer.slice(0, newlineIndex).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(newlineIndex + 1);
      if (line) {
        this.handleLine(line);
      }
      newlineIndex = this.stdoutBuffer.indexOf("\n");
    }
  }
  handleLine(line) {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      this.emit("protocolError", new Error(`Invalid JSON-RPC message: ${line.slice(0, 200)}`));
      return;
    }
    if ("method" in message && typeof message.method === "string" && !("id" in message)) {
      this.emit("notification", message);
      return;
    }
    if (!("id" in message) || typeof message.id !== "number") {
      this.emit("protocolError", new Error("JSON-RPC response missing numeric id."));
      return;
    }
    const pending = this.pending.get(message.id);
    if (!pending) {
      return;
    }
    this.pending.delete(message.id);
    clearTimeout(pending.timeout);
    if ("error" in message) {
      pending.reject(new Error(message.error.message ?? `JSON-RPC error ${message.error.code ?? ""}`.trim()));
      return;
    }
    pending.resolve(message.result);
  }
  failAll(error) {
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timeout);
      pending.reject(error);
    }
    this.pending.clear();
  }
}
function isExecutable(filePath) {
  try {
    accessSync(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
function findExecutableOnPath(name) {
  const pathValue = process.env.PATH ?? "";
  for (const entry of pathValue.split(delimiter)) {
    if (!entry) {
      continue;
    }
    const candidate = join(entry, name);
    if (isExecutable(candidate)) {
      return candidate;
    }
  }
  return null;
}
const CODEX_APP_BINARY = "/Applications/Codex.app/Contents/Resources/codex";
class CodexSource extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = options;
  }
  options;
  client = null;
  initializing = null;
  async refresh() {
    try {
      await this.ensureClient();
      const result = await this.client.request("account/rateLimits/read", void 0, 15e3);
      return normalizeCodexRateLimits(result);
    } catch (error) {
      this.resetClient();
      return disconnectedProvider("codex", "Codex", error);
    }
  }
  dispose() {
    this.resetClient();
  }
  async ensureClient() {
    if (this.client) {
      return;
    }
    if (this.initializing) {
      return this.initializing;
    }
    this.initializing = this.createClient();
    try {
      await this.initializing;
    } finally {
      this.initializing = null;
    }
  }
  async createClient() {
    const binary = this.options.binaryPath ?? resolveCodexBinary();
    if (!binary) {
      throw new Error("Codex binary not found. Install or open Codex.app first.");
    }
    const client = new JsonRpcStdioClient(binary, this.options.args ?? ["app-server", "--listen", "stdio://"]);
    client.on("notification", (message) => this.handleNotification(message));
    client.on("exit", () => {
      if (this.client === client) {
        this.client = null;
      }
    });
    client.start();
    this.client = client;
    await client.request("initialize", {
      clientInfo: {
        name: "usage-visualization",
        title: "Usage Visualization",
        version: "0.1.0"
      },
      capabilities: {
        experimentalApi: true,
        requestAttestation: false,
        optOutNotificationMethods: []
      }
    });
  }
  handleNotification(message) {
    if (message.method !== "account/rateLimits/updated") {
      return;
    }
    const params = message.params;
    if (!params?.rateLimits) {
      return;
    }
    const snapshot = normalizeCodexRateLimits({
      rateLimits: params.rateLimits,
      rateLimitsByLimitId: null
    });
    this.emit("snapshot", snapshot);
  }
  resetClient() {
    if (this.client) {
      this.client.dispose();
    }
    this.client = null;
  }
}
function resolveCodexBinary() {
  if (existsSync(CODEX_APP_BINARY) && isExecutable(CODEX_APP_BINARY)) {
    return CODEX_APP_BINARY;
  }
  return findExecutableOnPath("codex");
}
const CODEX_STALE_AFTER_MS = 9e4;
const CLAUDE_STALE_AFTER_MS = 12e4;
class QuotaManager extends EventEmitter {
  codex = new CodexSource();
  claude = new ClaudeSource();
  codexTimer = null;
  claudeTimer = null;
  snapshot = {
    generatedAt: Date.now(),
    providers: {
      codex: emptyProvider("codex", "Codex", "Codex has not been checked yet."),
      claude: emptyProvider("claude", "Claude Code", "Claude Code statusLine tap has not reported yet.")
    }
  };
  start() {
    this.codex.on("snapshot", (snapshot) => this.updateProvider(snapshot));
    this.claude.on("snapshot", (snapshot) => this.updateProvider(snapshot));
    this.claude.start();
    void this.refreshAll();
    this.codexTimer = setInterval(() => void this.refreshCodex(), 3e4);
    this.claudeTimer = setInterval(() => this.refreshClaude(), 15e3);
  }
  dispose() {
    if (this.codexTimer) {
      clearInterval(this.codexTimer);
      this.codexTimer = null;
    }
    if (this.claudeTimer) {
      clearInterval(this.claudeTimer);
      this.claudeTimer = null;
    }
    this.codex.dispose();
    this.claude.dispose();
  }
  async refreshAll() {
    await Promise.allSettled([this.refreshCodex(), Promise.resolve(this.refreshClaude())]);
    return this.getSnapshot();
  }
  getSnapshot() {
    const now = Date.now();
    return {
      generatedAt: now,
      providers: {
        codex: applyStaleness(this.snapshot.providers.codex, CODEX_STALE_AFTER_MS, now),
        claude: applyStaleness(this.snapshot.providers.claude, CLAUDE_STALE_AFTER_MS, now)
      }
    };
  }
  trayTitle() {
    const snapshot = this.getSnapshot();
    return `C ${formatRemaining(snapshot.providers.codex)} · Cl ${formatRemaining(snapshot.providers.claude)}`;
  }
  async refreshCodex() {
    const snapshot = await this.codex.refresh();
    this.updateProvider(snapshot);
  }
  refreshClaude() {
    this.updateProvider(this.claude.refresh());
  }
  updateProvider(providerSnapshot) {
    this.snapshot = {
      generatedAt: Date.now(),
      providers: {
        ...this.snapshot.providers,
        [providerSnapshot.provider]: providerSnapshot
      }
    };
    this.emit("snapshot", this.getSnapshot());
  }
}
function formatRemaining(snapshot) {
  if (!snapshot.connected) {
    return "--";
  }
  const remaining = criticalRemainingPercent(snapshot);
  return remaining === null ? "--" : `${Math.round(remaining)}%`;
}
let tray = null;
let popup = null;
const manager = new QuotaManager();
function createWindow() {
  const window = new BrowserWindow({
    width: 390,
    height: 560,
    show: false,
    frame: false,
    resizable: false,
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
      sandbox: false
    }
  });
  window.on("blur", () => {
    if (window.isVisible() && !window.webContents.isDevToolsOpened()) {
      window.hide();
    }
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void window.loadFile(join(__dirname, "../renderer/index.html"));
  }
  return window;
}
function createTray() {
  const image = createTrayImage();
  tray = new Tray(image);
  tray.setToolTip("Usage Visualization");
  tray.setTitle(formatTrayTitle());
  tray.on("click", togglePopup);
  tray.on("right-click", togglePopup);
}
function createTrayImage() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18">
      <path fill="black" d="M3 14.5h12v1.5H3z"/>
      <rect fill="black" x="4" y="8" width="2.4" height="5.2" rx="0.7"/>
      <rect fill="black" x="7.8" y="4" width="2.4" height="9.2" rx="0.7"/>
      <rect fill="black" x="11.6" y="6.5" width="2.4" height="6.7" rx="0.7"/>
      <circle fill="black" cx="5.2" cy="5.6" r="1.2"/>
      <circle fill="black" cx="9" cy="2.8" r="1.2"/>
      <circle fill="black" cx="12.8" cy="4.8" r="1.2"/>
    </svg>
  `;
  const image = nativeImage.createFromDataURL(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  image.setTemplateImage(true);
  return image.resize({ width: 18, height: 18 });
}
function formatTrayTitle() {
  return `UV ${manager.trayTitle()}`;
}
function togglePopup() {
  if (!tray) {
    return;
  }
  if (!popup) {
    popup = createWindow();
  }
  if (popup.isVisible()) {
    popup.hide();
    return;
  }
  const bounds = tray.getBounds();
  const windowBounds = popup.getBounds();
  popup.setPosition(
    Math.round(bounds.x + bounds.width / 2 - windowBounds.width / 2),
    Math.round(bounds.y + bounds.height + 6),
    false
  );
  popup.show();
  popup.focus();
  popup.webContents.send("quota:snapshot", manager.getSnapshot());
}
function broadcast(snapshot) {
  tray?.setTitle(formatTrayTitle());
  popup?.webContents.send("quota:snapshot", snapshot);
}
function registerIpc() {
  ipcMain.handle("quota:getSnapshot", () => manager.getSnapshot());
  ipcMain.handle("quota:refresh", async () => manager.refreshAll());
  ipcMain.handle("claude:installTap", () => installClaudeTap());
  ipcMain.handle("claude:restoreTap", () => restoreClaudeTap());
  ipcMain.handle("settings:openDataDir", async () => {
    const { dataDir } = getUsagePaths();
    const error = await shell.openPath(dataDir);
    return error ? { ok: false, message: error } : { ok: true, message: "Opened data directory." };
  });
  ipcMain.handle("app:quit", () => app.quit());
}
void app.whenReady().then(() => {
  if (process.platform === "darwin") {
    app.dock?.hide();
  }
  registerIpc();
  createTray();
  manager.on("snapshot", (snapshot) => broadcast(snapshot));
  manager.start();
});
app.on("before-quit", () => {
  manager.dispose();
});
app.on("window-all-closed", () => {
});
