export interface CellInfo {
  id: number;
  voltage: number; // in Volts, e.g. 3.285
  isBalancing: boolean;
}

export interface ProtectionStatus {
  cellOverVoltage: boolean;
  cellUnderVoltage: boolean;
  packOverVoltage: boolean;
  packUnderVoltage: boolean;
  chargeOverTemp: boolean;
  chargeUnderTemp: boolean;
  dischargeOverTemp: boolean;
  dischargeUnderTemp: boolean;
  chargeOverCurrent: boolean;
  dischargeOverCurrent: boolean;
  shortCircuit: boolean;
  icError: boolean;
  mosfetLock: boolean;
}

export interface BmsData {
  totalVoltage: number; // Volts
  current: number; // Amps (+ for charge, - for discharge)
  power: number; // Watts
  soc: number; // Percentage 0 - 100%
  remainingCapacity: number; // Ah
  nominalCapacity: number; // Ah
  cycleCount: number;
  productionDate: string; // YYYY-MM-DD
  chargeMosEnabled: boolean;
  dischargeMosEnabled: boolean;
  fetStatusKnown?: boolean;
  fetUpdatedAtMs?: number;
  temperatures: number[]; // Celcius array (NTC1, NTC2...)
  cellCount: number;
  cells: CellInfo[];
  protection: ProtectionStatus;
  maxCellVoltage: number;
  minCellVoltage: number;
  maxCellIndex: number;
  minCellIndex: number;
  deltaVoltage: number; // mV
  hardwareName: string;
  softwareVersion: string;
  chem?: string;
  covpMv?: number;
  cuvpMv?: number;
  socCurveMv?: number[];
  socCurveRead?: boolean;
  lastUpdated: Date;
}

export type BatteryChemistry = 'LiFePO4' | 'Li-ion' | 'LTO' | 'Custom' | 'unknown';

export interface BmsErrorCounts {
  sc_err_cnt: number;
  chgoc_err_cnt: number;
  dsgoc_err_cnt: number;
  covp_err_cnt: number;
  cuvp_err_cnt: number;
  chgot_err_cnt: number;
  chgut_err_cnt: number;
  dsgot_err_cnt: number;
  dsgut_err_cnt: number;
  povp_err_cnt: number;
  puvp_err_cnt: number;
}

export interface BmsParameters {
  chemistry: BatteryChemistry;
  cellCount: number;
  nominalCapacity: number; // Ah

  // Legacy/convenience Volts/Amps/°C fields
  cellOverVoltage: number; // V
  cellOverVoltageRelease: number; // V
  cellUnderVoltage: number; // V
  cellUnderVoltageRelease: number; // V
  packOverVoltage: number; // V
  packUnderVoltage: number; // V
  chargeOverCurrent: number; // A
  dischargeOverCurrent: number; // A
  chargeHighTemp: number; // °C
  chargeLowTemp: number; // °C
  dischargeHighTemp: number; // °C
  dischargeLowTemp: number; // °C
  balanceStartVoltage: number; // V
  balanceDeltaVoltage: number; // mV
  balanceOnlyCharging: boolean;

  // Full 52-register JBD EEPROM Map (matching GET/POST /api/bms/eeprom)
  // 1. Capacity & 11-point SoC Curve
  design_cap: number;     // 0x10 (×10 mAh)
  cycle_cap: number;      // 0x11 (×10 mAh)
  full_voltage: number;   // 0x12 (mV)
  end_of_voltage: number; // 0x13 (mV)
  dsg_rate: number;       // 0x14 (×0.1%)
  cap_100: number;        // 0x47 (mV)
  cap_90: number;         // 0x42 (mV)
  cap_80: number;         // 0x32 (mV)
  cap_70: number;         // 0x43 (mV)
  cap_60: number;         // 0x33 (mV)
  cap_50: number;         // 0x44 (mV)
  cap_40: number;         // 0x34 (mV)
  cap_30: number;         // 0x45 (mV)
  cap_20: number;         // 0x35 (mV)
  cap_10: number;         // 0x46 (mV)

  // 2. Factory Data & Counters
  mfg_date: number;       // 0x15 (U16 packed date)
  serial_num: number;     // 0x16 (U16)
  cycle_cnt: number;      // 0x17 (U16)

  // 3. Temperature Protections (°C & delays in sec)
  chgot: number;          // 0x18 (°C)
  chgot_rel: number;      // 0x19 (°C)
  chgot_delay: number;    // 0x3A Hi (sec)
  chgut: number;          // 0x1A (°C)
  chgut_rel: number;      // 0x1B (°C)
  chgut_delay: number;    // 0x3A Lo (sec)
  dsgot: number;          // 0x1C (°C)
  dsgot_rel: number;      // 0x1D (°C)
  dsgot_delay: number;    // 0x3B Hi (sec)
  dsgut: number;          // 0x1E (°C)
  dsgut_rel: number;      // 0x1F (°C)
  dsgut_delay: number;    // 0x3B Lo (sec)

