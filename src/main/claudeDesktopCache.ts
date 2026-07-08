import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ProviderSnapshot } from "../shared/types";
import type { UsagePaths } from "./appPaths";
import { windowFromParts } from "./snapshot";

const fiveHourNeedle = Buffer.from("five_hour");
const fiveHourLabel = Buffer.from("5h");
const sevenDayLabel = Buffer.from("7d");

export function readClaudeDesktopCacheSnapshot(paths: UsagePaths): ProviderSnapshot | null {
  if (!existsSync(paths.claudeDesktopIndexedDbBlobDir)) {
    return null;
  }

  const snapshots = findBlobFiles(paths.claudeDesktopIndexedDbBlobDir)
    .map((filePath) => parseClaudeDesktopBlob(filePath))
    .filter((snapshot): snapshot is ProviderSnapshot => snapshot !== null)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));

  return snapshots[0] ?? null;
}

export function parseClaudeDesktopBlob(filePath: string): ProviderSnapshot | null {
  let buffer: Buffer;
  try {
    buffer = readFileSync(filePath);
  } catch {
    return null;
  }

  const fiveHourOffset = buffer.indexOf(fiveHourNeedle);
  if (fiveHourOffset < 0) {
    return null;
  }

  const fiveHourLabelOffset = buffer.indexOf(fiveHourLabel, fiveHourOffset);
  if (fiveHourLabelOffset < 0) {
    return null;
  }

  const sevenDayLabelOffset = buffer.indexOf(sevenDayLabel, fiveHourLabelOffset + fiveHourLabel.length);
  const scanEnd =
    sevenDayLabelOffset > fiveHourLabelOffset
      ? sevenDayLabelOffset
      : Math.min(buffer.length, fiveHourLabelOffset + 320);
  const usedFraction = findLastMeaningfulFraction(buffer, fiveHourLabelOffset, scanEnd);
  if (usedFraction === null) {
    return null;
  }

  const resetAt = findResetEpochSeconds(buffer, fiveHourOffset, Math.min(buffer.length, fiveHourOffset + 1800));
  const updatedAt = safeMtime(filePath);

  return {
    provider: "claude",
    displayName: "Claude subscription",
    connected: true,
    updatedAt,
    stale: false,
    windows: [windowFromParts("five_hour_desktop", "5h", usedFraction * 100, resetAt, 300)],
    error: null,
  };
}

function findBlobFiles(root: string): string[] {
  const files: string[] = [];
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop();
    if (!dir) {
      continue;
    }
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const filePath = join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(filePath);
      } else if (entry.isFile()) {
        files.push(filePath);
      }
    }
  }
  return files;
}

function findLastMeaningfulFraction(buffer: Buffer, start: number, end: number): number | null {
  let value: number | null = null;
  for (let offset = start; offset <= end - 8; offset += 1) {
    const candidate = buffer.readDoubleLE(offset);
    if (Number.isFinite(candidate) && candidate >= 0.001 && candidate <= 1) {
      value = candidate;
    }
  }
  return value;
}

function findResetEpochSeconds(buffer: Buffer, start: number, end: number): number | null {
  const text = buffer.subarray(start, end).toString("latin1");
  const match = text.match(/20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+0/);
  if (!match) {
    return null;
  }
  const iso = `${match[0].slice(0, 19)}Z`;
  const millis = Date.parse(iso);
  return Number.isFinite(millis) ? Math.floor(millis / 1000) : null;
}

function safeMtime(filePath: string): number {
  try {
    return statSync(filePath).mtimeMs;
  } catch {
    return Date.now();
  }
}
