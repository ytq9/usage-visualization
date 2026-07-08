import { EventEmitter } from "node:events";
import type { ProviderSnapshot, QuotaSnapshot } from "../shared/types";
import { fiveHourRemainingPercent } from "../shared/quotaWindows";
import { applyStaleness, emptyProvider } from "./snapshot";
import { ClaudeSource } from "./claudeSource";
import { CodexSource } from "./codexSource";

const CODEX_STALE_AFTER_MS = 90_000;
const CLAUDE_STALE_AFTER_MS = 120_000;

export class QuotaManager extends EventEmitter {
  private readonly codex = new CodexSource();
  private readonly claude = new ClaudeSource();
  private codexTimer: NodeJS.Timeout | null = null;
  private claudeTimer: NodeJS.Timeout | null = null;
  private snapshot: QuotaSnapshot = {
    generatedAt: Date.now(),
    providers: {
      codex: emptyProvider("codex", "Codex", "Codex has not been checked yet."),
      claude: emptyProvider("claude", "Claude subscription", "Shared Claude quota has not reported yet."),
    },
  };

  start(): void {
    this.codex.on("snapshot", (snapshot) => this.updateProvider(snapshot as ProviderSnapshot));
    this.claude.on("snapshot", (snapshot) => this.updateProvider(snapshot as ProviderSnapshot));
    this.claude.start();
    void this.refreshAll();
    this.codexTimer = setInterval(() => void this.refreshCodex(), 30_000);
    this.claudeTimer = setInterval(() => this.refreshClaude(), 15_000);
  }

  dispose(): void {
    if (this.codexTimer) {
      clearInterval(this.codexTimer);
      this.codexTimer = null;
    }
    if (this.claudeTimer) {
      clearInterval(this.claudeTimer);
      this.claudeTimer = null;
    }
    this.codex.dispose();
    this.claude.dispose();
  }

  async refreshAll(): Promise<QuotaSnapshot> {
    await Promise.allSettled([this.refreshCodex(), Promise.resolve(this.refreshClaude())]);
    return this.getSnapshot();
  }

  getSnapshot(): QuotaSnapshot {
    const now = Date.now();
    return {
      generatedAt: now,
      providers: {
        codex: applyStaleness(this.snapshot.providers.codex, CODEX_STALE_AFTER_MS, now),
        claude: applyStaleness(this.snapshot.providers.claude, CLAUDE_STALE_AFTER_MS, now),
      },
    };
  }

  trayTitle(): string {
    const snapshot = this.getSnapshot();
    return `C ${formatRemaining(snapshot.providers.codex)} · Cl ${formatRemaining(snapshot.providers.claude)}`;
  }

  private async refreshCodex(): Promise<void> {
    const snapshot = await this.codex.refresh();
    this.updateProvider(snapshot);
  }

  private refreshClaude(): void {
    this.updateProvider(this.claude.refresh());
  }

  private updateProvider(providerSnapshot: ProviderSnapshot): void {
    this.snapshot = {
      generatedAt: Date.now(),
      providers: {
        ...this.snapshot.providers,
        [providerSnapshot.provider]: providerSnapshot,
      },
    };
    this.emit("snapshot", this.getSnapshot());
  }
}

function formatRemaining(snapshot: ProviderSnapshot): string {
  if (!snapshot.connected) {
    return "--";
  }
  const remaining = fiveHourRemainingPercent(snapshot);
  return remaining === null ? "--" : `${Math.round(remaining)}%`;
}