  // 4. Pack Voltage Protections (×10 mV & delays in sec)
  povp: number;           // 0x20 (×10 mV)
  povp_rel: number;       // 0x21 (×10 mV)
  povp_delay: number;     // 0x3C Hi (sec)
  puvp: number;           // 0x22 (×10 mV)
  puvp_rel: number;       // 0x23 (×10 mV)
  puvp_delay: number;     // 0x3C Lo (sec)

  // 5. Cell Voltage Protections (mV, delays in sec, 2nd HW level)
  covp: number;                   // 0x24 (mV)
  covp_rel: number;               // 0x25 (mV)
  covp_delay: number;             // 0x3D Hi (sec)
  cuvp: number;                   // 0x26 (mV)
  cuvp_rel: number;               // 0x27 (mV)
  cuvp_delay: number;             // 0x3D Lo (sec)
  covp_high: number;              // 0x36 (raw U16)
  cuvp_high: number;              // 0x37 (raw U16)
  cxvp_high_delay_sc_rel: number; // 0x39 (raw U16)

  // 6. Current Limits (×10 mA), Delays (sec), Short Circuit & Shunt
  chgoc: number;          // 0x28 (×10 mA)
  chgoc_delay: number;    // 0x3E Hi (sec)
  chgoc_rel: number;      // 0x3E Lo (sec)
  dsgoc: number;          // 0x29 (×10 mA)
  dsgoc_delay: number;    // 0x3F Hi (sec)
  dsgoc_rel: number;      // 0x3F Lo (sec)
  sc_dsgoc2: number;      // 0x38 (raw U16)
  shunt_res: number;      // 0x2C (×0.1 mΩ)

  // 7. Balancer & Configuration
  bal_start: number;      // 0x2A (mV)
  bal_window: number;     // 0x2B (mV)
  func_config: number;    // 0x2D (bitmask 0..5)
  ntc_config: number;     // 0x2E (bitmask 0..7)
  cell_cnt: number;       // 0x2F (S count)
  fet_ctrl: number;       // 0x30 (sec)
  led_timer: number;      // 0x31 (sec)

  // 8. Error Counters (0xAA)
  error_counts_obj?: BmsErrorCounts;
}

export interface BleLogEntry {
  id: string;
  timestamp: string;
  type: 'tx' | 'rx' | 'info' | 'error';
  command?: string;
  hex: string;
  description: string;
}

export interface TelemetryHistoryPoint {
  timestamp: number; // Epoch time in ms
  time: string;      // HH:mm:ss string
  dateStr: string;   // Full date string for historical view
  voltage: number;   // Volts
  current: number;   // Amps
  soc: number;       // %
  power: number;     // Watts
  temp1: number;     // °C (legacy compat)
  temp2: number;     // °C (legacy compat)
  temps?: number[];  // All temperature sensor readings (up to 6, °C)
  minCell: number;   // Volts
  maxCell: number;   // Volts
  delta: number;     // mV
}

export interface NotificationThresholds {
  // SOC thresholds (%)
  socLow: number;             // e.g. 20%
  socCriticalLow: number;     // e.g. 10%
  socHigh: number;            // e.g. 95%
  socEnabled: boolean;

  // Temperature thresholds (°C)
  tempHigh: number;           // e.g. 45°C
  tempCriticalHigh: number;   // e.g. 55°C
  tempLow: number;            // e.g. 0°C
  tempEnabled: boolean;

  // Pack Voltage thresholds (V)
  voltageLow: number;         // e.g. 44.0V
  voltageHigh: number;        // e.g. 58.4V
  voltageEnabled: boolean;

  // Current thresholds (A)
  currentDischargeMax: number; // e.g. 100A
  currentChargeMax: number;    // e.g. 50A
  currentEnabled: boolean;

  // Current limit (%) monitoring thresholds
  currentLimitEnabled: boolean;
  currentWarnPct: number;         // e.g. 80%
  currentWarnDurationSec: number; // e.g. 10s
  currentCritPct: number;         // e.g. 95%
  currentCritDurationSec: number; // e.g. 3s
  currentHysteresisPct: number;   // e.g. 5%
  currentRepeatMin: number;       // e.g. 5 min

  // Cell Delta threshold (mV)
  deltaVoltageMax: number;     // e.g. 40mV
  deltaEnabled: boolean;

  // Sound and Desktop Preferences
  soundEnabled: boolean;
  browserNotificationsEnabled: boolean;
}

export type AlertSeverity = 'info' | 'warning' | 'danger';

export interface AlertNotificationItem {
  id: string;
  timestamp: string;
  isoTime: string;
  paramKey: 'soc' | 'temp' | 'voltage' | 'current' | 'delta' | 'protection';
  title: string;
  message: string;
  currentValue: number | string;
  thresholdValue?: number | string;
  unit?: string;
  severity: AlertSeverity;
  isRead: boolean;
  origin?: 'live' | 'system';
  isStale?: boolean;
  isOfflineNotice?: boolean;
}
