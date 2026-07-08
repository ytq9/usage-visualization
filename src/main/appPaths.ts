import { homedir } from "node:os";
import { join } from "node:path";

export interface UsagePaths {
  homeDir: string;
  dataDir: string;
  backupsDir: string;
  claudeDir: string;
  claudeDesktopDir: string;
  claudeDesktopIndexedDbBlobDir: string;
  claudeSettingsPath: string;
  claudeStatusPath: string;
  claudeTapPath: string;
  claudeInstallStatePath: string;
}

export interface PathOptions {
  homeDir?: string;
  dataDir?: string;
  claudeDir?: string;
  claudeDesktopDir?: string;
}

export function getUsagePaths(options: PathOptions = {}): UsagePaths {
  const homeDir = options.homeDir ?? homedir();
  const dataDir =
    options.dataDir ?? join(homeDir, "Library", "Application Support", "usage-visualization");
  const claudeDir = options.claudeDir ?? join(homeDir, ".claude");
  const claudeDesktopDir =
    options.claudeDesktopDir ?? join(homeDir, "Library", "Application Support", "Claude");
  return {
    homeDir,
    dataDir,
    backupsDir: join(dataDir, "backups"),
    claudeDir,
    claudeDesktopDir,
    claudeDesktopIndexedDbBlobDir: join(
      claudeDesktopDir,
      "IndexedDB",
      "https_claude.ai_0.indexeddb.blob",
    ),
    claudeSettingsPath: join(claudeDir, "settings.json"),
    claudeStatusPath: join(dataDir, "claude-status.json"),
    claudeTapPath: join(dataDir, "claude-statusline-tap.cjs"),
    claudeInstallStatePath: join(dataDir, "claude-statusline-install-state.json"),
  };
}
