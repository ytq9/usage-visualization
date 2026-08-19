import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";

interface JsonRpcSuccess {
  jsonrpc?: "2.0";
  id: number | string;
  result: unknown;
}

interface JsonRpcFailure {
  jsonrpc?: "2.0";
  id: number | string;
  error: {
    code?: number;
    message?: string;
    data?: unknown;
  };
}

interface JsonRpcNotification {
  jsonrpc?: "2.0";
  method: string;
  params?: unknown;
}

type JsonRpcMessage = JsonRpcSuccess | JsonRpcFailure | JsonRpcNotification;

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
}

export class JsonRpcStdioClient extends EventEmitter {
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private stdoutBuffer = "";
  private stderrTail = "";

  constructor(
    private readonly command: string,
    private readonly args: string[],
  ) {
    super();
  }

  start(): void {
    if (this.child) {
      return;
    }

    const child = spawn(this.command, this.args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: process.env,
    });

    this.child = child;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => this.handleStdout(chunk));
    child.stderr.on("data", (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-4000);
    });
    child.on("error", (error) => this.failAll(error));
    child.on("exit", (code, signal) => {
      const suffix = this.stderrTail.trim() ? `: ${this.stderrTail.trim()}` : "";
      this.child = null;
      this.failAll(new Error(`Codex app-server exited (${signal ?? code ?? "unknown"})${suffix}`));
      this.emit("exit", { code, signal });
    });
  }

  async request<T>(method: string, params?: unknown, timeoutMs = 10000): Promise<T> {
    this.start();
    const child = this.child;
    if (!child || child.killed) {
      throw new Error("Codex app-server is not running.");
    }

    const id = this.nextId++;
    const payload: Record<string, unknown> = { jsonrpc: "2.0", id, method };
    if (params !== undefined) {
      payload.params = params;
    }

    const promise = new Promise<T>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`JSON-RPC request timed out: ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timeout,
      });
    });

    child.stdin.write(`${JSON.stringify(payload)}\n`);
    return promise;
  }

  dispose(): void {
    const child = this.child;
    this.child = null;
    if (child && !child.killed) {
      child.kill("SIGTERM");
    }
    this.failAll(new Error("JSON-RPC client disposed."));
  }

  private handleStdout(chunk: string): void {
    this.stdoutBuffer += chunk;
    let newlineIndex = this.stdoutBuffer.indexOf("\n");
    while (newlineIndex >= 0) {
      const line = this.stdoutBuffer.slice(0, newlineIndex).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(newlineIndex + 1);
      if (line) {
        this.handleLine(line);
      }
      newlineIndex = this.stdoutBuffer.indexOf("\n");
    }
  }

  private handleLine(line: string): void {
    let message: JsonRpcMessage;
    try {
      message = JSON.parse(line) as JsonRpcMessage;
    } catch {
      this.emit("protocolError", new Error(`Invalid JSON-RPC message: ${line.slice(0, 200)}`));
      return;
    }

    if ("method" in message && typeof message.method === "string" && !("id" in message)) {
      this.emit("notification", message);
      return;
    }

    if (!("id" in message) || typeof message.id !== "number") {
      this.emit("protocolError", new Error("JSON-RPC response missing numeric id."));
      return;
    }

    const pending = this.pending.get(message.id);
    if (!pending) {
      return;
    }
    this.pending.delete(message.id);
    clearTimeout(pending.timeout);

    if ("error" in message) {
      pending.reject(new Error(message.error.message ?? `JSON-RPC error ${message.error.code ?? ""}`.trim()));
      return;
    }

    pending.resolve(message.result);
  }

  private failAll(error: Error): void {
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timeout);
      pending.reject(error);
    }
    this.pending.clear();
  }
}
