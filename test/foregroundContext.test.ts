import { describe, expect, it } from "vitest";
import { containsCodexContext } from "../src/main/foregroundContext";

describe("containsCodexContext", () => {
  it("allows Codex apps and pages", () => {
    expect(containsCodexContext("com.openai.codex\nCodex")).toBe(true);
    expect(containsCodexContext("Codex usage dashboard\nhttps://chatgpt.com/codex")).toBe(true);
  });

  it("rejects unrelated apps and pages", () => {
    expect(containsCodexContext("com.apple.finder\nFinder")).toBe(false);
    expect(containsCodexContext("Mail\nhttps://mail.google.com")).toBe(false);
    expect(containsCodexContext("Claude\nhttps://claude.ai")).toBe(false);
  });
});
