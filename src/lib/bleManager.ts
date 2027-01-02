import {
  BmsData,
  BmsParameters,
  BmsErrorCounts,
  BleLogEntry,
  TelemetryHistoryPoint,
  NotificationThresholds,
  AlertNotificationItem,
} from '../types/bms';
import { playWarningBeep, playDangerAlarm } from './soundAlerts';
import { esp32WifiService } from './esp32WifiService';
import { currentLimits, CurrentLimitAlertPayload } from './currentLimits';
import { langManager } from './i18n';
import {
  LS_KEYS,
  onStorageCategoryReset,
  safeGetItem,
  safeRemoveItem,
  safeSetItem,
} from './storageManager';
import {
  extractSocCurveFromParams,
  isValidSocCurve,
  parseSocCurveArray,
} from './batteryChemistry';
import {
  JBD_SERVICE_UUID,
  JBD_NOTIFY_CHAR_UUID,
  JBD_WRITE_CHAR_UUID,
  JBD_COMMANDS,
  buildReadRequest,
  buildWriteRequest,
  bytesToHex,
  parseBasicInfoResponse,
  parseCellVoltagesResponse,
  parseHardwareNameResponse,
  parseProtectionStatus,
  getChemistryPresetParams,
} from './jbdProtocol';

export const EEPROM_REGS = {
  DESIGN_CAP: 0x10,
  CYCLE_CAP: 0x11,
  FULL_VOLTAGE: 0x12,
  END_OF_VOLTAGE: 0x13,
  DSG_RATE: 0x14,
  MFG_DATE: 0x15,
  SERIAL_NUM: 0x16,
  CYCLE_CNT: 0x17,
  CHGOT: 0x18,
  CHGOT_REL: 0x19,
  CHGUT: 0x1A,
  CHGUT_REL: 0x1B,
  DSGOT: 0x1C,
  DSGOT_REL: 0x1D,
  DSGUT: 0x1E,
  DSGUT_REL: 0x1F,
  POVP: 0x20,
  POVP_REL: 0x21,
  PUVP: 0x22,
  PUVP_REL: 0x23,
  COVP: 0x24,
  COVP_REL: 0x25,
  CUVP: 0x26,
  CUVP_REL: 0x27,
  CHGOC: 0x28,
  DSGOC: 0x29,
  BAL_START: 0x2A,
  BAL_WINDOW: 0x2B,
  SHUNT_RES: 0x2C,
  FUNC_CONFIG: 0x2D,
  NTC_CONFIG: 0x2E,
  CELL_CNT: 0x2F,
  FET_CTRL: 0x30,
  LED_TIMER: 0x31,
  CAP_80: 0x32,
  CAP_60: 0x33,
  CAP_40: 0x34,
  CAP_20: 0x35,
  COVP_HIGH: 0x36,
  CUVP_HIGH: 0x37,
  SC_DSGOC2: 0x38,
  CXVP_HIGH_DELAY_SC_REL: 0x39,
  CHG_T_DELAYS: 0x3A,
  DSG_T_DELAYS: 0x3B,
  PACK_V_DELAYS: 0x3C,
  CELL_V_DELAYS: 0x3D,
  CHGOC_DELAYS: 0x3E,
  DSGOC_DELAYS: 0x3F,
  CAP_90: 0x42,
  CAP_70: 0x43,
  CAP_50: 0x44,
  CAP_30: 0x45,
  CAP_10: 0x46,
  CAP_100: 0x47,
  ERROR_CNTS: 0xAA,
} as const;

export const DEFAULT_ERROR_COUNTS: BmsErrorCounts = {
  sc_err_cnt: 0,
  chgoc_err_cnt: 0,
  dsgoc_err_cnt: 0,
  covp_err_cnt: 0,
  cuvp_err_cnt: 0,
  chgot_err_cnt: 0,
  chgut_err_cnt: 0,
  dsgot_err_cnt: 0,
  dsgut_err_cnt: 0,
  povp_err_cnt: 0,
  puvp_err_cnt: 0,
};

export const DEFAULT_THRESHOLDS: NotificationThresholds = {
  socLow: 20,
  socCriticalLow: 10,
  socHigh: 95,
  socEnabled: true,

  tempHigh: 45,
  tempCriticalHigh: 55,
  tempLow: 0,
  tempEnabled: true,

  voltageLow: 44.0,
  voltageHigh: 58.4,
  voltageEnabled: true,

  currentDischargeMax: 100,
  currentChargeMax: 50,
  currentEnabled: true,

  currentLimitEnabled: true,
  currentWarnPct: 80,
  currentWarnDurationSec: 10,
  currentCritPct: 95,
  currentCritDurationSec: 3,
  currentHysteresisPct: 5,
  currentRepeatMin: 5,

  deltaVoltageMax: 40,
  deltaEnabled: true,

  soundEnabled: true,
  browserNotificationsEnabled: false,
};

// Create initial fallback / default parameters (chemistry unknown until EEPROM read or user selection)
export const DEFAULT_PARAMETERS: BmsParameters = {
  chemistry: 'unknown',
  cellCount: 16,
  nominalCapacity: 100,
  cellOverVoltage: 3.65,
  cellOverVoltageRelease: 3.55,
  cellUnderVoltage: 2.5,
  cellUnderVoltageRelease: 2.8,
  packOverVoltage: 58.4,
  packUnderVoltage: 40.0,
  chargeOverCurrent: 50,
  dischargeOverCurrent: 100,
  chargeHighTemp: 55,
  chargeLowTemp: 0,
  dischargeHighTemp: 65,
  dischargeLowTemp: -20,
  balanceStartVoltage: 3.4,
  balanceDeltaVoltage: 15,
  balanceOnlyCharging: true,

  // Full 52 EEPROM registers
  design_cap: 10000,
  cycle_cap: 10000,
  full_voltage: 56000,
  end_of_voltage: 40000,
  dsg_rate: 20,
  cap_100: 3500,
  cap_90: 3350,
  cap_80: 3320,
  cap_70: 3300,
  cap_60: 3280,
  cap_50: 3250,
  cap_40: 3220,
  cap_30: 3180,
  cap_20: 3100,
  cap_10: 2950,

  mfg_date: 0,
  serial_num: 0,
  cycle_cnt: 0,

  chgot: 55,
  chgot_rel: 45,
  chgot_delay: 2,
  chgut: 0,
  chgut_rel: 5,
  chgut_delay: 2,
  dsgot: 65,
  dsgot_rel: 55,
  dsgot_delay: 2,
  dsgut: -20,
  dsgut_rel: -10,
  dsgut_delay: 2,

  povp: 5840,
  povp_rel: 5680,
  povp_delay: 2,
  puvp: 4000,
  puvp_rel: 4480,
  puvp_delay: 2,

  covp: 3650,
  covp_rel: 3550,
  covp_delay: 2,
  cuvp: 2500,
  cuvp_rel: 2800,
  cuvp_delay: 2,
  covp_high: 3850,
  cuvp_high: 2200,
  cxvp_high_delay_sc_rel: 0,

  chgoc: 5000,
  chgoc_delay: 2,
  chgoc_rel: 30,
  dsgoc: 10000,
  dsgoc_delay: 2,
  dsgoc_rel: 30,
  sc_dsgoc2: 0,
  shunt_res: 10,

  bal_start: 3400,
  bal_window: 15,
  func_config: 0x0D, // switch(1) + balance_en(4) + chg_balance_en(8)
  ntc_config: 0x03,  // NTC1 + NTC2
  cell_cnt: 16,
  fet_ctrl: 0,
  led_timer: 60,

  error_counts_obj: { ...DEFAULT_ERROR_COUNTS },
};

function getDemoSocCurve(chemistry: 'LiFePO4' | 'Li-ion' | 'LTO' = 'LiFePO4'): number[] {
  if (chemistry === 'Li-ion') {
    return [3000, 3300, 3300, 3580, 3600, 3750, 3800, 3890, 4000, 4030, 4100];
  }
  if (chemistry === 'LTO') {
    return [1500, 1750, 1900, 2000, 2100, 2200, 2300, 2380, 2460, 2550, 2650];
  }
  return [2500, 2950, 3100, 3180, 3220, 3250, 3280, 3300, 3320, 3350, 3500];
}

// Initial Mock BMS State for Demo/Simulation
export function createMockBmsData(cellCount = 16, chemistry: 'LiFePO4' | 'Li-ion' | 'LTO' = 'LiFePO4'): BmsData {
  const baseV = chemistry === 'LiFePO4' ? 3.315 : chemistry === 'Li-ion' ? 3.820 : 2.410;
  const cells = Array.from({ length: cellCount }, (_, i) => {
    // Add small realistic variance
    const dev = (Math.sin(i * 1.5) * 0.008) + (i % 2 === 0 ? 0.003 : -0.002);
    const voltage = Math.round((baseV + dev) * 1000) / 1000;
    return {
      id: i + 1,
      voltage,
      isBalancing: i === 3 || i === 11,
    };
  });

  const voltages = cells.map(c => c.voltage);
  const maxV = Math.max(...voltages);
  const minV = Math.min(...voltages);
  const maxIdx = voltages.indexOf(maxV) + 1;
  const minIdx = voltages.indexOf(minV) + 1;
  const totalV = Math.round(voltages.reduce((a, b) => a + b, 0) * 100) / 100;
  const current = -12.4; // Discharging 12.4A
  const power = Math.round(totalV * current * 10) / 10;

  return {
    totalVoltage: totalV,
    current,
    power,
    soc: 78,
    remainingCapacity: 78.0,
    nominalCapacity: 100.0,
    cycleCount: 42,
    productionDate: '2024-03-15',
    chargeMosEnabled: true,
    dischargeMosEnabled: true,
    temperatures: [24.5, 25.8, 23.9],
    cellCount,
    cells,
    protection: {
      cellOverVoltage: false,
      cellUnderVoltage: false,
      packOverVoltage: false,
      packUnderVoltage: false,
      chargeOverTemp: false,
      chargeUnderTemp: false,
      dischargeOverTemp: false,
      dischargeUnderTemp: false,
      chargeOverCurrent: false,
      dischargeOverCurrent: false,
      shortCircuit: false,
      icError: false,
      mosfetLock: false,
    },
    maxCellVoltage: maxV,
    minCellVoltage: minV,
    maxCellIndex: maxIdx,
    minCellIndex: minIdx,
    deltaVoltage: Math.round((maxV - minV) * 1000),
    hardwareName: 'DEMO • JBD-SP16S001',
    softwareVersion: 'v2.5 (DEMO)',
    chem: chemistry.toLowerCase(),
    covpMv: chemistry === 'LiFePO4' ? 3650 : chemistry === 'Li-ion' ? 4200 : 2800,
    cuvpMv: chemistry === 'LiFePO4' ? 2500 : chemistry === 'Li-ion' ? 3000 : 1500,
    socCurveMv: getDemoSocCurve(chemistry),
    socCurveRead: true,
    lastUpdated: new Date(),
  };
}

