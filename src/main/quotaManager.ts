import { EventEmitter } from "node:events";
import type { ProviderSnapshot, QuotaSnapshot } from "../shared/types";
import { fiveHourRemainingPercent } from "../shared/quotaWindows";
import { applyStaleness, emptyProvider } from "./snapshot";
import { CodexSource } from "./codexSource";

const CODEX_STALE_AFTER_MS = 90_000;

export class QuotaManager extends EventEmitter {
  private readonly codex = new CodexSource();
  private codexTimer: NodeJS.Timeout | null = null;
  private codexRefresh: Promise<void> | null = null;
  private snapshot: QuotaSnapshot = {
    generatedAt: Date.now(),
    providers: {
      codex: emptyProvider("codex", "Codex", "Codex has not been checked yet."),
    },
  };

  start(): void {
    this.codex.on("snapshot", (snapshot) => this.updateProvider(snapshot as ProviderSnapshot));
    void this.refreshAll();
    this.codexTimer = setInterval(() => void this.refreshCodex(), 30_000);
  }

  dispose(): void {
    if (this.codexTimer) {
      clearInterval(this.codexTimer);
      this.codexTimer = null;
    }
    this.codex.dispose();
  }

  async refreshAll(): Promise<QuotaSnapshot> {
    await this.refreshCodex();
    return this.getSnapshot();
  }

  getSnapshot(): QuotaSnapshot {
    const now = Date.now();
    return {
      generatedAt: now,
      providers: {
        codex: applyStaleness(this.snapshot.providers.codex, CODEX_STALE_AFTER_MS, now),
      },
    };
  }

  trayTitle(): string {
    const snapshot = this.getSnapshot();
    return `C ${formatRemaining(snapshot.providers.codex)}`;
  }

  private refreshCodex(): Promise<void> {
    if (this.codexRefresh) {
      return this.codexRefresh;
    }

    const refresh = this.codex
      .refresh()
      .then((snapshot) => this.updateProvider(snapshot))
      .finally(() => {
        this.codexRefresh = null;
      });
    this.codexRefresh = refresh;
    return refresh;
  }

  private updateProvider(providerSnapshot: ProviderSnapshot): void {
    const previousSnapshot = this.snapshot.providers[providerSnapshot.provider];
    const nextSnapshot = retainLastSuccessfulSnapshot(previousSnapshot, providerSnapshot);
    this.snapshot = {
      generatedAt: Date.now(),
      providers: {
        ...this.snapshot.providers,
        [providerSnapshot.provider]: nextSnapshot,
      },
    };
    this.emit("snapshot", this.getSnapshot());
  }
}

export function retainLastSuccessfulSnapshot(
  previous: ProviderSnapshot,
  incoming: ProviderSnapshot,
): ProviderSnapshot {
  if (previous.connected && !incoming.connected) {
    return {
      ...previous,
      stale: true,
      error: incoming.error ?? "The latest refresh failed; showing the last successful usage data.",
    };
  }
  return incoming;
}

function formatRemaining(snapshot: ProviderSnapshot): string {
  if (!snapshot.connected) {
    return "--";
  }
  const remaining = fiveHourRemainingPercent(snapshot);
  return remaining === null ? "--" : `${Math.round(remaining)}%`;
}
