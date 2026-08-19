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
  },
};

describe("App", () => {
  beforeEach(() => {
    window.quotaMonitor = {
      getSnapshot: vi.fn().mockResolvedValue(snapshot),
      refresh: vi.fn().mockResolvedValue(snapshot),
      openDataDir: vi.fn(),
      quit: vi.fn(),
      onSnapshot: vi.fn(() => () => undefined),
    };
  });

  it("renders Codex usage without Claude controls or panels", async () => {
    render(<App />);

    expect((await screen.findAllByText("Codex")).length).toBeGreaterThan(0);
    expect((await screen.findAllByText("80%")).length).toBeGreaterThan(0);
    expect(await screen.findByText("7d")).toBeInTheDocument();
    expect((await screen.findAllByText("90%")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Claude")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Install Claude tap")).not.toBeInTheDocument();
  });
});
