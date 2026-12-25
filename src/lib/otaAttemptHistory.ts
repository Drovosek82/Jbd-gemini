import {
  LS_KEYS,
  onStorageCategoryReset,
  safeGetItem,
  safeRemoveItem,
  safeSetItem,
} from './storageManager';

export interface OtaAttemptRecord {
  deviceId: string; // 'hub' or 'node_2'..'node_10'
  status: 'success' | 'error';
  error?: string;
  version?: string;
  timestamp: number; // ms since epoch
}

export interface DismissedBannerRecord {
  sig: string;
  ts: number; // seconds (or ms / 1000)
  dismissedAt: number; // ms
}

const MAX_ATTEMPT_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_DISMISSED_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

class OtaAttemptHistoryManager {
  private attempts: Record<string, OtaAttemptRecord> = {};
  private dismissedBanner: DismissedBannerRecord | null = null;
  private listeners: Set<() => void> = new Set();

  constructor() {
    this.load();
    onStorageCategoryReset('settings', () => {
      this.attempts = {};
      this.dismissedBanner = null;
      this.notify();
    });
  }

  private load() {
    const now = Date.now();
    try {
      const raw = safeGetItem(LS_KEYS.OTA_LAST_ATTEMPTS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const clean: Record<string, OtaAttemptRecord> = {};
          let pruned = false;
          for (const [k, v] of Object.entries<any>(parsed)) {
            if (
              v &&
              typeof v.timestamp === 'number' &&
              now - v.timestamp <= MAX_ATTEMPT_AGE_MS &&
              (v.status === 'success' || v.status === 'error')
            ) {
              clean[k] = {
                deviceId: String(v.deviceId || k),
                status: v.status,
                error: typeof v.error === 'string' && v.error ? v.error : undefined,
                version: typeof v.version === 'string' && v.version ? v.version : undefined,
                timestamp: v.timestamp,
              };
            } else {
              pruned = true;
            }
          }
          this.attempts = clean;
          if (pruned) this.saveAttempts();
        }
      }
    } catch {
      this.attempts = {};
    }

    try {
      const rawDismiss = safeGetItem(LS_KEYS.OTA_BANNER_DISMISSED);
      if (rawDismiss) {
        const parsed = JSON.parse(rawDismiss);
        if (
          parsed &&
          typeof parsed.sig === 'string' &&
          typeof parsed.dismissedAt === 'number' &&
          now - parsed.dismissedAt <= MAX_DISMISSED_AGE_MS
        ) {
          this.dismissedBanner = {
            sig: parsed.sig,
            ts: typeof parsed.ts === 'number' ? parsed.ts : 0,
            dismissedAt: parsed.dismissedAt,
          };
        } else {
          safeRemoveItem(LS_KEYS.OTA_BANNER_DISMISSED);
        }
      }
    } catch {
      this.dismissedBanner = null;
    }
  }

  private saveAttempts() {
    safeSetItem(LS_KEYS.OTA_LAST_ATTEMPTS, JSON.stringify(this.attempts));
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  public getAttempt(deviceId: string): OtaAttemptRecord | null {
    const rec = this.attempts[deviceId];
    if (!rec) return null;
    if (Date.now() - rec.timestamp > MAX_ATTEMPT_AGE_MS) {
      delete this.attempts[deviceId];
      this.saveAttempts();
      return null;
    }
    return rec;
  }

  public recordAttempt(params: {
    target: 'hub' | 'node';
    nodeId: number;
    status: 'success' | 'error';
    error?: string;
    version?: string;
    timestampMs?: number;
  }) {
    const deviceId =
      params.target === 'hub' || params.nodeId <= 1 ? 'hub' : `node_${params.nodeId}`;
    const ts =
      typeof params.timestampMs === 'number' && params.timestampMs > 1700000000000
        ? params.timestampMs
        : Date.now();
    const prev = this.attempts[deviceId];
    // Do not overwrite a newer recorded attempt with an older retained one
    if (prev && ts < prev.timestamp) return;

    const cleanErr = params.error?.trim() || undefined;
    const cleanVer = params.version?.trim() || undefined;

    if (
      prev &&
      prev.status === params.status &&
      prev.error === cleanErr &&
      prev.version === cleanVer &&
      Math.abs(prev.timestamp - ts) < 5000
    ) {
      return;
    }

    this.attempts[deviceId] = {
      deviceId,
      status: params.status,
      error: cleanErr,
      version: cleanVer,
      timestamp: ts,
    };
    this.saveAttempts();
    this.notify();
  }

  public clearAttempt(target: 'hub' | 'node', nodeId: number) {
    const deviceId = target === 'hub' || nodeId <= 1 ? 'hub' : `node_${nodeId}`;
    if (this.attempts[deviceId]) {
      delete this.attempts[deviceId];
      this.saveAttempts();
      this.notify();
    }
  }

  public setDismissedBanner(sig: string, tsSec: number) {
    this.dismissedBanner = {
      sig,
      ts: tsSec || 0,
      dismissedAt: Date.now(),
    };
    safeSetItem(LS_KEYS.OTA_BANNER_DISMISSED, JSON.stringify(this.dismissedBanner));
    this.notify();
  }

  public clearDismissedBanner() {
    if (!this.dismissedBanner) return;
    this.dismissedBanner = null;
    safeRemoveItem(LS_KEYS.OTA_BANNER_DISMISSED);
    this.notify();
  }

  public isBannerDismissed(sig: string, tsSec: number): boolean {
    const d = this.dismissedBanner;
    if (!d) return false;
    if (Date.now() - d.dismissedAt > MAX_DISMISSED_AGE_MS) {
      this.clearDismissedBanner();
      return false;
    }
    if (d.sig !== sig) return false;
    // Allow re-showing if a brand new OTA attempt produced a newer timestamp (> 5s later)
    if (tsSec > 1700000000 && d.ts > 1700000000 && tsSec > d.ts + 5) {
      return false;
    }
    return true;
  }
}

export const otaAttemptHistory = new OtaAttemptHistoryManager();
