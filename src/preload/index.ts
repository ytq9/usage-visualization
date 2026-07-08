import { contextBridge, ipcRenderer } from "electron";
import type { ActionResult, QuotaMonitorApi, QuotaSnapshot } from "../shared/types";

const api: QuotaMonitorApi = {
  getSnapshot: () => ipcRenderer.invoke("quota:getSnapshot") as Promise<QuotaSnapshot>,
  refresh: () => ipcRenderer.invoke("quota:refresh") as Promise<QuotaSnapshot>,
  installClaudeTap: () => ipcRenderer.invoke("claude:installTap") as Promise<ActionResult>,
  restoreClaudeTap: () => ipcRenderer.invoke("claude:restoreTap") as Promise<ActionResult>,
  openDataDir: () => ipcRenderer.invoke("settings:openDataDir") as Promise<ActionResult>,
  quit: () => ipcRenderer.invoke("app:quit") as Promise<void>,
  onSnapshot: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: QuotaSnapshot): void => callback(snapshot);
    ipcRenderer.on("quota:snapshot", listener);
    return () => ipcRenderer.removeListener("quota:snapshot", listener);
  },
};

contextBridge.exposeInMainWorld("quotaMonitor", api);
