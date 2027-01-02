import { safeGetItem, safeSetItem } from './storageManager';

export type ResolvedChemKey = 'li-ion' | 'lifepo4' | 'lto' | 'unknown';
export type ChemSource = 'manual' | 'eeprom' | 'cells' | 'unknown';

export interface ResolvedCellChemistry {
  key: ResolvedChemKey;
  label: 'Li-ion' | 'LiFePO4' | 'LTO' | 'unknown';
  minV: number;
  maxV: number;
  source: ChemSource;
  isUnknown: boolean;
}

const MANUAL_CHEM_STORAGE_KEY = 'jbd_manual_battery_chem_v1';

const DEFAULT_LIMITS: Record<
  Exclude<ResolvedChemKey, 'unknown'>,
  { label: 'Li-ion' | 'LiFePO4' | 'LTO'; minV: number; maxV: number }
> = {
  'li-ion': { label: 'Li-ion', minV: 3.0, maxV: 4.2 },
  lifepo4: { label: 'LiFePO4', minV: 2.5, maxV: 3.65 },
  lto: { label: 'LTO', minV: 1.5, maxV: 2.8 },
};

export function normalizeChemKey(raw?: string | null): Exclude<ResolvedChemKey, 'unknown'> | null {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'li-ion' || s === 'liion' || s === 'nmc' || s === 'nca') return 'li-ion';
  if (s === 'lifepo4' || s === 'lfp') return 'lifepo4';
  if (s === 'lto') return 'lto';
  return null;
}

export function detectChemFromThresholds(covpMv?: number): Exclude<ResolvedChemKey, 'unknown'> | null {
  const v = Number(covpMv || 0);
  if (!Number.isFinite(v) || v <= 0) return null;
  if (v >= 3950) return 'li-ion';
  if (v >= 3350 && v <= 3850) return 'lifepo4';
  if (v > 0 && v <= 3000) return 'lto';
  return null;
}

export function detectChemFromCells(cellVoltages?: number[]): Exclude<ResolvedChemKey, 'unknown'> | null {
  if (!Array.isArray(cellVoltages) || cellVoltages.length === 0) return null;
  let maxMv = 0;
  let minMv = Number.POSITIVE_INFINITY;
  for (const raw of cellVoltages) {
    if (!Number.isFinite(raw) || raw <= 0.1 || raw > 5.5) continue;
    const mv = Math.round(raw * 1000);
    if (mv > maxMv) maxMv = mv;
    if (mv < minMv) minMv = mv;
  }
  if (maxMv >= 3750) return 'li-ion';
  if (maxMv > 0 && maxMv <= 2700 && minMv >= 1500) return 'lto';
  return null;
}

