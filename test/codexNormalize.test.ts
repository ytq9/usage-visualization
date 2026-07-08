import { describe, expect, it } from "vitest";
import { normalizeCodexRateLimits } from "../src/main/codexNormalize";

describe("normalizeCodexRateLimits", () => {
  it("prefers the codex bucket from rateLimitsByLimitId", () => {
    const snapshot = normalizeCodexRateLimits(
      {
        rateLimits: {
          limitName: "fallback",
          primary: { usedPercent: 95, windowDurationMins: 60, resetsAt: 10 },
        },
        rateLimitsByLimitId: {
          codex: {
            limitId: "codex",
            limitName: "Codex",
            primary: { usedPercent: 32.4, windowDurationMins: 300, resetsAt: 100 },
            secondary: { usedPercent: 57.8, windowDurationMins: 10080, resetsAt: 200 },
          },
        },
      },
      123,
    );

    expect(snapshot.connected).toBe(true);
    expect(snapshot.updatedAt).toBe(123);
    expect(snapshot.displayName).toBe("Codex (Codex)");
    expect(snapshot.windows).toEqual([
      {
        id: "primary",
        label: "5h",
        usedPercent: 32.4,
        remainingPercent: 67.6,
        resetsAt: 100,
        windowDurationMins: 300,
      },
      {
        id: "secondary",
        label: "7d",
        usedPercent: 57.8,
        remainingPercent: 42.2,
        resetsAt: 200,
        windowDurationMins: 10080,
      },
    ]);
  });

  it("falls back to the backward-compatible rateLimits payload", () => {
    const snapshot = normalizeCodexRateLimits({
      rateLimits: {
        primary: { usedPercent: 12, windowDurationMins: null, resetsAt: null },
      },
      rateLimitsByLimitId: null,
    });

    expect(snapshot.connected).toBe(true);
    expect(snapshot.windows).toHaveLength(1);
    expect(snapshot.windows[0].label).toBe("Primary");
  });

  it("reports disconnected when no windows are returned", () => {
    const snapshot = normalizeCodexRateLimits({
      rateLimits: { limitName: "Codex", primary: null, secondary: null },
    });

    expect(snapshot.connected).toBe(false);
    expect(snapshot.error).toMatch(/without windows/);
  });
});
