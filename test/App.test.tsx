// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/renderer/src/App";
import type { QuotaSnapshot } from "../src/shared/types";

const snapshot: QuotaSnapshot = {
  generatedAt: Date.now(),
  providers: {
    codex: {
      provider: "codex",
      displayName: "Codex",
      connected: true,
      updatedAt: Date.now(),
      stale: false,
      error: null,
      windows: [
        {
          id: "primary",
          label: "5h",
          usedPercent: 20,
          remainingPercent: 80,
          resetsAt: 4102444800,
          windowDurationMins: 300,
        },
        {
          id: "secondary",
          label: "7d",
          usedPercent: 90,
          remainingPercent: 10,
          resetsAt: 4102444800,
          windowDurationMins: 10080,
        },
      ],
    },
    claude: {
      provider: "claude",
      displayName: "Claude subscription",
      connected: false,
      updatedAt: null,
      stale: true,
      error: "Waiting for usage data",
      windows: [],
    },
  },
};

describe("App", () => {
  beforeEach(() => {
    window.quotaMonitor = {
      getSnapshot: vi.fn().mockResolvedValue(snapshot),
      refresh: vi.fn().mockResolvedValue(snapshot),
      installClaudeTap: vi.fn(),
      restoreClaudeTap: vi.fn(),
      openDataDir: vi.fn(),
      quit: vi.fn(),
      onSnapshot: vi.fn(() => () => undefined),
    };
  });

  it("renders connected and empty provider states", async () => {
    render(<App />);

    expect((await screen.findAllByText("Codex")).length).toBeGreaterThan(0);
    expect(await screen.findByText("Claude")).toBeInTheDocument();
    expect((await screen.findAllByText("80%")).length).toBeGreaterThan(0);
    expect(screen.queryByText("7d")).not.toBeInTheDocument();
    expect(screen.queryByText("10%")).not.toBeInTheDocument();
    expect((await screen.findAllByText("Waiting for usage data")).length).toBeGreaterThan(0);
  });
});
