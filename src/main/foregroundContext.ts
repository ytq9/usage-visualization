import { execFile } from "node:child_process";

interface ForegroundAppInfo {
  bundleId: string;
  appName: string;
}

export async function getCodexForegroundState(): Promise<{ allowed: boolean; signature: string }> {
  if (process.platform !== "darwin") {
    return { allowed: true, signature: process.platform };
  }

  const appInfo = await getForegroundAppInfo();
  if (!appInfo) {
    return { allowed: false, signature: "unknown" };
  }

  const signature = `${appInfo.bundleId}/${appInfo.appName}`;
  if (containsCodexContext(`${appInfo.bundleId}\n${appInfo.appName}`)) {
    return { allowed: true, signature };
  }

  const context = await getForegroundPageOrWindowContext(appInfo);
  return {
    allowed: containsCodexContext(context),
    signature: `${signature}${context ? "/context" : ""}`,
  };
}

export function containsCodexContext(value: string): boolean {
  const normalized = value.toLowerCase();
  return normalized.includes("com.openai.codex") || normalized.includes("codex");
}

function getForegroundAppInfo(): Promise<ForegroundAppInfo | null> {
  const script = [
    "set frontApp to path to frontmost application as text",
    "set bundleId to id of application frontApp",
    "set appName to name of application frontApp",
    'return bundleId & "\\n" & appName',
  ].join("\n");

  return runAppleScript(script, 1200).then((stdout) => {
    if (!stdout) {
      return null;
    }
    const [bundleId = "", appName = ""] = stdout.trim().split("\n");
    return bundleId || appName ? { bundleId, appName } : null;
  });
}

function getForegroundPageOrWindowContext(appInfo: ForegroundAppInfo): Promise<string> {
  const bundleId = appInfo.bundleId.toLowerCase();
  const appName = appInfo.appName.toLowerCase();

  if (bundleId === "com.google.chrome") {
    return getChromiumContext("Google Chrome");
  }
  if (bundleId === "com.brave.browser") {
    return getChromiumContext("Brave Browser");
  }
  if (bundleId === "com.microsoft.edgemac") {
    return getChromiumContext("Microsoft Edge");
  }
  if (bundleId === "company.thebrowser.browser" || appName === "arc") {
    return getChromiumContext("Arc");
  }
  if (bundleId === "com.apple.safari") {
    return runAppleScript(
      [
        'tell application "Safari"',
        'if (count of windows) is 0 then return ""',
        "set tabTitle to name of current tab of front window",
        "set tabUrl to URL of current tab of front window",
        'return tabTitle & "\\n" & tabUrl',
        "end tell",
      ].join("\n"),
      1200,
    );
  }
  if (bundleId === "com.apple.terminal") {
    return runAppleScript(
      [
        'tell application "Terminal"',
        'if (count of windows) is 0 then return ""',
        "return name of front window",
        "end tell",
      ].join("\n"),
      1200,
    );
  }
  if (bundleId === "com.googlecode.iterm2") {
    return runAppleScript(
      [
        'tell application "iTerm2"',
        'if (count of windows) is 0 then return ""',
        "return name of current window",
        "end tell",
      ].join("\n"),
      1200,
    );
  }

  return Promise.resolve("");
}

function getChromiumContext(appName: string): Promise<string> {
  return runAppleScript(
    [
      `tell application "${appName}"`,
      'if (count of windows) is 0 then return ""',
      "set tabTitle to title of active tab of front window",
      "set tabUrl to URL of active tab of front window",
      'return tabTitle & "\\n" & tabUrl',
      "end tell",
    ].join("\n"),
    1200,
  );
}

function runAppleScript(script: string, timeout: number): Promise<string> {
  return new Promise((resolve) => {
    execFile("osascript", ["-e", script], { timeout }, (error, stdout) => {
      resolve(error ? "" : stdout.trim());
    });
  });
}
