import { langManager } from './i18n';
import { MeshNodeInfo, getBatteryDisplayName, isNodeKnown } from './esp32WifiService';
import { AlertSeverity } from '../types/bms';
import { LS_KEYS, onStorageCategoryReset, safeGetItem, safeSetItem } from './storageManager';

export type LimitSource = 'bms' | 'breaker' | 'global_breaker';

export interface BatteryLimitConfig {
  /** Manual breaker rating in Amps set by user in app (null = not set) */
  breakerA: number | null;
  /** Discharge overcurrent protection threshold read from BMS/EEPROM (A) */
  bmsDischargeLimitA: number | null;
  /** Charge overcurrent protection threshold read from BMS/EEPROM (A) */
  bmsChargeLimitA: number | null;
  /** Epoch ms when BMS thresholds were last read */
  bmsReadAtMs?: number;
}

export interface PersistedCurrentLimits {
  globalBreakerA: number | null;
  batteries: Record<string, BatteryLimitConfig>;
}

export interface EffectiveCurrentLimit {
  limitA: number | null;
  source: 'bms' | 'breaker' | null;
  bmsLimitA: number | null;
  breakerA: number | null;
  absCurrentA: number;
  direction: 'charge' | 'discharge' | 'idle';
  pct: number | null; // 0..∞ rounded integer, or null if no limit
  tone: 'green' | 'yellow' | 'red' | 'none';
}

export interface TotalCurrentStatus {
  totalAbsCurrentA: number;
  limitA: number | null;
  pct: number | null;
  tone: 'green' | 'yellow' | 'red' | 'none';
}

const LS_KEY = LS_KEYS.CURRENT_LIMITS;

type AlertLevel = 'none' | 'warning' | 'critical';

interface MonitorState {
  activeLevel: AlertLevel;
  warnSinceMs: number | null;
  critSinceMs: number | null;
  lastWarnSentMs: number;
  lastCritSentMs: number;
}

export interface CurrentLimitAlertPayload {
  title: string;
  message: string;
  currentValue: string;
  thresholdValue: string;
  unit: string;
  severity: AlertSeverity;
}

export interface CurrentLimitThresholdsInput {
  enabled: boolean;
  warnPct: number;
  warnDurationSec: number;
  critPct: number;
  critDurationSec: number;
  hysteresisPct: number;
  repeatMin: number;
}

function sanitizePositiveA(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.').trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 10) / 10;
}

export function getLoadTone(pct: number | null): 'green' | 'yellow' | 'red' | 'none' {
  if (pct === null || !Number.isFinite(pct)) return 'none';
  if (pct > 95) return 'red';
  if (pct > 80) return 'yellow';
  return 'green';
}

class CurrentLimitsManager {
  private data: PersistedCurrentLimits = {
    globalBreakerA: null,
    batteries: {},
  };
  private listeners: Set<() => void> = new Set();
  private monitors: Map<string, MonitorState> = new Map();

  constructor() {
    this.load();
    onStorageCategoryReset('thresholds', () => {
      this.data = { globalBreakerA: null, batteries: {} };
      this.monitors.clear();
      this.notify();
    });
  }

