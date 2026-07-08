import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";

export function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function findExecutableOnPath(name: string): string | null {
  const pathValue = process.env.PATH ?? "";
  for (const entry of pathValue.split(delimiter)) {
    if (!entry) {
      continue;
    }
    const candidate = join(entry, name);
    if (isExecutable(candidate)) {
      return candidate;
    }
  }
  return null;
}
