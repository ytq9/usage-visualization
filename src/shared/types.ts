export type ProviderId = "codex" | "claude";

export interface QuotaWindow {
  id: string;
  label: string;
  usedPercent: number | null;
  remainingPercent: number | null;
  resetsAt: number | null;
  windowDurationMins: number | null;
}

export interface ProviderSnapshot {
  provider: ProviderId;
  displayName: string;
  connected: boolean;
  updatedAt: number | null;
  stale: boolean;
  windows: QuotaWindow[];
  error: string | null;
}

export interface QuotaSnapshot {
  generatedAt: number;
  providers: Record<ProviderId, ProviderSnapshot>;
}

export interface ActionResult {
  ok: boolean;
  message: string;
}

export interface QuotaMonitorApi {
  getSnapshot(): Promise<QuotaSnapshot>;
  refresh(): Promise<QuotaSnapshot>;
  installClaudeTap(): Promise<ActionResult>;
  restoreClaudeTap(): Promise<ActionResult>;
  openDataDir(): Promise<ActionResult>;
  quit(): Promise<void>;
  onSnapshot(callback: (snapshot: QuotaSnapshot) => void): () => void;
}