export function createEmptyBmsData(): BmsData {
  return {
    totalVoltage: 0,
    current: 0,
    power: 0,
    soc: 0,
    remainingCapacity: 0,
    nominalCapacity: 0,
    cycleCount: 0,
    productionDate: '—',
    chargeMosEnabled: false,
    dischargeMosEnabled: false,
    temperatures: [],
    cellCount: 0,
    cells: [],
    protection: {
      cellOverVoltage: false,
      cellUnderVoltage: false,
      packOverVoltage: false,
      packUnderVoltage: false,
      chargeOverTemp: false,
      chargeUnderTemp: false,
      dischargeOverTemp: false,
      dischargeUnderTemp: false,
      chargeOverCurrent: false,
      dischargeOverCurrent: false,
      shortCircuit: false,
      icError: false,
      mosfetLock: false,
    },
    maxCellVoltage: 0,
    minCellVoltage: 0,
    maxCellIndex: 0,
    minCellIndex: 0,
    deltaVoltage: 0,
    hardwareName: langManager.lang === 'uk' ? 'Не підключено' : 'Disconnected',
    softwareVersion: '—',
    socCurveMv: undefined,
    socCurveRead: false,
    lastUpdated: new Date(),
  };
}

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export class BmsBleManager {
  private device: BluetoothDevice | null = null;
  private gattServer: BluetoothRemoteGATTServer | null = null;
  private writeChar: BluetoothRemoteGATTCharacteristic | null = null;
  private notifyChar: BluetoothRemoteGATTCharacteristic | null = null;

  public connectionState: ConnectionState = 'disconnected';
  public isSimulationMode = false; // Real hardware mode by default
  public hasLoadedEeprom = false;
  public bmsData: BmsData;
  public parameters: BmsParameters = { ...DEFAULT_PARAMETERS };
  public thresholds: NotificationThresholds = { ...DEFAULT_THRESHOLDS };
  public notifications: AlertNotificationItem[] = [];
  public activeToastAlert: AlertNotificationItem | null = null;
  public logs: BleLogEntry[] = [];
  public history: TelemetryHistoryPoint[] = [];
  private savedRealHistory: TelemetryHistoryPoint[] | null = null;

  // Auto-reconnect state
  public autoReconnectEnabled = true;
  public autoReconnectAttempts = 0;
  public maxAutoReconnectAttempts = 10;
  public lastConnectedDeviceName = '';
  private isUserInitiatedDisconnect = false;
  private autoReconnectTimer: any = null;

  private receiveBuffer: number[] = [];
  private pollIntervalTimer: any = null;
  private simulationTimer: any = null;
  private listeners: Set<() => void> = new Set();
  private lastAlertTimeMap: Map<string, number> = new Map();
  private handleDisconnectBound = this.handleDisconnect.bind(this);
  private isEepromBusy = false;
  private lastBleDeviceKey: string = '';
  private lastBleDisconnectAtMs: number = 0;
  private eepromCurveInitialReadDone: boolean = false;
  private lastBlePacketMs: number = 0;
  private lastExternalSource: 'wifi' | 'mqtt' | null = null;
  private lastExternalUpdateMs: number = 0;
  private lastExternalNodeOnline: boolean = false;
  private lastExternalBmsConnected: boolean = false;
  private wasLiveSourceActive: boolean = false;
  private offlineWatchTimer: any = null;
  private pendingFrameWaiter: {
    cmd: number;
    resolve: (frame: Uint8Array) => void;
    reject: (err: Error) => void;
    timer: any;
  } | null = null;

  private static readonly MAX_NOTIFICATIONS = 200;
  private static readonly MAX_NOTIFICATION_AGE_MS = 30 * 24 * 60 * 60 * 1000;
  private static readonly MAX_HISTORY_POINTS = 5000;
  private static readonly MAX_HISTORY_AGE_MS = 7 * 24 * 60 * 60 * 1000;
  private static readonly BMS_LONG_ABSENCE_MS = 300000;

  constructor() {
    this.bmsData = createEmptyBmsData();
    this.loadStorage();
    onStorageCategoryReset('history', () => {
      this.history = [];
      this.notify();
    });
    onStorageCategoryReset('notifications', () => {
      this.notifications = [];
      this.activeToastAlert = null;
      this.notify();
    });
    onStorageCategoryReset('thresholds', () => {
      this.thresholds = { ...DEFAULT_THRESHOLDS };
      this.notify();
    });
    onStorageCategoryReset('settings', () => {
      this.autoReconnectEnabled = true;
      this.lastConnectedDeviceName = null;
      this.notify();
    });
    if (typeof window !== 'undefined') {
      this.offlineWatchTimer = window.setInterval(() => {
        if (this.wasLiveSourceActive && !this.hasAnyLiveSource()) {
          this.handleSourceOffline();
        }
        if (
          !this.isSimulationMode &&
          this.connectionState !== 'connected' &&
          this.lastBleDisconnectAtMs > 0 &&
          Date.now() - this.lastBleDisconnectAtMs >= BmsBleManager.BMS_LONG_ABSENCE_MS &&
          (this.bmsData.socCurveRead || this.eepromCurveInitialReadDone)
        ) {
          this.bmsData = {
            ...this.bmsData,
            socCurveRead: false,
            socCurveMv: undefined,
          };
          this.eepromCurveInitialReadDone = false;
          this.hasLoadedEeprom = false;
          this.notify();
        }
      }, 5000);
    }
  }

  private pruneNotifications(list: AlertNotificationItem[]): AlertNotificationItem[] {
    const cutoff = Date.now() - BmsBleManager.MAX_NOTIFICATION_AGE_MS;
    return list
      .filter((n) => {
        if (!n) return false;
        if (n.isoTime) {
          const parsed = Date.parse(n.isoTime);
          if (Number.isFinite(parsed) && parsed < cutoff) return false;
        }
        return true;
      })
      .slice(0, BmsBleManager.MAX_NOTIFICATIONS);
  }

  private pruneHistory(points: TelemetryHistoryPoint[]): TelemetryHistoryPoint[] {
    const cutoff = Date.now() - BmsBleManager.MAX_HISTORY_AGE_MS;
    const valid = points.filter(
      (p) => p && Number.isFinite(p.timestamp) && p.timestamp >= cutoff
    );
    if (valid.length <= BmsBleManager.MAX_HISTORY_POINTS) return valid;
    return valid.slice(-BmsBleManager.MAX_HISTORY_POINTS);
  }

  private persistNotifications() {
    this.notifications = this.pruneNotifications(this.notifications);
    safeSetItem(LS_KEYS.NOTIFICATIONS, JSON.stringify(this.notifications));
  }

  private persistHistory() {
    this.history = this.pruneHistory(this.history);
    safeSetItem(LS_KEYS.HISTORY, JSON.stringify(this.history));
  }

  private loadStorage() {
    if (typeof window === 'undefined') return;
    try {
      const savedThresholds = safeGetItem(LS_KEYS.THRESHOLDS);
      if (savedThresholds) {
        this.thresholds = { ...DEFAULT_THRESHOLDS, ...JSON.parse(savedThresholds) };
      }
      const savedNotifications = safeGetItem(LS_KEYS.NOTIFICATIONS);
      if (savedNotifications) {
        const parsed: AlertNotificationItem[] = JSON.parse(savedNotifications);
        if (Array.isArray(parsed)) {
          // Previously saved alerts are stale on cold start until live data arrives
          const mapped = parsed
            .filter((n) => !n.isOfflineNotice)
            .map((n) => ({ ...n, isStale: true }));
          this.notifications = this.pruneNotifications(mapped);
          if (this.notifications.length !== parsed.length) {
            safeSetItem(LS_KEYS.NOTIFICATIONS, JSON.stringify(this.notifications));
          }
        }
      }
      const savedHistory = safeGetItem(LS_KEYS.HISTORY);
      if (savedHistory) {
        const parsedHist = JSON.parse(savedHistory);
        if (Array.isArray(parsedHist)) {
          this.history = this.pruneHistory(parsedHist.map((p) => this.normalizeHistoryPoint(p)));
          if (this.history.length !== parsedHist.length) {
            safeSetItem(LS_KEYS.HISTORY, JSON.stringify(this.history));
          }
        }
      }
      const savedAutoReconnect = safeGetItem(LS_KEYS.AUTO_RECONNECT);
      if (savedAutoReconnect !== null) {
        this.autoReconnectEnabled = savedAutoReconnect === 'true';
      }
      const savedLastDevice = safeGetItem(LS_KEYS.LAST_DEVICE);
      if (savedLastDevice) {
        this.lastConnectedDeviceName = savedLastDevice;
      }
    } catch (e) {
      console.warn('Failed to load local storage data:', e);
    }
  }

  public setAutoReconnectEnabled(enabled: boolean) {
    this.autoReconnectEnabled = enabled;
    safeSetItem(LS_KEYS.AUTO_RECONNECT, String(enabled));
    this.notify();
  }

  public saveThresholds(newThresholds: NotificationThresholds) {
    this.thresholds = { ...newThresholds };
    safeSetItem(LS_KEYS.THRESHOLDS, JSON.stringify(this.thresholds));
    this.notify();
  }

  public clearHistory() {
    this.history = [];
    safeRemoveItem(LS_KEYS.HISTORY);
    this.notify();
  }

  private normalizeHistoryPoint(pt: TelemetryHistoryPoint): TelemetryHistoryPoint {
    if (Array.isArray(pt.temps) && pt.temps.length > 0) {
      const temps = pt.temps.slice(0, 6);
      return {
        ...pt,
        temps,
        temp1: pt.temp1 ?? temps[0] ?? 0,
        temp2: pt.temp2 ?? temps[1] ?? 0,
      };
    }
    const temps: number[] = [];
    if (typeof pt.temp1 === 'number' && Number.isFinite(pt.temp1)) temps.push(pt.temp1);
    if (typeof pt.temp2 === 'number' && Number.isFinite(pt.temp2)) temps.push(pt.temp2);
    return { ...pt, temps };
  }

  public importHistory(points: TelemetryHistoryPoint[]): number {
    this.history = this.pruneHistory(points.map((p) => this.normalizeHistoryPoint(p)));
    if (!this.isSimulationMode) {
      safeSetItem(LS_KEYS.HISTORY, JSON.stringify(this.history));
    }
    this.notify();
    return this.history.length;
  }

  public clearNotifications() {
    this.notifications = [];
    safeRemoveItem(LS_KEYS.NOTIFICATIONS);
    this.notify();
  }

  public markNotificationAsRead(id: string) {
    this.notifications = this.notifications.map((n) => (n.id === id ? { ...n, isRead: true } : n));
    this.persistNotifications();
    this.notify();
  }

  public markAllNotificationsAsRead() {
    this.notifications = this.notifications.map((n) => ({ ...n, isRead: true }));
    this.persistNotifications();
    this.notify();
  }

  public dismissToastAlert() {
    this.activeToastAlert = null;
    this.notify();
  }

  public hasAnyLiveSource(): boolean {
    if (this.isSimulationMode) return false;
    const now = Date.now();
    if (this.connectionState === 'connected' && this.lastBlePacketMs > 0) {
      return now - this.lastBlePacketMs <= 15000;
    }
    if (
      this.lastExternalSource === 'mqtt' &&
      this.lastExternalNodeOnline &&
      this.lastExternalBmsConnected
    ) {
      return this.lastExternalUpdateMs > 0 && now - this.lastExternalUpdateMs <= 25000;
    }
    if (
      this.lastExternalSource === 'wifi' &&
      this.lastExternalNodeOnline &&
      this.lastExternalBmsConnected
    ) {
      return this.lastExternalUpdateMs > 0 && now - this.lastExternalUpdateMs <= 15000;
    }
    return false;
  }

  public hasLiveValidTelemetry(): boolean {
    if (!this.hasAnyLiveSource()) return false;
    const d = this.bmsData;
    if (!Number.isFinite(d.totalVoltage) || d.totalVoltage <= 0) return false;
    if (
      !Number.isFinite(d.cellCount) ||
      d.cellCount <= 0 ||
      !Array.isArray(d.cells) ||
      d.cells.length === 0
    ) {
      return false;
    }
    return true;
  }

  public getUnreadLiveAlertCount(): number {
    if (!this.hasAnyLiveSource()) return 0;
    return this.notifications.filter(
      (n) =>
        !n.isRead &&
        !n.isStale &&
        n.origin !== 'system' &&
        (n.severity === 'danger' || n.severity === 'warning')
    ).length;
  }

  public handleSourceReconnected() {
    if (this.wasLiveSourceActive) return;
    this.wasLiveSourceActive = true;
    const before = this.notifications.length;
    this.notifications = this.notifications.filter(
      (n) => !n.isOfflineNotice && !(n.isStale && !n.isRead)
    );
    if (this.activeToastAlert?.isOfflineNotice) {
      this.activeToastAlert = null;
    }
    if (this.notifications.length !== before) {
      this.persistNotifications();
    }
  }

  public handleSourceOffline() {
    const hadLive = this.wasLiveSourceActive;
    this.wasLiveSourceActive = false;
    this.lastBlePacketMs = 0;
    this.lastExternalNodeOnline = false;
    this.lastExternalBmsConnected = false;
    this.lastExternalUpdateMs = 0;
    currentLimits.resetMonitors();

    let changed = false;
    // Close active threshold toast created from live data
    if (this.activeToastAlert && this.activeToastAlert.origin !== 'system') {
      this.activeToastAlert = null;
      changed = true;
    }

    // Automatically close active unread threshold alerts created from current live data
    const nextList = this.notifications.map((n) => {
      if (n.origin === 'live' && (!n.isRead || !n.isStale)) {
        changed = true;
        return { ...n, isRead: true, isStale: true };
      }
      return n;
    });

    // Replace with ONE neutral non-critical offline notice (no sound, no system notification)
    const hasOfflineNotice = nextList.some((n) => n.isOfflineNotice);
    if (hadLive && !hasOfflineNotice) {
      const uk = langManager.lang === 'uk';
      const locale = uk ? 'uk-UA' : 'en-GB';
      const notice: AlertNotificationItem = {
        id: `offline-${Date.now()}`,
        timestamp: new Date().toLocaleTimeString(locale, {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        isoTime: new Date().toISOString(),
        paramKey: 'protection',
        title: uk ? "Немає з'єднання з пристроєм" : 'No connection to device',
        message: uk
          ? 'Дані тимчасово недоступні. Сповіщення про пороги призупинено до відновлення зв’язку.'
          : 'Data is temporarily unavailable. Threshold alerts are paused until connection is restored.',
        currentValue: uk ? 'Офлайн' : 'Offline',
        severity: 'info',
        isRead: true,
        origin: 'system',
        isOfflineNotice: true,
      };
      this.notifications = this.pruneNotifications([notice, ...nextList]);
      this.activeToastAlert = notice;
      changed = true;
    } else {
      this.notifications = nextList;
    }

    if (changed) {
      this.persistNotifications();
      this.notify();
    }
  }

  public async requestBrowserNotificationPermission(): Promise<boolean> {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    const res = await Notification.requestPermission();
    const granted = res === 'granted';
    this.thresholds.browserNotificationsEnabled = granted;
    this.saveThresholds(this.thresholds);
    return granted;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((l) => l());
  }

  public addLog(type: 'tx' | 'rx' | 'info' | 'error', hex: string, description: string, command?: string) {
    const locale = langManager.lang === 'uk' ? 'uk-UA' : 'en-GB';
    const entry: BleLogEntry = {
      id: Math.random().toString(36).substring(2, 9),
      timestamp: new Date().toLocaleTimeString(locale, { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 }),
      type,
      hex,
      description,
      command,
    };
    this.logs = [entry, ...this.logs.slice(0, 99)]; // Keep last 100 entries
    this.notify();
  }

  public isWebBluetoothSupported(): boolean {
    return typeof window !== 'undefined' && 'bluetooth' in navigator && !!navigator.bluetooth;
  }

  /**
   * Connect to real JBD BMS BLE device
   */
  public async connectRealDevice(acceptAllDevices = true): Promise<void> {
    const uk = langManager.lang === 'uk';
    if (!this.isWebBluetoothSupported()) {
      throw new Error(
        uk
          ? 'Web Bluetooth не підтримується у даному браузері! Скористайтеся Chrome, Edge або Opera на ПК чи Android.'
          : 'Web Bluetooth is not supported in this browser! Use Chrome, Edge, or Opera on Desktop or Android.'
      );
    }

    try {
      this.isUserInitiatedDisconnect = false;
      this.stopAutoReconnectTimer();
      this.autoReconnectAttempts = 0;

      this.connectionState = 'connecting';
      this.addLog('info', '', uk ? 'Пошук пристроїв Bluetooth...' : 'Scanning for Bluetooth devices...');
      this.notify();

      const requestOptions: RequestDeviceOptions = acceptAllDevices
        ? {
            acceptAllDevices: true,
            optionalServices: [
              JBD_SERVICE_UUID,
              0xff00,
              '0000ff00-0000-1000-8000-00805f9b34fb',
              '4fa86700-4660-11e7-a919-0242ac130003',
            ],
          }
        : {
            filters: [
              { namePrefix: 'JBD' },
              { namePrefix: 'ESP32' },
              { namePrefix: 'ESP' },
              { namePrefix: 'SuperMini' },
              { namePrefix: 'C3' },
              { namePrefix: 'S3' },
              { namePrefix: 'xiaoxiang' },
              { namePrefix: 'Xiaoxiang' },
              { namePrefix: 'SP' },
              { namePrefix: 'BMS' },
              { namePrefix: 'smart' },
            ],
            optionalServices: [
              JBD_SERVICE_UUID,
              0xff00,
              '0000ff00-0000-1000-8000-00805f9b34fb',
              '4fa86700-4660-11e7-a919-0242ac130003',
            ],
          };

      this.device = await navigator.bluetooth.requestDevice(requestOptions);

      this.lastConnectedDeviceName = this.device.name || 'JBD BMS';
      safeSetItem(LS_KEYS.LAST_DEVICE, this.lastConnectedDeviceName);

      this.addLog(
        'info',
        '',
        uk ? `Знайдено пристрій: ${this.lastConnectedDeviceName}` : `Device found: ${this.lastConnectedDeviceName}`
      );

      this.device.removeEventListener('gattserverdisconnected', this.handleDisconnectBound);
      this.device.addEventListener('gattserverdisconnected', this.handleDisconnectBound);

      if (!this.device.gatt) {
        throw new Error(uk ? 'GATT сервер недоступний' : 'GATT server unavailable');
      }

      this.gattServer = await this.device.gatt.connect();
      this.addLog(
        'info',
        '',
        uk ? 'GATT Сервер підключено. Отримання сервісів...' : 'GATT Server connected. Discovering services...'
      );

      const service = await this.gattServer.getPrimaryService(JBD_SERVICE_UUID).catch(async () => {
        // Fallback for short 16-bit UUID
        return await this.gattServer!.getPrimaryService(0xff00);
      });

      this.writeChar = await service.getCharacteristic(JBD_WRITE_CHAR_UUID).catch(async () => {
        return await service.getCharacteristic(0xff02);
      });

      this.notifyChar = await service.getCharacteristic(JBD_NOTIFY_CHAR_UUID).catch(async () => {
        return await service.getCharacteristic(0xff01);
      });

      // Start notifications
      await this.notifyChar.startNotifications();
      this.notifyChar.addEventListener('characteristicvaluechanged', this.handleCharacteristicValueChanged.bind(this));

      this.connectionState = 'connected';
      this.isSimulationMode = false;
      const devKey = this.device.id || this.device.name || 'jbd-ble';
      const devChanged = Boolean(this.lastBleDeviceKey && this.lastBleDeviceKey !== devKey);
      const longAbsence =
        this.lastBleDisconnectAtMs > 0 &&
        Date.now() - this.lastBleDisconnectAtMs >= BmsBleManager.BMS_LONG_ABSENCE_MS;
      if (devChanged || longAbsence || !isValidSocCurve(this.bmsData.socCurveMv)) {
        this.bmsData = {
          ...this.bmsData,
          socCurveRead: false,
          socCurveMv: undefined,
        };
        this.hasLoadedEeprom = false;
        this.eepromCurveInitialReadDone = false;
      }
      this.lastBleDeviceKey = devKey;
      this.lastBleDisconnectAtMs = 0;
      this.stopSimulation();
      this.addLog(
        'info',
        '',
        uk
          ? `Успішно підключено до ${this.lastConnectedDeviceName}!`
          : `Successfully connected to ${this.lastConnectedDeviceName}!`
      );

      // Read Hardware Name
      await this.sendCommand(
        JBD_COMMANDS.READ_HARDWARE_NAME,
        uk ? 'Зчитування імені пристрою' : 'Reading device hardware name'
      );

      // One-shot EEPROM SoC curve + COVP/CUVP read on BMS connection
      await this.readEepromMetaAndCurve();

      // Start polling
      this.startPolling();
      this.notify();
    } catch (err: any) {
      this.connectionState = 'error';
      this.addLog('error', '', `${uk ? 'Помилка підключення' : 'Connection error'}: ${err.message || err}`);
      this.notify();
      throw err;
    }
  }

  public async disconnectDevice() {
    this.isUserInitiatedDisconnect = true;
    this.stopAutoReconnectTimer();
    this.stopPolling();
    if (this.gattServer && this.gattServer.connected) {
      try {
        this.gattServer.disconnect();
      } catch (e) {}
    }
    this.handleDisconnect();
  }

  public cancelAutoReconnect() {
    this.isUserInitiatedDisconnect = true;
    this.stopAutoReconnectTimer();
    this.connectionState = 'disconnected';
    this.autoReconnectAttempts = 0;
    this.addLog(
      'info',
      '',
      langManager.lang === 'uk'
        ? 'Автоматичне перепідключення скасовано користувачем.'
        : 'Auto-reconnect cancelled by user.'
    );
    this.notify();
  }

  private stopAutoReconnectTimer() {
    if (this.autoReconnectTimer) {
      clearTimeout(this.autoReconnectTimer);
      this.autoReconnectTimer = null;
    }
  }

  private handleDisconnect() {
    const uk = langManager.lang === 'uk';
    this.stopPolling();
    this.gattServer = null;
    this.writeChar = null;
    this.notifyChar = null;
    this.lastBleDisconnectAtMs = Date.now();
    this.hasLoadedEeprom = false;

    if (this.isUserInitiatedDisconnect || !this.autoReconnectEnabled) {
      this.connectionState = 'disconnected';
      this.device = null;
      this.handleSourceOffline();
      this.addLog('info', '', uk ? 'Пристрій відключено користувачем.' : 'Device disconnected by user.');
      this.notify();
    } else {
      // Accidental disconnect detected! Launch auto-reconnect sequence
      this.handleSourceOffline();
      this.addLog(
        'error',
        '',
        uk
          ? `[Auto-Reconnect] Зв'язок з пристроєм '${this.lastConnectedDeviceName || 'BMS'}' випадково втрачено!`
          : `[Auto-Reconnect] Connection to '${this.lastConnectedDeviceName || 'BMS'}' lost unexpectedly!`
      );
      this.startAutoReconnectSequence();
    }
  }

  private startAutoReconnectSequence() {
    const uk = langManager.lang === 'uk';
    this.stopAutoReconnectTimer();
    this.autoReconnectAttempts = 0;
    this.connectionState = 'reconnecting';

    this.addLog(
      'info',
      '',
      uk
        ? `[Auto-Reconnect] Запущено процес авто-відновлення підключення (макс. ${this.maxAutoReconnectAttempts} спроб)`
        : `[Auto-Reconnect] Started auto-reconnect sequence (max ${this.maxAutoReconnectAttempts} attempts)`
    );
    this.notify();

    // First fast attempt
    this.scheduleNextReconnectAttempt(600);
  }

  private scheduleNextReconnectAttempt(delayMs: number = 3000) {
    this.stopAutoReconnectTimer();
    this.autoReconnectTimer = setTimeout(() => {
      this.attemptReconnect();
    }, delayMs);
  }

  private async attemptReconnect() {
    if (this.isUserInitiatedDisconnect || !this.autoReconnectEnabled) {
      return;
    }
    const uk = langManager.lang === 'uk';

    if (this.autoReconnectAttempts >= this.maxAutoReconnectAttempts) {
      this.connectionState = 'error';
      this.addLog(
        'error',
        '',
        uk
          ? `[Auto-Reconnect] Не вдалося автоматично відновити з'єднання після ${this.maxAutoReconnectAttempts} спроб.`
          : `[Auto-Reconnect] Failed to restore connection after ${this.maxAutoReconnectAttempts} attempts.`
      );

      this.handleSourceOffline();
      this.notify();
      return;
    }

    this.autoReconnectAttempts++;
    this.connectionState = 'reconnecting';
    this.addLog(
      'info',
      '',
      uk
        ? `[Auto-Reconnect] Спроба ${this.autoReconnectAttempts}/${this.maxAutoReconnectAttempts} відновлення підключення до '${this.lastConnectedDeviceName || 'BMS'}'...`
        : `[Auto-Reconnect] Attempt ${this.autoReconnectAttempts}/${this.maxAutoReconnectAttempts} to reconnect to '${this.lastConnectedDeviceName || 'BMS'}'...`
    );
    this.notify();

    try {
      // Strategy 1: Reconnect using existing BluetoothDevice instance in memory
      if (this.device && this.device.gatt) {
        this.gattServer = await this.device.gatt.connect();

        const service = await this.gattServer.getPrimaryService(JBD_SERVICE_UUID).catch(async () => {
          return await this.gattServer!.getPrimaryService(0xff00);
        });

        this.writeChar = await service.getCharacteristic(JBD_WRITE_CHAR_UUID).catch(async () => {
          return await service.getCharacteristic(0xff02);
        });

        this.notifyChar = await service.getCharacteristic(JBD_NOTIFY_CHAR_UUID).catch(async () => {
          return await service.getCharacteristic(0xff01);
        });

        await this.notifyChar.startNotifications();
        this.notifyChar.addEventListener('characteristicvaluechanged', this.handleCharacteristicValueChanged.bind(this));

        this.connectionState = 'connected';
        this.isSimulationMode = false;
        const attemptsUsed = this.autoReconnectAttempts;
        this.autoReconnectAttempts = 0;
        const longAbsence =
          this.lastBleDisconnectAtMs > 0 &&
          Date.now() - this.lastBleDisconnectAtMs >= BmsBleManager.BMS_LONG_ABSENCE_MS;
        this.lastBleDisconnectAtMs = 0;
        if (longAbsence || !this.eepromCurveInitialReadDone || !isValidSocCurve(this.bmsData.socCurveMv)) {
          this.bmsData = {
            ...this.bmsData,
            socCurveRead: false,
            socCurveMv: undefined,
          };
          this.eepromCurveInitialReadDone = false;
        }

        this.addLog(
          'info',
          '',
          uk
            ? `[Auto-Reconnect] 🎉 Успішно відновлено з'єднання з ${this.device.name || 'JBD BMS'} (спроба ${attemptsUsed})!`
            : `[Auto-Reconnect] 🎉 Successfully reconnected to ${this.device.name || 'JBD BMS'} (attempt ${attemptsUsed})!`
        );

        this.activeToastAlert = {
          id: Math.random().toString(),
          timestamp: new Date().toLocaleTimeString(uk ? 'uk-UA' : 'en-GB'),
          isoTime: new Date().toISOString(),
          paramKey: 'protection',
          title: uk ? "Зв'язок Відновлено!" : 'Connection Restored!',
          message: uk
            ? `Автоматичне підключення до ${this.device.name || 'BMS'} пройшло успішно.`
            : `Auto-reconnect to ${this.device.name || 'BMS'} succeeded.`,
          currentValue: uk ? 'Успіх' : 'OK',
          severity: 'info',
          isRead: false,
        };

        await this.sendCommand(
          JBD_COMMANDS.READ_HARDWARE_NAME,
          uk ? 'Зчитування імені пристрою' : 'Reading device hardware name'
        );
        if (!this.eepromCurveInitialReadDone || !isValidSocCurve(this.bmsData.socCurveMv)) {
          await this.readEepromMetaAndCurve();
        }
        this.startPolling();
        this.notify();
        return;
      }

      // Strategy 2: If browser supports navigator.bluetooth.getDevices()
      if (this.isWebBluetoothSupported() && 'getDevices' in navigator.bluetooth) {
        const devices = await (navigator.bluetooth as any).getDevices();
        if (devices && devices.length > 0) {
          const target = devices.find((d: any) => d.name === this.lastConnectedDeviceName) || devices[0];
          if (target && target.gatt) {
            this.device = target;
            this.device.removeEventListener('gattserverdisconnected', this.handleDisconnectBound);
            this.device.addEventListener('gattserverdisconnected', this.handleDisconnectBound);
            return this.attemptReconnect();
          }
        }
      }

      throw new Error(
        uk
          ? 'Пристрій недоступний або знаходиться поза зоною дії BLE'
          : 'Device is unavailable or out of BLE range'
      );
    } catch (err: any) {
      this.addLog(
        'error',
        '',
        uk
          ? `[Auto-Reconnect] Спроба ${this.autoReconnectAttempts} не вдалася: ${err.message || 'Невдало'}`
          : `[Auto-Reconnect] Attempt ${this.autoReconnectAttempts} failed: ${err.message || 'Failed'}`
      );
      // Schedule next attempt with 3.5s delay
      this.scheduleNextReconnectAttempt(3500);
    }
  }

  public toggleSimulationMode(enable: boolean) {
    const uk = langManager.lang === 'uk';
    if (enable) {
      if (this.connectionState === 'connected' && !this.isSimulationMode) {
        this.disconnectDevice();
      }
      if (!this.isSimulationMode) {
        this.savedRealHistory = [...this.history];
      }
      this.isSimulationMode = true;
      this.connectionState = 'connected';
      const chem =
        this.parameters.chemistry === 'LiFePO4' ||
        this.parameters.chemistry === 'Li-ion' ||
        this.parameters.chemistry === 'LTO'
          ? this.parameters.chemistry
          : 'LiFePO4';
      this.bmsData = createMockBmsData(this.parameters.cellCount || 16, chem);
      this.seedDemoHistory();
      this.startSimulation();
      this.addLog(
        'info',
        '',
        uk
          ? '[DEMO] Увімкнено демо-режим (усі дані симульовані, не з реальної BMS)'
          : '[DEMO] Demo mode enabled (all telemetry is simulated, not real hardware)'
      );
    } else {
      this.stopSimulation();
      this.isSimulationMode = false;
      this.connectionState = 'disconnected';
      this.bmsData = createEmptyBmsData();
      if (this.savedRealHistory !== null) {
        this.history = this.savedRealHistory;
        this.savedRealHistory = null;
      }
      this.addLog('info', '', uk ? '[DEMO] Демо-режим вимкнено.' : '[DEMO] Demo mode disabled.');
    }
    this.notify();
  }

  public applyDemoNode(node: {
    id: number;
    name: string;
    voltage: number;
    current: number;
    soc: number;
    power: number;
    capacityRemaining: number;
    capacityTotal: number;
    temperatures?: number[];
    cellVoltages?: number[];
    socCurveMv?: number[];
    socCurveRead?: boolean;
  }) {
    const rawCells = node.cellVoltages && node.cellVoltages.length > 0
      ? node.cellVoltages
      : Array.from({ length: 16 }, () => Math.round((node.voltage / 16) * 1000) / 1000);
    const cells = rawCells.map((v, i) => ({
      id: i + 1,
      voltage: v,
      isBalancing: i === 2 || i === 10,
    }));
    const maxV = Math.max(...rawCells);
    const minV = Math.min(...rawCells);
    const demoCurve = isValidSocCurve(node.socCurveMv) ? node.socCurveMv : getDemoSocCurve('LiFePO4');
    this.isSimulationMode = true;
    this.connectionState = 'connected';
    this.bmsData = {
      ...this.bmsData,
      totalVoltage: node.voltage,
      current: node.current,
      power: node.power,
      soc: node.soc,
      remainingCapacity: node.capacityRemaining,
      nominalCapacity: node.capacityTotal,
      temperatures: node.temperatures && node.temperatures.length > 0 ? [...node.temperatures] : [25.0, 25.4, 24.2],
      cellCount: cells.length,
      cells,
      maxCellVoltage: maxV,
      minCellVoltage: minV,
      maxCellIndex: rawCells.indexOf(maxV) + 1,
      minCellIndex: rawCells.indexOf(minV) + 1,
      deltaVoltage: Math.round((maxV - minV) * 1000),
      hardwareName: node.name,
      softwareVersion: 'v2.5 (DEMO)',
      socCurveMv: demoCurve,
      socCurveRead: true,
      lastUpdated: new Date(),
    };
    this.seedDemoHistory();
    this.notify();
  }

  private seedDemoHistory() {
    const now = Date.now();
    const baseV = this.bmsData.totalVoltage || 53.04;
    const baseI = this.bmsData.current || -12.4;
    const baseSoc = this.bmsData.soc || 78;
    const baseTemps = (
      this.bmsData.temperatures && this.bmsData.temperatures.length > 0
        ? this.bmsData.temperatures
        : [24.5, 25.8]
    ).slice(0, 6);
    const baseMin = this.bmsData.minCellVoltage || 3.305;
    const baseMax = this.bmsData.maxCellVoltage || 3.325;

    const locale = langManager.lang === 'uk' ? 'uk-UA' : 'en-GB';
    this.history = Array.from({ length: 24 }, (_, idx) => {
      const ts = now - (23 - idx) * 30000;
      const d = new Date(ts);
      const wave = Math.sin(idx * 0.45);
      const voltage = Math.round((baseV + wave * 0.25) * 100) / 100;
      const current = Math.round((baseI + wave * 2.5) * 10) / 10;
      const power = Math.round(voltage * current * 10) / 10;
      const minCell = Math.round((baseMin + wave * 0.004) * 1000) / 1000;
      const maxCell = Math.round((baseMax + wave * 0.005) * 1000) / 1000;
      const pointTemps = baseTemps.map((bt, tIdx) =>
        bt <= -100 || bt >= 140
          ? bt
          : Math.round((bt + wave * (0.35 + (tIdx % 3) * 0.1)) * 10) / 10
      );
      return {
        timestamp: ts,
        time: d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        dateStr: d.toLocaleString(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
        voltage,
        current,
        soc: Math.min(100, Math.max(5, Math.round(baseSoc + wave * 1.5))),
        power,
        temp1: pointTemps[0] ?? 0,
        temp2: pointTemps[1] ?? 0,
        temps: pointTemps,
        minCell,
        maxCell,
        delta: Math.round((maxCell - minCell) * 1000),
      };
    });
  }

  public resetToZero(name?: string) {
    const fallback = langManager.lang === 'uk' ? 'Офлайн' : 'Offline';
    this.bmsData = {
      ...createEmptyBmsData(),
      hardwareName: name ?? fallback,
      lastUpdated: new Date(),
    };
    this.handleSourceOffline();
    this.notify();
  }

  public updateFromExternalTelemetry(rec: {
    device_name: string;
    total_voltage: number;
    current: number;
    power: number;
    soc: number;
    temperatures: number[];
    cell_voltages: number[];
    remaining_capacity: number;
    nominal_capacity: number;
    cycle_count: number;
    created_at: string;
    isOnline?: boolean;
    bmsConnected?: boolean;
    source?: 'wifi' | 'mqtt';
    fetStatus?: number;
    protectionStatus?: number;
    chem?: string;
    covpMv?: number;
    cuvpMv?: number;
    socCurveMv?: number[];
    socCurveRead?: boolean;
  }) {
    // If real Web Bluetooth hardware is connected, do not overwrite live BLE telemetry
    if (this.connectionState === 'connected' && !this.isSimulationMode) {
      return;
    }

    const bmsOnline = rec.bmsConnected !== false;
    // If device or BMS is offline - zero out all telemetry and close active threshold alerts
    if (rec.isOnline === false || !bmsOnline) {
      const offlineText = langManager.lang === 'uk' ? 'Офлайн' : 'Offline';
      this.bmsData = {
        ...createEmptyBmsData(),
        hardwareName: `${rec.device_name || 'ESP32-BMS'} (${offlineText})`,
        lastUpdated: new Date(rec.created_at || Date.now()),
      };
      this.lastExternalNodeOnline = Boolean(rec.isOnline);
      this.lastExternalBmsConnected = false;
      this.handleSourceOffline();
      this.notify();
      return;
    }

    const src = rec.source || this.lastExternalSource || 'wifi';
    const parsedTs = Date.parse(rec.created_at || '');
    const tsMs = Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : Date.now();
    const maxAgeMs = src === 'mqtt' ? 25000 : 15000;
    const isFresh = Date.now() - tsMs <= maxAgeMs;

    const cellVoltages = rec.cell_voltages || [];
    const cellCount = cellVoltages.length;

    let maxV = 0;
    let minV = 99;
    let maxIdx = 0;
    let minIdx = 0;

    const cells = cellVoltages.map((v, i) => {
      if (v > maxV) {
        maxV = v;
        maxIdx = i;
      }
      if (v < minV && v > 0) {
        minV = v;
        minIdx = i;
      }
      return {
        id: i + 1,
        voltage: v,
        isBalancing: false,
      };
    });

    if (minV === 99) minV = 0;
    const deltaVoltage = cellCount > 0 ? Math.round((maxV - minV) * 1000) : 0;

    const parsedCurve = parseSocCurveArray(rec.socCurveMv);
    const hasExplicitCurveState = typeof rec.socCurveRead === 'boolean';
    const nextCurveRead = hasExplicitCurveState
      ? Boolean(rec.socCurveRead) && isValidSocCurve(parsedCurve)
      : this.bmsData.socCurveRead;
    const nextCurveMv = hasExplicitCurveState
      ? nextCurveRead
        ? parsedCurve
        : undefined
      : this.bmsData.socCurveMv;

    this.bmsData = {
      ...this.bmsData,
      totalVoltage: rec.total_voltage || 0,
      current: rec.current || 0,
      power: rec.power || (rec.total_voltage * rec.current) || 0,
      soc: rec.soc || 0,
      remainingCapacity: rec.remaining_capacity || 0,
      nominalCapacity: rec.nominal_capacity || 100,
      cycleCount: rec.cycle_count || 0,
      temperatures: rec.temperatures || [],
      cellCount,
      cells,
      maxCellVoltage: maxV,
      minCellVoltage: minV,
      maxCellIndex: maxIdx + 1,
      minCellIndex: minIdx + 1,
      deltaVoltage,
      hardwareName: rec.device_name || 'JBD-SP14S004',
      ...(typeof rec.fetStatus === 'number'
        ? {
            chargeMosEnabled: (rec.fetStatus & 0x01) !== 0,
            dischargeMosEnabled: (rec.fetStatus & 0x02) !== 0,
            fetStatusKnown: true,
            fetUpdatedAtMs: tsMs,
          }
        : {
            fetStatusKnown: false,
            fetUpdatedAtMs: 0,
          }),
      ...(typeof rec.protectionStatus === 'number'
        ? { protection: parseProtectionStatus(rec.protectionStatus) }
        : {}),
      chem: rec.chem,
      covpMv: rec.covpMv,
      cuvpMv: rec.cuvpMv,
      socCurveMv: nextCurveMv,
      socCurveRead: nextCurveRead,
      lastUpdated: new Date(tsMs),
    };

    if (isFresh && this.bmsData.totalVoltage > 0 && cellCount > 0) {
      this.handleSourceReconnected();
    }
    this.lastExternalSource = src;
    this.lastExternalUpdateMs = tsMs;
    this.lastExternalNodeOnline = true;
    this.lastExternalBmsConnected = bmsOnline;

    this.recordTelemetryPoint();
    this.checkNotificationThresholds();
    this.notify();
  }
  public async sendCommand(cmd: number, description: string): Promise<void> {
    if (this.isSimulationMode) {
      // Handle simulated response
      const req = buildReadRequest(cmd);
      this.addLog('tx', bytesToHex(req), description, `0x${cmd.toString(16).toUpperCase()}`);
      this.simulateRxResponse(cmd);
      return;
    }

    const uk = langManager.lang === 'uk';
    if (!this.writeChar || this.connectionState !== 'connected') {
      throw new Error(uk ? 'Bluetooth пристрій не підключено' : 'Bluetooth device not connected');
    }

    const requestPacket = buildReadRequest(cmd);
    this.addLog('tx', bytesToHex(requestPacket), description, `0x${cmd.toString(16).toUpperCase()}`);

    try {
      await this.writeChar.writeValue(requestPacket);
    } catch (e: any) {
      this.addLog(
        'error',
        '',
        uk
          ? `Помилка відправки команди 0x${cmd.toString(16)}: ${e.message}`
          : `Failed to send command 0x${cmd.toString(16)}: ${e.message}`
      );
    }
  }

  /**
   * Verify JBD checksum on incoming frame
   */
  private verifyFrameChecksum(frame: Uint8Array): boolean {
    if (frame.length < 7 || frame[0] !== 0xDD || frame[frame.length - 1] !== 0x77) {
      return false;
    }
    let sum = 0;
    for (let i = 2; i < frame.length - 3; i++) {
      sum += frame[i];
    }
    const calculated = ((~sum) + 1) & 0xFFFF;
    const received = (frame[frame.length - 3] << 8) | frame[frame.length - 2];
    return calculated === received;
  }

  /**
   * Send binary JBD packet and await response frame with 550ms timeout + retries
   */
  private async sendAndWait(
    packet: Uint8Array,
    expectedCmd: number,
    description: string,
    timeoutMs = 550
  ): Promise<Uint8Array> {
    const uk = langManager.lang === 'uk';
    if (!this.writeChar || this.connectionState !== 'connected') {
      throw new Error(uk ? 'Bluetooth пристрій не підключено' : 'Bluetooth device not connected');
    }

    const maxAttempts = 3;
    let lastError: Error = new Error(
      uk
        ? `Таймаут відповіді (0x${expectedCmd.toString(16).toUpperCase()})`
        : `Response timeout (0x${expectedCmd.toString(16).toUpperCase()})`
    );

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const frame = await new Promise<Uint8Array>((resolve, reject) => {
          if (this.pendingFrameWaiter) {
            clearTimeout(this.pendingFrameWaiter.timer);
            this.pendingFrameWaiter.reject(
              new Error(uk ? 'Перервано новим запитом' : 'Interrupted by new request')
            );
            this.pendingFrameWaiter = null;
          }

          const timer = setTimeout(() => {
            if (this.pendingFrameWaiter?.cmd === expectedCmd) {
              this.pendingFrameWaiter = null;
              reject(
                new Error(
                  uk
                    ? `Таймаут BLE (${timeoutMs}мс) для 0x${expectedCmd.toString(16).toUpperCase()}`
                    : `BLE timeout (${timeoutMs}ms) for 0x${expectedCmd.toString(16).toUpperCase()}`
                )
              );
            }
          }, timeoutMs);

          this.pendingFrameWaiter = { cmd: expectedCmd, resolve, reject, timer };

          if (attempt === 1) {
            this.addLog('tx', bytesToHex(packet), description, `0x${expectedCmd.toString(16).toUpperCase()}`);
          }

          this.writeChar!.writeValue(packet).catch((err: any) => {
            clearTimeout(timer);
            if (this.pendingFrameWaiter?.cmd === expectedCmd) {
              this.pendingFrameWaiter = null;
            }
            reject(err instanceof Error ? err : new Error(String(err)));
          });
        });

        if (!this.verifyFrameChecksum(frame)) {
          throw new Error(
            uk
              ? `Помилка контрольної суми (CRC) для 0x${expectedCmd.toString(16).toUpperCase()}`
              : `Checksum (CRC) error for 0x${expectedCmd.toString(16).toUpperCase()}`
          );
        }
        return frame;
      } catch (e: any) {
        lastError = e instanceof Error ? e : new Error(String(e));
        await new Promise((r) => setTimeout(r, 40));
      }
    }

    throw lastError;
  }

  private async enterFactoryMode(): Promise<void> {
    const uk = langManager.lang === 'uk';
    const pkt = buildWriteRequest(0x00, [0x56, 0x78]);
    const frame = await this.sendAndWait(
      pkt,
      0x00,
      uk ? 'Вхід у Factory Mode (0x00 -> 56 78)' : 'Enter Factory Mode (0x00 -> 56 78)',
      550
    );
    if (frame[2] !== 0x00) {
      throw new Error(
        uk
          ? `Відмова входу у Factory Mode (статус 0x${frame[2].toString(16)})`
          : `Failed to enter Factory Mode (status 0x${frame[2].toString(16)})`
      );
    }
  }

  private async exitFactoryModeSave(): Promise<void> {
    const uk = langManager.lang === 'uk';
    const pkt = buildWriteRequest(0x01, [0x28, 0x28]);
    const frame = await this.sendAndWait(
      pkt,
      0x01,
      uk ? 'Вихід з Factory Mode зі збереженням (0x01 -> 28 28)' : 'Exit Factory Mode & Save (0x01 -> 28 28)',
      550
    );
    if (frame[2] !== 0x00) {
      throw new Error(
        uk
          ? `Помилка збереження EEPROM (статус 0x${frame[2].toString(16)})`
          : `Failed to save EEPROM (status 0x${frame[2].toString(16)})`
      );
    }
  }

  private async exitFactoryModeWithoutSave(): Promise<void> {
    // Exact CRC packet: DD 5A 01 02 00 00 FF FD 77
    const uk = langManager.lang === 'uk';
    const pkt = new Uint8Array([0xDD, 0x5A, 0x01, 0x02, 0x00, 0x00, 0xFF, 0xFD, 0x77]);
    try {
      await this.sendAndWait(
        pkt,
        0x01,
        uk ? 'Вихід з Factory Mode без збереження (FF FD)' : 'Exit Factory Mode without saving (FF FD)',
        550
      );
    } catch {
      // Best-effort exit on cleanup
    }
  }

  private async readEEPROMReg(regAddr: number): Promise<number> {
    const uk = langManager.lang === 'uk';
    await new Promise((r) => setTimeout(r, 35));
    const pkt = buildReadRequest(regAddr);
    const frame = await this.sendAndWait(
      pkt,
      regAddr,
      uk
        ? `Читання регістру 0x${regAddr.toString(16).toUpperCase()}`
        : `Reading register 0x${regAddr.toString(16).toUpperCase()}`,
      550
    );
    if (frame.length < 7 || frame[2] !== 0x00) {
      throw new Error(
        uk
          ? `Помилка читання 0x${regAddr.toString(16)} (статус 0x${frame[2]?.toString(16)})`
          : `Failed to read 0x${regAddr.toString(16)} (status 0x${frame[2]?.toString(16)})`
      );
    }
    return (frame[4] << 8) | frame[5];
  }

  private async writeEEPROMReg(regAddr: number, value: number): Promise<void> {
    const uk = langManager.lang === 'uk';
    await new Promise((r) => setTimeout(r, 40));
    const hi = (value >> 8) & 0xFF;
    const lo = value & 0xFF;
    const pkt = buildWriteRequest(regAddr, [hi, lo]);
    const frame = await this.sendAndWait(
      pkt,
      regAddr,
      uk
        ? `Запис 0x${regAddr.toString(16).toUpperCase()} = ${value}`
        : `Writing 0x${regAddr.toString(16).toUpperCase()} = ${value}`,
      550
    );
    if (frame.length < 6 || frame[2] !== 0x00) {
      throw new Error(
        uk
          ? `BMS відхилила запис 0x${regAddr.toString(16).toUpperCase()} (статус 0x${frame[2]?.toString(16)} — можливо встановлено пароль)`
          : `BMS rejected write to 0x${regAddr.toString(16).toUpperCase()} (status 0x${frame[2]?.toString(16)} — password may be set)`
      );
    }
  }

  /**
   * Send MOS Control command (0xE1: Charge ON/OFF, Discharge ON/OFF)
   */
  public async setMosfetState(charge: boolean, discharge: boolean): Promise<void> {
    const uk = langManager.lang === 'uk';
    // JBD 0xE1 mask: bit 0 = 1 disables CHG, bit 1 = 1 disables DSG
    const mask = (!charge ? 0x01 : 0x00) | (!discharge ? 0x02 : 0x00);
    const dataBytes = [0x00, mask];
    const writeReq = buildWriteRequest(0xE1, dataBytes);
    const desc = uk
      ? `Керування ключами (0xE1): Заряд ${charge ? 'УВІМК' : 'ВИМК'}, Розряд ${discharge ? 'УВІМК' : 'ВИМК'}`
      : `MOSFET Control (0xE1): Charge ${charge ? 'ON' : 'OFF'}, Discharge ${discharge ? 'ON' : 'OFF'}`;

    this.addLog('tx', bytesToHex(writeReq), desc, '0xE1 MOSFET');

    if (this.isSimulationMode) {
      this.bmsData.chargeMosEnabled = charge;
      this.bmsData.dischargeMosEnabled = discharge;
      if (!charge && this.bmsData.current > 0) this.bmsData.current = 0;
      if (!discharge && this.bmsData.current < 0) this.bmsData.current = 0;
      this.bmsData.power = Math.round(this.bmsData.totalVoltage * this.bmsData.current * 10) / 10;
      this.addLog(
        'info',
        '',
        uk ? 'Симуляція: стан MOSFET оновлено' : 'Simulation: MOSFET state updated'
      );
      this.notify();
      return;
    }

    // Mode A: ESP32 Wi-Fi HTTP API
    if (esp32WifiService.isConnected()) {
      try {
        const baseUrl = esp32WifiService.getBaseUrl();
        const nodeId = esp32WifiService.selectedNodeId;
        const res = await fetch(`${baseUrl}/api/bms/mosfet?node=${nodeId}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...esp32WifiService.getHeaders(),
          },
          body: JSON.stringify({ mask }),
        });
        const respJson = await res.json().catch(() => ({}));
        if (typeof respJson.fetStatus === 'number' || typeof respJson.protectionStatus === 'number') {
          this.bmsData = {
            ...this.bmsData,
            ...(typeof respJson.fetStatus === 'number'
              ? {
                  chargeMosEnabled: (respJson.fetStatus & 0x01) !== 0,
                  dischargeMosEnabled: (respJson.fetStatus & 0x02) !== 0,
                  fetStatusKnown: true,
                  fetUpdatedAtMs: Date.now(),
                }
              : {}),
            ...(typeof respJson.protectionStatus === 'number'
              ? { protection: parseProtectionStatus(respJson.protectionStatus) }
              : {}),
          };
          const nodeIdx = nodeId - 1;
          if (nodeIdx >= 0 && nodeIdx < esp32WifiService.nodesList.length) {
            esp32WifiService.nodesList[nodeIdx] = {
              ...esp32WifiService.nodesList[nodeIdx],
              ...(typeof respJson.fetStatus === 'number' ? { fetStatus: respJson.fetStatus } : {}),
              ...(typeof respJson.protectionStatus === 'number'
                ? { protectionStatus: respJson.protectionStatus }
                : {}),
            };
          }
          this.notify();
        }
        await esp32WifiService.fetchActiveNodeTelemetry().catch(() => false);
        await esp32WifiService.fetchNodes().catch(() => []);
        if (!res.ok || respJson.status !== 'ok' || respJson.error) {
          throw new Error(respJson.error || respJson.message || `HTTP ${res.status}`);
        }
        this.addLog(
          'rx',
          `POST /api/bms/mosfet?node=${nodeId} mask=${mask}`,
          uk
            ? `MOSFET батареї #${nodeId} підтверджено через ESP32`
            : `Battery #${nodeId} MOSFET confirmed via ESP32`
        );
      } catch (e: any) {
        this.addLog(
          'error',
          '',
          uk
            ? `Помилка керування MOSFET через ESP32: ${e.message}`
            : `ESP32 MOSFET control error: ${e.message}`
        );
        throw e;
      }
      return;
    }

    // Mode B: Direct BLE — await real 0xE1 response, then re-read 0x03 and verify fetStatus
    if (!this.writeChar || this.connectionState !== 'connected') {
      throw new Error(uk ? 'BMS не підключена по Bluetooth' : 'BMS is not connected via Bluetooth');
    }

    this.isEepromBusy = true;
    try {
      const ackFrame = await this.sendAndWait(
        writeReq,
        JBD_COMMANDS.WRITE_MOS_CONTROL,
        desc,
        800
      );
      if (ackFrame.length < 7 || ackFrame[2] !== 0x00) {
        const codeHex = `0x${(ackFrame[2] ?? 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
        throw new Error(
          uk
            ? `BMS відхилила команду MOSFET (код ${codeHex})`
            : `BMS rejected MOSFET command (code ${codeHex})`
        );
      }

      await new Promise((r) => setTimeout(r, 80));

      const basicFrame = await this.sendAndWait(
        buildReadRequest(JBD_COMMANDS.READ_BASIC_INFO),
        JBD_COMMANDS.READ_BASIC_INFO,
        uk ? 'Перевірка стану MOSFET (0x03)' : 'Verifying MOSFET state (0x03)',
        800
      );
      if (basicFrame.length < 24 || basicFrame[2] !== 0x00) {
        throw new Error(
          uk ? 'Не вдалося перечитати стан BMS (0x03)' : 'Failed to re-read BMS state (0x03)'
        );
      }

      const updated = parseBasicInfoResponse(basicFrame, this.bmsData);
      if (basicFrame.length >= 29 && updated.temperatures) {
        const payload = basicFrame.subarray(4, basicFrame.length - 3);
        const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
        const ntcCount = payload[22] || 2;
        const tempsDiag: number[] = [];
        let offset = 23;
        for (let i = 0; i < ntcCount && offset + 1 < payload.length; i++) {
          const rawTempK = view.getUint16(offset, false);
          if (rawTempK <= 2431) tempsDiag.push(-999);
          else if (rawTempK >= 4231) tempsDiag.push(-888);
          else tempsDiag.push(Math.round(((rawTempK - 2731) / 10) * 10) / 10);
          offset += 2;
        }
        if (tempsDiag.length > 0) updated.temperatures = tempsDiag;
      }

      this.bmsData = { ...this.bmsData, ...updated };
      this.lastBlePacketMs = Date.now();
      this.notify();

      const actChg = Boolean(this.bmsData.chargeMosEnabled);
      const actDsg = Boolean(this.bmsData.dischargeMosEnabled);
      if (actChg !== charge || actDsg !== discharge) {
        const p = this.bmsData.protection;
        const causes: string[] = [];
        if (p?.mosfetLock) causes.push(uk ? 'програмне блокування (0x1000)' : 'software lock (0x1000)');
        if (p?.cellOverVoltage || p?.packOverVoltage) causes.push(uk ? 'перезаряд (OVP)' : 'overcharge (OVP)');
        if (p?.cellUnderVoltage || p?.packUnderVoltage) causes.push(uk ? 'перерозряд (UVP)' : 'over-discharge (UVP)');
        if (p?.chargeOverCurrent || p?.dischargeOverCurrent) causes.push(uk ? 'перевантаження (OCP)' : 'overcurrent (OCP)');
        if (p?.chargeOverTemp || p?.chargeUnderTemp || p?.dischargeOverTemp || p?.dischargeUnderTemp) {
          causes.push(uk ? 'температура' : 'temperature');
        }
        if (p?.shortCircuit) causes.push(uk ? 'коротке замикання (КЗ)' : 'short circuit');
        if (p?.icError) causes.push(uk ? 'помилка AFE/IC' : 'AFE/IC error');
        const reasonStr = causes.length > 0 ? ` (${causes.join(', ')})` : '';
        throw new Error(
          uk
            ? `Команда прийнята, але ключ не перемкнувся${reasonStr}`
            : `Command accepted, but switch did not change${reasonStr}`
        );
      }

      this.addLog(
        'rx',
        bytesToHex(basicFrame),
        uk
          ? `MOSFET підтверджено (0x03): Заряд ${actChg ? 'УВІМК' : 'ВИМК'}, Розряд ${actDsg ? 'УВІМК' : 'ВИМК'}`
          : `MOSFET confirmed (0x03): Charge ${actChg ? 'ON' : 'OFF'}, Discharge ${actDsg ? 'ON' : 'OFF'}`
      );
    } catch (e: any) {
      this.addLog(
        'error',
        '',
        uk ? `Помилка керування MOSFET: ${e.message}` : `MOSFET control error: ${e.message}`
      );
      throw e;
    } finally {
      this.isEepromBusy = false;
    }
  }

  /**
   * Handle incoming BLE Notification data
   */
  private handleCharacteristicValueChanged(event: Event) {
    const target = event.target as BluetoothRemoteGATTCharacteristic;
    if (!target.value) return;

    const chunk = new Uint8Array(target.value.buffer);
    for (let i = 0; i < chunk.length; i++) {
      this.receiveBuffer.push(chunk[i]);
    }

    // Process complete frame based on JBD packet format:
    // [0xDD, CMD, STATUS, LEN, ... (LEN data bytes), CS_HI, CS_LO, 0x77]
    // Total expected length = LEN + 7 bytes
    while (this.receiveBuffer.length >= 4) {
      const startIndex = this.receiveBuffer.indexOf(0xDD);
      if (startIndex === -1) {
        this.receiveBuffer = [];
        break;
      }
      if (startIndex > 0) {
        this.receiveBuffer = this.receiveBuffer.slice(startIndex);
      }

      if (this.receiveBuffer.length < 4) {
        break;
      }

      const payloadLen = this.receiveBuffer[3];
      const expectedFrameLength = payloadLen + 7;

      if (this.receiveBuffer.length < expectedFrameLength) {
        break;
      }

      if (this.receiveBuffer[expectedFrameLength - 1] === 0x77) {
        const frame = new Uint8Array(this.receiveBuffer.slice(0, expectedFrameLength));
        this.receiveBuffer = this.receiveBuffer.slice(expectedFrameLength);
        this.processIncomingFrame(frame);
      } else {
        this.receiveBuffer = this.receiveBuffer.slice(1);
      }
    }
  }

  private processIncomingFrame(frame: Uint8Array) {
    if (frame.length < 7 || frame[0] !== 0xDD || frame[frame.length - 1] !== 0x77) return;

    const uk = langManager.lang === 'uk';
    const cmd = frame[1];
    const status = frame[2];
    const hexStr = bytesToHex(frame);

    // Resolve any awaited request (including error status frames so caller sees 0x80 immediately)
    if (this.pendingFrameWaiter && this.pendingFrameWaiter.cmd === cmd) {
      const waiter = this.pendingFrameWaiter;
      this.pendingFrameWaiter = null;
      clearTimeout(waiter.timer);
      this.addLog(
        status === 0x00 ? 'rx' : 'error',
        hexStr,
        uk
          ? `Відповідь 0x${cmd.toString(16).toUpperCase()} (статус 0x${status.toString(16).toUpperCase()})`
          : `Response 0x${cmd.toString(16).toUpperCase()} (status 0x${status.toString(16).toUpperCase()})`
      );
      waiter.resolve(frame);
      return;
    }

    if (status !== 0x00 && status !== 0xA5) {
      this.addLog(
        'error',
        hexStr,
        uk
          ? `Помилка виконання команди 0x${cmd.toString(16)} (Статус ${status})`
          : `Command execution error 0x${cmd.toString(16)} (Status ${status})`
      );
      return;
    }

    if (cmd === JBD_COMMANDS.READ_BASIC_INFO) {
      const updated = parseBasicInfoResponse(frame, this.bmsData);
      // Apply NTC Open (2431 -> -999) and NTC Shorted (4231 -> -888) diagnostics
      if (frame.length >= 29 && updated.temperatures) {
        const payload = frame.subarray(4, frame.length - 3);
        const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
        const ntcCount = payload[22] || 2;
        const tempsDiag: number[] = [];
        let offset = 23;
        for (let i = 0; i < ntcCount && offset + 1 < payload.length; i++) {
          const rawTempK = view.getUint16(offset, false);
          if (rawTempK <= 2431) {
            tempsDiag.push(-999);
          } else if (rawTempK >= 4231) {
            tempsDiag.push(-888);
          } else {
            tempsDiag.push(Math.round(((rawTempK - 2731) / 10) * 10) / 10);
          }
          offset += 2;
        }
        if (tempsDiag.length > 0) updated.temperatures = tempsDiag;
      }
      this.bmsData = { ...this.bmsData, ...updated };
      this.lastBlePacketMs = Date.now();
      if (this.bmsData.totalVoltage > 0 && this.bmsData.cellCount > 0) {
        this.handleSourceReconnected();
      }
      this.addLog(
        'rx',
        hexStr,
        uk
          ? `Отримано базову інформацію: U=${this.bmsData.totalVoltage}V, I=${this.bmsData.current}A, SOC=${this.bmsData.soc}%`
          : `Received basic info: U=${this.bmsData.totalVoltage}V, I=${this.bmsData.current}A, SOC=${this.bmsData.soc}%`
      );
      this.recordTelemetryPoint();
    } else if (cmd === JBD_COMMANDS.READ_CELL_VOLTAGES) {
      const updated = parseCellVoltagesResponse(frame, this.bmsData);
      this.bmsData = { ...this.bmsData, ...updated };
      this.addLog(
        'rx',
        hexStr,
        uk
          ? `Отримано напруги ${this.bmsData.cellCount} осередків (ΔV=${this.bmsData.deltaVoltage}mV)`
          : `Received voltages for ${this.bmsData.cellCount} cells (ΔV=${this.bmsData.deltaVoltage}mV)`
      );
    } else if (cmd === JBD_COMMANDS.READ_HARDWARE_NAME) {
      const hwName = parseHardwareNameResponse(frame);
      this.bmsData.hardwareName = hwName;
      this.addLog('rx', hexStr, `${uk ? 'Назва BMS' : 'BMS Name'}: ${hwName}`);
    } else {
      this.addLog(
        'rx',
        hexStr,
        uk
          ? `Відповідь на команду 0x${cmd.toString(16).toUpperCase()}`
          : `Response for command 0x${cmd.toString(16).toUpperCase()}`
      );
    }

    this.notify();
  }

  private startPolling() {
    this.stopPolling();
    const pollFunc = async () => {
      if (this.connectionState === 'connected' && !this.isSimulationMode && !this.isEepromBusy) {
        const uk = langManager.lang === 'uk';
        try {
          await this.sendCommand(JBD_COMMANDS.READ_BASIC_INFO, uk ? 'Опитування стану' : 'Polling status');
          await new Promise((r) => setTimeout(r, 200));
          if (!this.isEepromBusy) {
            await this.sendCommand(JBD_COMMANDS.READ_CELL_VOLTAGES, uk ? 'Опитування осередків' : 'Polling cells');
          }
        } catch (e) {}
      }
    };

    // Run immediately on connection
    pollFunc();

    // Poll 0x03 and 0x04 every 1.5 seconds
    this.pollIntervalTimer = setInterval(pollFunc, 1500);
  }

  private stopPolling() {
    if (this.pollIntervalTimer) {
      clearInterval(this.pollIntervalTimer);
      this.pollIntervalTimer = null;
    }
  }

  /**
   * Simulated JBD Engine for testing UI and logic without physical hardware
   */
  private startSimulation() {
    this.stopSimulation();
    this.connectionState = 'connected';
    
    this.simulationTimer = setInterval(() => {
      if (!this.isSimulationMode) return;

      // Simulate natural voltage/current jitter
      const currentDelta = (Math.random() - 0.49) * 0.4;
      let newCurrent = Math.round((this.bmsData.current + currentDelta) * 10) / 10;
      if (!this.bmsData.dischargeMosEnabled && newCurrent < 0) newCurrent = 0;
      if (!this.bmsData.chargeMosEnabled && newCurrent > 0) newCurrent = 0;

      // Slightly alter cells
      const cells = this.bmsData.cells.map((cell) => {
        const jitter = (Math.random() - 0.5) * 0.002;
        const v = Math.max(2.5, Math.min(3.65, Math.round((cell.voltage + jitter) * 1000) / 1000));
        return {
          ...cell,
          voltage: v,
        };
      });

      const voltages = cells.map((c) => c.voltage);
      const maxV = Math.max(...voltages);
      const minV = Math.min(...voltages);
      const totalV = Math.round(voltages.reduce((a, b) => a + b, 0) * 100) / 100;
      const power = Math.round(totalV * newCurrent * 10) / 10;

      // Update temps slightly
      const temps = this.bmsData.temperatures.map(t => Math.round((t + (Math.random() - 0.5) * 0.1) * 10) / 10);

      this.bmsData = {
        ...this.bmsData,
        totalVoltage: totalV,
        current: newCurrent,
        power,
        temperatures: temps,
        cells,
        maxCellVoltage: maxV,
        minCellVoltage: minV,
        maxCellIndex: voltages.indexOf(maxV) + 1,
        minCellIndex: voltages.indexOf(minV) + 1,
        deltaVoltage: Math.round((maxV - minV) * 1000),
        lastUpdated: new Date(),
      };

      this.recordTelemetryPoint();
      this.notify();
    }, 1500);
  }

  private stopSimulation() {
    if (this.simulationTimer) {
      clearInterval(this.simulationTimer);
      this.simulationTimer = null;
    }
  }

  private simulateRxResponse(cmd: number) {
    setTimeout(() => {
      const uk = langManager.lang === 'uk';
      if (cmd === JBD_COMMANDS.READ_BASIC_INFO) {
        this.addLog(
          'rx',
          'DD 03 00 1B 14 A0 00 00 1E 80 27 10 00 2A 2E D9 00 00 00 00 25 4E 03 02 0B B2 0B BC 4A FA 77',
          uk
            ? `Отримано базові дані: U=${this.bmsData.totalVoltage}V, I=${this.bmsData.current}A`
            : `Received basic info: U=${this.bmsData.totalVoltage}V, I=${this.bmsData.current}A`
        );
      } else if (cmd === JBD_COMMANDS.READ_CELL_VOLTAGES) {
        this.addLog(
          'rx',
          'DD 04 00 20 0C F3 0C F5 0C F2 0C F8 0C F1 0C F4 0C F7 0C F0 0C F6 0C F3 0C F5 0C F2 0C F4 0C F1 0C F8 0C F5 AB C4 77',
          uk
            ? `Отримано напруги ${this.bmsData.cellCount} осередків`
            : `Received voltages for ${this.bmsData.cellCount} cells`
        );
      } else if (cmd === JBD_COMMANDS.READ_HARDWARE_NAME) {
        this.addLog(
          'rx',
          'DD 05 00 0C 4A 42 44 2D 53 50 31 36 53 30 30 31 BC D2 77',
          `${uk ? "Ім'я BMS" : 'BMS Name'}: ${this.bmsData.hardwareName}`
        );
      }
    }, 150);
  }

  private triggerNotification(item: Omit<AlertNotificationItem, 'id' | 'timestamp' | 'isoTime' | 'isRead'>) {
    // Never fire threshold alerts, sounds, or browser notifications without live valid telemetry
    if (!this.hasLiveValidTelemetry()) {
      return;
    }

    const now = Date.now();
    const cooldownKey = `${item.paramKey}_${item.severity}_${item.title}`;
    const lastTime = this.lastAlertTimeMap.get(cooldownKey) || 0;

    // Cooldown of 15 seconds per unique alert rule
    if (now - lastTime < 15000) {
      return;
    }
    this.lastAlertTimeMap.set(cooldownKey, now);

    const locale = langManager.lang === 'uk' ? 'uk-UA' : 'en-GB';
    const fullItem: AlertNotificationItem = {
      ...item,
      id: Math.random().toString(36).substring(2, 9),
      timestamp: new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      isoTime: new Date().toISOString(),
      isRead: false,
      origin: 'live',
      isStale: false,
    };

    this.notifications = this.pruneNotifications([fullItem, ...this.notifications]);
    this.activeToastAlert = fullItem;

    this.persistNotifications();

    // Play Synthesized Audio Sound
    if (this.thresholds.soundEnabled) {
      if (item.severity === 'danger') {
        playDangerAlarm();
      } else {
        playWarningBeep();
      }
    }

    // Trigger Browser Notification if allowed
    if (
      this.thresholds.browserNotificationsEnabled &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification(fullItem.title, {
          body: fullItem.message,
        });
      } catch (e) {}
    }

    this.notify();
  }

  public pushCurrentLimitAlert(item: CurrentLimitAlertPayload) {
    if (this.isSimulationMode) return;
    const locale = langManager.lang === 'uk' ? 'uk-UA' : 'en-GB';
    const fullItem: AlertNotificationItem = {
      id: `cur-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      isoTime: new Date().toISOString(),
      paramKey: 'current',
      title: item.title,
      message: item.message,
      currentValue: item.currentValue,
      thresholdValue: item.thresholdValue,
      unit: item.unit,
      severity: item.severity,
      isRead: false,
      origin: 'live',
      isStale: false,
    };

    this.notifications = this.pruneNotifications([fullItem, ...this.notifications]);
    this.activeToastAlert = fullItem;

    this.persistNotifications();

    if (this.thresholds.soundEnabled) {
      if (item.severity === 'danger') {
        playDangerAlarm();
      } else {
        playWarningBeep();
      }
    }

    if (
      this.thresholds.browserNotificationsEnabled &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification(fullItem.title, { body: fullItem.message });
      } catch (e) {}
    }

    this.notify();
  }

  public checkNotificationThresholds() {
    if (!this.hasLiveValidTelemetry()) return;
    const d = this.bmsData;
    const t = this.thresholds;
    const uk = langManager.lang === 'uk';

    // 1. SOC Thresholds
    if (t.socEnabled) {
      if (d.soc <= t.socCriticalLow) {
        this.triggerNotification({
          paramKey: 'soc',
          title: uk ? 'Критично низький рівень заряду (SOC)!' : 'Critically Low Charge Level (SOC)!',
          message: uk
            ? `Рівень заряду знизився до ${d.soc}%. Поріг: ${t.socCriticalLow}%. Необхідна термінова зарядка!`
            : `State of charge dropped to ${d.soc}%. Threshold: ${t.socCriticalLow}%. Urgent charging required!`,
          currentValue: `${d.soc}%`,
          thresholdValue: `${t.socCriticalLow}%`,
          unit: '%',
          severity: 'danger',
        });
      } else if (d.soc <= t.socLow) {
        this.triggerNotification({
          paramKey: 'soc',
          title: uk ? 'Низький рівень заряду (SOC)' : 'Low Charge Level (SOC)',
          message: uk
            ? `Рівень заряду акумулятора ${d.soc}%. Поріг: ${t.socLow}%.`
            : `Battery state of charge is ${d.soc}%. Threshold: ${t.socLow}%.`,
          currentValue: `${d.soc}%`,
          thresholdValue: `${t.socLow}%`,
          unit: '%',
          severity: 'warning',
        });
      } else if (d.soc >= t.socHigh && d.current > 0.5) {
        this.triggerNotification({
          paramKey: 'soc',
          title: uk ? 'Акумулятор повністю заряджено' : 'Battery Fully Charged',
          message: uk
            ? `Заряд досяг ${d.soc}%. Поріг: ${t.socHigh}%.`
            : `Charge reached ${d.soc}%. Threshold: ${t.socHigh}%.`,
          currentValue: `${d.soc}%`,
          thresholdValue: `${t.socHigh}%`,
          unit: '%',
          severity: 'info',
        });
      }
    }

    // 2. Temperature Thresholds
    if (t.tempEnabled && d.temperatures && d.temperatures.length > 0) {
      const validTemps = d.temperatures.filter((v) => Number.isFinite(v) && v > -100 && v < 140);
      if (validTemps.length > 0) {
        const maxTemp = Math.max(...validTemps);
        const minTemp = Math.min(...validTemps);

      if (maxTemp >= t.tempCriticalHigh) {
        this.triggerNotification({
          paramKey: 'temp',
          title: uk ? 'НЕБЕЗПЕКА: Критичний перегрів!' : 'DANGER: Critical Overtemperature!',
          message: uk
            ? `Температура батареї досягла ${maxTemp.toFixed(1)}°C! Критичний поріг: ${t.tempCriticalHigh}°C.`
            : `Battery temperature reached ${maxTemp.toFixed(1)}°C! Critical threshold: ${t.tempCriticalHigh}°C.`,
          currentValue: `${maxTemp.toFixed(1)}°C`,
          thresholdValue: `${t.tempCriticalHigh}°C`,
          unit: '°C',
          severity: 'danger',
        });
      } else if (maxTemp >= t.tempHigh) {
        this.triggerNotification({
          paramKey: 'temp',
          title: uk ? 'Попередження: Висока температура' : 'Warning: High Temperature',
          message: uk
            ? `Температура батареї підвищилася до ${maxTemp.toFixed(1)}°C. Поріг: ${t.tempHigh}°C.`
            : `Battery temperature rose to ${maxTemp.toFixed(1)}°C. Threshold: ${t.tempHigh}°C.`,
          currentValue: `${maxTemp.toFixed(1)}°C`,
          thresholdValue: `${t.tempHigh}°C`,
          unit: '°C',
          severity: 'warning',
        });
      } else if (minTemp <= t.tempLow) {
        this.triggerNotification({
          paramKey: 'temp',
          title: uk ? 'Попередження: Низька температура' : 'Warning: Low Temperature',
          message: uk
            ? `Температура батареї опустилася до ${minTemp.toFixed(1)}°C. Поріг: ${t.tempLow}°C.`
            : `Battery temperature dropped to ${minTemp.toFixed(1)}°C. Threshold: ${t.tempLow}°C.`,
          currentValue: `${minTemp.toFixed(1)}°C`,
          thresholdValue: `${t.tempLow}°C`,
          unit: '°C',
          severity: 'warning',
        });
      }
      }
    }

    // 3. Voltage Thresholds
    if (t.voltageEnabled) {
      if (d.totalVoltage <= t.voltageLow) {
        this.triggerNotification({
          paramKey: 'voltage',
          title: uk ? 'Критично низька напруга батареї' : 'Critically Low Battery Voltage',
          message: uk
            ? `Загальна напруга впала до ${d.totalVoltage.toFixed(2)}V! Поріг: ${t.voltageLow}V.`
            : `Total pack voltage dropped to ${d.totalVoltage.toFixed(2)}V! Threshold: ${t.voltageLow}V.`,
          currentValue: `${d.totalVoltage.toFixed(2)}V`,
          thresholdValue: `${t.voltageLow}V`,
          unit: 'V',
          severity: 'danger',
        });
      } else if (d.totalVoltage >= t.voltageHigh) {
        this.triggerNotification({
          paramKey: 'voltage',
          title: uk ? 'Перевищення максимальної напруги' : 'Maximum Voltage Exceeded',
          message: uk
            ? `Загальна напруга досягла ${d.totalVoltage.toFixed(2)}V! Поріг: ${t.voltageHigh}V.`
            : `Total pack voltage reached ${d.totalVoltage.toFixed(2)}V! Threshold: ${t.voltageHigh}V.`,
          currentValue: `${d.totalVoltage.toFixed(2)}V`,
          thresholdValue: `${t.voltageHigh}V`,
          unit: 'V',
          severity: 'warning',
        });
      }
    }

    // 4. Current Thresholds
    if (t.currentEnabled) {
      if (-d.current >= t.currentDischargeMax) {
        this.triggerNotification({
          paramKey: 'current',
          title: uk ? 'Перевищення струму розряду!' : 'Discharge Current Exceeded!',
          message: uk
            ? `Струм розряду досяг ${Math.abs(d.current).toFixed(1)}A! Поріг: ${t.currentDischargeMax}A.`
            : `Discharge current reached ${Math.abs(d.current).toFixed(1)}A! Threshold: ${t.currentDischargeMax}A.`,
          currentValue: `${Math.abs(d.current).toFixed(1)}A`,
          thresholdValue: `${t.currentDischargeMax}A`,
          unit: 'A',
          severity: 'danger',
        });
      } else if (d.current >= t.currentChargeMax) {
        this.triggerNotification({
          paramKey: 'current',
          title: uk ? 'Перевищення струму заряду' : 'Charge Current Exceeded',
          message: uk
            ? `Струм заряду досяг ${d.current.toFixed(1)}A. Поріг: ${t.currentChargeMax}A.`
            : `Charge current reached ${d.current.toFixed(1)}A. Threshold: ${t.currentChargeMax}A.`,
          currentValue: `${d.current.toFixed(1)}A`,
          thresholdValue: `${t.currentChargeMax}A`,
          unit: 'A',
          severity: 'warning',
        });
      }
    }

    // 5. Delta Voltage (Imbalance)
    if (t.deltaEnabled && d.deltaVoltage >= t.deltaVoltageMax) {
      this.triggerNotification({
        paramKey: 'delta',
        title: uk ? 'Високий розбаланс осередків (ΔV)' : 'High Cell Imbalance (ΔV)',
        message: uk
          ? `Різниця напруг осередків досягла ${d.deltaVoltage} мВ! Поріг: ${t.deltaVoltageMax} мВ.`
          : `Cell voltage delta reached ${d.deltaVoltage} mV! Threshold: ${t.deltaVoltageMax} mV.`,
        currentValue: `${d.deltaVoltage}mV`,
        thresholdValue: `${t.deltaVoltageMax}mV`,
        unit: 'mV',
        severity: 'warning',
      });
    }
  }

  private recordTelemetryPoint() {
    const now = new Date();
    const locale = langManager.lang === 'uk' ? 'uk-UA' : 'en-GB';
    const timeStr = now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const dateStr = now.toLocaleString(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

    const temps = (this.bmsData.temperatures || []).slice(0, 6);
    const point: TelemetryHistoryPoint = {
      timestamp: now.getTime(),
      time: timeStr,
      dateStr,
      voltage: this.bmsData.totalVoltage,
      current: this.bmsData.current,
      soc: this.bmsData.soc,
      power: this.bmsData.power,
      temp1: temps[0] ?? 0,
      temp2: temps[1] ?? 0,
      temps,
      minCell: this.bmsData.minCellVoltage,
      maxCell: this.bmsData.maxCellVoltage,
      delta: this.bmsData.deltaVoltage,
    };

    this.history = this.pruneHistory([...this.history, point]);

    if (!this.isSimulationMode) {
      this.persistHistory();
    }

    // Evaluate notification thresholds
    this.checkNotificationThresholds();
  }

  /**
   * Apply Chemistry Profile to BMS Parameters & Current Data
   */
  public applyChemistryPreset(chemistry: 'LiFePO4' | 'Li-ion' | 'LTO', cellCount: number) {
    const preset = getChemistryPresetParams(chemistry, cellCount);
    const covp = Math.round((preset.cellOverVoltage || 3.65) * 1000);
    const covp_rel = Math.round((preset.cellOverVoltageRelease || 3.55) * 1000);
    const cuvp = Math.round((preset.cellUnderVoltage || 2.5) * 1000);
    const cuvp_rel = Math.round((preset.cellUnderVoltageRelease || 2.8) * 1000);
    const povp = Math.round((preset.packOverVoltage || covp * cellCount / 1000) * 100);
    const povp_rel = Math.round((covp_rel * cellCount / 1000) * 100);
    const puvp = Math.round((preset.packUnderVoltage || cuvp * cellCount / 1000) * 100);
    const puvp_rel = Math.round((cuvp_rel * cellCount / 1000) * 100);
    const bal_start = Math.round((preset.balanceStartVoltage || 3.4) * 1000);

    this.parameters = {
      ...this.parameters,
      ...preset,
      chemistry,
      cellCount,
      cell_cnt: cellCount,
      covp,
      covp_rel,
      cuvp,
      cuvp_rel,
      povp,
      povp_rel,
      puvp,
      puvp_rel,
      bal_start,
      bal_window: preset.balanceDeltaVoltage || 15,
      chgot: preset.chargeHighTemp ?? 55,
      chgut: preset.chargeLowTemp ?? 0,
      dsgot: preset.dischargeHighTemp ?? 65,
      dsgut: preset.dischargeLowTemp ?? -20,
    } as BmsParameters;

    this.hasLoadedEeprom = true;
    this.bmsData = {
      ...this.bmsData,
      chem: chemistry.toLowerCase(),
      covpMv: covp,
      cuvpMv: cuvp,
    };

    if (this.isSimulationMode) {
      this.bmsData = createMockBmsData(cellCount, chemistry);
    }
    this.notify();

    this.addLog(
      'info',
      '',
      langManager.lang === 'uk'
        ? `Застосовано профіль хімії ${chemistry} (${cellCount}S)`
        : `Applied chemistry profile ${chemistry} (${cellCount}S)`
    );
  }

  public applyExternalEepromCurve(regsOrParams: Record<string, any>) {
    if (this.connectionState === 'connected' && !this.isSimulationMode) {
      return;
    }
    const curve = extractSocCurveFromParams(regsOrParams);
    if (isValidSocCurve(curve)) {
      this.bmsData = {
        ...this.bmsData,
        socCurveMv: curve,
        socCurveRead: true,
      };
      this.notify();
    }
  }

  /**
   * One-shot read-only EEPROM query on direct Web BLE connect / long-absence reconnect:
   * fetches COVP (0x24), CUVP (0x26), END_OF_VOLTAGE (0x13), and CAP_10..CAP_100.
   */
  public async readEepromMetaAndCurve(): Promise<void> {
    if (this.isSimulationMode || !this.writeChar || this.connectionState !== 'connected' || this.isEepromBusy) {
      return;
    }
    const uk = langManager.lang === 'uk';
    this.isEepromBusy = true;
    try {
      await this.enterFactoryMode();
      const readSafe = async (reg: number, fallback = 0): Promise<number> => {
        try {
          return await this.readEEPROMReg(reg);
        } catch {
          return fallback;
        }
      };

      const covp = await readSafe(EEPROM_REGS.COVP);
      const cuvp = await readSafe(EEPROM_REGS.CUVP);
      const end_of_voltage = await readSafe(EEPROM_REGS.END_OF_VOLTAGE);
      const cap_10 = await readSafe(EEPROM_REGS.CAP_10);
      const cap_20 = await readSafe(EEPROM_REGS.CAP_20);
      const cap_30 = await readSafe(EEPROM_REGS.CAP_30);
      const cap_40 = await readSafe(EEPROM_REGS.CAP_40);
      const cap_50 = await readSafe(EEPROM_REGS.CAP_50);
      const cap_60 = await readSafe(EEPROM_REGS.CAP_60);
      const cap_70 = await readSafe(EEPROM_REGS.CAP_70);
      const cap_80 = await readSafe(EEPROM_REGS.CAP_80);
      const cap_90 = await readSafe(EEPROM_REGS.CAP_90);
      const cap_100 = await readSafe(EEPROM_REGS.CAP_100);

      const curve = extractSocCurveFromParams({
        end_of_voltage,
        cap_10,
        cap_20,
        cap_30,
        cap_40,
        cap_50,
        cap_60,
        cap_70,
        cap_80,
        cap_90,
        cap_100,
      });
      const curveValid = isValidSocCurve(curve);

      const p: BmsParameters = {
        ...this.parameters,
        ...(covp > 0 ? { covp, cellOverVoltage: covp / 1000 } : {}),
        ...(cuvp > 0 ? { cuvp, cellUnderVoltage: cuvp / 1000 } : {}),
        end_of_voltage: end_of_voltage || this.parameters.end_of_voltage,
        cap_10,
        cap_20,
        cap_30,
        cap_40,
        cap_50,
        cap_60,
        cap_70,
        cap_80,
        cap_90,
        cap_100,
      };
      if (covp >= 3950) p.chemistry = 'Li-ion';
      else if (covp >= 3350 && covp <= 3850) p.chemistry = 'LiFePO4';
      else if (covp > 0 && covp <= 3000) p.chemistry = 'LTO';
      this.parameters = p;

      this.bmsData = {
        ...this.bmsData,
        covpMv: covp > 0 ? covp : this.bmsData.covpMv,
        cuvpMv: cuvp > 0 ? cuvp : this.bmsData.cuvpMv,
        chem:
          p.chemistry && p.chemistry !== 'Custom' && p.chemistry !== 'unknown'
            ? p.chemistry.toLowerCase()
            : this.bmsData.chem,
        socCurveMv: curveValid ? curve : this.bmsData.socCurveMv,
        socCurveRead: curveValid || Boolean(this.bmsData.socCurveRead),
      };
      if (curveValid) {
        this.eepromCurveInitialReadDone = true;
      }
      this.addLog(
        'rx',
        '',
        uk
          ? `Зчитано криву заряду EEPROM BMS (${curveValid ? 'OK' : 'порожня/неповна'})`
          : `Read BMS EEPROM SoC curve (${curveValid ? 'OK' : 'incomplete'})`
      );
      this.notify();
    } catch (e: any) {
      this.addLog(
        'error',
        '',
        uk
          ? `Не вдалося зчитати криву EEPROM BMS: ${e?.message || e}`
          : `Failed to read BMS EEPROM SoC curve: ${e?.message || e}`
      );
    } finally {
      await this.exitFactoryModeWithoutSave();
      this.isEepromBusy = false;
    }
  }

  /**
   * Read ALL 52 EEPROM configuration registers + 11 error counters (0xAA)
   * Supports Mode A (ESP32 HTTP GET /api/bms/eeprom) and Mode B (Direct BLE Factory Mode)
   */
  public async readAllEEPROM(): Promise<BmsParameters> {
    const uk = langManager.lang === 'uk';
    // Mode A: ESP32 Wi-Fi HTTP / MQTT Cloud
    if (esp32WifiService.isConnected()) {
      const baseUrl = esp32WifiService.getBaseUrl();
      const nodeId = esp32WifiService.selectedNodeId;
      this.addLog(
        'tx',
        `GET ${baseUrl}/api/bms/eeprom?node=${nodeId}`,
        uk
          ? `Зчитування 52 регістрів EEPROM батареї #${nodeId} через ESP32`
          : `Reading 52 EEPROM registers for battery #${nodeId} via ESP32`
      );
      const res = await fetch(`${baseUrl}/api/bms/eeprom?node=${nodeId}`, {
        headers: esp32WifiService.getHeaders(),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      this.mergeRawEepromIntoParameters(data);
      const chgA = typeof data.chgoc === 'number' && data.chgoc > 0 ? data.chgoc / 100 : null;
      const dsgA = typeof data.dsgoc === 'number' && data.dsgoc > 0 ? data.dsgoc / 100 : null;
      if (chgA !== null || dsgA !== null) {
        currentLimits.recordBmsProtectionLimits(nodeId, chgA, dsgA);
      }
      this.addLog(
        'rx',
        `200 OK (/api/bms/eeprom?node=${nodeId})`,
        uk
          ? `Успішно зчитано 52 регістри EEPROM та лічильники аварій 0xAA для батареї #${nodeId}`
          : `Successfully read 52 EEPROM registers and 0xAA error counters for battery #${nodeId}`
      );
      this.notify();
      return this.parameters;
    }

    // Simulation Mode
    if (this.isSimulationMode) {
      await new Promise((r) => setTimeout(r, 400));
      this.parameters = {
        ...this.parameters,
        error_counts_obj: {
          sc_err_cnt: 0,
          chgoc_err_cnt: 1,
          dsgoc_err_cnt: 2,
          covp_err_cnt: 3,
          cuvp_err_cnt: 1,
          chgot_err_cnt: 0,
          chgut_err_cnt: 0,
          dsgot_err_cnt: 0,
          dsgut_err_cnt: 0,
          povp_err_cnt: 0,
          puvp_err_cnt: 0,
        },
      };
      this.addLog(
        'rx',
        'SIM EEPROM (52 regs + 0xAA)',
        uk
          ? 'Зчитано симульовану карту 52 регістрів EEPROM та 0xAA'
          : 'Read simulated 52 EEPROM registers map and 0xAA counters'
      );
      this.notify();
      return this.parameters;
    }

    // Mode B: Direct BLE
    if (!this.writeChar || this.connectionState !== 'connected') {
      throw new Error(
        uk
          ? 'Немає підключення до BMS (ні через BLE, ні через ESP32 Wi-Fi)'
          : 'Not connected to BMS (neither via BLE nor ESP32 Wi-Fi)'
      );
    }

    this.isEepromBusy = true;
    const raw: Record<string, any> = {};

    try {
      await this.enterFactoryMode();

      const readSafe = async (reg: number, fallback = 0): Promise<number> => {
        try {
          return await this.readEEPROMReg(reg);
        } catch {
          return fallback;
        }
      };

      // 1. Capacity & 11-point SoC Curve
      raw.design_cap = await readSafe(EEPROM_REGS.DESIGN_CAP);
      raw.cycle_cap = await readSafe(EEPROM_REGS.CYCLE_CAP);
      raw.full_voltage = await readSafe(EEPROM_REGS.FULL_VOLTAGE);
      raw.end_of_voltage = await readSafe(EEPROM_REGS.END_OF_VOLTAGE);
      raw.dsg_rate = await readSafe(EEPROM_REGS.DSG_RATE);
      raw.cap_100 = await readSafe(EEPROM_REGS.CAP_100);
      raw.cap_90 = await readSafe(EEPROM_REGS.CAP_90);
      raw.cap_80 = await readSafe(EEPROM_REGS.CAP_80);
      raw.cap_70 = await readSafe(EEPROM_REGS.CAP_70);
      raw.cap_60 = await readSafe(EEPROM_REGS.CAP_60);
      raw.cap_50 = await readSafe(EEPROM_REGS.CAP_50);
      raw.cap_40 = await readSafe(EEPROM_REGS.CAP_40);
      raw.cap_30 = await readSafe(EEPROM_REGS.CAP_30);
      raw.cap_20 = await readSafe(EEPROM_REGS.CAP_20);
      raw.cap_10 = await readSafe(EEPROM_REGS.CAP_10);

      // 2. Factory data & cycle counter
      raw.mfg_date = await readSafe(EEPROM_REGS.MFG_DATE);
      raw.serial_num = await readSafe(EEPROM_REGS.SERIAL_NUM);
      raw.cycle_cnt = await readSafe(EEPROM_REGS.CYCLE_CNT);

      // 3. Read 11 Error Counters from 0xAA
      try {
        await new Promise((r) => setTimeout(r, 40));
        const errFrame = await this.sendAndWait(
          buildReadRequest(EEPROM_REGS.ERROR_CNTS),
          EEPROM_REGS.ERROR_CNTS,
          uk ? 'Читання лічильників аварій (0xAA)' : 'Reading error counters (0xAA)',
          550
        );
        if (errFrame.length >= 29 && errFrame[2] === 0x00) {
          const dv = new DataView(errFrame.buffer, errFrame.byteOffset + 4, 22);
          raw.error_counts_obj = {
            sc_err_cnt: dv.getUint16(0, false),
            chgoc_err_cnt: dv.getUint16(2, false),
            dsgoc_err_cnt: dv.getUint16(4, false),
            covp_err_cnt: dv.getUint16(6, false),
            cuvp_err_cnt: dv.getUint16(8, false),
            chgot_err_cnt: dv.getUint16(10, false),
            chgut_err_cnt: dv.getUint16(12, false),
            dsgot_err_cnt: dv.getUint16(14, false),
            dsgut_err_cnt: dv.getUint16(16, false),
            povp_err_cnt: dv.getUint16(18, false),
            puvp_err_cnt: dv.getUint16(20, false),
          };
        }
      } catch {
        // Optional on older firmware
      }

      // 4. Temperatures (0.1 K -> °C)
      const readTemp = async (reg: number) => {
        const k = await readSafe(reg, 2731);
        return Math.round(((k - 2731) / 10) * 10) / 10;
      };
      raw.chgot = await readTemp(EEPROM_REGS.CHGOT);
      raw.chgot_rel = await readTemp(EEPROM_REGS.CHGOT_REL);
      raw.chgut = await readTemp(EEPROM_REGS.CHGUT);
      raw.chgut_rel = await readTemp(EEPROM_REGS.CHGUT_REL);
      raw.dsgot = await readTemp(EEPROM_REGS.DSGOT);
      raw.dsgot_rel = await readTemp(EEPROM_REGS.DSGOT_REL);
      raw.dsgut = await readTemp(EEPROM_REGS.DSGUT);
      raw.dsgut_rel = await readTemp(EEPROM_REGS.DSGUT_REL);

      // 5. Pack & Cell Voltages & 2nd HW Level
      raw.povp = await readSafe(EEPROM_REGS.POVP);
      raw.povp_rel = await readSafe(EEPROM_REGS.POVP_REL);
      raw.puvp = await readSafe(EEPROM_REGS.PUVP);
      raw.puvp_rel = await readSafe(EEPROM_REGS.PUVP_REL);
      raw.covp = await readSafe(EEPROM_REGS.COVP);
      raw.covp_rel = await readSafe(EEPROM_REGS.COVP_REL);
      raw.cuvp = await readSafe(EEPROM_REGS.CUVP);
      raw.cuvp_rel = await readSafe(EEPROM_REGS.CUVP_REL);
      raw.covp_high = await readSafe(EEPROM_REGS.COVP_HIGH);
      raw.cuvp_high = await readSafe(EEPROM_REGS.CUVP_HIGH);
      raw.sc_dsgoc2 = await readSafe(EEPROM_REGS.SC_DSGOC2);
      raw.cxvp_high_delay_sc_rel = await readSafe(EEPROM_REGS.CXVP_HIGH_DELAY_SC_REL);

      // 6. Current limits & Shunt
      raw.chgoc = await readSafe(EEPROM_REGS.CHGOC);
      raw.dsgoc = await readSafe(EEPROM_REGS.DSGOC);
      raw.shunt_res = await readSafe(EEPROM_REGS.SHUNT_RES);

      // 7. Balancer & Configuration
      raw.bal_start = await readSafe(EEPROM_REGS.BAL_START);
      raw.bal_window = await readSafe(EEPROM_REGS.BAL_WINDOW);
      raw.func_config = await readSafe(EEPROM_REGS.FUNC_CONFIG);
      raw.ntc_config = await readSafe(EEPROM_REGS.NTC_CONFIG);
      raw.cell_cnt = await readSafe(EEPROM_REGS.CELL_CNT);
      raw.fet_ctrl = await readSafe(EEPROM_REGS.FET_CTRL);
      raw.led_timer = await readSafe(EEPROM_REGS.LED_TIMER);

      // 8. Packed Delays (0x3A - 0x3F)
      const unpackDelays = async (reg: number, keyHi: string, keyLo: string) => {
        const packed = await readSafe(reg, 0);
        raw[keyHi] = (packed >> 8) & 0xFF;
        raw[keyLo] = packed & 0xFF;
      };
      await unpackDelays(EEPROM_REGS.CHG_T_DELAYS, 'chgot_delay', 'chgut_delay');
      await unpackDelays(EEPROM_REGS.DSG_T_DELAYS, 'dsgot_delay', 'dsgut_delay');
      await unpackDelays(EEPROM_REGS.PACK_V_DELAYS, 'povp_delay', 'puvp_delay');
      await unpackDelays(EEPROM_REGS.CELL_V_DELAYS, 'covp_delay', 'cuvp_delay');
      await unpackDelays(EEPROM_REGS.CHGOC_DELAYS, 'chgoc_delay', 'chgoc_rel');
      await unpackDelays(EEPROM_REGS.DSGOC_DELAYS, 'dsgoc_delay', 'dsgoc_rel');

      this.mergeRawEepromIntoParameters(raw);
      const chgA = typeof raw.chgoc === 'number' && raw.chgoc > 0 ? raw.chgoc / 100 : null;
      const dsgA = typeof raw.dsgoc === 'number' && raw.dsgoc > 0 ? raw.dsgoc / 100 : null;
      if (!this.isSimulationMode && (chgA !== null || dsgA !== null)) {
        currentLimits.recordBmsProtectionLimits(1, chgA, dsgA);
      }
      this.addLog(
        'info',
        '',
        uk
          ? 'Успішно зчитано всі 52 регістри EEPROM + лічильники аварій 0xAA по BLE'
          : 'Successfully read all 52 EEPROM registers + 0xAA error counters over BLE'
      );
      this.notify();
      return this.parameters;
    } finally {
      await this.exitFactoryModeWithoutSave();
      this.isEepromBusy = false;
    }
  }

  private mergeRawEepromIntoParameters(data: Record<string, any>) {
    const p: BmsParameters = {
      ...this.parameters,
      ...data,
      error_counts_obj: data.error_counts_obj
        ? { ...DEFAULT_ERROR_COUNTS, ...data.error_counts_obj }
        : this.parameters.error_counts_obj,
    };

    // Keep legacy convenience fields in sync
    p.cellCount = p.cell_cnt || p.cellCount;
    p.nominalCapacity = Math.round((p.design_cap / 100) * 100) / 100;
    p.cellOverVoltage = p.covp / 1000;
    p.cellOverVoltageRelease = p.covp_rel / 1000;
    p.cellUnderVoltage = p.cuvp / 1000;
    p.cellUnderVoltageRelease = p.cuvp_rel / 1000;
    p.packOverVoltage = p.povp / 100;
    p.packUnderVoltage = p.puvp / 100;
    p.chargeOverCurrent = p.chgoc / 100;
    p.dischargeOverCurrent = p.dsgoc / 100;
    p.chargeHighTemp = p.chgot;
    p.chargeLowTemp = p.chgut;
    p.dischargeHighTemp = p.dsgot;
    p.dischargeLowTemp = p.dsgut;
    p.balanceStartVoltage = p.bal_start / 1000;
    p.balanceDeltaVoltage = p.bal_window;
    p.balanceOnlyCharging = (p.func_config & 0x08) !== 0;

    const covpMv = Number(p.covp || 0);
    const cuvpMv = Number(p.cuvp || 0);
    if (covpMv >= 3950) p.chemistry = 'Li-ion';
    else if (covpMv >= 3350 && covpMv <= 3850) p.chemistry = 'LiFePO4';
    else if (covpMv > 0 && covpMv <= 3000) p.chemistry = 'LTO';
    else if (!data.chemistry) p.chemistry = 'unknown';

    this.hasLoadedEeprom = true;
    this.parameters = p;
    const socCurve = extractSocCurveFromParams(p);
    const socCurveValid = isValidSocCurve(socCurve);
    if (socCurveValid) {
      this.eepromCurveInitialReadDone = true;
    }
    this.bmsData = {
      ...this.bmsData,
      covpMv: covpMv > 0 ? covpMv : this.bmsData.covpMv,
      cuvpMv: cuvpMv > 0 ? cuvpMv : this.bmsData.cuvpMv,
      chem:
        p.chemistry && p.chemistry !== 'Custom'
          ? p.chemistry.toLowerCase()
          : this.bmsData.chem,
      socCurveMv: socCurveValid ? socCurve : this.bmsData.socCurveMv,
      socCurveRead: socCurveValid || Boolean(this.bmsData.socCurveRead),
    };
  }

  /**
   * Save Parameter Changes to BMS EEPROM (Supports Mode A: ESP32 HTTP & Mode B: Direct BLE)
   */
  public async saveParameters(newParams: BmsParameters): Promise<void> {
    const uk = langManager.lang === 'uk';
    // Validation matching web_server.h
    if (newParams.covp < 2500 || newParams.covp > 4500) {
      throw new Error(uk ? 'COVP має бути в межах 2500 – 4500 мВ' : 'COVP must be within 2500 – 4500 mV');
    }
    if (newParams.cuvp < 2000 || newParams.cuvp > 3500) {
      throw new Error(uk ? 'CUVP має бути в межах 2000 – 3500 мВ' : 'CUVP must be within 2000 – 3500 mV');
    }
    if (newParams.covp <= newParams.covp_rel) {
      throw new Error(uk ? 'COVP має бути більшим за відновлення COVP' : 'COVP must be greater than COVP release');
    }
    if (newParams.cuvp >= newParams.cuvp_rel) {
      throw new Error(uk ? 'CUVP має бути меншим за відновлення CUVP' : 'CUVP must be less than CUVP release');
    }
    if (newParams.povp <= newParams.povp_rel) {
      throw new Error(uk ? 'POVP має бути більшим за відновлення POVP' : 'POVP must be greater than POVP release');
    }
    if (newParams.puvp >= newParams.puvp_rel) {
      throw new Error(uk ? 'PUVP має бути меншим за відновлення PUVP' : 'PUVP must be less than PUVP release');
    }
    if (newParams.cell_cnt < 3 || newParams.cell_cnt > 32) {
      throw new Error(uk ? 'Кількість комірок має бути від 3 до 32' : 'Cell count must be between 3 and 32');
    }

    this.mergeRawEepromIntoParameters(newParams);

    const payload = {
      design_cap: newParams.design_cap,
      cycle_cap: newParams.cycle_cap,
      full_voltage: newParams.full_voltage,
      end_of_voltage: newParams.end_of_voltage,
      dsg_rate: newParams.dsg_rate,
      cap_100: newParams.cap_100,
      cap_90: newParams.cap_90,
      cap_80: newParams.cap_80,
      cap_70: newParams.cap_70,
      cap_60: newParams.cap_60,
      cap_50: newParams.cap_50,
      cap_40: newParams.cap_40,
      cap_30: newParams.cap_30,
      cap_20: newParams.cap_20,
      cap_10: newParams.cap_10,
      cycle_cnt: newParams.cycle_cnt,
      chgot: newParams.chgot,
      chgot_rel: newParams.chgot_rel,
      chgot_delay: newParams.chgot_delay,
      chgut: newParams.chgut,
      chgut_rel: newParams.chgut_rel,
      chgut_delay: newParams.chgut_delay,
      dsgot: newParams.dsgot,
      dsgot_rel: newParams.dsgot_rel,
      dsgot_delay: newParams.dsgot_delay,
      dsgut: newParams.dsgut,
      dsgut_rel: newParams.dsgut_rel,
      dsgut_delay: newParams.dsgut_delay,
      povp: newParams.povp,
      povp_rel: newParams.povp_rel,
      povp_delay: newParams.povp_delay,
      puvp: newParams.puvp,
      puvp_rel: newParams.puvp_rel,
      puvp_delay: newParams.puvp_delay,
      covp: newParams.covp,
      covp_rel: newParams.covp_rel,
      covp_delay: newParams.covp_delay,
      cuvp: newParams.cuvp,
      cuvp_rel: newParams.cuvp_rel,
      cuvp_delay: newParams.cuvp_delay,
      covp_high: newParams.covp_high,
      cuvp_high: newParams.cuvp_high,
      cxvp_high_delay_sc_rel: newParams.cxvp_high_delay_sc_rel,
      chgoc: newParams.chgoc,
      chgoc_delay: newParams.chgoc_delay,
      chgoc_rel: newParams.chgoc_rel,
      dsgoc: newParams.dsgoc,
      dsgoc_delay: newParams.dsgoc_delay,
      dsgoc_rel: newParams.dsgoc_rel,
      sc_dsgoc2: newParams.sc_dsgoc2,
      shunt_res: newParams.shunt_res,
      bal_start: newParams.bal_start,
      bal_window: newParams.bal_window,
      func_config: newParams.func_config,
      ntc_config: newParams.ntc_config,
      cell_cnt: newParams.cell_cnt,
      fet_ctrl: newParams.fet_ctrl,
      led_timer: newParams.led_timer,
    };

    // Mode A: ESP32 Wi-Fi HTTP / MQTT Cloud
    if (esp32WifiService.isConnected()) {
      const baseUrl = esp32WifiService.getBaseUrl();
      const nodeId = esp32WifiService.selectedNodeId;
      this.addLog(
        'tx',
        `POST ${baseUrl}/api/bms/eeprom?node=${nodeId}`,
        uk
          ? `Запис 52 регістрів EEPROM батареї #${nodeId} через ESP32`
          : `Writing 52 EEPROM registers for battery #${nodeId} via ESP32`
      );
      const res = await fetch(`${baseUrl}/api/bms/eeprom?node=${nodeId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...esp32WifiService.getHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      esp32WifiService.applyEepromCurveForNode(nodeId, payload);
      this.addLog(
        'rx',
        `200 OK (/api/bms/eeprom?node=${nodeId})`,
        uk
          ? `Параметри успішно записані в EEPROM батареї #${nodeId} через ESP32!`
          : `Parameters successfully written to EEPROM of battery #${nodeId} via ESP32!`
      );
      this.notify();
      return;
    }

    // Simulation Mode
    if (this.isSimulationMode) {
      await new Promise((r) => setTimeout(r, 600));
      this.addLog(
        'rx',
        'DD 01 00 00 FF FF 77',
        uk ? 'Параметри EEPROM успішно збережено (Симуляція)!' : 'EEPROM parameters saved successfully (Simulation)!'
      );
      this.notify();
      return;
    }

    // Mode B: Direct BLE
    if (!this.writeChar || this.connectionState !== 'connected') {
      throw new Error(
        uk
          ? 'Немає підключення до BMS (ні через BLE, ні через ESP32 Wi-Fi)'
          : 'Not connected to BMS (neither via BLE nor ESP32 Wi-Fi)'
      );
    }

    this.isEepromBusy = true;
    let saved = false;

    try {
      await this.enterFactoryMode();

      const writeTemp = async (reg: number, celsius: number) => {
        const rawK = Math.round(celsius * 10 + 2731);
        await this.writeEEPROMReg(reg, rawK);
      };

      const writePackedDelays = async (reg: number, hiVal: number, loVal: number) => {
        const packed = ((hiVal & 0xFF) << 8) | (loVal & 0xFF);
        await this.writeEEPROMReg(reg, packed);
      };

      // 1. Capacity & 11-point SoC Curve
      await this.writeEEPROMReg(EEPROM_REGS.DESIGN_CAP, payload.design_cap);
      await this.writeEEPROMReg(EEPROM_REGS.CYCLE_CAP, payload.cycle_cap);
      await this.writeEEPROMReg(EEPROM_REGS.FULL_VOLTAGE, payload.full_voltage);
      await this.writeEEPROMReg(EEPROM_REGS.END_OF_VOLTAGE, payload.end_of_voltage);
      await this.writeEEPROMReg(EEPROM_REGS.DSG_RATE, payload.dsg_rate);

      // Write extended SoC curve (ignore unsupported regs on legacy boards)
      for (const [reg, val] of [
        [EEPROM_REGS.CAP_80, payload.cap_80],
        [EEPROM_REGS.CAP_60, payload.cap_60],
        [EEPROM_REGS.CAP_40, payload.cap_40],
        [EEPROM_REGS.CAP_20, payload.cap_20],
        [EEPROM_REGS.CAP_100, payload.cap_100],
        [EEPROM_REGS.CAP_90, payload.cap_90],
        [EEPROM_REGS.CAP_70, payload.cap_70],
        [EEPROM_REGS.CAP_50, payload.cap_50],
        [EEPROM_REGS.CAP_30, payload.cap_30],
        [EEPROM_REGS.CAP_10, payload.cap_10],
      ] as [number, number][]) {
        try {
          await this.writeEEPROMReg(reg, val);
        } catch (err: any) {
          if (String(err?.message).includes('0x80')) throw err;
        }
      }

      // 2. Counters
      await this.writeEEPROMReg(EEPROM_REGS.CYCLE_CNT, payload.cycle_cnt);

      // 3. Temperatures
      await writeTemp(EEPROM_REGS.CHGOT, payload.chgot);
      await writeTemp(EEPROM_REGS.CHGOT_REL, payload.chgot_rel);
      await writeTemp(EEPROM_REGS.CHGUT, payload.chgut);
      await writeTemp(EEPROM_REGS.CHGUT_REL, payload.chgut_rel);
      await writeTemp(EEPROM_REGS.DSGOT, payload.dsgot);
      await writeTemp(EEPROM_REGS.DSGOT_REL, payload.dsgot_rel);
      await writeTemp(EEPROM_REGS.DSGUT, payload.dsgut);
      await writeTemp(EEPROM_REGS.DSGUT_REL, payload.dsgut_rel);

      // 4. Voltages & 2nd HW Level
      await this.writeEEPROMReg(EEPROM_REGS.POVP, payload.povp);
      await this.writeEEPROMReg(EEPROM_REGS.POVP_REL, payload.povp_rel);
      await this.writeEEPROMReg(EEPROM_REGS.PUVP, payload.puvp);
      await this.writeEEPROMReg(EEPROM_REGS.PUVP_REL, payload.puvp_rel);
      await this.writeEEPROMReg(EEPROM_REGS.COVP, payload.covp);
      await this.writeEEPROMReg(EEPROM_REGS.COVP_REL, payload.covp_rel);
      await this.writeEEPROMReg(EEPROM_REGS.CUVP, payload.cuvp);
      await this.writeEEPROMReg(EEPROM_REGS.CUVP_REL, payload.cuvp_rel);
      await this.writeEEPROMReg(EEPROM_REGS.COVP_HIGH, payload.covp_high);
      await this.writeEEPROMReg(EEPROM_REGS.CUVP_HIGH, payload.cuvp_high);
      await this.writeEEPROMReg(EEPROM_REGS.SC_DSGOC2, payload.sc_dsgoc2);
      await this.writeEEPROMReg(EEPROM_REGS.CXVP_HIGH_DELAY_SC_REL, payload.cxvp_high_delay_sc_rel);

      // 5. Currents & Shunt
      await this.writeEEPROMReg(EEPROM_REGS.CHGOC, payload.chgoc);
      await this.writeEEPROMReg(EEPROM_REGS.DSGOC, payload.dsgoc);
      await this.writeEEPROMReg(EEPROM_REGS.SHUNT_RES, payload.shunt_res);

      // 6. Balancer & Config
      await this.writeEEPROMReg(EEPROM_REGS.BAL_START, payload.bal_start);
      await this.writeEEPROMReg(EEPROM_REGS.BAL_WINDOW, payload.bal_window);
      await this.writeEEPROMReg(EEPROM_REGS.FUNC_CONFIG, payload.func_config);
      await this.writeEEPROMReg(EEPROM_REGS.NTC_CONFIG, payload.ntc_config);
      await this.writeEEPROMReg(EEPROM_REGS.CELL_CNT, payload.cell_cnt);
      await this.writeEEPROMReg(EEPROM_REGS.FET_CTRL, payload.fet_ctrl);
      await this.writeEEPROMReg(EEPROM_REGS.LED_TIMER, payload.led_timer);

      // 7. Packed Delays
      await writePackedDelays(EEPROM_REGS.CHG_T_DELAYS, payload.chgot_delay, payload.chgut_delay);
      await writePackedDelays(EEPROM_REGS.DSG_T_DELAYS, payload.dsgot_delay, payload.dsgut_delay);
      await writePackedDelays(EEPROM_REGS.PACK_V_DELAYS, payload.povp_delay, payload.puvp_delay);
      await writePackedDelays(EEPROM_REGS.CELL_V_DELAYS, payload.covp_delay, payload.cuvp_delay);
      await writePackedDelays(EEPROM_REGS.CHGOC_DELAYS, payload.chgoc_delay, payload.chgoc_rel);
      await writePackedDelays(EEPROM_REGS.DSGOC_DELAYS, payload.dsgoc_delay, payload.dsgoc_rel);

      await new Promise((r) => setTimeout(r, 50));
      await this.exitFactoryModeSave();
      saved = true;
      this.addLog(
        'info',
        '',
        uk
          ? 'Всі параметри EEPROM успішно записані та збережені в BMS!'
          : 'All EEPROM parameters written and saved to BMS!'
      );
      this.notify();
    } finally {
      if (!saved) {
        await this.exitFactoryModeWithoutSave();
      }
      this.isEepromBusy = false;
    }
  }
}

// Global Singleton Instance
export const bleManager = new BmsBleManager();
