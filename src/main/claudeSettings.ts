import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { ActionResult } from "../shared/types";
import { getUsagePaths, type PathOptions, type UsagePaths } from "./appPaths";
import { buildClaudeTapScript } from "./claudeTap";
import { readJsonFile, writeJsonFileAtomic } from "./jsonFile";

interface ClaudeSettings {
  statusLine?: unknown;
  [key: string]: unknown;
}

interface InstalledState {
  installedAt: string;
  backupPath: string;
  originalStatusLine: unknown;
  tapCommand: string;
}

export function getClaudeTapCommand(paths: UsagePaths): string {
  return `node "${paths.claudeTapPath.replaceAll('"', '\\"')}"`;
}

export function installClaudeTap(options: PathOptions = {}): ActionResult {
  const paths = getUsagePaths(options);
  const settings = readJsonFile<ClaudeSettings>(paths.claudeSettingsPath) ?? {};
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

  const state: InstalledState = {
    installedAt: new Date().toISOString(),
    backupPath,
    originalStatusLine: settings.statusLine ?? null,
    tapCommand,
  };

  ensureTapScript(paths);
  writeJsonFileAtomic(paths.claudeInstallStatePath, state);

  settings.statusLine = {
    type: "command",
    command: tapCommand,
    padding: statusLineNumber(settings.statusLine, "padding") ?? 0,
    refreshInterval: statusLineNumber(settings.statusLine, "refreshInterval") ?? 30,
    hideVimModeIndicator: statusLineBoolean(settings.statusLine, "hideVimModeIndicator") ?? undefined,
  };
  writeJsonFileAtomic(paths.claudeSettingsPath, settings);

  return { ok: true, message: "Claude statusLine tap installed. It updates after the next Claude Code interaction." };
}

export function restoreClaudeTap(options: PathOptions = {}): ActionResult {
  const paths = getUsagePaths(options);
  const settings = readJsonFile<ClaudeSettings>(paths.claudeSettingsPath) ?? {};
  const state = readJsonFile<InstalledState>(paths.claudeInstallStatePath);
  if (!state) {
    return { ok: false, message: "No Claude statusLine tap install state was found." };
  }
  if (!isInstalledStatusLine(settings.statusLine, state.tapCommand)) {
    if (statusLineEquals(settings.statusLine, state.originalStatusLine)) {
      return { ok: true, message: "Claude statusLine settings are already restored." };
    }
    return {
      ok: false,
      message: "Claude settings no longer point at this tap. Refusing to overwrite current statusLine.",
    };
  }

  mkdirSync(paths.backupsDir, { recursive: true });
  const backupPath = `${paths.backupsDir}/claude-settings-before-restore-${timestampForFile()}.json`;
  if (existsSync(paths.claudeSettingsPath)) {
    copyFileSync(paths.claudeSettingsPath, backupPath);
  }

  if (state.originalStatusLine === null || state.originalStatusLine === undefined) {
    delete settings.statusLine;
  } else {
    settings.statusLine = state.originalStatusLine;
  }
  writeJsonFileAtomic(paths.claudeSettingsPath, settings);
  return { ok: true, message: "Claude statusLine settings restored." };
}

export function ensureTapScript(paths: UsagePaths): void {
  mkdirSync(paths.dataDir, { recursive: true });
  const script = buildClaudeTapScript({
    statusPath: paths.claudeStatusPath,
    statePath: paths.claudeInstallStatePath,
  });
  writeFileSync(paths.claudeTapPath, script, { encoding: "utf8", mode: 0o755 });
}

function isInstalledStatusLine(statusLine: unknown, tapCommand: string): boolean {
  return (
    typeof statusLine === "object" &&
    statusLine !== null &&
    (statusLine as { type?: unknown }).type === "command" &&
    (statusLine as { command?: unknown }).command === tapCommand
  );
}

function statusLineEquals(left: unknown, right: unknown): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

function statusLineNumber(statusLine: unknown, key: string): number | null {
  if (typeof statusLine !== "object" || statusLine === null) {
    return null;
  }
  const value = (statusLine as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function statusLineBoolean(statusLine: unknown, key: string): boolean | null {
  if (typeof statusLine !== "object" || statusLine === null) {
    return null;
  }
  const value = (statusLine as Record<string, unknown>)[key];
  return typeof value === "boolean" ? value : null;
}

function timestampForFile(): string {
  return new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
}
