import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, watch, type FSWatcher } from "node:fs";
import type { ProviderSnapshot } from "../shared/types";
import { getUsagePaths, type PathOptions, type UsagePaths } from "./appPaths";
import { readClaudeDesktopCacheSnapshot } from "./claudeDesktopCache";
import { type ClaudeTapSnapshot, normalizeClaudeTapSnapshot } from "./claudeTap";
import { getClaudeTapCommand } from "./claudeSettings";
import { readJsonFile } from "./jsonFile";

export class ClaudeSource extends EventEmitter {
  private watcher: FSWatcher | null = null;
  private debounceTimer: NodeJS.Timeout | null = null;
  private readonly paths: UsagePaths;

  constructor(options: PathOptions = {}) {
    super();
    this.paths = getUsagePaths(options);
  }

  start(): void {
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

  refresh(): ProviderSnapshot {
    return this.readSnapshot();
  }

  dispose(): void {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private scheduleRead(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.emit("snapshot", this.readSnapshot());
    }, 100);
  }

  private readSnapshot(): ProviderSnapshot {
    const statusLineSnapshot = this.readStatusLineSnapshot();
    const desktopSnapshot = readClaudeDesktopCacheSnapshot(this.paths);
    const connectedSnapshots = [statusLineSnapshot, desktopSnapshot].filter(
      (snapshot): snapshot is ProviderSnapshot => snapshot !== null && snapshot.connected,
    );

    if (connectedSnapshots.length > 0) {
      return connectedSnapshots.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
    }

    return (
      statusLineSnapshot ??
      desktopSnapshot ?? {
        provider: "claude",
        displayName: "Claude subscription",
        connected: false,
        updatedAt: null,
        stale: true,
        windows: [],
        error: this.isTapConfigured()
          ? "Open Claude Chat/Desktop or send a Claude Code message to sync shared 5h usage."
          : "Open Claude Chat/Desktop, or install Claude tap and send a Claude Code message.",
      }
    );
  }

  private readStatusLineSnapshot(): ProviderSnapshot | null {
    if (!existsSync(this.paths.claudeStatusPath)) {
      return null;
    }
    return normalizeClaudeTapSnapshot(readJsonFile<ClaudeTapSnapshot>(this.paths.claudeStatusPath));
  }

  private isTapConfigured(): boolean {
    const settings = readJsonFile<{ statusLine?: unknown }>(this.paths.claudeSettingsPath);
    const statusLine = settings?.statusLine;
    return (
      typeof statusLine === "object" &&
      statusLine !== null &&
      (statusLine as { type?: unknown }).type === "command" &&
      (statusLine as { command?: unknown }).command === getClaudeTapCommand(this.paths)
    );
  }
}
