import type { ProviderSnapshot, QuotaWindow } from "../shared/types";
import { labelForDuration, windowFromParts } from "./snapshot";

export interface ClaudeTapSnapshot {
  updatedAt: number;
  version: string | null;
  model: string | null;
  rateLimits: {
    fiveHour: {
      usedPercentage: number | null;
      resetsAt: number | null;
    };
    sevenDay: {
      usedPercentage: number | null;
      resetsAt: number | null;
    };
  };
}

export function normalizeClaudeTapSnapshot(
  snapshot: ClaudeTapSnapshot | null,
  now = Date.now(),
): ProviderSnapshot {
  if (!snapshot) {
    return {
      provider: "claude",
      displayName: "Claude subscription",
      connected: false,
      updatedAt: null,
      stale: true,
      windows: [],
      error: "Shared Claude quota has not reported yet.",
    };
  }

  const windows: QuotaWindow[] = [];
  const fiveHour = snapshot.rateLimits?.fiveHour;
  const sevenDay = snapshot.rateLimits?.sevenDay;
  if (fiveHour) {
    windows.push(windowFromParts("five_hour", "5h", fiveHour.usedPercentage, fiveHour.resetsAt, 300));
  }
  if (sevenDay) {
    windows.push(windowFromParts("seven_day", "7d", sevenDay.usedPercentage, sevenDay.resetsAt, 10080));
  }

  return {
    provider: "claude",
    displayName: snapshot.model ? `Claude subscription (${snapshot.model})` : "Claude subscription",
    connected: windows.length > 0,
    updatedAt: snapshot.updatedAt ?? now,
    stale: false,
    windows,
    error: windows.length > 0 ? null : "Claude did not provide shared rate limit fields.",
  };
}

export function buildClaudeTapScript(options: {
  statusPath: string;
  statePath: string;
}): string {
  const statusPath = JSON.stringify(options.statusPath);
  const statePath = JSON.stringify(options.statePath);
  return `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const STATUS_PATH = ${statusPath};
const STATE_PATH = ${statePath};

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

function asNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function atomicWriteJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, filePath);
}

function buildSnapshot(input) {
  return {
    updatedAt: Date.now(),
    version: typeof input.version === "string" ? input.version : null,
    model: typeof input.model?.display_name === "string" ? input.model.display_name : null,
    rateLimits: {
      fiveHour: {
        usedPercentage: asNumber(input.rate_limits?.five_hour?.used_percentage),
        resetsAt: asNumber(input.rate_limits?.five_hour?.resets_at),
      },
      sevenDay: {
        usedPercentage: asNumber(input.rate_limits?.seven_day?.used_percentage),
        resetsAt: asNumber(input.rate_limits?.seven_day?.resets_at),
      },
    },
  };
}

function fallbackLine(snapshot) {
  const five = snapshot.rateLimits.fiveHour.usedPercentage;
  const fiveRemain = five === null ? "--" : String(Math.max(0, Math.round(100 - five)));
  return "Claude " + fiveRemain + "% 5h";
}

function readOriginalCommand() {
  try {
    const state = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
    const original = state && state.originalStatusLine;
    if (original && original.type === "command" && typeof original.command === "string") {
      return original.command;
    }
  } catch {}
  return null;
}

function runOriginal(command, input, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const child = spawn(command, { shell: true, stdio: ["pipe", "pipe", "ignore"] });
    let output = "";
    const timeout = setTimeout(() => {
      child.kill("SIGTERM");
      resolve("");
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.on("error", () => {
      clearTimeout(timeout);
      resolve("");
    });
    child.on("exit", () => {
      clearTimeout(timeout);
      resolve(output.trimEnd());
    });
    child.stdin.end(input);
  });
}

(async () => {
  const raw = await readStdin();
  let parsed = {};
  try {
    parsed = raw.trim() ? JSON.parse(raw) : {};
  } catch {}

  const snapshot = buildSnapshot(parsed);
  try {
    atomicWriteJson(STATUS_PATH, snapshot);
  } catch {}

  const originalCommand = readOriginalCommand();
  if (originalCommand) {
    const originalOutput = await runOriginal(originalCommand, raw);
    if (originalOutput) {
      process.stdout.write(originalOutput + "\\n");
      return;
    }
  }
  process.stdout.write(fallbackLine(snapshot) + "\\n");
})();
`;
}

export function labelForClaudeDuration(minutes: number): string {
  return labelForDuration(minutes, `${minutes}m`);
}
