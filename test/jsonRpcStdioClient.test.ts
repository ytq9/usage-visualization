import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { JsonRpcStdioClient } from "../src/main/jsonRpcStdioClient";

describe("JsonRpcStdioClient", () => {
  it("handles requests and notifications from a fake app-server", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fake-app-server-"));
    const serverPath = join(dir, "server.cjs");
    writeFileSync(
      serverPath,
      `
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
function send(value) { process.stdout.write(JSON.stringify(value) + "\\n"); }
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    send({ id: msg.id, result: { userAgent: "fake", codexHome: "/tmp", platformFamily: "unix", platformOs: "macos" } });
    send({ method: "account/rateLimits/updated", params: { rateLimits: { primary: { usedPercent: 44, windowDurationMins: 300, resetsAt: 999 } } } });
  }
  if (msg.method === "account/rateLimits/read") {
    send({ id: msg.id, result: { rateLimits: { primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 111 } }, rateLimitsByLimitId: null } });
  }
});
`,
    );

    const client = new JsonRpcStdioClient(process.execPath, [serverPath]);
    const notifications: string[] = [];
    client.on("notification", (message: { method: string }) => notifications.push(message.method));
    const initialized = await client.request<{ userAgent: string }>("initialize", {});
    const limits = await client.request<{ rateLimits: unknown }>("account/rateLimits/read");
    client.dispose();

    expect(initialized.userAgent).toBe("fake");
    expect(limits.rateLimits).toBeTruthy();
    expect(notifications).toContain("account/rateLimits/updated");
  });
});
