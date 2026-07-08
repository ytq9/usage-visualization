import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import type { ProviderSnapshot } from "../shared/types";
import { normalizeCodexRateLimits } from "./codexNormalize";
import { JsonRpcStdioClient } from "./jsonRpcStdioClient";
import { findExecutableOnPath, isExecutable } from "./pathUtils";
import { disconnectedProvider } from "./snapshot";

interface InitializeResponse {
  userAgent: string;
  codexHome: string;
  platformFamily: string;
  platformOs: string;
}

interface NotificationMessage {
  method: string;
  params?: unknown;
}

const CODEX_APP_BINARY = "/Applications/Codex.app/Contents/Resources/codex";

export interface CodexSourceOptions {
  binaryPath?: string;
  args?: string[];
}

export class CodexSource extends EventEmitter {
  private client: JsonRpcStdioClient | null = null;
  private initializing: Promise<void> | null = null;

  constructor(private readonly options: CodexSourceOptions = {}) {
    super();
  }

  async refresh(): Promise<ProviderSnapshot> {
    try {
      await this.ensureClient();
      const result = await this.client!.request<unknown>("account/rateLimits/read", undefined, 15000);
      return normalizeCodexRateLimits(result as never);
    } catch (error) {
      this.resetClient();
      return disconnectedProvider("codex", "Codex", error);
    }
  }

  dispose(): void {
    this.resetClient();
  }

  private async ensureClient(): Promise<void> {
    if (this.client) {
      return;
    }
    if (this.initializing) {
      return this.initializing;
    }

    this.initializing = this.createClient();
    try {
      await this.initializing;
    } finally {
      this.initializing = null;
    }
  }

  private async createClient(): Promise<void> {
    const binary = this.options.binaryPath ?? resolveCodexBinary();
    if (!binary) {
      throw new Error("Codex binary not found. Install or open Codex.app first.");
    }

    const client = new JsonRpcStdioClient(binary, this.options.args ?? ["app-server", "--listen", "stdio://"]);
    client.on("notification", (message) => this.handleNotification(message as NotificationMessage));
    client.on("exit", () => {
      if (this.client === client) {
        this.client = null;
      }
    });
    client.start();
    this.client = client;

    await client.request<InitializeResponse>("initialize", {
      clientInfo: {
        name: "usage-visualization",
        title: "Usage Visualization",
        version: "0.1.0",
      },
      capabilities: {
        experimentalApi: true,
        requestAttestation: false,
        optOutNotificationMethods: [],
      },
    });
  }

  private handleNotification(message: NotificationMessage): void {
    if (message.method !== "account/rateLimits/updated") {
      return;
    }
    const params = message.params as { rateLimits?: unknown } | undefined;
    if (!params?.rateLimits) {
      return;
    }
    const snapshot = normalizeCodexRateLimits({
      rateLimits: params.rateLimits as never,
      rateLimitsByLimitId: null,
    });
    this.emit("snapshot", snapshot);
  }

  private resetClient(): void {
    if (this.client) {
      this.client.dispose();
    }
    this.client = null;
  }
}

export function resolveCodexBinary(): string | null {
  if (existsSync(CODEX_APP_BINARY) && isExecutable(CODEX_APP_BINARY)) {
    return CODEX_APP_BINARY;
  }
  return findExecutableOnPath("codex");
}
