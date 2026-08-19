import type { ProviderSnapshot, QuotaWindow } from "./types";

const FIVE_HOUR_MINS = 300;

export function isFiveHourWindow(window: QuotaWindow): boolean {
  if (window.windowDurationMins === FIVE_HOUR_MINS) {
    return true;
  }
  const id = window.id.toLowerCase();
  const label = window.label.toLowerCase().replace(/\s+/g, "");
  return label === "5h" || label === "5hr" || id === "five_hour" || id === "five-hour";
}

export function getFiveHourWindow(windows: QuotaWindow[]): QuotaWindow | null {
  return windows.find(isFiveHourWindow) ?? windows[0] ?? null;
}

export function getFiveHourDisplayWindows(windows: QuotaWindow[]): QuotaWindow[] {
  const fiveHour = windows.filter(isFiveHourWindow);
  if (fiveHour.length > 0) {
    return fiveHour;
  }
  return windows.length > 0 ? [windows[0]] : [];
}

export function fiveHourRemainingPercent(snapshot: ProviderSnapshot): number | null {
  if (!snapshot.connected) {
    return null;
  }
  const window = getFiveHourWindow(snapshot.windows);
  return typeof window?.remainingPercent === "number" && Number.isFinite(window.remainingPercent)
    ? window.remainingPercent
    : null;
}
