import type { ProviderSnapshot, QuotaWindow } from "../shared/types";
import { clampPercent, labelForDuration, windowFromParts } from "./snapshot";

interface CodexRateLimitWindow {
  usedPercent?: number;
  windowDurationMins?: number | null;
  resetsAt?: number | null;
}

interface CodexRateLimitSnapshot {
  limitId?: string | null;
  limitName?: string | null;
  primary?: CodexRateLimitWindow | null;
  secondary?: CodexRateLimitWindow | null;
}

interface CodexRateLimitsResponse {
  rateLimits?: CodexRateLimitSnapshot | null;
  rateLimitsByLimitId?: Record<string, CodexRateLimitSnapshot | undefined> | null;
}

export function normalizeCodexRateLimits(
  response: CodexRateLimitsResponse,
  updatedAt = Date.now(),
): ProviderSnapshot {
  const snapshot =
    response.rateLimitsByLimitId?.codex ??
    firstDefined(response.rateLimitsByLimitId) ??
    response.rateLimits ??
    null;

  if (!snapshot) {
    return {
      provider: "codex",
      displayName: "Codex",
      connected: false,
      updatedAt,
      stale: false,
      windows: [],
      error: "Codex did not return rate limit data.",
    };
  }

  const windows: QuotaWindow[] = [];
  if (snapshot.primary) {
    windows.push(toWindow("primary", "Primary", snapshot.primary));
  }
  if (snapshot.secondary) {
    windows.push(toWindow("secondary", "Secondary", snapshot.secondary));
  }

  if (windows.length === 0) {
    return {
      provider: "codex",
      displayName: "Codex",
      connected: false,
      updatedAt,
      stale: false,
      windows: [],
      error: "Codex returned a rate limit bucket without windows.",
    };
  }

  return {
    provider: "codex",
    displayName: snapshot.limitName ? `Codex (${snapshot.limitName})` : "Codex",
    connected: true,
    updatedAt,
    stale: false,
    windows,
    error: null,
  };
}

function toWindow(id: string, fallback: string, window: CodexRateLimitWindow): QuotaWindow {
  const used = clampPercent(window.usedPercent);
  const duration = window.windowDurationMins ?? null;
  return windowFromParts(
    id,
    labelForDuration(duration, fallback),
    used,
    window.resetsAt ?? null,
    duration,
  );
}

function firstDefined(
  buckets: Record<string, CodexRateLimitSnapshot | undefined> | null | undefined,
): CodexRateLimitSnapshot | null {
  if (!buckets) {
    return null;
  }
  return Object.values(buckets).find((value): value is CodexRateLimitSnapshot => Boolean(value)) ?? null;
}
