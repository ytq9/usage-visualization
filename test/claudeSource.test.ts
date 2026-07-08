import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getUsagePaths } from "../src/main/appPaths";
import { parseClaudeDesktopBlob } from "../src/main/claudeDesktopCache";
import { installClaudeTap } from "../src/main/claudeSettings";
import { ClaudeSource } from "../src/main/claudeSource";

describe("ClaudeSource", () => {
  it("explains how to sync shared quota when no local data source has reported yet", () => {
    const homeDir = mkdtempSync(join(tmpdir(), "claude-source-"));
    const paths = getUsagePaths({ homeDir });
    mkdirSync(paths.claudeDir, { recursive: true });
    expect(installClaudeTap({ homeDir }).ok).toBe(true);

    const snapshot = new ClaudeSource({ homeDir }).refresh();
    expect(snapshot.connected).toBe(false);
    expect(snapshot.displayName).toBe("Claude subscription");
    expect(snapshot.error).toMatch(/Open Claude Chat/);
  });

  it("reads shared 5h quota from Claude Desktop cache blobs", () => {
    const homeDir = mkdtempSync(join(tmpdir(), "claude-source-desktop-"));
    const paths = getUsagePaths({ homeDir });
    const blobDir = join(paths.claudeDesktopIndexedDbBlobDir, "1", "aa");
    const blobPath = join(blobDir, "quota");
    mkdirSync(blobDir, { recursive: true });
    writeFileSync(blobPath, buildDesktopQuotaBlob(0.23));

    const parsed = parseClaudeDesktopBlob(blobPath);
    expect(parsed?.connected).toBe(true);
    expect(parsed?.windows[0].usedPercent).toBeCloseTo(23);
    expect(parsed?.windows[0].remainingPercent).toBeCloseTo(77);
    expect(parsed?.windows[0].resetsAt).toBe(Date.parse("2026-07-08T01:50:00Z") / 1000);

    const snapshot = new ClaudeSource({ homeDir }).refresh();
    expect(snapshot.connected).toBe(true);
    expect(snapshot.windows[0].label).toBe("5h");
  });
});

function buildDesktopQuotaBlob(usedFraction: number): Buffer {
  const used = Buffer.alloc(8);
  used.writeDoubleLE(usedFraction);
  return Buffer.concat([
    Buffer.from('schema resetsAt representativeClaim"five_hour"windows"5h"status:'),
    used,
    Buffer.from('{"7d"percent"2026-07-08T01:50:00+0'),
  ]);
}
