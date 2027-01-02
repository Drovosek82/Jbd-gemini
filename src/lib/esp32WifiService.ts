import { bleManager } from './bleManager';
import { langManager } from './i18n';
import { LS_KEYS, onStorageCategoryReset, safeGetItem, safeSetItem } from './storageManager';
import { otaAttemptHistory } from './otaAttemptHistory';
import { extractSocCurveFromParams, isValidSocCurve, parseSocCurveArray } from './batteryChemistry';

export interface MeshNodeInfo {
  id: number;
  name: string;
  online: boolean;
  boardOnline?: boolean;
  bmsConnected: boolean;
  lastSeenSec: number;
  lastReceivedAt?: number;
  voltage: number;
  current: number;
  soc: number;
  power: number;
  capacityRemaining: number;
  capacityTotal: number;
  cellCount?: number;
  fetStatus?: number;
  protectionStatus?: number;
  temperatures?: number[];
  cellVoltages?: number[];
  imageKey?: string;
  version?: string;
  chip?: string;
  ip?: string;
  mac?: string;
  bound?: boolean;
  boundMac?: string;
  hasHubBoundInfo?: boolean;
  nodeHubBound?: boolean;
  legacyAirBindUnsupported?: boolean;
  otaPaths?: { direct: boolean; mesh: boolean };
  otaDirectReason?: string;
  otaMeshReason?: string;
  local?: boolean;
  known?: boolean;
  bmsName?: string;
  limitA?: number;
  loadState?: number;
  chem?: string;
  covpMv?: number;
  cuvpMv?: number;
  socCurveMv?: number[];
  socCurveRead?: boolean;
  reserved?: boolean;
  reserveReason?: string;
}

export function formatShortMac(mac?: string): string {
  const s = (mac || '').trim().toUpperCase();
  if (!s) return '';
  const parts = s.split(':').filter(Boolean);
  return parts.length >= 3 ? parts.slice(-3).join(':') : s;
}

export function isDefaultBatteryName(name?: string): boolean {
  const s = (name || '').trim();
  if (!s) return true;
  if (/^JBD-BMS$/i.test(s)) return true;
  return /^(Node|Battery|Slot|Батарея|Акумулятор)[\s\-_]*\d+$/i.test(s);
}

export function isNodeKnown(n?: Partial<MeshNodeInfo> | null): boolean {
  if (!n) return false;
  if (typeof n.known === 'boolean') return n.known;
  if (n.online) return true;
  if (typeof n.lastSeenSec === 'number' && n.lastSeenSec < 999999) return true;
  if (!isDefaultBatteryName(n.name)) return true;
  return false;
}

export function isNodeVisibleInFleet(
  n?: Partial<MeshNodeInfo> | null,
  isHubBacked: boolean = true
): boolean {
  if (!n) return false;
  if (isHubBacked && !n.local && (n.id ?? 0) >= 2) {
    return (n.bound === true && isNodeKnown(n)) || n.reserved === true;
  }
  return isNodeKnown(n);
}

export function getBatteryDisplayName(
  id: number,
  userName?: string,
  bmsName?: string,
  uk: boolean = langManager.lang === 'uk'
): string {
  const u = (userName || '').trim();
  if (u && !isDefaultBatteryName(u)) return u;
  const b = (bmsName || '').trim();
  if (b) return b;
  return uk ? `Батарея ${id}` : `Battery ${id}`;
}

export function getBatterySubtitle(
  id: number,
  userName?: string,
  bmsName?: string,
  uk: boolean = langManager.lang === 'uk'
): string | null {
  const b = (bmsName || '').trim();
  if (!b) return null;
  const shown = getBatteryDisplayName(id, userName, bmsName, uk);
  return b === shown ? null : b;
}

export function formatLastSeen(sec: number, uk: boolean = langManager.lang === 'uk'): string {
  if (!Number.isFinite(sec) || sec < 0 || sec >= 999999) return '—';
  if (sec < 60) return uk ? `${Math.round(sec)} с тому` : `${Math.round(sec)}s ago`;
  if (sec < 3600) return uk ? `${Math.floor(sec / 60)} хв тому` : `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return uk ? `${Math.floor(sec / 3600)} год тому` : `${Math.floor(sec / 3600)}h ago`;
  return uk ? `${Math.floor(sec / 86400)} д тому` : `${Math.floor(sec / 86400)}d ago`;
}

export function formatBatteryCountLabel(
  total: number,
  online: number,
  uk: boolean = langManager.lang === 'uk'
): string {
  const n = Math.max(0, Math.floor(total));
  const m = Math.max(0, Math.floor(online));
  if (uk) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    let word = 'батарей';
    if (mod10 === 1 && mod100 !== 11) word = 'батарея';
    else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) word = 'батареї';
    return `${n} ${word} · ${m} онлайн`;
  }
  return `${n} ${n === 1 ? 'battery' : 'batteries'} · ${m} online`;
}

export interface IdConflict {
  mac: string;
  ageSec?: number;
}

export interface SlotConflict {
  nodeId: number;
  mac: string;
  ip?: string;
  name?: string;
  reason?: number;
  lastSeenSec?: number;
  lastReceivedAt?: number;
  count?: number;
  message?: string;
}

export function getNodeWebUrl(ip?: string): string | null {
  if (typeof ip !== 'string') return null;
  const trimmed = ip.trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(trimmed) || trimmed === '0.0.0.0') return null;
  const valid = trimmed.split('.').every((part) => {
    const num = Number(part);
    return Number.isInteger(num) && num >= 0 && num <= 255;
  });
  return valid ? `http://${trimmed}` : null;
}

export const DEVICE_ONLINE_WINDOW_SEC = 60;
export const DEVICE_STALE_IP_SEC = 300;
export const DEVICE_ONLINE_WINDOW_MS = DEVICE_ONLINE_WINDOW_SEC * 1000;
export const DEVICE_STALE_IP_MS = DEVICE_STALE_IP_SEC * 1000;

export interface DeviceIpFreshnessInput {
  online?: boolean;
  hasData?: boolean;
  lastReceivedAt?: number; // Browser epoch ms when a live message was actually received (NEVER board millis())
  hubOnline?: boolean;
  presence?: 'online' | 'offline' | 'unknown';
  isMqttMode?: boolean;
  isDemo?: boolean;
}

export interface DeviceIpFreshness {
  isOnline: boolean;
  ageSec: number;
  isOutdated: boolean;
}

export function formatIpUpdatedAgo(sec: number, uk: boolean = langManager.lang === 'uk'): string {
  if (!Number.isFinite(sec) || sec < 0 || sec >= 999999) return '—';
  if (sec < 5) return uk ? 'щойно' : 'just now';
  return formatLastSeen(sec, uk);
}

export function formatUpdatedAgoText(sec: number, uk: boolean = langManager.lang === 'uk'): string {
  if (!Number.isFinite(sec) || sec < 0 || sec >= 999999) return '—';
  if (sec < 5) return uk ? 'оновлено щойно' : 'updated just now';
  let timeStr = '';
  if (sec < 60) timeStr = uk ? `${Math.round(sec)} с` : `${Math.round(sec)}s`;
  else if (sec < 3600) timeStr = uk ? `${Math.floor(sec / 60)} хв` : `${Math.floor(sec / 60)}m`;
  else if (sec < 86400) timeStr = uk ? `${Math.floor(sec / 3600)} год` : `${Math.floor(sec / 3600)}h`;
  else timeStr = uk ? `${Math.floor(sec / 86400)} д` : `${Math.floor(sec / 86400)}d`;
  return uk ? `оновлено ${timeStr} тому` : `updated ${timeStr} ago`;
}

export function getDeviceIpFreshness(
  input: DeviceIpFreshnessInput,
  nowMs: number = Date.now()
): DeviceIpFreshness {
  const hasRx =
    typeof input.lastReceivedAt === 'number' &&
    Number.isFinite(input.lastReceivedAt) &&
    input.lastReceivedAt > 0 &&
    input.lastReceivedAt <= nowMs + 5000;
  const ageMs = hasRx ? Math.max(0, nowMs - (input.lastReceivedAt as number)) : Infinity;
  const ageSec = Number.isFinite(ageMs) ? Math.floor(ageMs / 1000) : 999999;

  if (input.isDemo) {
    return {
      isOnline: Boolean(input.online),
      ageSec: hasRx ? ageSec : 0,
      isOutdated: hasRx && ageMs >= DEVICE_STALE_IP_MS,
    };
  }

  const isFresh60s = hasRx && ageMs < DEVICE_ONLINE_WINDOW_MS;
  const isOutdated = hasRx && ageMs >= DEVICE_STALE_IP_MS;
  const hasData = input.hasData !== false;

  if (input.isMqttMode) {
    if (input.presence === 'offline' || input.hubOnline === false) {
      return { isOnline: false, ageSec, isOutdated };
    }
    const isOnline = Boolean(input.online) && hasData && isFresh60s;
    return { isOnline, ageSec, isOutdated };
  }

  const isOnline = Boolean(input.online) && hasData && isFresh60s;
  return { isOnline, ageSec, isOutdated };
}

export function isAppOnLocalNetwork(): boolean {
  if (typeof window === 'undefined') return true;
  const h = (window.location.hostname || '').trim().toLowerCase();
  if (!h) return true;
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.local')) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (m172) {
    const b = Number(m172[1]);
    if (b >= 16 && b <= 31) return true;
  }
  return false;
}