function loadManualChemMap(): Record<string, Exclude<ResolvedChemKey, 'unknown'>> {
  try {
    const raw = safeGetItem(MANUAL_CHEM_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, Exclude<ResolvedChemKey, 'unknown'>>;
  } catch {
    return {};
  }
}

export function getManualBatteryChemistry(batteryKey: string): Exclude<ResolvedChemKey, 'unknown'> | null {
  if (!batteryKey) return null;
  const map = loadManualChemMap();
  return normalizeChemKey(map[batteryKey]);
}

export function setManualBatteryChemistry(batteryKey: string, chem: string | null): void {
  if (!batteryKey) return;
  const map = loadManualChemMap();
  if (!chem) {
    delete map[batteryKey];
  } else {
    const norm = normalizeChemKey(chem);
    if (!norm) return;
    map[batteryKey] = norm;
  }
  try {
    safeSetItem(MANUAL_CHEM_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function formatThresholdV(v: number): string {
  const rounded = Math.round(v * 100) / 100;
  if (Number.isInteger(rounded)) return rounded.toFixed(1);
  return String(rounded);
}

export function getChemSourceLabel(source: ChemSource, lang: 'uk' | 'en'): string {
  if (source === 'manual') return lang === 'uk' ? 'вручну' : 'manual';
  if (source === 'eeprom') return lang === 'uk' ? 'з EEPROM' : 'from EEPROM';
  if (source === 'cells') return lang === 'uk' ? 'за напругою комірок' : 'from cell voltages';
  return lang === 'uk' ? 'невизначена' : 'unknown';
}

export function getBatteryChemKey(opts: {
  isDirectBle: boolean;
  hardwareName?: string;
  hubId?: string | null;
  nodeId?: number;
  boundMac?: string;
  mac?: string;
}): string {
  if (opts.isDirectBle) {
    return `ble:${opts.hardwareName || 'default'}`;
  }
  const hubKey = opts.hubId || 'local';
  return opts.boundMac || opts.mac || `${hubKey}:node:${opts.nodeId || 1}`;
}

/**
 * Resolve cell chemistry & display thresholds in strict priority:
 * 1) Explicit manual user selection for this battery
 * 2) EEPROM thresholds / chemistry reported by Hub or direct BLE read
 * 3) Auto-detection from valid cell voltages (maxCellMv >= 3750 -> Li-ion, <= 2700 -> LTO)
 * 4) Unknown (never substitute LiFePO4 assumptions)
 */
export function resolveCellChemistry(input: {
  manualChem?: string | null;
  eepromChem?: string | null;
  covpMv?: number;
  cuvpMv?: number;
  cellVoltages?: number[];
}): ResolvedCellChemistry {
  const manualKey = normalizeChemKey(input.manualChem);
  const covpMv = Number(input.covpMv || 0);
  const cuvpMv = Number(input.cuvpMv || 0);
  const hasValidRange = covpMv > 0 && cuvpMv > 0 && cuvpMv < covpMv;

  if (manualKey) {
    const base = DEFAULT_LIMITS[manualKey];
    return {
      key: manualKey,
      label: base.label,
      minV: base.minV,
      maxV: base.maxV,
      source: 'manual',
      isUnknown: false,
    };
  }

  const fromThresholds = detectChemFromThresholds(covpMv);
  const fromEepromStr = normalizeChemKey(input.eepromChem);
  const eepromKey =
    fromThresholds || (hasValidRange ? fromEepromStr : null) || (fromEepromStr && covpMv > 0 ? fromEepromStr : null);
  if (eepromKey) {
    const base = DEFAULT_LIMITS[eepromKey];
    return {
      key: eepromKey,
      label: base.label,
      minV: hasValidRange ? Math.round((cuvpMv / 1000) * 100) / 100 : base.minV,
      maxV: hasValidRange ? Math.round((covpMv / 1000) * 100) / 100 : base.maxV,
      source: 'eeprom',
      isUnknown: false,
    };
  }

  const fromCells = detectChemFromCells(input.cellVoltages);
  if (fromCells) {
    const base = DEFAULT_LIMITS[fromCells];
    return {
      key: fromCells,
      label: base.label,
      minV: base.minV,
      maxV: base.maxV,
      source: 'cells',
      isUnknown: false,
    };
  }

  const fromChemOnly = normalizeChemKey(input.eepromChem);
  if (fromChemOnly) {
    const base = DEFAULT_LIMITS[fromChemOnly];
    return {
      key: fromChemOnly,
      label: base.label,
      minV: base.minV,
      maxV: base.maxV,
      source: 'eeprom',
      isUnknown: false,
    };
  }

  return {
    key: 'unknown',
    label: 'unknown',
    minV: 0,
    maxV: 0,
    source: 'unknown',
    isUnknown: true,
  };
}

export const SOC_CURVE_PERCENTAGES = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100] as const;

export function extractSocCurveFromParams(
  params?: Partial<{
    end_of_voltage: number;
    cap_10: number;
    cap_20: number;
    cap_30: number;
    cap_40: number;
    cap_50: number;
    cap_60: number;
    cap_70: number;
    cap_80: number;
    cap_90: number;
    cap_100: number;
  }> | null
): number[] | undefined {
  if (!params) return undefined;
  const normMv = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 1000 && n <= 5000 ? Math.round(n) : 0;
  };
  const cap10 = normMv(params.cap_10);
  const rawEnd = normMv(params.end_of_voltage);
  // Register 0x13 (end_of_voltage) can be pack-level on some JBD models (e.g. 40000 mV).
  // Use it as 0% cell point only when it is in single-cell range and <= cap_10.
  const p0 = rawEnd >= 1000 && rawEnd <= 4500 && (cap10 < 1000 || rawEnd <= cap10) ? rawEnd : 0;
  return [
    p0,
    cap10,
    normMv(params.cap_20),
    normMv(params.cap_30),
    normMv(params.cap_40),
    normMv(params.cap_50),
    normMv(params.cap_60),
    normMv(params.cap_70),
    normMv(params.cap_80),
    normMv(params.cap_90),
    normMv(params.cap_100),
  ];
}

export function parseSocCurveArray(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw) || raw.length < 11) return undefined;
  const out: number[] = [];
  for (let i = 0; i < 11; i++) {
    const n = Number(raw[i]);
    out.push(Number.isFinite(n) && n >= 1000 && n <= 5000 ? Math.round(n) : 0);
  }
  return out;
}

