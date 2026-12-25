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