export interface NetworkDeviceInfo {
  mac: string;
  role: number; // 1=Node, 2=Repeater, 3=Hub
  roleLabel?: string;
  name: string;
  version: string;
  imageKey?: string;
  bmsSlots: number;
  ip?: string;
  apSsid?: string;
  uptimeSec?: number;
  lastSeenSec: number;
  lastReceivedAt?: number;
  online: boolean;
  self?: boolean;
  bound?: boolean;
  hasHubBoundInfo?: boolean;
  nodeHubBound?: boolean;
  legacyAirBindUnsupported?: boolean;
  otaPaths?: { direct: boolean; mesh: boolean };
  otaDirectReason?: string;
  otaMeshReason?: string;
}

export interface DevicesRegistry {
  total: number;
  online: number;
  counts: { hub: number; node: number; repeater: number };
  list: NetworkDeviceInfo[];
  hubIp: string;
  fallback?: boolean;
  source: 'wifi' | 'mqtt' | 'fallback';
  updatedAt: number;
}

export interface Esp32Device {
  ip: string;
  name: string;
  ssid?: string;
  rssi?: number;
  isOnline: boolean;
  lastSeen?: string;
  voltage?: number;
  soc?: number;
}

export interface Esp32WifiStatus {
  state: 'disconnected' | 'connecting' | 'connected' | 'error';
  connectionType: 'ip' | 'mqtt';
  activeIp: string | null;
  lastError: string | null;
  lastFetchTime: string | null;
}

export interface HistoryPoint {
  t: number;
  v: number;
  i: number;
  p: number;
  soc: number;
}

export type UnifiedOtaPhase =
  | 'idle'
  | 'manifest'
  | 'downloading'
  | 'flashing'
  | 'ap_transfer'
  | 'node_flashing'
  | 'rebooting'
  | 'done'
  | 'error';

export interface UnifiedOtaStatus {
  target: 'hub' | 'node';
  nodeId: number;
  nodeName?: string;
  phase: UnifiedOtaPhase;
  progress: number;
  bytesDone: number;
  bytesTotal: number;
  error?: string;
  message?: string;
  trace?: string[];
  version?: string;
  expectedVersion?: string;
  ts: number;
  hasValidTs?: boolean;
  startedInSession?: boolean;
  updatedAt: number;
  rebootStartedAt?: number;
  cmdId?: string;
  source: 'mqtt' | 'wifi' | 'optimistic';
}

export function isUnifiedOtaActivePhase(phase?: string | null): boolean {
  return (
    phase === 'manifest' ||
    phase === 'downloading' ||
    phase === 'flashing' ||
    phase === 'ap_transfer' ||
    phase === 'node_flashing' ||
    phase === 'rebooting'
  );
}

export function normalizeUnifiedOtaPhase(
  rawPhase?: string | null,
  legacyState?: string | null
): UnifiedOtaPhase {
  const p = (rawPhase || '').trim().toLowerCase();
  if (
    p === 'idle' ||
    p === 'manifest' ||
    p === 'downloading' ||
    p === 'flashing' ||
    p === 'ap_transfer' ||
    p === 'node_flashing' ||
    p === 'rebooting' ||
    p === 'done' ||
    p === 'error'
  ) {
    return p;
  }
  const s = (legacyState || '').trim().toLowerCase();
  switch (s) {
    case 'downloading_hub':
    case 'downloading':
      return 'downloading';
    case 'accepted':
    case 'connecting':
      return 'ap_transfer';
    case 'verifying':
      return 'node_flashing';
    case 'rebooting':
      return 'rebooting';
    case 'ok':
    case 'success':
      return 'done';
    case 'error':
      return 'error';
    default:
      return 'idle';
  }
}

class Esp32WifiService {
  public status: Esp32WifiStatus = {
    state: 'disconnected',
    connectionType: 'ip',
    activeIp: null,
    lastError: null,
    lastFetchTime: null,
  };

  public selectedNodeId: number = 1;
  public hubRole: number = 3; // 1=Node, 2=Repeater, 3=Hub
  public hubChannel: number = 1;
  public hubVersion: string = '';
  public hubImageKey: string = '';
  public totalPower: number = 0;
  public totalCapacityAh: number = 0;
  public remainingCapacityAh: number = 0;
  public onlineCount: number = 0;
  public knownCount: number = 0;
  public breakerTotalA: number = 0;
  public totalLoadState: number = 0;
  public hasHubSnapshot: boolean = false;
  public lastNodesFetchMs: number = 0;
  public idConflicts: IdConflict[] = [];
  public slotConflicts: SlotConflict[] = [];
  public reservedMask: number = 0;
  public isDemoMode: boolean = false;
  public hubOtaState: string = 'idle';
  public hubAllowOta: boolean | null = null;
  public hubOtaMessage: string = '';
  public hubOtaPercent: number = 0;
  public wifiOtaStatus: UnifiedOtaStatus | null = null;
  public dismissedWifiOtaSig: string = '';
  public nodeOtaStatus: {
    active?: boolean;
    node: number;
    state: string;
    percent: number;
    version?: string;
    error?: string;
    elapsedSec?: number;
    updatedAt: number;
  } | null = null;

  public devicesRegistry: DevicesRegistry = {
    total: 0,
    online: 0,
    counts: { hub: 0, node: 0, repeater: 0 },
    list: [],
    hubIp: '',
    source: 'fallback',
    updatedAt: 0,
  };

  // 10-battery mesh nodes state (initialized with 10 unknown slots)
  public nodesList: MeshNodeInfo[] = Array.from({ length: 10 }, (_, i) => ({
    id: i + 1,
    name: langManager.lang === 'uk' ? `Батарея ${i + 1}` : `Battery ${i + 1}`,
    bmsName: '',
    known: false,
    online: false,
    bmsConnected: false,
    lastSeenSec: 999999,
    voltage: 0,
    current: 0,
    soc: 0,
    power: 0,
    capacityRemaining: 0,
    capacityTotal: 100,
    cellCount: 16,
    temperatures: [],
    cellVoltages: [],
  }));

  public historyPoints: HistoryPoint[] = [];
  public discoveredDevices: Esp32Device[] = [];

  private pollTimer: any = null;
  private otaPollTimer: any = null;
  public isScanning = false;
  private listeners: Set<() => void> = new Set();
  private pollCycleCounter: number = 0;
  private sessionOtaTargets: Set<string> = new Set();

