import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getUsagePaths } from "../src/main/appPaths";
import { getClaudeTapCommand, installClaudeTap, restoreClaudeTap } from "../src/main/claudeSettings";

describe("Claude settings installer", () => {
  it("installs idempotently and restores the prior statusLine", () => {
    const homeDir = mkdtempSync(join(tmpdir(), "claude-settings-"));
    const paths = getUsagePaths({ homeDir });
    mkdirSync(paths.claudeDir, { recursive: true });
    writeFileSync(
      paths.claudeSettingsPath,
      JSON.stringify({
        model: "sonnet",
        statusLine: { type: "command", command: "printf prior", padding: 1 },
      }),
    );

    const first = installClaudeTap({ homeDir });
    const second = installClaudeTap({ homeDir });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(existsSync(paths.claudeTapPath)).toBe(true);
    expect(existsSync(paths.claudeInstallStatePath)).toBe(true);

    const installed = JSON.parse(readFileSync(paths.claudeSettingsPath, "utf8"));
    expect(installed.statusLine.command).toBe(getClaudeTapCommand(paths));
    expect(installed.statusLine.padding).toBe(1);

    const restored = restoreClaudeTap({ homeDir });
    expect(restored.ok).toBe(true);
    const afterRestore = JSON.parse(readFileSync(paths.claudeSettingsPath, "utf8"));
    expect(afterRestore.statusLine.command).toBe("printf prior");
    expect(afterRestore.model).toBe("sonnet");
  });

  it("refuses to restore if the current statusLine was changed by the user", () => {
    const homeDir = mkdtempSync(join(tmpdir(), "claude-settings-conflict-"));
    const paths = getUsagePaths({ homeDir });
    mkdirSync(paths.claudeDir, { recursive: true });
    writeFileSync(paths.claudeSettingsPath, JSON.stringify({}));

    expect(installClaudeTap({ homeDir }).ok).toBe(true);
    writeFileSync(paths.claudeSettingsPath, JSON.stringify({ statusLine: { type: "command", command: "printf new" } }));

    const result = restoreClaudeTap({ homeDir });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/Refusing/);
  });

  it("treats restore as idempotent when the prior statusLine was already removed", () => {
    const homeDir = mkdtempSync(join(tmpdir(), "claude-settings-already-restored-"));
    const paths = getUsagePaths({ homeDir });
    mkdirSync(paths.claudeDir, { recursive: true });
    writeFileSync(paths.claudeSettingsPath, JSON.stringify({ model: "opus" }));

    expect(installClaudeTap({ homeDir }).ok).toBe(true);
    writeFileSync(paths.claudeSettingsPath, JSON.stringify({ model: "opus" }));

    const result = restoreClaudeTap({ homeDir });
    expect(result.ok).toBe(true);
    expect(result.message).toMatch(/already restored/);
  });
});