  private load() {
    if (typeof window === 'undefined') return;
    try {
      const raw = safeGetItem(LS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      const batteries: Record<string, BatteryLimitConfig> = {};
      if (parsed.batteries && typeof parsed.batteries === 'object') {
        for (const [k, v] of Object.entries(parsed.batteries as Record<string, any>)) {
          const id = Math.trunc(Number(k));
          if (id < 1 || id > 10 || !v || typeof v !== 'object') continue;
          batteries[String(id)] = {
            breakerA: sanitizePositiveA(v.breakerA),
            bmsDischargeLimitA: sanitizePositiveA(v.bmsDischargeLimitA),
            bmsChargeLimitA: sanitizePositiveA(v.bmsChargeLimitA),
            bmsReadAtMs: typeof v.bmsReadAtMs === 'number' && v.bmsReadAtMs > 0 ? v.bmsReadAtMs : undefined,
          };
        }
      }
      this.data = {
        globalBreakerA: sanitizePositiveA(parsed.globalBreakerA),
        batteries,
      };
    } catch {
      // ignore corrupted storage
    }
  }

  private save() {
    if (typeof window === 'undefined') return;
    safeSetItem(LS_KEY, JSON.stringify(this.data));
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  public get globalBreakerA(): number | null {
    return this.data.globalBreakerA;
  }

  public setGlobalBreakerA(value: number | string | null) {
    this.data = {
      ...this.data,
      globalBreakerA: sanitizePositiveA(value),
    };
    this.save();
    this.notify();
  }

  public getBatteryConfig(nodeId: number): BatteryLimitConfig {
    const id = Math.trunc(nodeId);
    const existing = this.data.batteries[String(id)];
    if (existing) return existing;
    return {
      breakerA: null,
      bmsDischargeLimitA: null,
      bmsChargeLimitA: null,
    };
  }

  public setBatteryBreakerA(nodeId: number, value: number | string | null) {
    const id = Math.trunc(nodeId);
    if (id < 1 || id > 10) return;
    const prev = this.getBatteryConfig(id);
    this.data = {
      ...this.data,
      batteries: {
        ...this.data.batteries,
        [String(id)]: {
          ...prev,
          breakerA: sanitizePositiveA(value),
        },
      },
    };
    this.save();
    this.notify();
  }

  /**
   * Store overcurrent thresholds actually read from BMS/EEPROM (in Amps).
   * Do NOT call this for demo/simulated data or default presets.
   */
  public recordBmsProtectionLimits(
    nodeId: number,
    chargeLimitA: number | null | undefined,
    dischargeLimitA: number | null | undefined
  ) {
    const id = Math.trunc(nodeId);
    if (id < 1 || id > 10) return;
    const chg = sanitizePositiveA(chargeLimitA);
    const dsg = sanitizePositiveA(dischargeLimitA);
    if (chg === null && dsg === null) return;
    const prev = this.getBatteryConfig(id);
    this.data = {
      ...this.data,
      batteries: {
        ...this.data.batteries,
        [String(id)]: {
          ...prev,
          bmsChargeLimitA: chg ?? prev.bmsChargeLimitA,
          bmsDischargeLimitA: dsg ?? prev.bmsDischargeLimitA,
          bmsReadAtMs: Date.now(),
        },
      },
    };
    this.save();
    this.notify();
  }

  /**
   * Resolve effective current limit for a battery as min(BMS threshold, manual breaker rating).
   * Uses discharge threshold when discharging, charge threshold when charging,
   * and discharge (or charge if discharge is unknown) when idle.
   */
  public getEffectiveBatteryLimit(
    nodeId: number,
    currentA: number,
    boardLimitA?: number | null
  ): EffectiveCurrentLimit {
    const cfg = this.getBatteryConfig(nodeId);
    const absCurrentA = Number.isFinite(currentA) ? Math.abs(currentA) : 0;
    const direction: 'charge' | 'discharge' | 'idle' =
      currentA > 0.05 ? 'charge' : currentA < -0.05 ? 'discharge' : 'idle';

    let bmsLimitA: number | null = null;
    if (direction === 'charge') {
      bmsLimitA = cfg.bmsChargeLimitA ?? cfg.bmsDischargeLimitA;
    } else {
      bmsLimitA = cfg.bmsDischargeLimitA ?? cfg.bmsChargeLimitA;
    }
    const boardLim = sanitizePositiveA(boardLimitA);
    const breakerA = boardLim ?? cfg.breakerA;

    let limitA: number | null = null;
    let source: 'bms' | 'breaker' | null = null;

    if (boardLim !== null) {
      // Prefer board-reported limitA when > 0
      limitA = boardLim;
      source = 'breaker';
    } else if (bmsLimitA !== null && breakerA !== null) {
      if (breakerA <= bmsLimitA) {
        limitA = breakerA;
        source = 'breaker';
      } else {
        limitA = bmsLimitA;
        source = 'bms';
      }
    } else if (breakerA !== null) {
      limitA = breakerA;
      source = 'breaker';
    } else if (bmsLimitA !== null) {
      limitA = bmsLimitA;
      source = 'bms';
    }

    const pct = limitA !== null && limitA > 0 ? Math.round((absCurrentA / limitA) * 100) : null;
    return {
      limitA,
      source,
      bmsLimitA,
      breakerA,
      absCurrentA,
      direction,
      pct,
      tone: getLoadTone(pct),
    };
  }

  public getTotalCurrentStatus(
    totalAbsCurrentA: number,
    boardTotalLimitA?: number | null
  ): TotalCurrentStatus {
    const absTotal = Number.isFinite(totalAbsCurrentA) ? Math.max(0, totalAbsCurrentA) : 0;
    const boardTot = sanitizePositiveA(boardTotalLimitA);
    const limitA = boardTot ?? this.data.globalBreakerA;
    const pct = limitA !== null && limitA > 0 ? Math.round((absTotal / limitA) * 100) : null;
    return {
      totalAbsCurrentA: absTotal,
      limitA,
      pct,
      tone: getLoadTone(pct),
    };
  }

  public resetMonitors() {
    this.monitors.clear();
  }

  private getMonitor(key: string): MonitorState {
    let st = this.monitors.get(key);
    if (!st) {
      st = {
        activeLevel: 'none',
        warnSinceMs: null,
        critSinceMs: null,
        lastWarnSentMs: 0,
        lastCritSentMs: 0,
      };
      this.monitors.set(key, st);
    }
    return st;
  }

  private evaluateSingleTarget(
    key: string,
    pct: number | null,
    nowMs: number,
    cfg: CurrentLimitThresholdsInput
  ): AlertLevel | null {
    const st = this.getMonitor(key);
    if (pct === null || !Number.isFinite(pct)) {
      st.activeLevel = 'none';
      st.warnSinceMs = null;
      st.critSinceMs = null;
      return null;
    }

    const warnPct = Math.max(1, Number(cfg.warnPct) || 80);
    const critPct = Math.max(warnPct, Number(cfg.critPct) || 95);
    const warnMs = Math.max(0, Number(cfg.warnDurationSec) || 10) * 1000;
    const critMs = Math.max(0, Number(cfg.critDurationSec) || 3) * 1000;
    const hyst = Math.max(0, Number(cfg.hysteresisPct) || 5);
    const repeatMs = Math.max(1, Number(cfg.repeatMin) || 5) * 60000;

    // Critical zone
    if (pct >= critPct) {
      if (st.critSinceMs === null) st.critSinceMs = nowMs;
      if (st.warnSinceMs === null) st.warnSinceMs = nowMs;

      if (nowMs - st.critSinceMs >= critMs) {
        const shouldFire =
          st.activeLevel !== 'critical' || nowMs - st.lastCritSentMs >= repeatMs;
        st.activeLevel = 'critical';
        if (shouldFire) {
          st.lastCritSentMs = nowMs;
          return 'critical';
        }
        return null;
      }

      // While waiting for critical hold time, warning may still apply
      if (st.activeLevel === 'none' && nowMs - st.warnSinceMs >= warnMs) {
        st.activeLevel = 'warning';
        st.lastWarnSentMs = nowMs;
        return 'warning';
      }
      return null;
    }

    // Between warnPct and critPct
    if (pct >= warnPct) {
      // Hysteresis: stay critical until below critPct - hyst
      if (st.activeLevel === 'critical' && pct >= critPct - hyst) {
        if (nowMs - st.lastCritSentMs >= repeatMs) {
          st.lastCritSentMs = nowMs;
          return 'critical';
        }
        return null;
      }
      st.critSinceMs = null;
      if (st.warnSinceMs === null) st.warnSinceMs = nowMs;

      if (nowMs - st.warnSinceMs >= warnMs) {
        const shouldFire =
          st.activeLevel !== 'warning' || nowMs - st.lastWarnSentMs >= repeatMs;
        st.activeLevel = 'warning';
        if (shouldFire) {
          st.lastWarnSentMs = nowMs;
          return 'warning';
        }
      }
      return null;
    }

    // Below warnPct: apply hysteresis before clearing
    st.critSinceMs = null;
    if (st.activeLevel === 'critical') {
      if (pct >= critPct - hyst) {
        if (nowMs - st.lastCritSentMs >= repeatMs) {
          st.lastCritSentMs = nowMs;
          return 'critical';
        }
        return null;
      }
      if (pct >= warnPct - hyst) {
        st.activeLevel = 'warning';
        return null;
      }
      st.activeLevel = 'none';
      st.warnSinceMs = null;
      return null;
    }

    if (st.activeLevel === 'warning') {
      if (pct >= warnPct - hyst) {
        if (nowMs - st.lastWarnSentMs >= repeatMs) {
          st.lastWarnSentMs = nowMs;
          return 'warning';
        }
        return null;
      }
      st.activeLevel = 'none';
      st.warnSinceMs = null;
      return null;
    }

    st.warnSinceMs = null;
    return null;
  }

  /**
   * Evaluate all live batteries + total system current against configured limits.
   * Caller MUST pass only live, fresh, non-demo batteries with valid voltage & cellCount.
   */
  public evaluateLive(
    samples: Array<{
      id: number;
      name: string;
      bmsName?: string;
      current: number;
      limitA?: number;
    }>,
    thresholds: CurrentLimitThresholdsInput,
    nowMs: number,
    emitAlert: (payload: CurrentLimitAlertPayload) => void,
    boardTotalLimitA?: number
  ) {
    if (!thresholds.enabled || samples.length === 0) {
      this.resetMonitors();
      return;
    }

    const uk = langManager.lang === 'uk';
    const seenKeys = new Set<string>();
    let totalAbsA = 0;

    for (const s of samples) {
      const key = `node:${s.id}`;
      seenKeys.add(key);
      totalAbsA += Math.abs(s.current || 0);

      const eff = this.getEffectiveBatteryLimit(s.id, s.current || 0, s.limitA);
      const fire = this.evaluateSingleTarget(key, eff.pct, nowMs, thresholds);
      if (!fire || eff.limitA === null || eff.pct === null) continue;

      const dispName = getBatteryDisplayName(s.id, s.name, s.bmsName, uk);
      const srcLabel =
        eff.source === 'bms'
          ? 'BMS'
          : uk
          ? 'автомат'
          : 'breaker';
      const curStr = eff.absCurrentA.toFixed(1);
      const limStr = Number.isInteger(eff.limitA) ? String(eff.limitA) : eff.limitA.toFixed(1);
      const isCrit = fire === 'critical';

      emitAlert({
        severity: isCrit ? 'danger' : 'warning',
        title: isCrit
          ? uk
            ? `Критично: струм #${s.id} ${dispName} (${eff.pct}%)`
            : `Critical: current #${s.id} ${dispName} (${eff.pct}%)`
          : uk
          ? `Увага: струм #${s.id} ${dispName} (${eff.pct}%)`
          : `Warning: current #${s.id} ${dispName} (${eff.pct}%)`,
        message: uk
          ? `Батарея №${s.id} (${dispName}): ${curStr} А з ${limStr} А (${eff.pct}%). Джерело ліміту: ${srcLabel}. Що робити: зменшити навантаження або вимкнути потужні споживачі.`
          : `Battery #${s.id} (${dispName}): ${curStr} A of ${limStr} A (${eff.pct}%). Limit source: ${srcLabel}. What to do: reduce load or switch off high-power appliances.`,
        currentValue: `${curStr} ${uk ? 'А' : 'A'}`,
        thresholdValue: `${limStr} ${uk ? 'А' : 'A'} (${eff.pct}%)`,
        unit: uk ? 'А' : 'A',
      });
    }

    // Evaluate total system current against global breaker
    const sysKey = 'system:total';
    seenKeys.add(sysKey);
    const totalStatus = this.getTotalCurrentStatus(totalAbsA, boardTotalLimitA);
    const fireTotal = this.evaluateSingleTarget(sysKey, totalStatus.pct, nowMs, thresholds);
    if (fireTotal && totalStatus.limitA !== null && totalStatus.pct !== null) {
      const curStr = totalStatus.totalAbsCurrentA.toFixed(1);
      const limStr = Number.isInteger(totalStatus.limitA)
        ? String(totalStatus.limitA)
        : totalStatus.limitA.toFixed(1);
      const isCrit = fireTotal === 'critical';

      emitAlert({
        severity: isCrit ? 'danger' : 'warning',
        title: isCrit
          ? uk
            ? `Критично: сумарний струм (${totalStatus.pct}%)`
            : `Critical: total current (${totalStatus.pct}%)`
          : uk
          ? `Увага: сумарний струм (${totalStatus.pct}%)`
          : `Warning: total current (${totalStatus.pct}%)`,
        message: uk
          ? `Сума: ${curStr} А з ${limStr} А (${totalStatus.pct}%). Джерело ліміту: загальний автомат. Що робити: зменшити навантаження або вимкнути потужні споживачі.`
          : `Total: ${curStr} A of ${limStr} A (${totalStatus.pct}%). Limit source: main breaker. What to do: reduce load or switch off high-power appliances.`,
        currentValue: `${curStr} ${uk ? 'А' : 'A'}`,
        thresholdValue: `${limStr} ${uk ? 'А' : 'A'} (${totalStatus.pct}%)`,
        unit: uk ? 'А' : 'A',
      });
    }

    // Clear monitors for batteries no longer in live set
    for (const k of Array.from(this.monitors.keys())) {
      if (!seenKeys.has(k)) {
        this.monitors.delete(k);
      }
    }
  }
}

export function isNodeTelemetryLiveValid(node: MeshNodeInfo): boolean {
  if (!isNodeKnown(node)) return false;
  if (!node.online || !node.bmsConnected) return false;
  if (!Number.isFinite(node.voltage) || node.voltage <= 0) return false;
  const hasCells =
    (Array.isArray(node.cellVoltages) && node.cellVoltages.length > 0) ||
    (typeof node.cellCount === 'number' && node.cellCount > 0);
  return hasCells;
}

export function formatAmpsValue(v: number): string {
  if (!Number.isFinite(v)) return '0';
  const rounded = Math.round(v * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export const currentLimits = new CurrentLimitsManager();
