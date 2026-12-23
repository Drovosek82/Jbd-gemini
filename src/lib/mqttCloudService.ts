import mqtt, { MqttClient } from 'mqtt';
import {
  esp32WifiService,
  MeshNodeInfo,
  NetworkDeviceInfo,
  UnifiedOtaPhase,
  UnifiedOtaStatus,
  getBatteryDisplayName,
  isNodeKnown,
  isUnifiedOtaActivePhase,
  normalizeUnifiedOtaPhase,
} from './esp32WifiService';
import { bleManager } from './bleManager';
import { langManager } from './i18n';

export type { UnifiedOtaPhase, UnifiedOtaStatus };
export { isUnifiedOtaActivePhase, normalizeUnifiedOtaPhase };

export interface MqttCloudConfig {
  host: string;
  wsPort: number;
  username: string;
  password: string;
  prefix: string;
}

export interface MqttCommandResult {
  id: string;
  cmd: string;
  node: number;
  ok: boolean;
  verified: boolean;
  error: string;
  regs?: Record<string, any>;
}

export interface MqttAuditEntry {
  ts: number;
  id: string;
  cmd: string;
  node: number;
  ok: boolean;
  verified: boolean;
  error?: string;
}

export interface MqttNodeOtaStatus {
  active?: boolean;
  node: number;
  state: string; // 'downloading_hub' | 'accepted' | 'connecting' | 'downloading' | 'verifying' | 'rebooting' | 'ok' | 'error' | 'idle'
  percent: number;
  version?: string;
  error?: string;
  elapsedSec?: number;
  updatedAt: number;
}

const LS_HOST = 'jbd_mqtt_host';
const LS_PORT = 'jbd_mqtt_ws_port';
const LS_USER = 'jbd_mqtt_user';
const LS_PASS = 'jbd_mqtt_pass';
const LS_PREFIX = 'jbd_mqtt_prefix';

