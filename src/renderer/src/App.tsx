import {
  FolderOpen,
  Power,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import type { ActionResult, ProviderSnapshot, QuotaSnapshot, QuotaWindow } from "../../shared/types";
import { getFiveHourDisplayWindows, getFiveHourWindow } from "../../shared/quotaWindows";

const emptySnapshot: QuotaSnapshot = {
  generatedAt: Date.now(),
  providers: {
    codex: {
      provider: "codex",
      displayName: "Codex",
      connected: false,
      updatedAt: null,
      stale: true,
      windows: [],
      error: "Loading Codex status...",
    },
    claude: {
      provider: "claude",
      displayName: "Claude subscription",
      connected: false,
      updatedAt: null,
      stale: true,
      windows: [],
      error: "Loading shared Claude status...",
    },
  },
};

export function App(): ReactElement {
  const [snapshot, setSnapshot] = useState<QuotaSnapshot>(emptySnapshot);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<ActionResult | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let mounted = true;
    void window.quotaMonitor.getSnapshot().then((value) => {
      if (mounted) {
        setSnapshot(value);
      }
    });
    const remove = window.quotaMonitor.onSnapshot(setSnapshot);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      mounted = false;
      remove();
      window.clearInterval(timer);
    };
  }, []);

  async function runAction(action: () => Promise<ActionResult | QuotaSnapshot>): Promise<void> {
    setBusy(true);
    setNotice(null);
    try {
      const result = await action();
      if ("providers" in result) {
        setSnapshot(result);
        setNotice({ ok: true, message: "Refreshed." });
      } else {
        setNotice(result);
      }
    } catch (error) {
      setNotice({ ok: false, message: error instanceof Error ? error.message : "Action failed." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <h1>Usage</h1>
          <p>{formatTimestamp(snapshot.generatedAt)}</p>
        </div>
        <div className="actions">
          <IconButton
            title="Refresh"
            disabled={busy}
            onClick={() => void runAction(() => window.quotaMonitor.refresh())}
          >
            <RefreshCw size={17} />
          </IconButton>
          <IconButton
            title="Install Claude tap"
            disabled={busy}
            onClick={() => void runAction(() => window.quotaMonitor.installClaudeTap())}
          >
            <Settings size={17} />
          </IconButton>
          <IconButton
            title="Restore Claude tap"
            disabled={busy}
            onClick={() => void runAction(() => window.quotaMonitor.restoreClaudeTap())}
          >
            <RotateCcw size={17} />
          </IconButton>
          <IconButton
            title="Open data directory"
            disabled={busy}
            onClick={() => void runAction(() => window.quotaMonitor.openDataDir())}
          >
            <FolderOpen size={17} />
          </IconButton>
          <IconButton title="Quit" onClick={() => void window.quotaMonitor.quit()}>
            <Power size={17} />
          </IconButton>
        </div>
      </header>

      {notice ? <Notice result={notice} /> : null}

      <section className="providers">
        <ProviderPanel provider={snapshot.providers.codex} now={now} />
        <ProviderPanel provider={snapshot.providers.claude} now={now} />
      </section>
    </main>
  );
}

function ProviderPanel({ provider, now }: { provider: ProviderSnapshot; now: number }): ReactElement {
  const displayWindows = useMemo(() => getFiveHourDisplayWindows(provider.windows), [provider.windows]);
  const critical = useMemo(() => getFiveHourWindow(displayWindows), [displayWindows]);
  const used = critical?.usedPercent ?? null;
  const remaining = critical?.remainingPercent ?? null;
  const status = provider.connected ? (provider.stale ? "Stale" : "Connected") : "Disconnected";

  return (
    <article className="provider-panel">
      <div className="provider-head">
        <div>
          <h2>{provider.provider === "codex" ? "Codex" : "Claude"}</h2>
          <p>{provider.displayName}</p>
        </div>
        <span className={`status ${provider.connected ? (provider.stale ? "warn" : "ok") : "error"}`}>
          {status}
        </span>
      </div>

      <div className="provider-body">
        <ProgressRing used={used} />
        <div className="summary">
          <span className="summary-label">Remaining</span>
          <strong>{remaining === null ? "--" : `${Math.round(remaining)}%`}</strong>
          <span className="summary-sub">{critical ? `${critical.label} window` : "No window data"}</span>
        </div>
      </div>

      {provider.error ? (
        <div className="message error-message">
          <TriangleAlert size={15} />
          <span>{provider.error}</span>
        </div>
      ) : (
        <div className="message ok-message">
          <ShieldCheck size={15} />
          <span>Last update {formatAge(provider.updatedAt, now)}</span>
        </div>
      )}

      <div className="window-list">
        {displayWindows.length === 0 ? (
          <div className="empty-row">Waiting for usage data</div>
        ) : (
          displayWindows.map((window) => <WindowRow key={window.id} window={window} now={now} />)
        )}
      </div>
    </article>
  );
}

function WindowRow({ window, now }: { window: QuotaWindow; now: number }): ReactElement {
  const used = window.usedPercent === null ? "--" : `${Math.round(window.usedPercent)}%`;
  const reset = window.resetsAt === null ? "No reset time" : `Resets in ${formatReset(window.resetsAt, now)}`;
  return (
    <div className="window-row">
      <div className="window-title">
        <span>{window.label}</span>
        <strong>{used}</strong>
      </div>
      <div className="meter" aria-hidden="true">
        <span style={{ width: `${Math.max(0, Math.min(100, window.usedPercent ?? 0))}%` }} />
      </div>
      <p>{reset}</p>
    </div>
  );
}

function ProgressRing({ used }: { used: number | null }): ReactElement {
  const pct = used ?? 0;
  const color = pct >= 85 ? "#dc2626" : pct >= 65 ? "#d97706" : "#059669";
  return (
    <div
      className="ring"
      style={{
        background: `conic-gradient(${color} ${pct * 3.6}deg, #e5e7eb 0deg)`,
      }}
    >
      <div>
        <span>{used === null ? "--" : `${Math.round(used)}%`}</span>
        <small>used</small>
      </div>
    </div>
  );
}

function IconButton({
  title,
  disabled,
  onClick,
  children,
}: {
  title: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}): ReactElement {
  return (
    <button className="icon-button" type="button" title={title} aria-label={title} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

function Notice({ result }: { result: ActionResult }): ReactElement {
  return <div className={`notice ${result.ok ? "ok" : "error"}`}>{result.message}</div>;
}

function formatReset(epochSeconds: number, now: number): string {
  const diffMs = Math.max(0, epochSeconds * 1000 - now);
  const totalMinutes = Math.ceil(diffMs / 60000);
  if (totalMinutes <= 0) {
    return "now";
  }
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
}

function formatAge(timestamp: number | null, now: number): string {
  if (!timestamp) {
    return "never";
  }
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (seconds < 60) {
    return `${seconds}s ago`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  return `${Math.floor(minutes / 60)}h ago`;
}

function formatTimestamp(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(timestamp);
}
