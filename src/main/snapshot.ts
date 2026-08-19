import type { ProviderId, ProviderSnapshot, QuotaWindow } from "../shared/types";

export function emptyProvider(
  provider: ProviderId,
  displayName: string,
  error: string | null = null,
): ProviderSnapshot {
  return {
    provider,
    displayName,
    connected: false,
    updatedAt: null,
    stale: true,
    windows: [],
    error,
  };
}

export function disconnectedProvider(
  provider: ProviderId,
  displayName: string,
  error: unknown,
): ProviderSnapshot {
  return {
    provider,
    displayName,
    connected: false,
    updatedAt: Date.now(),
    stale: false,
    windows: [],
    error: errorToMessage(error),
  };
}

export function errorToMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  return "Unknown error";
}

export function clampPercent(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.min(100, value));
}

export function windowFromParts(
  id: string,
  label: string,
  usedPercent: unknown,
  resetsAt: unknown,
  windowDurationMins: unknown,
): QuotaWindow {
  const used = clampPercent(usedPercent);
  return {
    id,
    label,
    usedPercent: used,
    remainingPercent: used === null ? null : Math.max(0, 100 - used),
    resetsAt: typeof resetsAt === "number" && Number.isFinite(resetsAt) ? resetsAt : null,
    windowDurationMins:
      typeof windowDurationMins === "number" && Number.isFinite(windowDurationMins)
        ? windowDurationMins
        : null,
  };
}

export function labelForDuration(minutes: number | null, fallback: string): string {
  if (!minutes || !Number.isFinite(minutes)) {
    return fallback;
  }
  if (minutes % 10080 === 0) {
    const weeks = minutes / 10080;
    return weeks === 1 ? "7d" : `${weeks}w`;
  }
  if (minutes % 1440 === 0) {
    return `${minutes / 1440}d`;
  }
  if (minutes % 60 === 0) {
    return `${minutes / 60}h`;
  }
  return `${minutes}m`;
}

export function applyStaleness(snapshot: ProviderSnapshot, staleAfterMs: number, now = Date.now()): ProviderSnapshot {
  if (!snapshot.updatedAt || !snapshot.connected) {
    return { ...snapshot, stale: true };
  }
  return {
    ...snapshot,
    stale: now - snapshot.updatedAt > staleAfterMs,
  };
}

export function criticalRemainingPercent(snapshot: ProviderSnapshot): number | null {
  const values = snapshot.windows
    .map((window) => window.remainingPercent)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (values.length === 0) {
    return null;
  }
  return Math.min(...values);
}