  constructor() {
    const savedConnType = safeGetItem(LS_KEYS.ESP32_CONN_TYPE) as 'ip' | 'mqtt' | null;
    if (savedConnType === 'ip' || savedConnType === 'mqtt') {
      this.status.connectionType = savedConnType;
    }

    const savedIp = safeGetItem(LS_KEYS.ESP32_LAST_IP);
    if (savedIp) {
      this.status.activeIp = savedIp;
    }

    const savedNode = safeGetItem(LS_KEYS.ESP32_SELECTED_NODE);
    if (savedNode) {
      const parsed = parseInt(savedNode, 10);
      if (parsed >= 1 && parsed <= 10) {
        this.selectedNodeId = parsed;
      }
    }

    onStorageCategoryReset('settings', () => {
      this.status.connectionType = 'ip';
      this.status.activeIp = null;
      this.selectedNodeId = 1;
      this.dismissedWifiOtaSig = '';
      this.notify();
    });

    langManager.subscribe(() => {
      const uk = langManager.lang === 'uk';
      let changed = false;
      this.nodesList = this.nodesList.map((n) => {
        if (/^(Акумулятор|Battery) \d+$/.test(n.name)) {
          changed = true;
          return { ...n, name: uk ? `Акумулятор ${n.id}` : `Battery ${n.id}` };
        }
        if (/^DEMO • (Батарея|Battery) #\d+$/.test(n.name)) {
          changed = true;
          return { ...n, name: uk ? `DEMO • Батарея #${n.id}` : `DEMO • Battery #${n.id}` };
        }
        return n;
      });
      if (changed) {
        this.notify();
      }
    });
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  public notifyExternal() {
    this.notify();
  }

  public isConnected(): boolean {
    return this.status.state === 'connected';
  }

  public getBaseUrl(): string {
    const ip = this.status.activeIp || '192.168.4.1';
    return ip.startsWith('http://') || ip.startsWith('https://') ? ip.replace(/\/+$/, '') : `http://${ip}`;
  }

  public getHeaders(): HeadersInit {
    return {
      Accept: 'application/json',
    };
  }

  public startDemoFleet() {
    this.stopPolling();
    this.stopOtaPolling();
    this.isDemoMode = true;
    this.status = {
      state: 'disconnected',
      connectionType: 'ip',
      activeIp: null,
      lastError: null,
      lastFetchTime: new Date().toLocaleTimeString(langManager.lang === 'uk' ? 'uk-UA' : 'en-GB'),
    };

    const specs = [
      { soc: 78, i: -12.4, cap: 100, online: true, baseV: 3.315, temps: [24.5, 25.8, 23.9] },
      { soc: 92, i: 8.6, cap: 100, online: true, baseV: 3.358, temps: [26.1, 25.4, 24.8] },
      { soc: 64, i: -18.2, cap: 200, online: true, baseV: 3.295, temps: [27.3, 28.0, 26.2] },
      { soc: 85, i: 4.5, cap: 150, online: true, baseV: 3.332, temps: [23.8, 24.2, 23.5] },
      { soc: 41, i: -22.0, cap: 100, online: true, baseV: 3.255, temps: [29.4, 30.1, 27.6] },
      { soc: 99, i: 0.4, cap: 100, online: true, baseV: 3.412, temps: [22.9, 23.4, 22.7] },
      { soc: 0, i: 0, cap: 100, online: false, baseV: 0, temps: [] },
      { soc: 0, i: 0, cap: 100, online: false, baseV: 0, temps: [] },
      { soc: 0, i: 0, cap: 100, online: false, baseV: 0, temps: [] },
      { soc: 0, i: 0, cap: 100, online: false, baseV: 0, temps: [] },
    ];

    const uk = langManager.lang === 'uk';
    this.nodesList = specs.map((s, idx) => {
      const id = idx + 1;
      if (!s.online) {
        return {
          id,
          name: uk ? `DEMO • Батарея #${id}` : `DEMO • Battery #${id}`,
          bmsName: '',
          known: false,
          online: false,
          bmsConnected: false,
          lastSeenSec: 999999,
          voltage: 0,
          current: 0,
          soc: 0,
          power: 0,
          capacityRemaining: 0,
          capacityTotal: s.cap,
          cellCount: 16,
          temperatures: [],
          cellVoltages: [],
        };
      }
      const cellVoltages = Array.from({ length: 16 }, (_, ci) => {
        const dev = Math.sin((ci + id) * 1.4) * 0.008 + (ci % 2 === 0 ? 0.002 : -0.002);
        return Math.round((s.baseV + dev) * 1000) / 1000;
      });
      const voltage = Math.round(cellVoltages.reduce((a, b) => a + b, 0) * 100) / 100;
      const power = Math.round(voltage * s.i * 10) / 10;
      return {
        id,
        name: uk ? `DEMO • Батарея #${id}` : `DEMO • Battery #${id}`,
        bmsName: `JBD-SP16S020-${id}`,
        known: true,
        online: true,
        bmsConnected: true,
        lastSeenSec: 1 + idx,
        voltage,
        current: s.i,
        soc: s.soc,
        power,
        capacityRemaining: Math.round((s.cap * s.soc) / 10) / 10,
        capacityTotal: s.cap,
        cellCount: 16,
        temperatures: s.temps,
        cellVoltages,
        chem: 'lifepo4',
        covpMv: 3650,
        cuvpMv: 2500,
        socCurveMv: [2500, 2950, 3100, 3180, 3220, 3250, 3280, 3300, 3320, 3350, 3500],
        socCurveRead: true,
      };
    });
    this.hasHubSnapshot = true;
    this.knownCount = this.nodesList.filter((n) => n.known).length;

    const onlineNodes = this.nodesList.filter((n) => n.online);
    this.onlineCount = onlineNodes.length;
    this.totalPower = Math.round(onlineNodes.reduce((sum, n) => sum + n.power, 0));
    this.totalCapacityAh = onlineNodes.reduce((sum, n) => sum + n.capacityTotal, 0);
    this.remainingCapacityAh = Math.round(onlineNodes.reduce((sum, n) => sum + n.capacityRemaining, 0) * 10) / 10;

    const now = Date.now();
    this.historyPoints = Array.from({ length: 24 }, (_, idx) => {
      const wave = Math.sin(idx * 0.45);
      return {
        t: now - (23 - idx) * 30000,
        v: Math.round((53.04 + wave * 0.35) * 100) / 100,
        i: Math.round((-12.4 + wave * 3.8) * 10) / 10,
        p: Math.round((-657 + wave * 200)),
        soc: Math.min(100, Math.max(10, Math.round(78 + wave * 2))),
      };
    });

    this.notify();
  }

  public stopDemoFleet() {
    this.isDemoMode = false;
    this.hasHubSnapshot = false;
    this.knownCount = 0;
    this.onlineCount = 0;
    this.totalPower = 0;
    this.totalCapacityAh = 0;
    this.remainingCapacityAh = 0;
    this.historyPoints = [];
    const uk = langManager.lang === 'uk';
    this.nodesList = Array.from({ length: 10 }, (_, i) => ({
      id: i + 1,
      name: uk ? `Батарея ${i + 1}` : `Battery ${i + 1}`,
      bmsName: '',
      known: false,
      online: false,
      bmsConnected: false,
      lastSeenSec: 999999,
      voltage: 0,
      current: 0,
      soc: 0,
      power: 0,
      capacityRemaining: 0,
      capacityTotal: 100,
      cellCount: 16,
      temperatures: [],
      cellVoltages: [],
    }));
    this.notify();
  }

  public selectNode(nodeId: number) {
    if (nodeId < 1 || nodeId > 10) return;
    this.selectedNodeId = nodeId;
    safeSetItem(LS_KEYS.ESP32_SELECTED_NODE, String(nodeId));

    if (this.isDemoMode) {
      const node = this.nodesList[nodeId - 1];
      if (node && node.online) {
        bleManager.applyDemoNode(node);
      } else {
        const uk = langManager.lang === 'uk';
        bleManager.resetToZero(uk ? `DEMO • Батарея #${nodeId} [Офлайн]` : `DEMO • Battery #${nodeId} [Offline]`);
      }
      this.notify();
      return;
    }

    this.notify();
    // Immediate fetch for new active node
    this.fetchActiveNodeTelemetry();
  }

  public applyEepromCurveForNode(nodeId: number, regsOrParams: Record<string, any>) {
    const curve = extractSocCurveFromParams(regsOrParams);
    if (!isValidSocCurve(curve)) return;
    const idx = nodeId - 1;
    if (idx >= 0 && idx < this.nodesList.length) {
      this.nodesList[idx] = {
        ...this.nodesList[idx],
        socCurveMv: curve,
        socCurveRead: true,
      };
    }
    if (this.selectedNodeId === nodeId) {
      bleManager.applyExternalEepromCurve(regsOrParams);
    }
    this.notify();
  }

  /**
   * Scan Wi-Fi / Local Subnet for ESP32 BMS endpoints
   */
  public async scanWifiDevices(customSubnet: string = '192.168.1'): Promise<Esp32Device[]> {
    this.isScanning = true;
    this.notify();

    const candidates = Array.from(
      new Set([
        '192.168.4.1', // ESP32 SoftAP default IP
        'esp32-bms.local',
        'esp32.local',
        'bms.local',
        `${customSubnet}.100`,
        `${customSubnet}.101`,
        `${customSubnet}.150`,
        `${customSubnet}.200`,
        '192.168.0.100',
        '192.168.0.150',
      ])
    );

    const results: Esp32Device[] = [];

    const fetchPromises = candidates.map(async (ip) => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 1200);

        const res = await fetch(`http://${ip}/data`, {
          method: 'GET',
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        }).catch(() => null);

        clearTimeout(timeoutId);

        if (res && res.ok) {
          const data = await res.json().catch(() => null);
          if (data) {
            const isOnline = data.is_online !== false && data.bms_connected !== false;
            const deviceObj: Esp32Device = {
              ip,
              name: data.device_name || `ESP32-BMS (${ip})`,
              ssid: data.ssid || (ip === '192.168.4.1' ? 'JBD_BMS_WIFI' : 'Local_WiFi'),
              rssi: data.rssi || -55,
              isOnline,
              lastSeen: new Date().toLocaleTimeString(langManager.lang === 'uk' ? 'uk-UA' : 'en-GB'),
              voltage: isOnline ? data.total_voltage || 0 : 0,
              soc: isOnline ? data.soc || 0 : 0,
            };
            results.push(deviceObj);
          }
        }
      } catch {
        // unreachable candidate
      }
    });

    await Promise.allSettled(fetchPromises);

    this.discoveredDevices = results;
    this.isScanning = false;
    this.notify();
    return results;
  }

  /**
   * Connect to an ESP32 via Wi-Fi IP and start polling JBD BMS telemetry
   */
  public async connectToEsp32(ip: string): Promise<boolean> {
    this.stopPolling();
    this.status = {
      state: 'connecting',
      connectionType: 'ip',
      activeIp: ip,
      lastError: null,
      lastFetchTime: null,
    };
    this.notify();

    safeSetItem(LS_KEYS.ESP32_CONN_TYPE, 'ip');
    safeSetItem(LS_KEYS.ESP32_LAST_IP, ip);

    const success = await this.fetchActiveNodeTelemetry();

    if (success) {
      this.status.state = 'connected';
      this.status.lastError = null;
      this.startPolling();
      await this.fetchNodes();
      await this.fetchDevices();
      await this.fetchOtaStatus();
      this.notify();
      return true;
    } else {
      const uk = langManager.lang === 'uk';
      this.status.state = 'disconnected';
      this.status.lastError = uk
        ? `ESP32 не відповідає за адресою http://${ip}`
        : `ESP32 is not responding at http://${ip}`;
      bleManager.resetToZero(uk ? `ESP32 (${ip}) [Офлайн]` : `ESP32 (${ip}) [Offline]`);
      this.notify();
      return false;
    }
  }

  public disconnect() {
    this.stopPolling();
    this.stopOtaPolling();
    this.hasHubSnapshot = false;
    this.lastNodesFetchMs = 0;
    this.devicesRegistry = {
      total: 0,
      online: 0,
      counts: { hub: 0, node: 0, repeater: 0 },
      list: [],
      hubIp: '',
      source: 'fallback',
      updatedAt: 0,
    };
    this.status = {
      ...this.status,
      state: 'disconnected',
      lastError: null,
      lastFetchTime: null,
    };
    bleManager.resetToZero(langManager.lang === 'uk' ? 'Відключено' : 'Disconnected');
    this.notify();
  }

  public async forgetNode(nodeId: number): Promise<{ ok: boolean; error?: string }> {
    const uk = langManager.lang === 'uk';
    const nid = Math.trunc(nodeId);
    if (nid < 2 || nid > 10) {
      return { ok: false, error: uk ? 'Батарею #1 не можна забути (дозволено 2–10)' : 'Battery #1 cannot be forgotten (allowed 2–10)' };
    }
    if (this.isDemoMode) {
      const idx = nid - 1;
      if (this.nodesList[idx]) {
        this.nodesList[idx] = { ...this.nodesList[idx], known: false, online: false, lastSeenSec: 999999 };
        this.knownCount = this.nodesList.filter((n) => n.known).length;
        if (this.selectedNodeId === nid) this.selectedNodeId = 1;
        this.notify();
      }
      return { ok: true };
    }
    if (!this.isConnected()) {
      return {
        ok: false,
        error: uk
          ? 'Видалення доступне при підключенні до хаба через Wi-Fi або Хмару (MQTT)'
          : 'Forget is available when connected to the Hub via Wi-Fi or Cloud (MQTT)',
      };
    }
    try {
      const baseUrl = this.getBaseUrl();
      const res = await fetch(`${baseUrl}/api/nodes/forget`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ id: nid }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data.error || (uk ? 'Не вдалося забути батарею' : 'Failed to forget battery') };
      }
      const idx = nid - 1;
      if (this.nodesList[idx]) {
        this.nodesList[idx] = { ...this.nodesList[idx], known: false, reserved: false, reserveReason: 'free', online: false, lastSeenSec: 999999, bmsName: '' };
      }
      this.knownCount = this.nodesList.filter(isNodeKnown).length;
      if (this.selectedNodeId === nid) {
        const nextKnown = this.nodesList.find(isNodeKnown);
        this.selectedNodeId = nextKnown ? nextKnown.id : 1;
      }
      this.notify();
      await this.fetchNodes();
      return { ok: true };
    } catch {
      return { ok: false, error: uk ? 'Хаб не відповідає' : 'Hub not responding' };
    }
  }

  public clearLocalNodeSlot(nodeId: number): void {
    const nid = Math.trunc(nodeId);
    if (nid < 2 || nid > 10) return;
    const idx = nid - 1;
    if (this.nodesList[idx]) {
      this.nodesList[idx] = {
        ...this.nodesList[idx],
        known: false,
        reserved: false,
        reserveReason: 'free',
        bound: false,
        boundMac: '',
        mac: '',
        online: false,
        lastSeenSec: 999999,
        bmsName: '',
      };
    }
    this.knownCount = this.nodesList.filter(isNodeKnown).length;
    if (this.selectedNodeId === nid) {
      const nextKnown = this.nodesList.find(isNodeKnown);
      this.selectedNodeId = nextKnown ? nextKnown.id : 1;
    }
    this.notify();
  }

  public async bindNode(
    nodeId: number,
    mac: string
  ): Promise<{ ok: boolean; verified?: boolean; acked?: boolean; error?: string }> {
    const uk = langManager.lang === 'uk';
    const nid = Math.trunc(nodeId);
    const cleanMac = mac.trim().toUpperCase();
    if (nid < 2 || nid > 10) {
      return { ok: false, error: uk ? 'Дозволено лише вузли 2–10' : 'Only nodes 2–10 are allowed' };
    }
    if (!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(cleanMac)) {
      return { ok: false, error: uk ? 'Некоректна адреса плати (MAC)' : 'Invalid board MAC address' };
    }
    if (this.isDemoMode) {
      const idx = nid - 1;
      if (this.nodesList[idx]) {
        this.nodesList[idx] = { ...this.nodesList[idx], bound: true, boundMac: cleanMac, mac: cleanMac, known: true };
        this.notify();
      }
      return { ok: true, verified: true, acked: true };
    }
    if (!this.isConnected()) {
      return {
        ok: false,
        error: uk
          ? 'Прив’язка доступна при прямому Wi-Fi підключенні до хаба або через MQTT'
          : 'Binding requires a direct Wi-Fi connection to the Hub or MQTT',
      };
    }
    try {
      const baseUrl = this.getBaseUrl();
      const res = await fetch(`${baseUrl}/api/nodes/bind`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ id: nid, mac: cleanMac }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data.error || (uk ? 'Не вдалося прив’язати вузол' : 'Failed to bind node') };
      }
      const idx = nid - 1;
      if (this.nodesList[idx]) {
        this.nodesList[idx] = { ...this.nodesList[idx], bound: true, boundMac: cleanMac, mac: cleanMac, known: true };
      }
      this.notify();
      await this.fetchNodes();
      return { ok: true, verified: Boolean(data.verified), acked: Boolean(data.acked) };
    } catch {
      return { ok: false, error: uk ? 'Хаб не відповідає' : 'Hub not responding' };
    }
  }

  public async unbindNode(
    nodeId: number
  ): Promise<{ ok: boolean; verified?: boolean; acked?: boolean; error?: string }> {
    const uk = langManager.lang === 'uk';
    const nid = Math.trunc(nodeId);
    if (nid < 2 || nid > 10) {
      return { ok: false, error: uk ? 'Батарею #1 не можна відв’язати (дозволено 2–10)' : 'Battery #1 cannot be unbound (allowed 2–10)' };
    }
    if (this.isDemoMode) {
      const idx = nid - 1;
      if (this.nodesList[idx]) {
        this.nodesList[idx] = {
          ...this.nodesList[idx],
          bound: false,
          boundMac: '',
          known: false,
          online: false,
          lastSeenSec: 999999,
        };
        this.knownCount = this.nodesList.filter((n) => n.known).length;
        if (this.selectedNodeId === nid) this.selectedNodeId = 1;
        this.notify();
      }
      return { ok: true, verified: true, acked: true };
    }
    if (!this.isConnected()) {
      return {
        ok: false,
        error: uk
          ? 'Відв’язка доступна при прямому Wi-Fi підключенні до хаба або через MQTT'
          : 'Unbinding requires a direct Wi-Fi connection to the Hub or MQTT',
      };
    }
    try {
      const baseUrl = this.getBaseUrl();
      const res = await fetch(`${baseUrl}/api/nodes/unbind`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ id: nid }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data.error || (uk ? 'Не вдалося відв’язати вузол' : 'Failed to unbind node') };
      }
      const idx = nid - 1;
      if (this.nodesList[idx]) {
        this.nodesList[idx] = {
          ...this.nodesList[idx],
          bound: false,
          boundMac: '',
          mac: '',
          known: false,
          online: false,
          lastSeenSec: 999999,
          bmsName: '',
        };
      }
      this.knownCount = this.nodesList.filter(isNodeKnown).length;
      if (this.selectedNodeId === nid) {
        const nextKnown = this.nodesList.find(isNodeKnown);
        this.selectedNodeId = nextKnown ? nextKnown.id : 1;
      }
      this.notify();
      await this.fetchNodes();
      return { ok: true, verified: Boolean(data.verified), acked: Boolean(data.acked) };
    } catch {
      return { ok: false, error: uk ? 'Хаб не відповідає' : 'Hub not responding' };
    }
  }

  private startPolling() {
    this.stopPolling();
    this.pollTimer = setInterval(async () => {
      this.pollCycleCounter++;
      await this.fetchActiveNodeTelemetry();
      // Every 3 cycles (~4.5s), refresh fleet status and history
      if (this.pollCycleCounter % 3 === 0) {
        await this.fetchNodes();
      }
      if (this.pollCycleCounter % 6 === 0) {
        await this.fetchDevices();
      }
    }, 1500);
  }

  public getHubWebIp(): string {
    const regIp = getNodeWebUrl(this.devicesRegistry.hubIp) ? this.devicesRegistry.hubIp : '';
    if (regIp) return regIp;
    const hubItem = this.devicesRegistry.list.find((d) => d.role === 3 && getNodeWebUrl(d.ip));
    if (hubItem?.ip) return hubItem.ip;
    const localNode = this.nodesList[0];
    if (localNode?.ip && getNodeWebUrl(localNode.ip)) return localNode.ip;
    if (this.isConnected() && this.status.activeIp && getNodeWebUrl(this.status.activeIp)) {
      return this.status.activeIp;
    }
    return '';
  }

  public buildFallbackDevicesRegistry(
    source: 'wifi' | 'mqtt',
    hubOnline: boolean = true
  ): DevicesRegistry {
    const list: NetworkDeviceInfo[] = [];
    const uk = langManager.lang === 'uk';
    const localSlot = this.nodesList.find((n) => n.local || n.id === 1);
    const hubIp =
      localSlot?.ip && getNodeWebUrl(localSlot.ip)
        ? localSlot.ip
        : source === 'wifi' && this.status.activeIp && getNodeWebUrl(this.status.activeIp)
        ? this.status.activeIp
        : '';

    if (this.hasHubSnapshot || source === 'wifi') {
      list.push({
        mac: 'HUB-1',
        role: 3,
        name: uk ? 'Wi-Fi Хаб' : 'Wi-Fi Hub',
        version: this.hubVersion || localSlot?.version || '',
        imageKey: this.hubImageKey || localSlot?.imageKey || '',
        bmsSlots: localSlot?.bmsConnected ? 1 : 0,
        ip: hubIp || '',
        lastSeenSec: hubOnline ? 0 : 999999,
        lastReceivedAt: hubOnline ? (localSlot?.lastReceivedAt || 0) : 0,
        online: hubOnline,
        self: true,
      });
    }

    for (const n of this.nodesList) {
      if (n.local || n.id === 1) continue;
      if (!isNodeKnown(n)) continue;
      const online = hubOnline && Boolean(n.online);
      list.push({
        mac: `NODE-${n.id}`,
        role: 1,
        name: getBatteryDisplayName(n.id, n.name, n.bmsName, uk),
        version: n.version || '',
        imageKey: n.imageKey || '',
        bmsSlots: n.bmsConnected ? 1 : 0,
        ip: n.ip || '',
        lastSeenSec: n.lastSeenSec ?? (online ? 0 : 999999),
        lastReceivedAt: n.lastReceivedAt || 0,
        online,
      });
    }

    return {
      total: list.length,
      online: list.filter((d) => d.online).length,
      counts: {
        hub: list.filter((d) => d.role === 3).length,
        node: list.filter((d) => d.role === 1).length,
        repeater: list.filter((d) => d.role === 2).length,
      },
      list,
      hubIp: hubIp || '',
      fallback: true,
      source: 'fallback',
      updatedAt: Date.now(),
    };
  }

  public async fetchDevices(): Promise<DevicesRegistry> {
    if (this.isDemoMode) {
      this.devicesRegistry = this.buildFallbackDevicesRegistry('wifi', true);
      return this.devicesRegistry;
    }
    if (!this.isConnected()) return this.devicesRegistry;

    try {
      const baseUrl = this.getBaseUrl();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);

      const res = await fetch(`${baseUrl}/api/devices`, {
        method: 'GET',
        signal: controller.signal,
        headers: this.getHeaders(),
      }).catch(() => null);

      clearTimeout(timeoutId);

      if (!res || res.status === 404 || !res.ok) {
        this.devicesRegistry = this.buildFallbackDevicesRegistry('wifi', true);
        this.notify();
        return this.devicesRegistry;
      }

      const data = await res.json().catch(() => null);
      if (data && Array.isArray(data.devices)) {
        const parseRole = (r: any): number => {
          if (r === 'hub' || Number(r) === 3) return 3;
          if (r === 'repeater' || Number(r) === 2) return 2;
          return 1;
        };
        const fetchRxMs = Date.now();
        const list: NetworkDeviceInfo[] = data.devices.map((d: any) => {
          const role = parseRole(d.role ?? d.roleCode);
          const mac = String(d.mac || '');
          const prevDev = this.devicesRegistry.list.find((x) => x.mac === mac && x.role === role);
          const isDevOnline = Boolean(d.online);
          return {
            mac,
            role,
            roleLabel: typeof d.roleLabel === 'string' ? d.roleLabel : undefined,
            name: String(d.name || ''),
            version: String(d.fwVersion || d.version || d.ver || ''),
            imageKey: typeof d.imageKey === 'string' ? d.imageKey : '',
            bmsSlots: Number(d.bmsCount ?? d.bmsSlots ?? d.batt ?? 0),
            ip: typeof d.ip === 'string' ? d.ip.trim() : '',
            apSsid: typeof d.apSsid === 'string' ? d.apSsid.trim() : undefined,
            uptimeSec: typeof d.uptimeSec === 'number' ? d.uptimeSec : undefined,
            lastSeenSec: Number(d.lastSeenSec ?? 0),
            lastReceivedAt: isDevOnline ? fetchRxMs : (prevDev?.lastReceivedAt || 0),
            online: isDevOnline,
            self: Boolean(d.self) || role === 3,
            bound: typeof d.bound === 'boolean' ? d.bound : undefined,
            hasHubBoundInfo: typeof d.hasHubBoundInfo === 'boolean' ? d.hasHubBoundInfo : undefined,
            nodeHubBound: typeof d.nodeHubBound === 'boolean' ? d.nodeHubBound : undefined,
            legacyAirBindUnsupported: typeof d.legacyAirBindUnsupported === 'boolean' ? d.legacyAirBindUnsupported : undefined,
            otaPaths:
              d.otaPaths && typeof d.otaPaths === 'object'
                ? { direct: Boolean(d.otaPaths.direct), mesh: Boolean(d.otaPaths.mesh) }
                : undefined,
            otaDirectReason: typeof d.otaDirectReason === 'string' ? d.otaDirectReason : undefined,
            otaMeshReason: typeof d.otaMeshReason === 'string' ? d.otaMeshReason : undefined,
          };
        });
        const hubSelf = list.find((x) => (x.self || x.role === 3) && getNodeWebUrl(x.ip));
        const hubIp =
          (hubSelf?.ip) ||
          (this.status.activeIp && getNodeWebUrl(this.status.activeIp) ? this.status.activeIp : '');
        const rawCounts = (data.byRole && typeof data.byRole === 'object')
          ? data.byRole
          : (data.counts && typeof data.counts === 'object' ? data.counts : null);
        const counts = rawCounts
          ? {
              hub: Number(rawCounts.hub || 0),
              node: Number(rawCounts.node || 0),
              repeater: Number(rawCounts.repeater || 0),
            }
          : {
              hub: list.filter((x) => x.role === 3).length,
              node: list.filter((x) => x.role === 1).length,
              repeater: list.filter((x) => x.role === 2).length,
            };
        this.devicesRegistry = {
          total: typeof data.total === 'number' ? Number(data.total) : list.length,
          online: typeof data.online === 'number' ? Number(data.online) : list.filter((x) => x.online).length,
          counts,
          list,
          hubIp,
          fallback: false,
          source: 'wifi',
          updatedAt: Date.now(),
        };
        this.notify();
        return this.devicesRegistry;
      }
    } catch {
      // graceful fallback on error
    }
    this.devicesRegistry = this.buildFallbackDevicesRegistry('wifi', true);
    this.notify();
    return this.devicesRegistry;
  }

  public async forgetDevice(mac: string): Promise<{ ok: boolean; error?: string }> {
    const uk = langManager.lang === 'uk';
    const cleanMac = mac.trim();
    if (!cleanMac) {
      return { ok: false, error: uk ? 'Невірна MAC-адреса' : 'Invalid MAC address' };
    }
    if (!this.isConnected() || this.isDemoMode) {
      return {
        ok: false,
        error: uk
          ? 'Видалення доступне при прямому Wi-Fi підключенні до хаба'
          : 'Forget is available when connected directly to the Hub via Wi-Fi',
      };
    }
    try {
      const baseUrl = this.getBaseUrl();
      const res = await fetch(`${baseUrl}/api/devices/forget`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ mac: cleanMac }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          error: data.error || (uk ? 'Не вдалося забути пристрій' : 'Failed to forget device'),
        };
      }
      this.devicesRegistry = {
        ...this.devicesRegistry,
        list: this.devicesRegistry.list.filter((d) => d.mac !== cleanMac),
      };
      this.notify();
      await this.fetchDevices();
      return { ok: true };
    } catch {
      return { ok: false, error: uk ? 'Хаб не відповідає' : 'Hub not responding' };
    }
  }

  private stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  public stopOtaPolling() {
    if (this.otaPollTimer) {
      clearInterval(this.otaPollTimer);
      this.otaPollTimer = null;
    }
  }

  public syncOtaPolling() {
    if (this.isDemoMode || (!this.isConnected() && this.wifiOtaStatus?.phase !== 'rebooting')) {
      this.stopOtaPolling();
      return;
    }
    const active =
      isUnifiedOtaActivePhase(this.wifiOtaStatus?.phase) ||
      isUnifiedOtaActivePhase(normalizeUnifiedOtaPhase(undefined, this.hubOtaState)) ||
      isUnifiedOtaActivePhase(normalizeUnifiedOtaPhase(undefined, this.nodeOtaStatus?.state));
    if (active) {
      if (!this.otaPollTimer) {
        this.otaPollTimer = setInterval(() => {
          this.fetchOtaStatus();
        }, 1000);
      }
    } else {
      this.stopOtaPolling();
    }
  }

  private otaTargetKey(target: 'hub' | 'node', nodeId: number): string {
    return target === 'hub' ? 'hub:1' : `node:${nodeId}`;
  }

  public startOptimisticWifiOta(
    target: 'hub' | 'node',
    nodeId: number,
    expectedVersion?: string,
    nodeName?: string
  ) {
    this.dismissedWifiOtaSig = '';
    otaAttemptHistory.clearDismissedBanner();
    this.sessionOtaTargets.add(this.otaTargetKey(target, nodeId));
    this.wifiOtaStatus = {
      target,
      nodeId,
      nodeName,
      phase: 'manifest',
      progress: 0,
      bytesDone: 0,
      bytesTotal: 0,
      version: expectedVersion,
      expectedVersion,
      ts: Math.floor(Date.now() / 1000),
      hasValidTs: true,
      startedInSession: true,
      updatedAt: Date.now(),
      source: 'optimistic',
    };
    this.syncOtaPolling();
    this.notify();
  }

  public dismissWifiOta() {
    if (this.wifiOtaStatus) {
      const s = this.wifiOtaStatus;
      const sig = `${s.target}:${s.nodeId}:${s.phase}:${s.error || ''}:${s.version || ''}`;
      this.dismissedWifiOtaSig = sig;
      otaAttemptHistory.setDismissedBanner(sig, s.ts || 0);
    }
    this.wifiOtaStatus = null;
    this.stopOtaPolling();
    this.notify();
  }

  public async fetchOtaStatus(): Promise<UnifiedOtaStatus | null> {
    if (this.isDemoMode) return null;
    if (!this.status.activeIp && !this.isConnected()) return null;

    try {
      const baseUrl = this.getBaseUrl();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1800);

      const res = await fetch(`${baseUrl}/api/ota/status`, {
        method: 'GET',
        signal: controller.signal,
        headers: this.getHeaders(),
      }).catch(() => null);

      clearTimeout(timeoutId);

      if (!res || !res.ok) {
        // If rebooting, keep waiting and keep polling until timeout or reconnect
        if (this.wifiOtaStatus?.phase === 'rebooting') {
          this.notify();
        }
        return this.wifiOtaStatus;
      }

      const d = await res.json().catch(() => null);
      if (!d || typeof d !== 'object') return this.wifiOtaStatus;

      if (typeof d.fwVersion === 'string') this.hubVersion = d.fwVersion;
      if (typeof d.allowOta === 'boolean') this.hubAllowOta = d.allowOta;

      const target: 'hub' | 'node' = d.target === 'node' ? 'node' : 'hub';
      const nodeId = Number(d.nodeId || (target === 'hub' ? 1 : 0));
      const tKey = this.otaTargetKey(target, nodeId);
      let phase = normalizeUnifiedOtaPhase(d.phase, d.state);
      const errStr = typeof d.error === 'string' && d.error.trim() ? d.error.trim() : undefined;
      if (errStr) phase = 'error';

      const prev = this.wifiOtaStatus;
      const now = Date.now();
      const nowSec = Math.floor(now / 1000);
      const rawTs = typeof d.ts === 'number' && d.ts > 1700000000 ? d.ts : 0;
      const hasValidTs = rawTs > 0;
      const verStr = typeof d.version === 'string' && d.version ? d.version : prev?.version;

      if (phase === 'done' || phase === 'error') {
        if (hasValidTs || this.sessionOtaTargets.has(tKey)) {
          otaAttemptHistory.recordAttempt({
            target,
            nodeId,
            status: phase === 'done' ? 'success' : 'error',
            error: errStr,
            version: verStr,
            timestampMs: hasValidTs ? rawTs * 1000 : now,
          });
        }
      }

      // If hub rebooted and came back with 'idle' on /api/ota/status, confirm completion if version matches
      if (phase === 'idle' && prev?.phase === 'rebooting') {
        const currentVer = String(d.fwVersion || '');
        if (!prev.expectedVersion || !currentVer || currentVer === prev.expectedVersion) {
          const finalVer = currentVer || prev.version;
          this.wifiOtaStatus = {
            ...prev,
            phase: 'done',
            progress: 100,
            bytesDone: prev.bytesTotal || prev.bytesDone,
            version: finalVer,
            ts: hasValidTs ? rawTs : nowSec,
            hasValidTs: true,
            startedInSession: true,
            updatedAt: now,
            source: 'wifi',
          };
          otaAttemptHistory.recordAttempt({
            target: prev.target,
            nodeId: prev.nodeId,
            status: 'success',
            version: finalVer,
            timestampMs: hasValidTs ? rawTs * 1000 : now,
          });
          this.hubOtaState = 'idle';
          this.hubOtaMessage = '';
          this.hubOtaPercent = 100;
          this.stopOtaPolling();
          this.notify();
          return this.wifiOtaStatus;
        }
      }

      if (phase === 'idle') {
        this.hubOtaState = 'idle';
        this.hubOtaMessage = '';
        this.hubOtaPercent = 0;
        if (prev && prev.source === 'optimistic' && now - prev.updatedAt < 10000) {
          return prev;
        }
        this.stopOtaPolling();
        return this.wifiOtaStatus;
      }

      const isActive = isUnifiedOtaActivePhase(phase);
      const isFinished = phase === 'done' || phase === 'error';

      if (isActive) {
        if (hasValidTs && nowSec - rawTs > 180) {
          this.hubOtaState = 'idle';
          this.hubOtaMessage = '';
          this.stopOtaPolling();
          return this.wifiOtaStatus;
        }
        this.sessionOtaTargets.add(tKey);
      }

      if (isFinished) {
        const inSession = this.sessionOtaTargets.has(tKey);
        const within2Min = !hasValidTs || Math.max(0, nowSec - rawTs) <= 120;
        if (!inSession || !within2Min) {
          this.hubOtaState = 'idle';
          this.hubOtaMessage = '';
          this.stopOtaPolling();
          return this.wifiOtaStatus;
        }
      }

      if (typeof d.state === 'string') this.hubOtaState = d.state;
      if (typeof d.message === 'string') this.hubOtaMessage = d.message;
      if (typeof d.percent === 'number') this.hubOtaPercent = d.percent;

      const nextStatus: UnifiedOtaStatus = {
        target,
        nodeId,
        nodeName: prev?.target === target && prev?.nodeId === nodeId ? prev.nodeName : undefined,
        phase,
        progress: Math.max(0, Math.min(100, Number(d.progress ?? d.percent ?? 0))),
        bytesDone: Number(d.bytesDone || 0),
        bytesTotal: Number(d.bytesTotal || 0),
        error: errStr,
        message: typeof d.message === 'string' && d.message.trim() ? d.message.trim() : undefined,
        version: verStr,
        expectedVersion: prev?.target === target && prev?.nodeId === nodeId ? prev.expectedVersion : undefined,
        ts: hasValidTs ? rawTs : nowSec,
        hasValidTs,
        startedInSession: this.sessionOtaTargets.has(tKey),
        updatedAt: now,
        rebootStartedAt:
          phase === 'rebooting'
            ? prev?.phase === 'rebooting'
              ? prev.rebootStartedAt || now
              : now
            : undefined,
        source: 'wifi',
      };

      const sig = `${nextStatus.target}:${nextStatus.nodeId}:${nextStatus.phase}:${nextStatus.error || ''}:${nextStatus.version || ''}`;
      if (
        isFinished &&
        (sig === this.dismissedWifiOtaSig || otaAttemptHistory.isBannerDismissed(sig, nextStatus.ts))
      ) {
        this.stopOtaPolling();
        return this.wifiOtaStatus;
      }

      this.wifiOtaStatus = nextStatus;
      if (isActive) {
        this.syncOtaPolling();
      } else {
        this.stopOtaPolling();
      }
      this.notify();
      return this.wifiOtaStatus;
    } catch {
      return this.wifiOtaStatus;
    }
  }

  /**
   * Fetch all 10 mesh nodes status from Wi-Fi Hub
   */
  public async fetchNodes(): Promise<MeshNodeInfo[]> {
    if (!this.isConnected()) return this.nodesList;

    try {
      const baseUrl = this.getBaseUrl();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);

      const res = await fetch(`${baseUrl}/api/nodes`, {
        method: 'GET',
        signal: controller.signal,
        headers: this.getHeaders(),
      }).catch(() => null);

      clearTimeout(timeoutId);

      if (res && res.ok) {
        const data = await res.json().catch(() => null);
        if (data) {
          if (data.role !== undefined) this.hubRole = Number(data.role);
          if (data.channel !== undefined) this.hubChannel = Number(data.channel);
          if (typeof data.fwVersion === 'string') this.hubVersion = data.fwVersion;
          if (typeof data.imageKey === 'string') this.hubImageKey = data.imageKey;
          if (data.totalPower !== undefined) this.totalPower = Number(data.totalPower);
          if (data.totalCapacityAh !== undefined) this.totalCapacityAh = Number(data.totalCapacityAh);
          if (data.remainingCapacityAh !== undefined) this.remainingCapacityAh = Number(data.remainingCapacityAh);
          if (data.onlineCount !== undefined) this.onlineCount = Number(data.onlineCount);
          if (data.breakerTotalA !== undefined) this.breakerTotalA = Number(data.breakerTotalA || 0);
          if (data.totalLoadState !== undefined) this.totalLoadState = Number(data.totalLoadState || 0);
          if (typeof data.otaState === 'string') {
            const st = String(data.otaState);
            if (st === 'idle' || st === 'downloading' || st === 'success' || this.sessionOtaTargets.has('hub:1')) {
              this.hubOtaState = st;
              if (typeof data.otaMessage === 'string') this.hubOtaMessage = data.otaMessage;
              if (typeof data.otaPercent === 'number') this.hubOtaPercent = data.otaPercent;
            }
          }
          if (data.nodeOta && typeof data.nodeOta === 'object' && data.nodeOta.node && data.nodeOta.state) {
            const nextState = String(data.nodeOta.state || 'idle');
            const nextNode = Number(data.nodeOta.node || 0);
            const nextKey = this.otaTargetKey('node', nextNode);
            const nextActive = isUnifiedOtaActivePhase(normalizeUnifiedOtaPhase(undefined, nextState));
            if (nextActive) {
              this.sessionOtaTargets.add(nextKey);
            }
            if (nextState === 'idle' || nextActive || this.sessionOtaTargets.has(nextKey)) {
              this.nodeOtaStatus = {
                active: typeof data.nodeOta.active === 'boolean' ? data.nodeOta.active : undefined,
                node: nextNode,
                state: nextState,
                percent: Number(data.nodeOta.percent || 0),
                version: typeof data.nodeOta.version === 'string' ? data.nodeOta.version : undefined,
                error: typeof data.nodeOta.error === 'string' ? data.nodeOta.error : undefined,
                elapsedSec: typeof data.nodeOta.elapsedSec === 'number' ? data.nodeOta.elapsedSec : undefined,
                updatedAt: Date.now(),
              };
            }
          }

          if (Array.isArray(data.idConflicts)) {
            this.idConflicts = data.idConflicts
              .filter((c: any) => c && typeof c.mac === 'string' && c.mac.trim())
              .map((c: any) => ({
                mac: String(c.mac).trim(),
                ageSec: typeof c.ageSec === 'number' ? c.ageSec : undefined,
              }));
          } else {
            this.idConflicts = [];
          }

          if (Array.isArray(data.slotConflicts)) {
            this.slotConflicts = data.slotConflicts
              .filter((c: any) => c && typeof c.mac === 'string' && c.mac.trim())
              .map((c: any) => ({
                nodeId: Number(c.nodeId || 0),
                mac: String(c.mac).trim().toUpperCase(),
                ip: typeof c.ip === 'string' ? c.ip.trim() : undefined,
                name: typeof c.name === 'string' ? c.name.trim() : undefined,
                reason: typeof c.reason === 'number' ? c.reason : undefined,
                lastSeenSec: typeof c.lastSeenSec === 'number' ? c.lastSeenSec : undefined,
                count: typeof c.count === 'number' ? c.count : undefined,
                message: typeof c.message === 'string' ? c.message : undefined,
              }));
          } else {
            this.slotConflicts = [];
          }

          if (typeof data.reservedMask === 'number') {
            this.reservedMask = Number(data.reservedMask) || 0;
          }

          if (Array.isArray(data.nodes)) {
            this.hasHubSnapshot = true;
            this.lastNodesFetchMs = Date.now();
            data.nodes.forEach((n: any) => {
                const id = Number(n.id || 1);
                const idx = id - 1;
                if (idx >= 0 && idx < 10) {
                  const isLocal = Boolean(n.local) || id === 1;
                  const isReserved = isLocal || Boolean(n.reserved);
                  const reserveReason = typeof n.reserveReason === 'string' ? n.reserveReason : undefined;
                  const isExplicitlyUnboundEmptyRemote =
                    !isLocal && typeof n.bound === 'boolean' && !n.bound && !isReserved;
                  const rawOnline = isExplicitlyUnboundEmptyRemote ? false : (id === 1 && n.local ? true : Boolean(n.online));
                  const lastSeenSec = isExplicitlyUnboundEmptyRemote ? 999999 : Number(n.lastSeenSec ?? 999999);
                  const rawName = String(n.name || (langManager.lang === 'uk' ? `Батарея ${id}` : `Battery ${id}`));
                  const bmsName = isExplicitlyUnboundEmptyRemote ? '' : (typeof n.bmsName === 'string' ? n.bmsName.trim() : '');
                  const known = isExplicitlyUnboundEmptyRemote
                    ? false
                    : typeof n.known === 'boolean'
                    ? n.known
                    : isNodeKnown({ online: rawOnline, lastSeenSec, name: rawName });
                  const prevNode = this.nodesList[idx];
                  this.nodesList[idx] = {
                    id,
                    name: rawName,
                    bmsName,
                    known,
                    reserved: isReserved,
                    reserveReason,
                    online: rawOnline,
                    boardOnline: isExplicitlyUnboundEmptyRemote ? false : Boolean(n.boardOnline),
                    bmsConnected: isExplicitlyUnboundEmptyRemote ? false : Boolean(n.bmsConnected),
                    lastSeenSec,
                    lastReceivedAt: rawOnline ? this.lastNodesFetchMs : (prevNode?.lastReceivedAt || 0),
                    voltage: Number(n.voltage || 0),
                    current: Number(n.current || 0),
                    limitA: typeof n.limitA === 'number' ? Number(n.limitA) : undefined,
                    loadState: typeof n.loadState === 'number' ? Number(n.loadState) : undefined,
                    soc: Number(n.soc || 0),
                    power: Number(n.power || 0),
                    capacityRemaining: Number(n.capacityRemaining || 0),
                    capacityTotal: Number(n.capacityTotal || 100),
                    fetStatus: typeof n.fetStatus === 'number' ? Number(n.fetStatus) : this.nodesList[idx].fetStatus,
                    protectionStatus: typeof n.protectionStatus === 'number' ? Number(n.protectionStatus) : this.nodesList[idx].protectionStatus,
                    imageKey: n.imageKey,
                    version: n.version,
                    chip: n.chip,
                    ip: typeof n.ip === 'string' ? n.ip.trim() : '',
                    chem: typeof n.chem === 'string' ? n.chem.trim() : undefined,
                    covpMv: typeof n.covpMv === 'number' ? Number(n.covpMv) : undefined,
                    cuvpMv: typeof n.cuvpMv === 'number' ? Number(n.cuvpMv) : undefined,
                    ...(() => {
                      const rawCurve = parseSocCurveArray(n.socCurveMv);
                      const hasFlag = typeof n.socCurveRead === 'boolean';
                      const ready = hasFlag
                        ? Boolean(n.socCurveRead) && isValidSocCurve(rawCurve)
                        : prevNode?.socCurveRead;
                      return {
                        socCurveRead: ready,
                        socCurveMv: ready ? (rawCurve || prevNode?.socCurveMv) : undefined,
                      };
                    })(),
                    mac: isExplicitlyUnboundEmptyRemote
                      ? ''
                      : (typeof n.boundMac === 'string' && n.boundMac.trim())
                      ? n.boundMac.trim().toUpperCase()
                      : (typeof n.mac === 'string' ? n.mac.trim().toUpperCase() : ''),
                    bound: Boolean(n.bound),
                    boundMac: typeof n.boundMac === 'string' ? n.boundMac.trim().toUpperCase() : '',
                    hasHubBoundInfo: typeof n.hasHubBoundInfo === 'boolean' ? n.hasHubBoundInfo : undefined,
                    nodeHubBound: typeof n.nodeHubBound === 'boolean' ? n.nodeHubBound : undefined,
                    legacyAirBindUnsupported: typeof n.legacyAirBindUnsupported === 'boolean' ? n.legacyAirBindUnsupported : undefined,
                    otaPaths:
                      n.otaPaths && typeof n.otaPaths === 'object'
                        ? { direct: Boolean(n.otaPaths.direct), mesh: Boolean(n.otaPaths.mesh) }
                        : undefined,
                    otaDirectReason: typeof n.otaDirectReason === 'string' ? n.otaDirectReason : undefined,
                    otaMeshReason: typeof n.otaMeshReason === 'string' ? n.otaMeshReason : undefined,
                    local: isLocal,
                  };
                }
              });
              this.knownCount = typeof data.knownCount === 'number'
                ? Number(data.knownCount)
                : this.nodesList.filter((n) => isNodeVisibleInFleet(n, true)).length;
            const canRecoverTimeout =
              this.wifiOtaStatus?.phase === 'error' &&
              this.wifiOtaStatus?.error === 'node_ota_timeout';
            if (this.wifiOtaStatus && (this.wifiOtaStatus.phase === 'rebooting' || canRecoverTimeout)) {
              const s = this.wifiOtaStatus;
              const targetVer = s.expectedVersion || (canRecoverTimeout ? s.version : undefined);
              if (s.target === 'hub') {
                const ver = String(data.fwVersion || '');
                if ((!canRecoverTimeout && !targetVer) || (targetVer && ver === targetVer)) {
                  const finalVer = ver || s.version;
                  this.wifiOtaStatus = {
                    ...s,
                    phase: 'done',
                    error: undefined,
                    message: undefined,
                    progress: 100,
                    bytesDone: s.bytesTotal || s.bytesDone,
                    version: finalVer,
                    ts: Math.floor(Date.now() / 1000),
                    hasValidTs: true,
                    startedInSession: true,
                    updatedAt: Date.now(),
                  };
                  this.hubOtaState = 'idle';
                  this.hubOtaMessage = '';
                  this.hubOtaPercent = 100;
                  otaAttemptHistory.recordAttempt({
                    target: 'hub',
                    nodeId: 1,
                    status: 'success',
                    version: finalVer,
                    timestampMs: Date.now(),
                  });
                }
              } else {
                const nd = this.nodesList.find((x) => x.id === s.nodeId);
                const ndMac = (nd?.boundMac || nd?.mac || '').trim().toUpperCase();
                const dev = ndMac
                  ? this.devicesRegistry.list.find(
                      (d) => d.role === 1 && !d.self && d.online && d.mac.trim().toUpperCase() === ndMac
                    )
                  : undefined;
                const ndBoardOnline = Boolean(nd?.online || nd?.boardOnline || (nd?.bound && dev));
                const ndVer = (nd?.version && nd.version !== 'unknown' ? nd.version : '') || dev?.version || '';
                if (ndBoardOnline && ((!canRecoverTimeout && !targetVer) || (targetVer && ndVer === targetVer))) {
                  const finalVer = ndVer || s.version;
                  this.wifiOtaStatus = {
                    ...s,
                    phase: 'done',
                    error: undefined,
                    message: undefined,
                    progress: 100,
                    bytesDone: s.bytesTotal || s.bytesDone,
                    version: finalVer,
                    ts: Math.floor(Date.now() / 1000),
                    hasValidTs: true,
                    startedInSession: true,
                    updatedAt: Date.now(),
                  };
                  if (this.nodeOtaStatus && this.nodeOtaStatus.node === s.nodeId) {
                    this.nodeOtaStatus = {
                      active: false,
                      node: s.nodeId,
                      state: 'ok',
                      percent: 100,
                      version: finalVer,
                      updatedAt: Date.now(),
                    };
                  }
                  otaAttemptHistory.recordAttempt({
                    target: 'node',
                    nodeId: s.nodeId,
                    status: 'success',
                    version: finalVer,
                    timestampMs: Date.now(),
                  });
                }
              }
            }
            this.syncOtaPolling();
            this.notify();
          }
        }
      }
    } catch (e) {
      console.warn('Error fetching /api/nodes:', e);
    }
    return this.nodesList;
  }

  /**
   * Fetch 30-sec history buffer for active node from Hub PSRAM
   */
  public async fetchHistory(nodeId: number = this.selectedNodeId, limit: number = 120): Promise<HistoryPoint[]> {
    if (!this.isConnected()) return [];

    try {
      const baseUrl = this.getBaseUrl();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);

      const res = await fetch(`${baseUrl}/api/history?node=${nodeId}&limit=${limit}`, {
        method: 'GET',
        signal: controller.signal,
        headers: this.getHeaders(),
      }).catch(() => null);

      clearTimeout(timeoutId);

      if (res && res.ok) {
        const data = await res.json().catch(() => null);
        if (data && Array.isArray(data.points)) {
          this.historyPoints = data.points;
          this.notify();
          return this.historyPoints;
        }
      }
    } catch (e) {
      console.warn('Error fetching /api/history:', e);
    }
    return this.historyPoints;
  }

  /**
   * Fetch full telemetry of currently selected node (?node=X)
   */
  public async fetchActiveNodeTelemetry(): Promise<boolean> {
    try {
      const baseUrl = this.getBaseUrl();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);

      // Try /data?node=X first (Hub endpoint), fallback to /api/data?node=X
      let res = await fetch(`${baseUrl}/data?node=${this.selectedNodeId}`, {
        method: 'GET',
        signal: controller.signal,
        headers: this.getHeaders(),
      }).catch(() => null);

      if (!res || !res.ok) {
        res = await fetch(`${baseUrl}/api/data?node=${this.selectedNodeId}`, {
          method: 'GET',
          signal: controller.signal,
          headers: this.getHeaders(),
        }).catch(() => null);
      }

      clearTimeout(timeoutId);

      let payload: any = null;
      if (res && res.ok) {
        payload = await res.json().catch(() => null);
      }

      const uk = langManager.lang === 'uk';
      if (!payload) {
        // Server offline
        this.status.state = 'disconnected';
        this.status.lastError = uk ? `Немає зв'язку з ${baseUrl}` : `No connection to ${baseUrl}`;
        bleManager.resetToZero(uk ? `Вузол #${this.selectedNodeId} [Офлайн]` : `Node #${this.selectedNodeId} [Offline]`);
        this.notify();
        return false;
      }

      if (typeof payload.fwVersion === 'string') this.hubVersion = payload.fwVersion;
      if (typeof payload.imageKey === 'string') this.hubImageKey = payload.imageKey;

      const isBmsOnline = payload.is_online !== false && payload.bms_connected !== false;
      const rawNodeName = typeof payload.nodeName === 'string' ? payload.nodeName : (typeof payload.device_name === 'string' ? payload.device_name : '');
      const rawBmsName = typeof payload.bmsName === 'string' ? payload.bmsName.trim() : (typeof payload.bmsInfo === 'string' ? payload.bmsInfo.trim() : '');
      const deviceName = getBatteryDisplayName(this.selectedNodeId, rawNodeName, rawBmsName, uk);

      if (!isBmsOnline) {
        // ESP32 is online, but BMS for this node is offline
        this.status.state = 'connected';
        this.status.lastError = uk
          ? `BMS батареї #${this.selectedNodeId} не відповідає`
          : `Battery #${this.selectedNodeId} BMS is not responding`;
        this.status.lastFetchTime = new Date().toLocaleTimeString(uk ? 'uk-UA' : 'en-GB');
        bleManager.resetToZero(uk ? `${deviceName} [Офлайн]` : `${deviceName} [Offline]`);
        this.notify();
        return true;
      }

      const parsedCurve = parseSocCurveArray(payload.socCurveMv);
      const hasCurveFlag = typeof payload.socCurveRead === 'boolean';
      const prevActiveNode = this.nodesList[this.selectedNodeId - 1];
      const activeCurveRead = hasCurveFlag
        ? Boolean(payload.socCurveRead) && isValidSocCurve(parsedCurve)
        : prevActiveNode?.socCurveRead;
      const activeCurveMv = activeCurveRead ? (parsedCurve || prevActiveNode?.socCurveMv) : undefined;

      // Update active BMS data in bleManager
      bleManager.updateFromExternalTelemetry({
        device_name: deviceName,
        total_voltage: Number(payload.total_voltage || 0),
        current: Number(payload.current || 0),
        power: Number(payload.power || (payload.total_voltage * payload.current) || 0),
        soc: Number(payload.soc || 0),
        temperatures: Array.isArray(payload.temperatures) ? payload.temperatures : [],
        cell_voltages: Array.isArray(payload.cell_voltages) ? payload.cell_voltages : [],
        remaining_capacity: Number(payload.remaining_capacity || 0),
        nominal_capacity: Number(payload.nominal_capacity || 100),
        cycle_count: Number(payload.cycle_count || 0),
        created_at: new Date().toISOString(),
        isOnline: true,
        bmsConnected: true,
        source: 'wifi',
        fetStatus: typeof payload.fetStatus === 'number' ? Number(payload.fetStatus) : undefined,
        protectionStatus: typeof payload.protectionStatus === 'number' ? Number(payload.protectionStatus) : undefined,
        chem: typeof payload.chem === 'string' ? payload.chem.trim() : undefined,
        covpMv: typeof payload.covpMv === 'number' ? Number(payload.covpMv) : undefined,
        cuvpMv: typeof payload.cuvpMv === 'number' ? Number(payload.cuvpMv) : undefined,
        socCurveRead: activeCurveRead,
        socCurveMv: activeCurveMv,
      });

      // Also update matching slot in nodesList
      const nodeIdx = this.selectedNodeId - 1;
      if (nodeIdx >= 0 && nodeIdx < 10) {
        const nextKnown = typeof payload.known === 'boolean' ? payload.known : true;
        this.nodesList[nodeIdx] = {
          ...this.nodesList[nodeIdx],
          name: rawNodeName || this.nodesList[nodeIdx].name,
          bmsName: rawBmsName || this.nodesList[nodeIdx].bmsName || '',
          known: nextKnown,
          online: true,
          bmsConnected: true,
          lastSeenSec: 0,
          voltage: Number(payload.total_voltage || 0),
          current: Number(payload.current || 0),
          limitA: typeof payload.limitA === 'number' ? Number(payload.limitA) : this.nodesList[nodeIdx].limitA,
          loadState: typeof payload.loadState === 'number' ? Number(payload.loadState) : this.nodesList[nodeIdx].loadState,
          power: Number(payload.power || 0),
          soc: Number(payload.soc || 0),
          capacityRemaining: Number(payload.remaining_capacity || 0),
          capacityTotal: Number(payload.nominal_capacity || 100),
          fetStatus: typeof payload.fetStatus === 'number' ? Number(payload.fetStatus) : this.nodesList[nodeIdx].fetStatus,
          protectionStatus: typeof payload.protectionStatus === 'number' ? Number(payload.protectionStatus) : this.nodesList[nodeIdx].protectionStatus,
          temperatures: payload.temperatures || [],
          cellVoltages: payload.cell_voltages || [],
          chem: typeof payload.chem === 'string' ? payload.chem.trim() : this.nodesList[nodeIdx].chem,
          covpMv: typeof payload.covpMv === 'number' ? Number(payload.covpMv) : this.nodesList[nodeIdx].covpMv,
          cuvpMv: typeof payload.cuvpMv === 'number' ? Number(payload.cuvpMv) : this.nodesList[nodeIdx].cuvpMv,
          socCurveRead: activeCurveRead,
          socCurveMv: activeCurveMv,
        };
        if (typeof payload.breakerTotalA === 'number') this.breakerTotalA = Number(payload.breakerTotalA || 0);
        if (typeof payload.totalLoadState === 'number') this.totalLoadState = Number(payload.totalLoadState || 0);
        this.hasHubSnapshot = true;
        this.lastNodesFetchMs = Date.now();
        this.knownCount = this.nodesList.filter(isNodeKnown).length;
      }

      this.status.lastFetchTime = new Date().toLocaleTimeString(langManager.lang === 'uk' ? 'uk-UA' : 'en-GB');
      this.status.state = 'connected';
      this.status.lastError = null;
      this.notify();
      return true;
    } catch (e: any) {
      const uk = langManager.lang === 'uk';
      console.warn('ESP32 telemetry fetch error:', e);
      this.status.state = 'disconnected';
      this.status.lastError = uk ? 'Вузол офлайн' : 'Node offline';
      bleManager.resetToZero(uk ? `Вузол #${this.selectedNodeId} [Офлайн]` : `Node #${this.selectedNodeId} [Offline]`);
      this.notify();
      return false;
    }
  }
}

export const esp32WifiService = new Esp32WifiService();
