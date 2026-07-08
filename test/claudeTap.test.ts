import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { buildClaudeTapScript, normalizeClaudeTapSnapshot } from "../src/main/claudeTap";

describe("Claude statusLine tap", () => {
  it("extracts only whitelisted rate limit fields", () => {
    const dir = mkdtempSync(join(tmpdir(), "claude-tap-"));
    const statusPath = join(dir, "claude-status.json");
    const statePath = join(dir, "state.json");
    const tapPath = join(dir, "tap.cjs");
    writeFileSync(tapPath, buildClaudeTapScript({ statusPath, statePath }));

    const input = JSON.stringify({
      version: "2.1.104",
      model: { display_name: "Sonnet" },
      rate_limits: {
        five_hour: { used_percentage: 25, resets_at: 111 },
        seven_day: { used_percentage: 40, resets_at: 222 },
      },
      secret: "do-not-write",
    });

    const result = spawnSync(process.execPath, [tapPath], { input, encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Claude 75% 5h");
    expect(result.stdout).not.toContain("7d");

    const saved = JSON.parse(readFileSync(statusPath, "utf8"));
    expect(saved.secret).toBeUndefined();
    expect(saved.rateLimits.fiveHour.usedPercentage).toBe(25);
    expect(saved.rateLimits.sevenDay.resetsAt).toBe(222);
  });

  it("forwards the original status line output when configured", () => {
    const dir = mkdtempSync(join(tmpdir(), "claude-tap-original-"));
    const statusPath = join(dir, "claude-status.json");
    const statePath = join(dir, "state.json");
    const tapPath = join(dir, "tap.cjs");
    writeFileSync(
      statePath,
      JSON.stringify({
        originalStatusLine: { type: "command", command: "printf original-line" },
      }),
    );
    writeFileSync(tapPath, buildClaudeTapScript({ statusPath, statePath }));

    const result = spawnSync(process.execPath, [tapPath], {
      input: JSON.stringify({ rate_limits: {} }),
      encoding: "utf8",
    });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("original-line");
  });

  it("normalizes tap snapshots for the app", () => {
    const snapshot = normalizeClaudeTapSnapshot({
      updatedAt: 123,
      version: "2.1.104",
      model: "Sonnet",
      rateLimits: {
        fiveHour: { usedPercentage: 70, resetsAt: 10 },
        sevenDay: { usedPercentage: 20, resetsAt: 20 },
      },
    });

    expect(snapshot.connected).toBe(true);
    expect(snapshot.displayName).toBe("Claude subscription (Sonnet)");
    expect(snapshot.windows.map((window) => window.label)).toEqual(["5h", "7d"]);
  });
});
