import mqtt, { MqttClient } from 'mqtt';
import { esp32WifiService, MeshNodeInfo } from './esp32WifiService';
import { bleManager } from './bleManager';

export interface MqttCloudConfig {
  host: string;
  wsPort: number;
  username: string;
  password: string;
  prefix: string;
}

const LS_HOST = 'jbd_mqtt_host';
const LS_PORT = 'jbd_mqtt_ws_port';
const LS_USER = 'jbd_mqtt_user';
const LS_PASS = 'jbd_mqtt_pass';
const LS_PREFIX = 'jbd_mqtt_prefix';

export function sanitizeMqttHost(raw: string): string {
  let s = raw.trim();
  s = s.replace(/^[a-zA-Z]+:\/\//, '');
  s = s.split('/')[0].split('?')[0].split('#')[0];
  s = s.split(':')[0];
  return s.replace(/\s+/g, '');
}

export function sanitizeMqttPrefix(raw: string): string {
  let s = raw.trim().replace(/\s+/g, '');
  while (s.endsWith('/')) s = s.slice(0, -1);
  return s;
}

class MqttCloudService {
  public config: MqttCloudConfig = {
    host: '',
    wsPort: 8884,
    username: '',
    password: '',
    prefix: 'jbd/jbd-hub',
  };

  public connectionState: 'disconnected' | 'connecting' | 'connected' | 'error' = 'disconnected';
  public hubStatus: 'online' | 'offline' | 'unknown' = 'unknown';
  public lastError: string | null = null;
  public lastUpdateMs: number = 0;
  public fwVersion: string = '';
  public otaState: string = 'idle';
  public otaMessage: string = '';
  public allowMosfet: boolean = false;
  public allowOta: boolean = false;

  private client: MqttClient | null = null;
  private listeners: Set<() => void> = new Set();

  constructor() {
    try {
      this.config.host = localStorage.getItem(LS_HOST) || '';
      const p = Number(localStorage.getItem(LS_PORT) || '8884');
      this.config.wsPort = p >= 1 && p <= 65535 ? p : 8884;
      this.config.username = localStorage.getItem(LS_USER) || '';
      this.config.password = localStorage.getItem(LS_PASS) || '';
      this.config.prefix = localStorage.getItem(LS_PREFIX) || 'jbd/jbd-hub';
    } catch {
      // ignore storage errors
    }
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  public saveConfig(next: Partial<MqttCloudConfig>) {
    this.config = {
      ...this.config,
      ...next,
      host: next.host !== undefined ? sanitizeMqttHost(next.host) : this.config.host,
      prefix: next.prefix !== undefined ? sanitizeMqttPrefix(next.prefix) : this.config.prefix,
      wsPort: next.wsPort !== undefined ? (next.wsPort || 8884) : this.config.wsPort,
    };
    try {
      localStorage.setItem(LS_HOST, this.config.host);
      localStorage.setItem(LS_PORT, String(this.config.wsPort));
      localStorage.setItem(LS_USER, this.config.username);
      localStorage.setItem(LS_PASS, this.config.password);
      localStorage.setItem(LS_PREFIX, this.config.prefix);
    } catch {
      // ignore storage errors
    }
    this.notify();
  }

  public clearSavedConfig() {
    this.disconnect();
    this.config = {
      host: '',
      wsPort: 8884,
      username: '',
      password: '',
      prefix: 'jbd/jbd-hub',
    };
    try {
      localStorage.removeItem(LS_HOST);
      localStorage.removeItem(LS_PORT);
      localStorage.removeItem(LS_USER);
      localStorage.removeItem(LS_PASS);
      localStorage.removeItem(LS_PREFIX);
    } catch {
      // ignore storage errors
    }
    this.notify();
  }

  public get isStale(): boolean {
    if (this.lastUpdateMs === 0) return true;
    return Date.now() - this.lastUpdateMs > 30000;
  }

  public get isHubOnline(): boolean {
    return this.connectionState === 'connected' && this.hubStatus === 'online' && !this.isStale;
  }

  private buildUrl(cfg: MqttCloudConfig): string {
    return `wss://${sanitizeMqttHost(cfg.host)}:${cfg.wsPort || 8884}/mqtt`;
  }

  public connect(overrideCfg?: MqttCloudConfig) {
    if (overrideCfg) {
      this.saveConfig(overrideCfg);
    }
    this.disconnect();

    const cfg = this.config;
    if (!cfg.host || !cfg.prefix) {
      this.connectionState = 'error';
      this.lastError = 'Host and topic prefix are required';
      this.notify();
      return;
    }

    this.connectionState = 'connecting';
    this.lastError = null;
    this.hubStatus = 'unknown';
    this.notify();

    const url = this.buildUrl(cfg);
    const client = mqtt.connect(url, {
      username: cfg.username || undefined,
      password: cfg.password || undefined,
      clientId: `jbd-web-${Math.random().toString(16).slice(2, 10)}`,
      clean: true,
      reconnectPeriod: 5000,
      connectTimeout: 10000,
    });
    this.client = client;

    client.on('connect', () => {
      this.connectionState = 'connected';
      this.lastError = null;
      client.subscribe(`${cfg.prefix}/#`, { qos: 0 }, (err) => {
        if (err) {
          this.lastError = err.message;
        }
        this.notify();
      });
      this.notify();
    });

    client.on('message', (topic: string, payload: Uint8Array) => {
      const text = new TextDecoder('utf-8').decode(payload);
      this.handleMessage(topic, text);
    });

    client.on('error', (err) => {
      this.connectionState = 'error';
      this.lastError = err.message || 'MQTT connection error';
      this.notify();
    });

    client.on('close', () => {
      if (this.client === client && this.connectionState === 'connected') {
        this.connectionState = 'disconnected';
        this.notify();
      }
    });
  }

  public disconnect() {
    if (this.client) {
      try {
        this.client.end(true);
      } catch {
        // ignore
      }
      this.client = null;
    }
    this.connectionState = 'disconnected';
    this.hubStatus = 'unknown';
    this.notify();
  }

  private handleMessage(topic: string, text: string) {
    const prefix = this.config.prefix;

    if (topic === `${prefix}/status`) {
      const norm = text.trim().toLowerCase();
      this.hubStatus = norm === 'online' ? 'online' : 'offline';
      if (norm === 'online') {
        this.lastUpdateMs = Date.now();
      }
      this.notify();
      return;
    }

    if (topic === `${prefix}/ota`) {
      try {
        const d = JSON.parse(text);
        if (typeof d.state === 'string') this.otaState = d.state;
        if (typeof d.version === 'string') this.fwVersion = d.version;
        if (typeof d.message === 'string') this.otaMessage = d.message;
        if (typeof d.allowOta === 'boolean') this.allowOta = d.allowOta;
      } catch {
        // ignore malformed json
      }
      this.notify();
      return;
    }

    if (topic === `${prefix}/state`) {
      try {
        const d = JSON.parse(text);
        this.lastUpdateMs = Date.now();
        this.hubStatus = 'online';
        if (typeof d.fwVersion === 'string') this.fwVersion = d.fwVersion;
        if (typeof d.allowMosfet === 'boolean') this.allowMosfet = d.allowMosfet;
        if (typeof d.allowOta === 'boolean') this.allowOta = d.allowOta;
        if (typeof d.otaState === 'string') this.otaState = d.otaState;
        if (typeof d.otaMessage === 'string') this.otaMessage = d.otaMessage;

        // Feed into shared esp32WifiService structures so Dashboard/Fleet/RuntimeEstimator work seamlessly
        esp32WifiService.isDemoMode = false;
        esp32WifiService.hubRole = Number(d.role || 3);
        esp32WifiService.hubChannel = Number(d.channel || 6);
        esp32WifiService.onlineCount = Number(d.onlineCount || 0);
        esp32WifiService.totalPower = Number(d.totalPower || 0);
        esp32WifiService.totalCapacityAh = Number(d.totalCapacityAh || 0);
        esp32WifiService.remainingCapacityAh = Number(d.remainingCapacityAh || 0);
        esp32WifiService.status.lastFetchTime = new Date().toLocaleTimeString('uk-UA');

        if (Array.isArray(d.nodes)) {
          const mapped: MeshNodeInfo[] = d.nodes.slice(0, 10).map((n: any, idx: number) => ({
            id: Number(n.id || idx + 1),
            name: String(n.name || `Battery-${idx + 1}`),
            online: Boolean(n.online),
            bmsConnected: Boolean(n.bmsConnected),
            lastSeenSec: Number(n.lastSeenSec ?? 9999),
            voltage: Number(n.voltage || 0),
            current: Number(n.current || 0),
            soc: Number(n.soc || 0),
            power: Number(n.power || 0),
            capacityRemaining: Number(n.capacityRemaining || 0),
            capacityTotal: Number(n.capacityTotal || 100),
            cellCount: Number(n.cellCount || 16),
            temperatures: Array.isArray(n.temperatures) ? n.temperatures : [],
            cellVoltages: Array.isArray(n.cellVoltages) ? n.cellVoltages : [],
          }));
          esp32WifiService.nodesList = mapped;

          const active = mapped.find((n) => n.id === esp32WifiService.selectedNodeId) || mapped.find((n) => n.online);
          if (active && active.online) {
            bleManager.updateFromExternalTelemetry({
              device_name: active.name,
              total_voltage: active.voltage,
              current: active.current,
              power: active.power,
              soc: active.soc,
              temperatures: active.temperatures || [],
              cell_voltages: active.cellVoltages || [],
              remaining_capacity: active.capacityRemaining,
              nominal_capacity: active.capacityTotal,
              cycle_count: 0,
              created_at: new Date().toISOString(),
              isOnline: true,
            });
          }
        }
        esp32WifiService.notifyExternal();
      } catch {
        // ignore malformed json
      }
      this.notify();
    }
  }

  public publishMosfet(node: number, mask: number): boolean {
    if (!this.client || !this.client.connected || !this.allowMosfet) return false;
    if (node < 1 || node > 10 || mask < 0 || mask > 3) return false;
    this.client.publish(`${this.config.prefix}/cmd`, JSON.stringify({ node, mask }));
    return true;
  }

  public publishOtaUpdate(): boolean {
    if (!this.client || !this.client.connected || !this.allowOta) return false;
    this.client.publish(`${this.config.prefix}/cmd`, JSON.stringify({ ota: 'update' }));
    return true;
  }

  public testConnection(cfg: MqttCloudConfig): Promise<{ ok: boolean; status: string; error?: string }> {
    return new Promise((resolve) => {
      const host = sanitizeMqttHost(cfg.host);
      const prefix = sanitizeMqttPrefix(cfg.prefix);
      if (!host || !prefix) {
        resolve({ ok: false, status: 'invalid', error: 'Host or prefix is empty' });
        return;
      }

      let done = false;
      const finish = (res: { ok: boolean; status: string; error?: string }, c?: MqttClient) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (c) {
          try { c.end(true); } catch { /* ignore */ }
        }
        resolve(res);
      };

      const url = this.buildUrl({ ...cfg, host, prefix });
      const client = mqtt.connect(url, {
        username: cfg.username || undefined,
        password: cfg.password || undefined,
        clientId: `jbd-test-${Math.random().toString(16).slice(2, 10)}`,
        clean: true,
        reconnectPeriod: 0,
        connectTimeout: 7500,
      });

      const timer = setTimeout(() => {
        finish({ ok: false, status: 'timeout' }, client);
      }, 8000);

      client.on('connect', () => {
        client.subscribe(`${prefix}/status`, { qos: 0 });
      });

      client.on('message', (topic, payload) => {
        if (topic === `${prefix}/status`) {
          const val = new TextDecoder('utf-8').decode(payload).trim().toLowerCase();
          finish({ ok: val === 'online', status: val }, client);
        }
      });

      client.on('error', (err) => {
        finish({ ok: false, status: 'error', error: err.message }, client);
      });
    });
  }
}

export const mqttCloudService = new MqttCloudService();
