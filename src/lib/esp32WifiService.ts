import { bleManager } from './bleManager';
import { langManager } from './i18n';

export interface MeshNodeInfo {
  id: number;
  name: string;
  online: boolean;
  bmsConnected: boolean;
  lastSeenSec: number;
  voltage: number;
  current: number;
  soc: number;
  power: number;
  capacityRemaining: number;
  capacityTotal: number;
  cellCount?: number;
  fetStatus?: number;
  temperatures?: number[];
  cellVoltages?: number[];
  imageKey?: string;
  version?: string;
  chip?: string;
  ip?: string;
  local?: boolean;
}

export interface IdConflict {
  mac: string;
  ageSec?: number;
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
  public idConflicts: IdConflict[] = [];
  public isDemoMode: boolean = false;
  public hubOtaState: string = 'idle';
  public hubOtaMessage: string = '';
  public hubOtaPercent: number = 0;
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

  // 10-battery mesh nodes state (initialized with 10 slots)
  public nodesList: MeshNodeInfo[] = Array.from({ length: 10 }, (_, i) => ({
    id: i + 1,
    name: langManager.lang === 'uk' ? `Акумулятор ${i + 1}` : `Battery ${i + 1}`,
    online: false,
    bmsConnected: false,
    lastSeenSec: 9999,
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
  public isScanning = false;
  private listeners: Set<() => void> = new Set();
  private pollCycleCounter: number = 0;

  constructor() {
    const savedConnType = localStorage.getItem('esp32_conn_type') as 'ip' | 'mqtt' | null;
    if (savedConnType === 'ip' || savedConnType === 'mqtt') {
      this.status.connectionType = savedConnType;
    }

    const savedIp = localStorage.getItem('esp32_last_ip');
    if (savedIp) {
      this.status.activeIp = savedIp;
    }

    const savedNode = localStorage.getItem('esp32_selected_node');
    if (savedNode) {
      const parsed = parseInt(savedNode, 10);
      if (parsed >= 1 && parsed <= 10) {
        this.selectedNodeId = parsed;
      }
    }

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
          online: false,
          bmsConnected: false,
          lastSeenSec: 9999,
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
      };
    });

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
    this.onlineCount = 0;
    this.totalPower = 0;
    this.totalCapacityAh = 0;
    this.remainingCapacityAh = 0;
    this.historyPoints = [];
    const uk = langManager.lang === 'uk';
    this.nodesList = Array.from({ length: 10 }, (_, i) => ({
      id: i + 1,
      name: uk ? `Акумулятор ${i + 1}` : `Battery ${i + 1}`,
      online: false,
      bmsConnected: false,
      lastSeenSec: 9999,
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
    localStorage.setItem('esp32_selected_node', String(nodeId));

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

    localStorage.setItem('esp32_conn_type', 'ip');
    localStorage.setItem('esp32_last_ip', ip);

    const success = await this.fetchActiveNodeTelemetry();

    if (success) {
      this.status.state = 'connected';
      this.status.lastError = null;
      this.startPolling();
      await this.fetchNodes();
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
    this.status = {
      ...this.status,
      state: 'disconnected',
      lastError: null,
      lastFetchTime: null,
    };
    bleManager.resetToZero(langManager.lang === 'uk' ? 'Відключено' : 'Disconnected');
    this.notify();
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
    }, 1500);
  }

  private stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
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
          if (typeof data.otaState === 'string') this.hubOtaState = data.otaState;
          if (typeof data.otaMessage === 'string') this.hubOtaMessage = data.otaMessage;
          if (typeof data.otaPercent === 'number') this.hubOtaPercent = data.otaPercent;
          if (data.nodeOta && typeof data.nodeOta === 'object' && data.nodeOta.node && data.nodeOta.state) {
            this.nodeOtaStatus = {
              active: typeof data.nodeOta.active === 'boolean' ? data.nodeOta.active : undefined,
              node: Number(data.nodeOta.node || 0),
              state: String(data.nodeOta.state || 'idle'),
              percent: Number(data.nodeOta.percent || 0),
              version: typeof data.nodeOta.version === 'string' ? data.nodeOta.version : undefined,
              error: typeof data.nodeOta.error === 'string' ? data.nodeOta.error : undefined,
              elapsedSec: typeof data.nodeOta.elapsedSec === 'number' ? data.nodeOta.elapsedSec : undefined,
              updatedAt: Date.now(),
            };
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

          if (Array.isArray(data.nodes)) {
            data.nodes.forEach((n: any) => {
              const id = Number(n.id || 1);
              const idx = id - 1;
              if (idx >= 0 && idx < 10) {
                this.nodesList[idx] = {
                  id,
                  name: n.name || (langManager.lang === 'uk' ? `Акумулятор ${id}` : `Battery ${id}`),
                  online: id === 1 && n.local ? true : Boolean(n.online),
                  bmsConnected: Boolean(n.bmsConnected),
                  lastSeenSec: Number(n.lastSeenSec || 0),
                  voltage: Number(n.voltage || 0),
                  current: Number(n.current || 0),
                  soc: Number(n.soc || 0),
                  power: Number(n.power || 0),
                  capacityRemaining: Number(n.capacityRemaining || 0),
                  capacityTotal: Number(n.capacityTotal || 100),
                  imageKey: n.imageKey,
                  version: n.version,
                  chip: n.chip,
                  ip: typeof n.ip === 'string' ? n.ip.trim() : '',
                  local: Boolean(n.local) || id === 1,
                };
              }
            });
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
      const deviceName = payload.device_name || (uk ? `Батарея #${this.selectedNodeId}` : `Battery #${this.selectedNodeId}`);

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
      });

      // Also update matching slot in nodesList
      const nodeIdx = this.selectedNodeId - 1;
      if (nodeIdx >= 0 && nodeIdx < 10) {
        this.nodesList[nodeIdx] = {
          ...this.nodesList[nodeIdx],
          name: deviceName,
          online: true,
          bmsConnected: true,
          voltage: Number(payload.total_voltage || 0),
          current: Number(payload.current || 0),
          power: Number(payload.power || 0),
          soc: Number(payload.soc || 0),
          capacityRemaining: Number(payload.remaining_capacity || 0),
          capacityTotal: Number(payload.nominal_capacity || 100),
          temperatures: payload.temperatures || [],
          cellVoltages: payload.cell_voltages || [],
        };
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
