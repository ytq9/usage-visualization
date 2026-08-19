import { homedir } from "node:os";
import { join } from "node:path";

export interface UsagePaths {
  homeDir: string;
  dataDir: string;
}

export interface PathOptions {
  homeDir?: string;
  dataDir?: string;
}

export function getUsagePaths(options: PathOptions = {}): UsagePaths {
  const homeDir = options.homeDir ?? homedir();
  const dataDir =
    options.dataDir ?? join(homeDir, "Library", "Application Support", "usage-visualization");
  return {
    homeDir,
    dataDir,
  };
}
