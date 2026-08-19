import { describe, expect, it } from "vitest";
import { retainLastSuccessfulSnapshot } from "../src/main/quotaManager";
import type { ProviderSnapshot } from "../src/shared/types";

const connected: ProviderSnapshot = {
  provider: "codex",
  displayName: "Codex",
  connected: true,
  updatedAt: 100,
  stale: false,
  error: null,
  windows: [
    {
      id: "primary",
      label: "5h",
      usedPercent: 25,
      remainingPercent: 75,
      resetsAt: 500,
      windowDurationMins: 300,
    },
  ],
};

describe("retainLastSuccessfulSnapshot", () => {
  it("keeps the last successful values when a refresh temporarily fails", () => {
    const result = retainLastSuccessfulSnapshot(connected, {
      provider: "codex",
      displayName: "Codex",
      connected: false,
      updatedAt: 200,
      stale: false,
      windows: [],
      error: "JSON-RPC request timed out",
    });

    expect(result).toMatchObject({
      connected: true,
      stale: true,
      error: "JSON-RPC request timed out",
    });
    expect(result.windows).toEqual(connected.windows);
    expect(result.updatedAt).toBe(100);
  });

  it("replaces stale values after a successful refresh", () => {
    const refreshed = {
      ...connected,
      updatedAt: 200,
      windows: [{ ...connected.windows[0], usedPercent: 40, remainingPercent: 60 }],
    };

    expect(retainLastSuccessfulSnapshot({ ...connected, stale: true }, refreshed)).toEqual(refreshed);
  });
});