export function isValidSocCurve(curve?: number[] | null): boolean {
  if (!Array.isArray(curve) || curve.length < 11) return false;
  let validCnt = 0;
  let minV = Number.POSITIVE_INFINITY;
  let maxV = 0;
  for (let i = 0; i < 11; i++) {
    const v = Number(curve[i]);
    if (Number.isFinite(v) && v >= 1000 && v <= 5000) {
      validCnt++;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
  }
  return validCnt >= 2 && maxV - minV >= 10;
}

export function getSocCurveBoundsMv(curve?: number[] | null): { minMv: number; maxMv: number } | null {
  if (!isValidSocCurve(curve)) return null;
  let minMv = Number.POSITIVE_INFINITY;
  let maxMv = 0;
  for (let i = 0; i < 11; i++) {
    const v = Number(curve![i]);
    if (Number.isFinite(v) && v >= 1000 && v <= 5000) {
      if (v < minMv) minMv = v;
      if (v > maxMv) maxMv = v;
    }
  }
  return Number.isFinite(minMv) && maxMv > minMv ? { minMv, maxMv } : null;
}

export function computeCellSocFromCurve(cellVoltageV: number, curve?: number[] | null): number | null {
  if (!Number.isFinite(cellVoltageV) || cellVoltageV <= 0.1 || cellVoltageV > 5.5) return null;
  if (!isValidSocCurve(curve)) return null;
  const pts: { pct: number; mv: number }[] = [];
  for (let i = 0; i < 11; i++) {
    const mv = Number(curve![i]);
    if (Number.isFinite(mv) && mv >= 1000 && mv <= 5000) {
      pts.push({ pct: SOC_CURVE_PERCENTAGES[i], mv });
    }
  }
  if (pts.length < 2) return null;
  pts.sort((a, b) => (a.mv !== b.mv ? a.mv - b.mv : a.pct - b.pct));
  if (pts[pts.length - 1].mv - pts[0].mv < 10) return null;

  const mv = cellVoltageV * 1000;
  if (mv <= pts[0].mv) return pts[0].pct;
  if (mv >= pts[pts.length - 1].mv) return pts[pts.length - 1].pct;

  for (let k = 0; k < pts.length - 1; k++) {
    if (mv >= pts[k].mv && mv <= pts[k + 1].mv) {
      const dv = pts[k + 1].mv - pts[k].mv;
      if (dv < 0.5) return pts[k].pct;
      const pct = pts[k].pct + ((mv - pts[k].mv) / dv) * (pts[k + 1].pct - pts[k].pct);
      return Math.max(0, Math.min(100, pct));
    }
  }
  return pts[pts.length - 1].pct;
}

