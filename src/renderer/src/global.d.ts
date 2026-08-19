import type { QuotaMonitorApi } from "../../shared/types";

declare global {
  interface Window {
    quotaMonitor: QuotaMonitorApi;
  }
}

export {};