export function sanitizeMqttHost(raw: string): string {
  let s = raw.trim();
  s = s.replace(/^(?:https?|wss?|mqtts?):\/\//i, '');
  s = s.split('/')[0].split('?')[0].split('#')[0];
  s = s.split(':')[0];
  return s.replace(/\s+/g, '').replace(/\/+$/, '');
}

export function buildMqttWssUrl(host: string, wsPort?: number): string {
  const cleanHost = sanitizeMqttHost(host);
  const port = wsPort && wsPort >= 1 && wsPort <= 65535 ? Math.floor(wsPort) : (DEFAULT_MQTT_WS_PORT || SUGGESTED_MQTT_WS_PORT);
  return `wss://${cleanHost}:${port}/mqtt`;
}

export function sanitizeMqttPrefix(raw: string): string {
  let s = raw.trim().replace(/\s+/g, '');
  while (s.endsWith('/')) s = s.slice(0, -1);
  if (s.endsWith('/#')) s = s.slice(0, -2);
  while (s.endsWith('/')) s = s.slice(0, -1);
  return s;
}

export function isTcpMqttPort(port: number): boolean {
  const p = Math.floor(port);
  return p === 1883 || p === 8883;
}

export function validateMqttHostInput(raw: string, uk: boolean = langManager.lang === 'uk'): string | null {
  const s = raw.trim();
  if (!s) {
    return uk
      ? 'Не вказано host брокера (потрібно ввести один раз)'
      : 'Broker host is not specified (needs to be entered once)';
  }
  if (/:\/\//i.test(s) || s.includes('/') || s.includes('\\')) {
    return uk
      ? 'Вкажіть host без протоколу (https://, wss://) і слешів (/)'
      : 'Enter host without protocol (https://, wss://) or slashes (/)';
  }
  if (/\s/.test(s)) {
    return uk
      ? 'Host не повинен містити пробілів'
      : 'Host must not contain spaces';
  }
  return null;
}

export function validateMqttPrefixInput(raw: string, uk: boolean = langManager.lang === 'uk'): string | null {
  const s = raw.trim();
  if (!s) {
    return uk
      ? 'Не вказано префікс теми'
      : 'Topic prefix is not specified';
  }
  if (s.includes('#') || s.includes('+')) {
    return uk
      ? 'Префікс теми не повинен містити символи # або +'
      : 'Topic prefix must not contain # or +';
  }
  if (/\s/.test(s)) {
    return uk
      ? 'Префікс теми не повинен містити пробілів'
      : 'Topic prefix must not contain spaces';
  }
  return null;
}

export function validateMqttUserInput(raw: string, uk: boolean = langManager.lang === 'uk'): string | null {
  if (!raw.trim()) {
    return uk
      ? 'Не вказано логін додатка'
      : 'App username is not specified';
  }
  return null;
}

export interface MissingMqttFieldsInfo {
  missingHost: boolean;
  missingPrefix: boolean;
  missingUser: boolean;
  message: string;
}

export function getMissingMqttFieldsMessage(
  cfg: Partial<MqttCloudConfig>,
  uk: boolean = langManager.lang === 'uk'
): MissingMqttFieldsInfo | null {
  const missingHost = !String(cfg.host || '').trim();
  const missingPrefix = !String(cfg.prefix || '').trim();
  const missingUser = !String(cfg.username || '').trim();
  if (!missingHost && !missingPrefix && !missingUser) return null;

  if (missingHost) {
    const extra: string[] = [];
    if (missingPrefix) extra.push(uk ? 'префікс теми' : 'topic prefix');
    if (missingUser) extra.push(uk ? 'логін додатка' : 'app username');
    const base = uk
      ? 'Не вказано host брокера (потрібно ввести один раз)'
      : 'Broker host is not specified (needs to be entered once)';
    const message = extra.length > 0
      ? (uk ? `${base}. Також заповніть: ${extra.join(', ')}.` : `${base}. Also fill in: ${extra.join(', ')}.`)
      : base;
    return { missingHost, missingPrefix, missingUser, message };
  }

  const missing: string[] = [];
  if (missingPrefix) missing.push(uk ? 'префікс теми' : 'topic prefix');
  if (missingUser) missing.push(uk ? 'логін додатка' : 'app username');
  const message = missingPrefix && !missingUser
    ? (uk ? 'Не вказано префікс теми' : 'Topic prefix is not specified')
    : !missingPrefix && missingUser
    ? (uk ? 'Не вказано логін додатка' : 'App username is not specified')
    : (uk ? `Не заповнено: ${missing.join(', ')}` : `Missing required fields: ${missing.join(', ')}`);
  return { missingHost, missingPrefix, missingUser, message };
}

export function validateMqttWsPort(port: number, uk: boolean = langManager.lang === 'uk'): string | null {
  if (!Number.isFinite(port) || port < 1 || port > 65535) {
    return uk
      ? 'Вкажіть коректний порт WebSocket (1–65535), наприклад 8084, 8884 або 9001.'
      : 'Enter a valid WebSocket port (1–65535), e.g. 8084, 8884, or 9001.';
  }
  if (isTcpMqttPort(port)) {
    return uk
      ? `Порт ${Math.floor(port)} — це TCP MQTT, він не працює в браузері. Використовуйте WebSocket-порт (wss://): 8084, 8884 або 9001.`
      : `Port ${Math.floor(port)} is TCP MQTT and cannot be used in the browser. Use a WebSocket (wss://) port: 8084, 8884, or 9001.`;
  }
  return null;
}

export interface MqttHashPrefill {
  host?: string;
  wsPort: number;
  prefix?: string;
}

function decodeBase64Utf8(raw: string): string {
  const b64 = decodeURIComponent(raw).replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (b64.length % 4)) % 4;
  const bin = atob(b64 + '='.repeat(padLen));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

const viteEnv: Record<string, string | undefined> =
  ((import.meta as unknown as { env?: Record<string, string | undefined> }).env) || {};

export const SUGGESTED_MQTT_WS_PORT = 8084;

export const DEFAULT_MQTT_HOST =
  viteEnv.VITE_MQTT_HOST?.trim() || '';
const rawEnvWsPort = Number(viteEnv.VITE_MQTT_WS_PORT);
export const DEFAULT_MQTT_WS_PORT =
  Number.isFinite(rawEnvWsPort) && rawEnvWsPort >= 1 && rawEnvWsPort <= 65535
    ? Math.floor(rawEnvWsPort)
    : 0;
export const DEFAULT_MQTT_READONLY_USER =
  viteEnv.VITE_MQTT_READONLY_USER?.trim() || '';
export const DEFAULT_MQTT_ADMIN_USER =
  viteEnv.VITE_MQTT_ADMIN_USER?.trim() || '';
export const DEFAULT_MQTT_PREFIX =
  viteEnv.VITE_MQTT_PREFIX?.trim() || '';

class MqttCloudService {
  public config: MqttCloudConfig = {
    host: DEFAULT_MQTT_HOST,
    wsPort: DEFAULT_MQTT_WS_PORT,
    username: DEFAULT_MQTT_READONLY_USER,
    password: '',
    prefix: DEFAULT_MQTT_PREFIX,
  };

  public connectionState: 'disconnected' | 'connecting' | 'connected' | 'error' = 'disconnected';
  public hubStatus: 'online' | 'offline' | 'unknown' = 'unknown';
  public lastError: string | null = null;
  public lastUpdateMs: number = 0;
  public fwVersion: string = '';
  public hubImageKey: string = '';
  public otaState: string = 'idle';
  public otaMessage: string = '';
  public otaPercent: number = 0;
  public allowMosfet: boolean = false;
  public allowOta: boolean = false;
  public allowEeprom: boolean = false;
  public auditLog: MqttAuditEntry[] = [];
  public lastResult: MqttCommandResult | null = null;
  public nodeOtaStatus: MqttNodeOtaStatus | null = null;
  public unifiedOtaStatus: UnifiedOtaStatus | null = null;
  public dismissedUnifiedOtaSig: string = '';
  public dismissedNodeOtaSig: string = '';
  public dismissedHubOtaSig: string = '';
  public lastState: any = null;
  public rxCount: number = 0;
  public lastRxTopic: string = '';
  public lastStatusRaw: string = '';
  public lastStateRxMs: number = 0;
  public lastParseError: string = '';
  public subscribedFilter: string = '';

  public pendingHashPrefill: MqttHashPrefill | null = null;
  public hashPrefillNoticeActive: boolean = false;

  // Separate Control account state (ONLY in page memory — NEVER persisted to localStorage!)
  public ctrlState: 'disconnected' | 'connecting' | 'connected' | 'error' = 'disconnected';
  public ctrlError: string | null = null;
  public ctrlUsername: string = '';

  private client: MqttClient | null = null;
  private ctrlClient: MqttClient | null = null;
  private lastStateUptimeSec: number | null = null;
  private lastStateRaw: string = '';
  private pendingWaiters: Map<string, (res: MqttCommandResult) => void> = new Map();
  private listeners: Set<() => void> = new Set();

  constructor() {
    try {
      const savedHost = localStorage.getItem(LS_HOST);
      this.config.host = savedHost && savedHost.trim() ? savedHost.trim() : DEFAULT_MQTT_HOST;
      const rawPort = localStorage.getItem(LS_PORT);
      const p = rawPort ? Number(rawPort) : NaN;
      this.config.wsPort = Number.isFinite(p) && p >= 1 && p <= 65535 ? Math.floor(p) : DEFAULT_MQTT_WS_PORT;
      const savedUser = localStorage.getItem(LS_USER);
      this.config.username = savedUser && savedUser.trim() ? savedUser.trim() : DEFAULT_MQTT_READONLY_USER;
      this.config.password = localStorage.getItem(LS_PASS) || '';
      const savedPrefix = localStorage.getItem(LS_PREFIX);
      this.config.prefix = savedPrefix && savedPrefix.trim() ? savedPrefix.trim() : DEFAULT_MQTT_PREFIX;
    } catch {
      // ignore storage errors
    }
    this.applyHashPrefillFromUrl();
  }

  private applyHashPrefillFromUrl() {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash || '';
    if (!hash.startsWith('#mqtt=')) return;
    const raw = hash.slice(6);
    // Strip hash immediately so broker settings do not linger in the address bar/history
    try {
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } else {
        window.location.hash = '';
      }
    } catch {
      // ignore history errors
    }
    if (!raw || raw.length > 2048) return;
    try {
      const text = decodeBase64Utf8(raw);
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object') return;

      const prefill: MqttHashPrefill = { wsPort: 8084 };
      let appliedAny = false;

      if (typeof parsed.host === 'string') {
        const trimmedHost = parsed.host.trim();
        if (trimmedHost.length > 0 && trimmedHost.length <= 253 && validateMqttHostInput(trimmedHost) === null) {
          prefill.host = trimmedHost;
          this.config.host = trimmedHost;
          appliedAny = true;
        }
      }

      const rawPort = Number(parsed.wsPort);
      if (Number.isFinite(rawPort) && rawPort >= 1 && rawPort <= 65535 && !isTcpMqttPort(rawPort)) {
        prefill.wsPort = Math.floor(rawPort);
      } else {
        prefill.wsPort = 8084;
      }
      this.config.wsPort = prefill.wsPort;

      if (typeof parsed.prefix === 'string') {
        let trimmedPrefix = parsed.prefix.trim();
        while (trimmedPrefix.endsWith('/')) trimmedPrefix = trimmedPrefix.slice(0, -1);
        if (trimmedPrefix.length > 0 && trimmedPrefix.length <= 128 && validateMqttPrefixInput(trimmedPrefix) === null) {
          prefill.prefix = trimmedPrefix;
          this.config.prefix = trimmedPrefix;
          appliedAny = true;
        }
      }

      // Explicitly NEVER import username or password from URL hash
      if (!appliedAny) return;

      try {
        localStorage.setItem(LS_HOST, this.config.host);
        localStorage.setItem(LS_PORT, String(this.config.wsPort));
        localStorage.setItem(LS_PREFIX, this.config.prefix);
      } catch {
        // ignore storage errors
      }
      this.pendingHashPrefill = prefill;
      this.hashPrefillNoticeActive = true;
    } catch {
      // ignore malformed #mqtt= hash
    }
  }

  public consumeHashPrefill(): MqttHashPrefill | null {
    const p = this.pendingHashPrefill;
    this.pendingHashPrefill = null;
    return p;
  }

  public clearHashPrefillNotice() {
    if (!this.hashPrefillNoticeActive) return;
    this.hashPrefillNoticeActive = false;
    this.notify();
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  public startOptimisticOta(
    target: 'hub' | 'node',
    nodeId: number,
    expectedVersion?: string,
    nodeName?: string
  ) {
    this.dismissedUnifiedOtaSig = '';
    this.dismissedHubOtaSig = '';
    this.dismissedNodeOtaSig = '';
    const now = Date.now();
    const resolvedName =
      nodeName ||
      (target === 'hub'
        ? langManager.lang === 'uk'
          ? 'Хаб (батарея №1)'
          : 'Hub (Battery #1)'
        : undefined);
    this.unifiedOtaStatus = {
      target,
      nodeId,
      nodeName: resolvedName,
      phase: 'manifest',
      progress: 0,
      bytesDone: 0,
      bytesTotal: 0,
      version: expectedVersion,
      expectedVersion,
      ts: Math.floor(now / 1000),
      updatedAt: now,
      source: 'optimistic',
    };
    if (target === 'node' && nodeId >= 2) {
      this.nodeOtaStatus = {
        active: true,
        node: nodeId,
        state: 'downloading_hub',
        percent: 0,
        version: expectedVersion,
        updatedAt: now,
      };
    } else if (target === 'hub') {
      this.otaState = 'downloading';
      this.otaPercent = 0;
      this.otaMessage = '';
    }
    this.notify();
  }

  public setUnifiedOtaError(
    target: 'hub' | 'node',
    nodeId: number,
    errorCode: string,
    nodeName?: string
  ) {
    const now = Date.now();
    const prev = this.unifiedOtaStatus;
    this.dismissedUnifiedOtaSig = '';
    this.unifiedOtaStatus = {
      target,
      nodeId,
      nodeName: nodeName || (prev?.target === target && prev?.nodeId === nodeId ? prev.nodeName : undefined),
      phase: 'error',
      progress: prev?.target === target && prev?.nodeId === nodeId ? prev.progress : 0,
      bytesDone: prev?.target === target && prev?.nodeId === nodeId ? prev.bytesDone : 0,
      bytesTotal: prev?.target === target && prev?.nodeId === nodeId ? prev.bytesTotal : 0,
      error: errorCode,
      version: prev?.target === target && prev?.nodeId === nodeId ? prev.version : undefined,
      expectedVersion: prev?.target === target && prev?.nodeId === nodeId ? prev.expectedVersion : undefined,
      ts: Math.floor(now / 1000),
      updatedAt: now,
      source: 'mqtt',
    };
    if (target === 'node') {
      this.nodeOtaStatus = {
        active: false,
        node: nodeId,
        state: 'error',
        percent: this.unifiedOtaStatus.progress,
        error: errorCode,
        updatedAt: now,
      };
    } else {
      this.otaState = 'error';
      this.otaMessage = errorCode;
    }
    this.notify();
  }

  public dismissUnifiedOta() {
    if (this.unifiedOtaStatus) {
      const s = this.unifiedOtaStatus;
      this.dismissedUnifiedOtaSig = `${s.target}:${s.nodeId}:${s.phase}:${s.error || ''}:${s.version || ''}`;
    }
    if (this.nodeOtaStatus) {
      const n = this.nodeOtaStatus;
      this.dismissedNodeOtaSig = `node:${n.node}:${n.state}:${n.error || ''}:${n.version || ''}`;
    }
    this.dismissedHubOtaSig = `hub:${this.otaState}:${this.otaMessage}`;
    this.unifiedOtaStatus = null;
    if (this.nodeOtaStatus && (this.nodeOtaStatus.state === 'ok' || this.nodeOtaStatus.state === 'error')) {
      this.nodeOtaStatus = null;
    }
    esp32WifiService.dismissWifiOta();
    this.notify();
  }

  private checkRebootCompletionFromLiveState() {
    const s = this.unifiedOtaStatus;
    if (!s || s.phase !== 'rebooting') return;
    if (s.target === 'hub') {
      if (this.hubStatus === 'online' && this.fwVersion) {
        if (!s.expectedVersion || this.fwVersion === s.expectedVersion) {
          this.unifiedOtaStatus = {
            ...s,
            phase: 'done',
            progress: 100,
            bytesDone: s.bytesTotal || s.bytesDone,
            version: this.fwVersion,
            updatedAt: Date.now(),
            source: 'mqtt',
          };
          this.otaState = 'idle';
          this.otaPercent = 100;
        }
      }
    } else {
      const nd = esp32WifiService.nodesList.find((n) => n.id === s.nodeId);
      if (nd?.online && (!s.expectedVersion || nd.version === s.expectedVersion)) {
        this.unifiedOtaStatus = {
          ...s,
          phase: 'done',
          progress: 100,
          bytesDone: s.bytesTotal || s.bytesDone,
          version: nd.version || s.version,
          updatedAt: Date.now(),
          source: 'mqtt',
        };
      }
    }
  }

  public saveConfig(next: Partial<MqttCloudConfig>) {
    this.config = {
      ...this.config,
      ...next,
      host: next.host !== undefined ? sanitizeMqttHost(next.host) : this.config.host,
      prefix: next.prefix !== undefined ? sanitizeMqttPrefix(next.prefix) : this.config.prefix,
      wsPort: next.wsPort !== undefined ? next.wsPort : this.config.wsPort,
    };
    try {
      localStorage.setItem(LS_HOST, this.config.host);
      if (this.config.wsPort >= 1 && this.config.wsPort <= 65535) {
        localStorage.setItem(LS_PORT, String(this.config.wsPort));
      } else {
        localStorage.removeItem(LS_PORT);
      }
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
      host: DEFAULT_MQTT_HOST,
      wsPort: DEFAULT_MQTT_WS_PORT,
      username: DEFAULT_MQTT_READONLY_USER,
      password: '',
      prefix: DEFAULT_MQTT_PREFIX,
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
    return buildMqttWssUrl(cfg.host, cfg.wsPort || DEFAULT_MQTT_WS_PORT || SUGGESTED_MQTT_WS_PORT);
  }

  public connect(overrideCfg?: MqttCloudConfig) {
    const rawCfg = overrideCfg || this.config;
    const uk = langManager.lang === 'uk';
    const missing = getMissingMqttFieldsMessage(rawCfg, uk);
    if (missing) {
      this.disconnect();
      this.connectionState = 'error';
      this.lastError = missing.message;
      this.notify();
      return;
    }

    const hostErr = validateMqttHostInput(rawCfg.host, uk);
    if (hostErr) {
      this.disconnect();
      this.connectionState = 'error';
      this.lastError = hostErr;
      this.notify();
      return;
    }

    const prefixErr = validateMqttPrefixInput(rawCfg.prefix, uk);
    if (prefixErr) {
      this.disconnect();
      this.connectionState = 'error';
      this.lastError = prefixErr;
      this.notify();
      return;
    }

    if (overrideCfg) {
      this.saveConfig(overrideCfg);
    }
    this.disconnect();

    const cfg = this.config;
    const prefix = sanitizeMqttPrefix(cfg.prefix);
    const host = sanitizeMqttHost(cfg.host);

    const wsPortErr = validateMqttWsPort(cfg.wsPort || DEFAULT_MQTT_WS_PORT || SUGGESTED_MQTT_WS_PORT);
    if (wsPortErr) {
      this.connectionState = 'error';
      this.lastError = wsPortErr;
      this.notify();
      return;
    }

    this.connectionState = 'connecting';
    this.lastError = null;
    this.hubStatus = 'unknown';
    this.notify();

    const url = this.buildUrl({ ...cfg, host, prefix });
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
      if (this.client !== client) return;
      this.connectionState = 'connected';
      this.lastError = null;
      const filter = `${prefix}/#`;
      this.subscribedFilter = filter;
      client.subscribe(filter, { qos: 0 }, (err, granted) => {
        if (err) {
          this.lastError = err.message;
        } else if (Array.isArray(granted) && granted.some((g) => g.qos === 128)) {
          this.lastError =
            langManager.lang === 'uk'
              ? `Брокер заборонив підписку на ${filter} (перевірте ACL у EMQX).`
              : `Broker denied subscribe permission for ${filter} (check EMQX ACL).`;
        }
        this.notify();
      });
      this.notify();
    });

    client.on('message', (topic: string, payload: Uint8Array | string, packet: any) => {
      if (this.client !== client) return;
      const text =
        typeof payload === 'string'
          ? payload
          : new TextDecoder('utf-8').decode(payload);
      this.handleMessage(topic, text, Boolean(packet?.retain));
    });

    client.on('error', (err) => {
      if (this.client !== client) return;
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
    this.lastUpdateMs = 0;
    this.lastState = null;
    this.lastStateUptimeSec = null;
    this.lastStateRaw = '';
    this.rxCount = 0;
    this.lastRxTopic = '';
    this.lastStatusRaw = '';
    this.lastStateRxMs = 0;
    this.lastParseError = '';
    this.subscribedFilter = '';
    esp32WifiService.hasHubSnapshot = false;
    esp32WifiService.devicesRegistry = {
      total: 0,
      online: 0,
      counts: { hub: 0, node: 0, repeater: 0 },
      list: [],
      hubIp: '',
      source: 'fallback',
      updatedAt: 0,
    };
    bleManager.handleSourceOffline();
    this.notify();
  }

  private markAllNodesOffline() {
    esp32WifiService.onlineCount = 0;
    esp32WifiService.nodesList = esp32WifiService.nodesList.map((n) => ({
      ...n,
      online: false,
    }));
    if (esp32WifiService.devicesRegistry.list.length > 0) {
      esp32WifiService.devicesRegistry = {
        ...esp32WifiService.devicesRegistry,
        online: 0,
        list: esp32WifiService.devicesRegistry.list.map((d) => ({ ...d, online: false })),
      };
    }
    bleManager.handleSourceOffline();
    esp32WifiService.notifyExternal();
  }

  private applyNodesFromState(d: any, hubIsOnline: boolean) {
    if (!Array.isArray(d.nodes)) return;
    esp32WifiService.hasHubSnapshot = true;
    const mapped: MeshNodeInfo[] = d.nodes.slice(0, 10).map((n: any, idx: number) => {
      const id = Number(n.id || idx + 1);
      const rawOnline = id === 1 && n.local ? true : Boolean(n.online);
      const lastSeenSec = Number(n.lastSeenSec ?? 999999);
      const rawName = String(n.name || `Battery-${idx + 1}`);
      const bmsName = typeof n.bmsName === 'string' ? n.bmsName.trim() : '';
      const known = typeof n.known === 'boolean'
        ? n.known
        : isNodeKnown({ online: rawOnline, lastSeenSec, name: rawName });
      return {
        id,
        name: rawName,
        bmsName,
        known,
        online: hubIsOnline ? rawOnline : false,
        bmsConnected: Boolean(n.bmsConnected),
        lastSeenSec,
        voltage: Number(n.voltage || 0),
        current: Number(n.current || 0),
        limitA: typeof n.limitA === 'number' ? Number(n.limitA) : undefined,
        loadState: typeof n.loadState === 'number' ? Number(n.loadState) : undefined,
        soc: Number(n.soc || 0),
        power: Number(n.power || 0),
        capacityRemaining: Number(n.capacityRemaining || 0),
        capacityTotal: Number(n.capacityTotal || 100),
        cellCount: Number(n.cellCount || 16),
        fetStatus: typeof n.fetStatus === 'number' ? n.fetStatus : undefined,
        temperatures: Array.isArray(n.temperatures) ? n.temperatures : [],
        cellVoltages: Array.isArray(n.cellVoltages) ? n.cellVoltages : [],
        imageKey: n.imageKey,
        version: n.version,
        chip: n.chip,
        ip: typeof n.ip === 'string' ? n.ip.trim() : '',
        local: Boolean(n.local) || id === 1,
      };
    });
    mapped.sort((a, b) => a.id - b.id);
    esp32WifiService.nodesList = mapped;
    esp32WifiService.knownCount = typeof d.knownCount === 'number'
      ? Number(d.knownCount)
      : mapped.filter(isNodeKnown).length;
    esp32WifiService.onlineCount = hubIsOnline
      ? mapped.filter((n) => n.online).length
      : 0;

    if (hubIsOnline) {
      const active =
        mapped.find((n) => n.id === esp32WifiService.selectedNodeId) ||
        mapped.find((n) => n.online);
      if (active && active.online) {
        bleManager.updateFromExternalTelemetry({
          device_name: getBatteryDisplayName(active.id, active.name, active.bmsName),
          total_voltage: active.voltage,
          current: active.current,
          power: active.power,
          soc: active.soc,
          temperatures: active.temperatures || [],
          cell_voltages: active.cellVoltages || [],
          remaining_capacity: active.capacityRemaining,
          nominal_capacity: active.capacityTotal,
          cycle_count: 0,
          created_at: new Date(this.lastUpdateMs || Date.now()).toISOString(),
          isOnline: true,
          bmsConnected: Boolean(active.bmsConnected),
          source: 'mqtt',
        });
      } else {
        bleManager.handleSourceOffline();
      }
    } else {
      bleManager.handleSourceOffline();
    }
  }

  private handleMessage(topic: string, text: string, isRetained: boolean = false) {
    const prefix = sanitizeMqttPrefix(this.config.prefix);
    this.rxCount += 1;
    this.lastRxTopic = topic;

    if (topic === `${prefix}/status`) {
      const norm = text.trim().toLowerCase();
      this.lastStatusRaw = norm || text.trim();
      if (norm === 'online') {
        this.hubStatus = 'online';
        this.lastUpdateMs = Date.now();
        // If a retained state arrived just before status='online', apply node online flags now
        if (this.lastState) {
          this.applyNodesFromState(this.lastState, true);
          esp32WifiService.notifyExternal();
        }
      } else {
        this.hubStatus = 'offline';
        this.markAllNodesOffline();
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
        if (typeof d.percent === 'number') this.otaPercent = d.percent;
        if (typeof d.allowOta === 'boolean') this.allowOta = d.allowOta;

        const target: 'hub' | 'node' = d.target === 'node' ? 'node' : 'hub';
        const nodeId = Number(d.nodeId || (target === 'hub' ? 1 : 0));
        let phase = normalizeUnifiedOtaPhase(d.phase, d.state);
        const errStr = typeof d.error === 'string' && d.error.trim()
          ? d.error.trim()
          : phase === 'error' && typeof d.message === 'string' && d.message.trim()
          ? d.message.trim()
          : undefined;
        if (errStr) phase = 'error';

        const now = Date.now();
        const nowSec = Math.floor(now / 1000);
        const msgTs = typeof d.ts === 'number' ? d.ts : nowSec;
        const prev = this.unifiedOtaStatus;

        // Ignore stale retained 'done' from >10 min ago on connect
        const isStaleRetainedDone =
          isRetained &&
          phase === 'done' &&
          msgTs > 1700000000 &&
          Math.abs(nowSec - msgTs) > 600;

        if (phase === 'idle') {
          // If Hub rebooted and reconnected publishing idle /ota, verify version completion
          if (prev?.target === 'hub' && prev.phase === 'rebooting') {
            const ver = typeof d.version === 'string' ? d.version : this.fwVersion;
            if (!prev.expectedVersion || (ver && ver === prev.expectedVersion)) {
              this.unifiedOtaStatus = {
                ...prev,
                phase: 'done',
                progress: 100,
                bytesDone: prev.bytesTotal || prev.bytesDone,
                version: ver || prev.version,
                updatedAt: now,
                source: 'mqtt',
              };
            }
          }
          // Never wipe fresh optimistic state or existing error/done card on idle packet
        } else if (!isStaleRetainedDone) {
          const sameTarget = prev && prev.target === target && prev.nodeId === nodeId;
          const ver = typeof d.version === 'string' && d.version ? d.version : (sameTarget ? prev.version : undefined);
          const sig = `${target}:${nodeId}:${phase}:${errStr || ''}:${ver || ''}`;
          const isFinished = phase === 'done' || phase === 'error';

          if (!(isFinished && sig === this.dismissedUnifiedOtaSig)) {
            const lookupNode = target === 'node' ? esp32WifiService.nodesList.find((x) => x.id === nodeId) : undefined;
            const nodeName =
              sameTarget && prev.nodeName
                ? prev.nodeName
                : target === 'hub'
                ? langManager.lang === 'uk'
                  ? 'Хаб (батарея №1)'
                  : 'Hub (Battery #1)'
                : lookupNode
                ? getBatteryDisplayName(nodeId, lookupNode.name, lookupNode.bmsName, langManager.lang === 'uk')
                : undefined;

            this.unifiedOtaStatus = {
              target,
              nodeId,
              nodeName,
              phase,
              progress: Math.max(0, Math.min(100, Number(d.progress ?? d.percent ?? 0))),
              bytesDone: Number(d.bytesDone || 0),
              bytesTotal: Number(d.bytesTotal || 0),
              error: errStr,
              message: typeof d.message === 'string' && d.message.trim() ? d.message.trim() : undefined,
              version: ver,
              expectedVersion: sameTarget ? prev.expectedVersion : undefined,
              ts: msgTs,
              updatedAt: now,
              rebootStartedAt:
                phase === 'rebooting'
                  ? sameTarget && prev.phase === 'rebooting'
                    ? prev.rebootStartedAt || now
                    : now
                  : undefined,
              source: 'mqtt',
            };
          }
        }
      } catch {
        // ignore malformed json
      }
      this.notify();
      return;
    }

    if (topic === `${prefix}/ota/node`) {
      try {
        const d = JSON.parse(text);
        const nodeNum = Number(d.node || 0);
        const rawState = String(d.state || 'idle');
        const nextErr = typeof d.error === 'string' && d.error.trim() ? d.error.trim() : undefined;
        this.nodeOtaStatus = {
          active: typeof d.active === 'boolean' ? d.active : undefined,
          node: nodeNum,
          state: rawState,
          percent: Number(d.percent || 0),
          version: typeof d.version === 'string' ? d.version : undefined,
          error: nextErr,
          elapsedSec: typeof d.elapsedSec === 'number' ? d.elapsedSec : undefined,
          updatedAt: Date.now(),
        };
        if (nodeNum > 0 && rawState !== 'idle') {
          let phase = normalizeUnifiedOtaPhase(d.phase, rawState);
          if (nextErr) phase = 'error';
          const prev = this.unifiedOtaStatus;
          const sameTarget = prev && prev.target === 'node' && prev.nodeId === nodeNum;
          const now = Date.now();
          const sig = `node:${nodeNum}:${phase}:${nextErr || ''}:${this.nodeOtaStatus.version || ''}`;
          const isFinished = phase === 'done' || phase === 'error';
          if (!(isFinished && sig === this.dismissedUnifiedOtaSig)) {
            this.unifiedOtaStatus = {
              target: 'node',
              nodeId: nodeNum,
              nodeName: sameTarget ? prev.nodeName : undefined,
              phase,
              progress: Math.max(0, Math.min(100, Number(d.percent || 0))),
              bytesDone: Number(d.bytesDone ?? (sameTarget ? prev.bytesDone : 0)),
              bytesTotal: Number(d.bytesTotal ?? (sameTarget ? prev.bytesTotal : 0)),
              error: nextErr,
              message:
                typeof d.message === 'string' && d.message.trim()
                  ? d.message.trim()
                  : typeof this.otaMessage === 'string' && this.otaMessage.trim()
                  ? this.otaMessage.trim()
                  : undefined,
              version: this.nodeOtaStatus.version || (sameTarget ? prev.version : undefined),
              expectedVersion: sameTarget ? prev.expectedVersion : undefined,
              ts: Math.floor(now / 1000),
              updatedAt: now,
              rebootStartedAt:
                phase === 'rebooting'
                  ? sameTarget && prev.phase === 'rebooting'
                    ? prev.rebootStartedAt || now
                    : now
                  : undefined,
              source: 'mqtt',
            };
          }
        }
      } catch {
        // ignore malformed json
      }
      this.notify();
      return;
    }

    if (topic === `${prefix}/result`) {
      try {
        const d = JSON.parse(text) as MqttCommandResult;
        this.lastResult = d;
        if (!d.ok && (d.cmd === 'ota' || d.cmd === 'ota_node')) {
          const target: 'hub' | 'node' = d.cmd === 'ota_node' ? 'node' : 'hub';
          const nid = d.cmd === 'ota_node' ? Number(d.node || 0) : 1;
          this.setUnifiedOtaError(target, nid, d.error || 'ota_failed');
        }
        const waiter = d.id ? this.pendingWaiters.get(d.id) : undefined;
        if (waiter) {
          this.pendingWaiters.delete(d.id);
          waiter(d);
        }
      } catch {
        // ignore malformed json
      }
      this.notify();
      return;
    }

    if (topic === `${prefix}/audit`) {
      try {
        const arr = JSON.parse(text);
        if (Array.isArray(arr)) {
          this.auditLog = arr.slice(-20);
        }
      } catch {
        // ignore malformed json
      }
      this.notify();
      return;
    }

    if (topic === `${prefix}/state`) {
      try {
        const d = JSON.parse(text);
        this.lastParseError = '';
        this.lastStateRxMs = Date.now();

        const nowSec = Math.floor(Date.now() / 1000);
        const pktTs = typeof d.ts === 'number' && d.ts > 1700000000 ? d.ts : null;
        const pktUptime = typeof d.uptimeSec === 'number' ? d.uptimeSec : null;
        const isUptimeAdvancing =
          pktUptime !== null &&
          this.lastStateUptimeSec !== null &&
          pktUptime !== this.lastStateUptimeSec;
        const isPayloadChanged =
          this.lastStateRaw !== '' && text !== this.lastStateRaw;
        const isTsFresh = pktTs !== null && Math.abs(nowSec - pktTs) <= 60;

        this.lastState = d;
        this.lastStateUptimeSec = pktUptime;
        this.lastStateRaw = text;

        // Non-retained packets are always live.
        // Brokers that forward retained=true on live updates (e.g. retain-as-published)
        // are also treated as live if uptime/payload advances or if status is not 'offline' and ts is fresh.
        // A stale retained state delivered on subscribe still NEVER overrides status='offline'.
        const isFreshLiveState =
          !isRetained ||
          isUptimeAdvancing ||
          isPayloadChanged ||
          (this.hubStatus !== 'offline' && isTsFresh);

        if (isFreshLiveState) {
          this.lastUpdateMs = Date.now();
          this.hubStatus = 'online';
        }
        const hubIsOnline = isFreshLiveState || this.hubStatus === 'online';
        if (typeof d.fwVersion === 'string') this.fwVersion = d.fwVersion;
        if (typeof d.imageKey === 'string') this.hubImageKey = d.imageKey;
        if (typeof d.allowMosfet === 'boolean') this.allowMosfet = d.allowMosfet;
        if (typeof d.allowOta === 'boolean') this.allowOta = d.allowOta;
        if (typeof d.allowEeprom === 'boolean') this.allowEeprom = d.allowEeprom;
        if (typeof d.otaState === 'string') this.otaState = d.otaState;
        if (typeof d.otaMessage === 'string') this.otaMessage = d.otaMessage;
        if (typeof d.otaPercent === 'number') this.otaPercent = d.otaPercent;
        if (d.nodeOta && typeof d.nodeOta === 'object' && d.nodeOta.node && d.nodeOta.state) {
          const nextState = String(d.nodeOta.state || 'idle');
          const nextNode = Number(d.nodeOta.node || 0);
          const nextVer = typeof d.nodeOta.version === 'string' ? d.nodeOta.version : undefined;
          const nextErr = typeof d.nodeOta.error === 'string' ? d.nodeOta.error : undefined;
          const nextSig = `node:${nextNode}:${nextState}:${nextErr || ''}:${nextVer || ''}`;
          const isFinished = nextState === 'ok' || nextState === 'error';
          if (!(isFinished && nextSig === this.dismissedNodeOtaSig)) {
            this.nodeOtaStatus = {
              active: typeof d.nodeOta.active === 'boolean' ? d.nodeOta.active : undefined,
              node: nextNode,
              state: nextState,
              percent: Number(d.nodeOta.percent || 0),
              version: nextVer,
              error: nextErr,
              elapsedSec: typeof d.nodeOta.elapsedSec === 'number' ? d.nodeOta.elapsedSec : undefined,
              updatedAt: Date.now(),
            };
          }
        }

        // Feed into shared esp32WifiService structures so Dashboard/Fleet/RuntimeEstimator work seamlessly
        esp32WifiService.isDemoMode = false;
        esp32WifiService.hubRole = Number(d.role || 3);
        esp32WifiService.hubChannel = Number(d.channel || 6);
        esp32WifiService.onlineCount = hubIsOnline ? Number(d.onlineCount || 0) : 0;
        esp32WifiService.totalPower = Number(d.totalPower || 0);
        esp32WifiService.totalCapacityAh = Number(d.totalCapacityAh || 0);
        esp32WifiService.remainingCapacityAh = Number(d.remainingCapacityAh || 0);
        if (typeof d.breakerTotalA === 'number') esp32WifiService.breakerTotalA = Number(d.breakerTotalA || 0);
        if (typeof d.totalLoadState === 'number') esp32WifiService.totalLoadState = Number(d.totalLoadState || 0);
        if (isFreshLiveState) {
          esp32WifiService.status.lastFetchTime = new Date().toLocaleTimeString(
            langManager.lang === 'uk' ? 'uk-UA' : 'en-GB'
          );
        }

        if (Array.isArray(d.idConflicts)) {
          esp32WifiService.idConflicts = d.idConflicts
            .filter((c: any) => c && typeof c.mac === 'string' && c.mac.trim())
            .map((c: any) => ({
              mac: String(c.mac).trim(),
              ageSec: typeof c.ageSec === 'number' ? c.ageSec : undefined,
            }));
        } else {
          esp32WifiService.idConflicts = [];
        }

        this.applyNodesFromState(d, hubIsOnline);
        if (isFreshLiveState) {
          this.checkRebootCompletionFromLiveState();
        }

        if (d.devices && typeof d.devices === 'object' && Array.isArray(d.devices.list)) {
          const parseRole = (r: any): number => {
            if (r === 'hub' || Number(r) === 3) return 3;
            if (r === 'repeater' || Number(r) === 2) return 2;
            return 1;
          };
          const list: NetworkDeviceInfo[] = d.devices.list.map((dev: any) => {
            const role = parseRole(dev.role);
            return {
              mac: String(dev.mac || ''),
              role,
              name: String(dev.name || ''),
              version: String(dev.ver || dev.fwVersion || dev.version || ''),
              bmsSlots: Number(dev.batt ?? dev.bmsCount ?? dev.bmsSlots ?? 0),
              ip: typeof dev.ip === 'string' ? dev.ip.trim() : '',
              apSsid: typeof dev.apSsid === 'string' ? dev.apSsid.trim() : undefined,
              lastSeenSec: typeof dev.lastSeenSec === 'number' ? dev.lastSeenSec : (dev.online ? 0 : 999999),
              online: hubIsOnline ? Boolean(dev.online) : false,
              self: role === 3,
            };
          });
          const hubEntry = list.find((x) => x.role === 3 && x.ip);
          const fallbackHubIp = typeof d.wifiInfo === 'string' ? d.wifiInfo.trim() : '';
          esp32WifiService.devicesRegistry = {
            total: typeof d.devices.total === 'number' ? Number(d.devices.total) : list.length,
            online: hubIsOnline
              ? (typeof d.devices.online === 'number'
                  ? Number(d.devices.online)
                  : list.filter((x) => x.online).length)
              : 0,
            counts: {
              hub: list.filter((x) => x.role === 3).length,
              node: list.filter((x) => x.role === 1).length,
              repeater: list.filter((x) => x.role === 2).length,
            },
            list,
            hubIp: hubEntry?.ip || fallbackHubIp,
            fallback: false,
            source: 'mqtt',
            updatedAt: Date.now(),
          };
        } else {
          esp32WifiService.devicesRegistry = esp32WifiService.buildFallbackDevicesRegistry('mqtt', hubIsOnline);
        }

        esp32WifiService.notifyExternal();
      } catch (err: any) {
        this.lastParseError = err?.message || 'Invalid JSON in /state';
      }
      this.notify();
    }
  }

  // ─── In-memory Control Client (publish-only to <prefix>/cmd) ──
  public connectControl(username: string, password: string) {
    this.disconnectControl();
    const host = sanitizeMqttHost(this.config.host);
    const prefix = sanitizeMqttPrefix(this.config.prefix);
    if (!host || !prefix || !username.trim()) {
      this.ctrlState = 'error';
      this.ctrlError = langManager.lang === 'uk'
        ? 'Потрібно вказати host, префікс і логін керування.'
        : 'Host, prefix, and control username are required';
      this.notify();
      return;
    }

    const wsPortErr = validateMqttWsPort(this.config.wsPort || DEFAULT_MQTT_WS_PORT || SUGGESTED_MQTT_WS_PORT);
    if (wsPortErr) {
      this.ctrlState = 'error';
      this.ctrlError = wsPortErr;
      this.notify();
      return;
    }

    this.ctrlUsername = username.trim();
    this.ctrlState = 'connecting';
    this.ctrlError = null;
    this.notify();

    const url = this.buildUrl({ ...this.config, host, prefix });
    const client = mqtt.connect(url, {
      username: username.trim(),
      password: password || undefined,
      clientId: `jbd-web-${Math.random().toString(16).slice(2, 10)}`,
      clean: true,
      reconnectPeriod: 0,
      connectTimeout: 10000,
    });
    this.ctrlClient = client;

    client.on('connect', () => {
      if (this.ctrlClient !== client) return;
      this.ctrlState = 'connected';
      this.ctrlError = null;
      this.notify();
    });

    client.on('error', (err) => {
      if (this.ctrlClient !== client) return;
      this.ctrlState = 'error';
      this.ctrlError = err.message || 'Control auth/connection error';
      this.notify();
    });

    client.on('close', () => {
      if (this.ctrlClient === client && this.ctrlState === 'connected') {
        this.ctrlState = 'disconnected';
        this.notify();
      }
    });
  }

  public disconnectControl() {
    if (this.ctrlClient) {
      try {
        this.ctrlClient.end(true);
      } catch {
        // ignore
      }
      this.ctrlClient = null;
    }
    this.ctrlState = 'disconnected';
    this.ctrlError = null;
    this.ctrlUsername = '';
    this.notify();
  }

  private nextCmdId(tag: string): string {
    return `${tag}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 7)}`;
  }

  private sendCommandAndWait(payload: Record<string, any>, timeoutMs = 15000): Promise<MqttCommandResult> {
    return new Promise((resolve) => {
      const publisher = this.ctrlClient?.connected ? this.ctrlClient : null;
      const id = String(payload.id || this.nextCmdId('cmd'));
      const cmdLabel = String(
        payload.eeprom
          ? `eeprom_${payload.eeprom}`
          : payload.mosfet
          ? 'mosfet'
          : payload.ota === 'node'
          ? 'ota_node'
          : payload.ota
          ? 'ota'
          : 'cmd'
      );
      if (!publisher) {
        resolve({
          id,
          cmd: cmdLabel,
          node: Number(payload.node || 0),
          ok: false,
          verified: false,
          error: 'control_not_connected',
        });
        return;
      }

      const timer = setTimeout(() => {
        this.pendingWaiters.delete(id);
        resolve({
          id,
          cmd: cmdLabel,
          node: Number(payload.node || 0),
          ok: false,
          verified: false,
          error: 'timeout',
        });
      }, timeoutMs);

      this.pendingWaiters.set(id, (res) => {
        clearTimeout(timer);
        resolve(res);
      });

      const prefix = sanitizeMqttPrefix(this.config.prefix);
      const body = JSON.stringify({
        ...payload,
        id,
        ts: Math.floor(Date.now() / 1000),
      });
      publisher.publish(`${prefix}/cmd`, body, { qos: 1 }, (err) => {
        if (err) {
          clearTimeout(timer);
          this.pendingWaiters.delete(id);
          resolve({
            id,
            cmd: cmdLabel,
            node: Number(payload.node || 0),
            ok: false,
            verified: false,
            error: err.message || 'publish_failed',
          });
        }
      });
    });
  }

  public sendMosfetCommand(node: number, mask: number): Promise<MqttCommandResult> {
    return this.sendCommandAndWait({
      id: this.nextCmdId('mos'),
      node,
      mosfet: { mask },
    }, 12000);
  }

  public sendEepromReadCommand(node: number): Promise<MqttCommandResult> {
    return this.sendCommandAndWait({
      id: this.nextCmdId('er'),
      node,
      eeprom: 'read',
    }, 15000);
  }

  public sendEepromWriteCommand(node: number, regs: Record<string, number>): Promise<MqttCommandResult> {
    return this.sendCommandAndWait({
      id: this.nextCmdId('ew'),
      node,
      eeprom: 'write',
      regs,
    }, 25000);
  }

  public sendNodeOtaCommand(node: number): Promise<MqttCommandResult> {
    return this.sendCommandAndWait({
      id: this.nextCmdId('nota'),
      node,
      ota: 'node',
    }, 60000);
  }

  public publishMosfet(node: number, mask: number): boolean {
    const pub = this.ctrlClient?.connected ? this.ctrlClient : (this.client?.connected ? this.client : null);
    if (!pub || !this.allowMosfet) return false;
    if (node < 1 || node > 10 || mask < 0 || mask > 3) return false;
    const prefix = sanitizeMqttPrefix(this.config.prefix);
    pub.publish(
      `${prefix}/cmd`,
      JSON.stringify({ id: this.nextCmdId('mos'), ts: Math.floor(Date.now() / 1000), node, mosfet: { mask } })
    );
    return true;
  }

  public publishOtaUpdate(): boolean {
    const pub = this.ctrlClient?.connected ? this.ctrlClient : (this.client?.connected ? this.client : null);
    if (!pub || !this.allowOta) return false;
    const prefix = sanitizeMqttPrefix(this.config.prefix);
    pub.publish(
      `${prefix}/cmd`,
      JSON.stringify({ id: this.nextCmdId('ota'), ts: Math.floor(Date.now() / 1000), ota: 'update' })
    );
    return true;
  }

  public testConnection(cfg: MqttCloudConfig): Promise<{ ok: boolean; status: string; error?: string }> {
    return new Promise((resolve) => {
      const uk = langManager.lang === 'uk';
      const missing = getMissingMqttFieldsMessage(cfg, uk);
      if (missing) {
        resolve({ ok: false, status: 'invalid', error: missing.message });
        return;
      }

      const hostErr = validateMqttHostInput(cfg.host, uk);
      if (hostErr) {
        resolve({ ok: false, status: 'invalid_host', error: hostErr });
        return;
      }

      const prefixErr = validateMqttPrefixInput(cfg.prefix, uk);
      if (prefixErr) {
        resolve({ ok: false, status: 'invalid_prefix', error: prefixErr });
        return;
      }

      const host = sanitizeMqttHost(cfg.host);
      const prefix = sanitizeMqttPrefix(cfg.prefix);

      const wsPortErr = validateMqttWsPort(cfg.wsPort || DEFAULT_MQTT_WS_PORT || SUGGESTED_MQTT_WS_PORT);
      if (wsPortErr) {
        resolve({ ok: false, status: 'invalid_port', error: wsPortErr });
        return;
      }

      let done = false;
      let brokerConnected = false;
      let statusWaitTimer: ReturnType<typeof setTimeout> | null = null;
      const finish = (res: { ok: boolean; status: string; error?: string }, c?: MqttClient) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (statusWaitTimer) clearTimeout(statusWaitTimer);
        if (c) {
          try { c.end(true); } catch { /* ignore */ }
        }
        resolve(res);
      };

      const url = this.buildUrl({ ...cfg, host, prefix });
      const client = mqtt.connect(url, {
        username: cfg.username || undefined,
        password: cfg.password || undefined,
        clientId: `jbd-web-${Math.random().toString(16).slice(2, 10)}`,
        clean: true,
        reconnectPeriod: 0,
        connectTimeout: 10000,
      });

      const timer = setTimeout(() => {
        if (brokerConnected) {
          finish({ ok: false, status: 'offline' }, client);
        } else {
          finish({ ok: false, status: 'timeout' }, client);
        }
      }, 12000);

      client.on('connect', () => {
        brokerConnected = true;
        client.subscribe(`${prefix}/status`, { qos: 0 }, (err) => {
          if (err) {
            finish({ ok: false, status: 'error', error: err.message }, client);
            return;
          }
          // Wait briefly for a retained hub status message; if none exists yet
          // (e.g. pre-flash test on a new EMQX cluster), treat broker WSS as reachable.
          if (statusWaitTimer) clearTimeout(statusWaitTimer);
          statusWaitTimer = setTimeout(() => {
            finish({ ok: false, status: 'offline' }, client);
          }, 2500);
        });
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
