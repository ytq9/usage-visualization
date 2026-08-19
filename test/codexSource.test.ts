import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveCodexBinary } from "../src/main/codexSource";

describe("resolveCodexBinary", () => {
  it("prefers a packaged application binary when Finder does not provide a PATH", () => {
    const directory = mkdtempSync(join(tmpdir(), "codex-binary-"));
    const binaryPath = join(directory, "codex");
    writeFileSync(binaryPath, "#!/bin/sh\nexit 0\n");
    chmodSync(binaryPath, 0o755);

    expect(resolveCodexBinary({ binaryPaths: [binaryPath], pathValue: "" })).toBe(binaryPath);
  });
});
