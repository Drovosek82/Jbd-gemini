import mqtt, { MqttClient } from 'mqtt';
import {
  esp32WifiService,
  MeshNodeInfo,
  NetworkDeviceInfo,
  UnifiedOtaPhase,
  UnifiedOtaStatus,
  getBatteryDisplayName,
  isNodeKnown,
  isNodeVisibleInFleet,
  isUnifiedOtaActivePhase,
  normalizeUnifiedOtaPhase,
} from './esp32WifiService';
import { bleManager } from './bleManager';
import { isValidSocCurve, parseSocCurveArray } from './batteryChemistry';
import { langManager, translations } from './i18n';
import {
  LS_KEYS,
  onStorageCategoryReset,
  safeGetItem,
  safeRemoveItem,
  safeSetItem,
} from './storageManager';
import { otaAttemptHistory } from './otaAttemptHistory';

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
  oldValues?: Record<string, any>;
  newValues?: Record<string, any>;
  trace?: string[];
}

export interface MqttAuditEntry {
  ts: number;
  id: string;
  cmd: string;
  node: number;
  ok: boolean;
  verified: boolean;
  error?: string;
  params?: string;
  changes?: Record<string, any>;
}

export interface MqttNodeOtaStatus {
  active?: boolean;
  node: number;
  state: string; // 'downloading_hub' | 'accepted' | 'connecting' | 'downloading' | 'verifying' | 'rebooting' | 'ok' | 'error' | 'idle'
  percent: number;
  version?: string;
  error?: string;
  elapsedSec?: number;
  trace?: string[];
  source?: 'direct' | 'mesh';
  updatedAt: number;
}

export interface MqttLastTargetOtaStatus {
  target: 'hub' | 'node';
  nodeId: number;
  phase: string;
  state: string;
  percent: number;
  error?: string;
  message?: string;
  version?: string;
  source?: 'direct' | 'mesh';
  rollback?: boolean;
  ts?: number;
  updatedAt: number;
}

export interface HubEntry {
  hubId: string;
  lastSeenMs: number;
  lastReceivedAt: number;
  online: boolean;
  presence?: 'online' | 'offline' | 'unknown';
  fw?: string;
  ip?: string;
  ch?: number;
  uptimeSec?: number;
  onlineCount?: number;
}

interface HubCachedData {
  hubStatus: 'online' | 'offline' | 'unknown';
  lastStatusRaw: string;
  lastUpdateMs: number;
  lastReceivedAt: number;
  lastState: any;
  lastStateUptimeSec: number | null;
  lastStateRaw: string;
  lastStateRxMs: number;
  fwVersion: string;
  hubImageKey: string;
  otaState: string;
  otaMessage: string;
  otaPercent: number;
  allowMosfet: boolean;
  allowOta: boolean;
  allowEeprom: boolean;
  allowNodeDirectOta: boolean;
  cmdSubscribed: boolean | null;
  auditLog: MqttAuditEntry[];
  auditSupported: boolean | null;
  lastResult: MqttCommandResult | null;
  nodeOtaStatus: MqttNodeOtaStatus | null;
  unifiedOtaStatus: UnifiedOtaStatus | null;
  lastOtaStatusByTarget: Record<string, MqttLastTargetOtaStatus>;
  otaTrace: string[];
}

const LS_HOST = LS_KEYS.CLOUD_HOST;
const LS_PORT = LS_KEYS.CLOUD_PORT;
const LS_USER = LS_KEYS.CLOUD_USER;
const LS_PASS = LS_KEYS.CLOUD_PASS;
const LS_PREFIX = LS_KEYS.CLOUD_PREFIX;
const LS_AUTOCONNECT = LS_KEYS.CLOUD_AUTOCONNECT;
const LS_MODE = LS_KEYS.CLOUD_MODE;
const LS_CTRL_USER = LS_KEYS.CLOUD_CTRL_USER;
const LS_CTRL_PASS = LS_KEYS.CLOUD_CTRL_PASS;
const LS_CTRL_REMEMBER = LS_KEYS.CLOUD_CTRL_REMEMBER;
const LS_SELECTED_HUB = LS_KEYS.CLOUD_SELECTED_HUB;
const LS_DELETED_HUBS = LS_KEYS.CLOUD_DELETED_HUBS;
const LS_NODE_OTA_SOURCES = 'jbd_node_ota_sources';

export type MqttCloudMode = 'view' | 'view+control';

const RECONNECT_DELAYS_SEC = [1, 2, 5, 10, 30] as const;

export type MqttStatusKind =
  | 'connected'
  | 'connecting'
  | 'retrying'
  | 'manual_off'
  | 'auth_error'
  | 'incomplete'
  | 'idle';

export interface MqttStatusSummary {
  kind: MqttStatusKind;
  label: string;
}

function isMqttAuthError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; returnCode?: unknown; message?: unknown };
  const code = Number(e.code ?? e.returnCode);
  // MQTT v3.1.1 CONNACK rc 4 (bad user/pass) & rc 5 (not authorized); MQTT v5 134/135
  if (code === 4 || code === 5 || code === 134 || code === 135) return true;
  const msg = typeof e.message === 'string' ? e.message : '';
  return /not authorized|bad user|username or password|unauthorized|connection refused:\s*(bad username|not authorized)|\brc[:=\s]*(4|5)\b|reason\s*code[:=\s]*(134|135)\b/i.test(msg);
}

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
  while (s.startsWith('/')) s = s.slice(1);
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
  public lastReceivedAt: number = 0;
  public fwVersion: string = '';
  public hubImageKey: string = '';
  public otaState: string = 'idle';
  public otaMessage: string = '';
  public otaPercent: number = 0;
  public allowMosfet: boolean = false;
  public allowOta: boolean = false;
  public allowEeprom: boolean = false;
  public allowNodeDirectOta: boolean = true;
  public nodeOtaSources: Record<number, 'direct' | 'mesh'> = {};
  public lastOtaAvailable: any = null;
  public cmdSubscribed: boolean | null = null;
  public auditLog: MqttAuditEntry[] = [];
  public auditSupported: boolean | null = null;
  public lastResult: MqttCommandResult | null = null;
  public nodeOtaStatus: MqttNodeOtaStatus | null = null;
  public unifiedOtaStatus: UnifiedOtaStatus | null = null;
  public lastOtaStatusByTarget: Record<string, MqttLastTargetOtaStatus> = {};
  public otaTrace: string[] = [];
  public dismissedUnifiedOtaSig: string = '';
  public dismissedNodeOtaSig: string = '';
  public dismissedHubOtaSig: string = '';
  public lastState: any = null;
  public rxCount: number = 0;
  public lastRxTopic: string = '';
  public lastStatusRaw: string = '';
  public lastStateRxMs: number = 0;
  public lastParseError: string = '';
  public lastParseErrorDetail: string = '';
  public subscribedFilter: string = '';
  private warnedDropTopics: Set<string> = new Set();
  private warnedDeletedHubs: Set<string> = new Set();

  // Multi-Hub discovery registry & active selection
  public hubs: Map<string, HubEntry> = new Map();
  public selectedHubId: string = '';
  private userSelectedHubInSession: boolean = false;
  private hubCaches: Map<string, HubCachedData> = new Map();
  private deletedHubIds: Set<string> = new Set();

  // Legacy MQTT topic format detection (<prefix>/status, <prefix>/state)
  public legacyTopicRxCount: number = 0;
  public modernTopicRxCount: number = 0;
  public legacyOnlyDetected: boolean = false;
  private legacyDetectTimer: ReturnType<typeof setTimeout> | null = null;

  public pendingHashPrefill: MqttHashPrefill | null = null;
  public hashPrefillNoticeActive: boolean = false;

  // Auto-connect & persistent retry state
  public autoConnectEnabled: boolean = false;
  public manuallyDisconnected: boolean = false;
  public authFailed: boolean = false;
  public reconnectAttempt: number = 0;
  public nextRetryInSec: number = 0;

  // Separate Control account state (password is NEVER persisted; username optional)
  public cloudMode: MqttCloudMode = 'view';
  public singleSessionActive: boolean = false;
  public ctrlState: 'disconnected' | 'connecting' | 'connected' | 'error' = 'disconnected';
  public ctrlError: string | null = null;
  public ctrlUsername: string = '';
  public ctrlRemember: boolean = false;
  public ctrlAuthModalOpen: boolean = false;
  public ctrlAuthPendingLabel: string = '';
  public ctrlAuthHasPendingAction: boolean = false;

  private ctrlSavedUser: string = '';
  private ctrlAuthPendingAction: (() => void | Promise<void>) | null = null;
  private ctrlManualDisconnect: boolean = false;

  private client: MqttClient | null = null;
  private ctrlClient: MqttClient | null = null;
  private lastStateUptimeSec: number | null = null;
  private lastStateRaw: string = '';
  private pendingWaiters: Map<string, (res: MqttCommandResult) => void> = new Map();
  private listeners: Set<() => void> = new Set();
  private sessionOtaTargets: Set<string> = new Set();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private optimisticOtaTimer: ReturnType<typeof setTimeout> | null = null;
  private nextRetryAtMs: number = 0;
  private backoffIdx: number = 0;
  private isConnectAttemptInFlight: boolean = false;
  private lastImmediateReconnectMs: number = 0;
  private networkListenersAttached: boolean = false;

  constructor() {
    try {
      const savedHost = safeGetItem(LS_HOST);
      this.config.host = savedHost && savedHost.trim() ? savedHost.trim() : DEFAULT_MQTT_HOST;
      const rawPort = safeGetItem(LS_PORT);
      const p = rawPort ? Number(rawPort) : NaN;
      this.config.wsPort = Number.isFinite(p) && p >= 1 && p <= 65535 ? Math.floor(p) : DEFAULT_MQTT_WS_PORT;
      const savedUser = safeGetItem(LS_USER);
      this.config.username = savedUser && savedUser.trim() ? savedUser.trim() : DEFAULT_MQTT_READONLY_USER;
      this.config.password = safeGetItem(LS_PASS) || '';
      const savedPrefix = safeGetItem(LS_PREFIX);
      this.config.prefix = savedPrefix && savedPrefix.trim() ? savedPrefix.trim() : DEFAULT_MQTT_PREFIX;
      const savedDeletedRaw = safeGetItem(LS_DELETED_HUBS);
      if (savedDeletedRaw) {
        const parsedDeleted = JSON.parse(savedDeletedRaw);
        if (Array.isArray(parsedDeleted)) {
          parsedDeleted.forEach((id) => {
            if (typeof id === 'string' && id.trim()) {
              this.deletedHubIds.add(id.trim());
            }
          });
        }
      }
      const savedHub = safeGetItem(LS_SELECTED_HUB);
      const cleanSavedHub = savedHub && savedHub.trim() ? savedHub.trim() : '';
      this.selectedHubId = cleanSavedHub && !this.deletedHubIds.has(cleanSavedHub) ? cleanSavedHub : '';
    } catch {
      // ignore storage errors
    }
    this.applyHashPrefillFromUrl();

    const savedAuto = safeGetItem(LS_AUTOCONNECT);
    if (savedAuto === 'false') {
      this.autoConnectEnabled = false;
      this.manuallyDisconnected = this.isConfigComplete();
    } else if (savedAuto === 'true') {
      this.autoConnectEnabled = true;
      this.manuallyDisconnected = false;
    } else {
      // Default ON when config is complete
      this.autoConnectEnabled = this.isConfigComplete();
      this.manuallyDisconnected = false;
    }

    // Never persist the control password — purge any legacy saved password immediately
    safeRemoveItem(LS_CTRL_PASS);
    safeRemoveItem(LS_CTRL_REMEMBER);
    const savedMode = safeGetItem(LS_MODE);
    this.cloudMode = savedMode === 'view+control' ? 'view+control' : 'view';
    const savedCtrlUser = (safeGetItem(LS_CTRL_USER) || '').trim();
    if (savedCtrlUser) {
      this.ctrlRemember = true;
      this.ctrlSavedUser = savedCtrlUser;
    }

    onStorageCategoryReset('cloud', () => {
      this.clearSavedConfig();
    });
    onStorageCategoryReset('settings', () => {
      this.dismissedUnifiedOtaSig = '';
      this.dismissedNodeOtaSig = '';
      this.dismissedHubOtaSig = '';
      this.selectedHubId = '';
      this.userSelectedHubInSession = false;
      this.deletedHubIds.clear();
      this.notify();
    });

    this.attachNetworkListeners();
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        if (
          this.autoConnectEnabled &&
          !this.manuallyDisconnected &&
          !this.authFailed &&
          this.isConfigComplete() &&
          this.connectionState === 'disconnected' &&
          !this.client
        ) {
          this.connect(undefined, { isRetry: false, enableAutoConnect: false });
        }
      }, 0);
    }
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
        const trimmedPrefix = sanitizeMqttPrefix(parsed.prefix);
        if (trimmedPrefix.length > 0 && trimmedPrefix.length <= 128 && validateMqttPrefixInput(trimmedPrefix) === null) {
          prefill.prefix = trimmedPrefix;
          this.config.prefix = trimmedPrefix;
          appliedAny = true;
        }
      }

      // Explicitly NEVER import username or password from URL hash
      if (!appliedAny) return;

      safeSetItem(LS_HOST, this.config.host);
      safeSetItem(LS_PORT, String(this.config.wsPort));
      safeSetItem(LS_PREFIX, this.config.prefix);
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

  private otaTargetKey(target: 'hub' | 'node', nodeId: number): string {
    return target === 'hub' ? 'hub:1' : `node:${nodeId}`;
  }

  private clearOptimisticOtaTimer() {
    if (this.optimisticOtaTimer !== null) {
      clearTimeout(this.optimisticOtaTimer);
      this.optimisticOtaTimer = null;
    }
  }

  public startOptimisticOta(
    target: 'hub' | 'node',
    nodeId: number,
    expectedVersion?: string,
    nodeName?: string,
    cmdId?: string
  ) {
    this.clearOptimisticOtaTimer();
    this.dismissedUnifiedOtaSig = '';
    this.dismissedHubOtaSig = '';
    this.dismissedNodeOtaSig = '';
    otaAttemptHistory.clearDismissedBanner();
    this.sessionOtaTargets.add(this.otaTargetKey(target, nodeId));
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
      hasValidTs: true,
      startedInSession: true,
      updatedAt: now,
      cmdId,
      source: 'optimistic',
    };
    this.optimisticOtaTimer = setTimeout(() => {
      this.optimisticOtaTimer = null;
      const cur = this.unifiedOtaStatus;
      if (
        cur &&
        cur.source === 'optimistic' &&
        isUnifiedOtaActivePhase(cur.phase) &&
        cur.target === target &&
        cur.nodeId === nodeId &&
        cur.updatedAt === now
      ) {
        this.unifiedOtaStatus = {
          ...cur,
          phase: 'error',
          progress: 0,
          error: 'hub_no_response',
          startedInSession: true,
          updatedAt: Date.now(),
        };
        this.notify();
      }
    }, 15_000);
    this.notify();
  }

  public setUnifiedOtaError(
    target: 'hub' | 'node',
    nodeId: number,
    errorCode: string,
    nodeName?: string
  ) {
    this.clearOptimisticOtaTimer();
    const now = Date.now();
    const prev = this.unifiedOtaStatus;
    const ver = prev?.target === target && prev?.nodeId === nodeId ? prev.version : undefined;
    this.dismissedUnifiedOtaSig = '';
    otaAttemptHistory.clearDismissedBanner();
    this.sessionOtaTargets.add(this.otaTargetKey(target, nodeId));
    this.unifiedOtaStatus = {
      target,
      nodeId,
      nodeName: nodeName || (prev?.target === target && prev?.nodeId === nodeId ? prev.nodeName : undefined),
      phase: 'error',
      progress: prev?.target === target && prev?.nodeId === nodeId ? prev.progress : 0,
      bytesDone: prev?.target === target && prev?.nodeId === nodeId ? prev.bytesDone : 0,
      bytesTotal: prev?.target === target && prev?.nodeId === nodeId ? prev.bytesTotal : 0,
      error: errorCode,
      version: ver,
      expectedVersion: prev?.target === target && prev?.nodeId === nodeId ? prev.expectedVersion : undefined,
      ts: Math.floor(now / 1000),
      hasValidTs: true,
      startedInSession: true,
      updatedAt: now,
      source: 'mqtt',
    };
    otaAttemptHistory.recordAttempt({
      target,
      nodeId,
      status: 'error',
      error: errorCode,
      version: ver,
      timestampMs: now,
    });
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

  public dismissUnifiedOta(options?: { clearRemote?: boolean; clearAttempt?: boolean }) {
    this.clearOptimisticOtaTimer();
    const prevTarget = this.unifiedOtaStatus;
    if (prevTarget) {
      const s = prevTarget;
      const sig = `${s.target}:${s.nodeId}:${s.phase}:${s.error || ''}:${s.version || ''}`;
      this.dismissedUnifiedOtaSig = sig;
      otaAttemptHistory.setDismissedBanner(sig, s.ts || 0);
      if (options?.clearAttempt) {
        otaAttemptHistory.clearAttempt(s.target, s.nodeId);
      }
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
    if (this.otaState === 'error' || this.otaState === 'success') {
      this.otaState = 'idle';
      this.otaMessage = '';
      this.otaPercent = 0;
    }
    if (this.selectedHubId) {
      this.syncSelectedToCache(this.selectedHubId);
    }
    esp32WifiService.dismissWifiOta();
    if (
      options?.clearRemote &&
      this.ctrlState === 'connected' &&
      this.ctrlClient?.connected &&
      !this.isCmdSubBlocked &&
      !this.legacyOnlyDetected
    ) {
      const prefix = sanitizeMqttPrefix(this.config.prefix);
      const cmdTopic = this.getSelectedCmdTopic(prefix);
      if (cmdTopic) {
        const body = JSON.stringify({
          id: `clr_${Date.now()}`,
          ts: Math.floor(Date.now() / 1000),
          cmd: 'clear_ota',
          node: prevTarget?.nodeId || 0,
        });
        console.log('[MQTT] Sending command via ctrlClient', {
          cmd: 'clear_ota',
          node: prevTarget?.nodeId || 0,
          topic: cmdTopic,
          singleSession: this.singleSessionActive,
        });
        this.ctrlClient.publish(cmdTopic, body, { qos: 1, retain: false });
      }
    }
    this.notify();
  }

  private checkRebootCompletionFromLiveState() {
    const s = this.unifiedOtaStatus;
    const canRecoverTimeout = s?.phase === 'error' && s?.error === 'node_ota_timeout';
    if (!s || (s.phase !== 'rebooting' && !canRecoverTimeout)) return;
    const targetVer = s.expectedVersion || (canRecoverTimeout ? s.version : undefined);
    if (s.target === 'hub') {
      if (this.hubStatus === 'online' && this.fwVersion) {
        if ((!canRecoverTimeout && !targetVer) || (targetVer && this.fwVersion === targetVer)) {
          const now = Date.now();
          this.unifiedOtaStatus = {
            ...s,
            phase: 'done',
            error: undefined,
            message: undefined,
            progress: 100,
            bytesDone: s.bytesTotal || s.bytesDone,
            version: this.fwVersion,
            ts: Math.floor(now / 1000),
            hasValidTs: true,
            startedInSession: true,
            updatedAt: now,
            source: 'mqtt',
          };
          otaAttemptHistory.recordAttempt({
            target: 'hub',
            nodeId: 1,
            status: 'success',
            version: this.fwVersion,
            timestampMs: now,
          });
          this.otaState = 'idle';
          this.otaMessage = '';
          this.otaPercent = 100;
        }
      }
    } else {
      const nd = esp32WifiService.nodesList.find((n) => n.id === s.nodeId);
      const ndMac = (nd?.boundMac || nd?.mac || '').trim().toUpperCase();
      const dev = ndMac
        ? esp32WifiService.devicesRegistry.list.find(
            (d) => d.role === 1 && !d.self && d.online && d.mac.trim().toUpperCase() === ndMac
          )
        : undefined;
      const ndBoardOnline = Boolean(nd?.online || nd?.boardOnline || (nd?.bound && dev));
      const ndVer = (nd?.version && nd.version !== 'unknown' ? nd.version : '') || dev?.version || '';
      if (ndBoardOnline && ((!canRecoverTimeout && !targetVer) || (targetVer && ndVer === targetVer))) {
        const now = Date.now();
        const finalVer = ndVer || s.version;
        this.unifiedOtaStatus = {
          ...s,
          phase: 'done',
          error: undefined,
          message: undefined,
          progress: 100,
          bytesDone: s.bytesTotal || s.bytesDone,
          version: finalVer,
          ts: Math.floor(now / 1000),
          hasValidTs: true,
          startedInSession: true,
          updatedAt: now,
          source: 'mqtt',
        };
        if (this.nodeOtaStatus && this.nodeOtaStatus.node === s.nodeId) {
          this.nodeOtaStatus = {
            active: false,
            node: s.nodeId,
            state: 'ok',
            percent: 100,
            version: finalVer,
            updatedAt: now,
          };
        }
        otaAttemptHistory.recordAttempt({
          target: 'node',
          nodeId: s.nodeId,
          status: 'success',
          version: finalVer,
          timestampMs: now,
        });
      }
    }
  }

  public isConfigComplete(cfg: Partial<MqttCloudConfig> = this.config): boolean {
    const host = sanitizeMqttHost(String(cfg.host || ''));
    const prefix = sanitizeMqttPrefix(String(cfg.prefix || ''));
    const username = String(cfg.username || '').trim();
    return Boolean(host && prefix && username);
  }

  public getStatusSummary(uk: boolean = langManager.lang === 'uk'): MqttStatusSummary {
    if (!this.isConfigComplete()) {
      return {
        kind: 'incomplete',
        label: uk
          ? 'Вкажіть host, логін і префікс, щоб додаток підключався до хмари автоматично'
          : 'Enter host, username, and prefix so the app connects to the cloud automatically',
      };
    }
    if (this.authFailed) {
      return {
        kind: 'auth_error',
        label: uk ? 'Невірний логін або пароль' : 'Invalid username or password',
      };
    }
    if (this.manuallyDisconnected || !this.autoConnectEnabled) {
      return {
        kind: 'manual_off',
        label: uk ? 'Хмара: вимкнено вручну' : 'Cloud: disabled manually',
      };
    }
    if (this.connectionState === 'connected') {
      return {
        kind: 'connected',
        label: uk ? 'Хмара: підключено' : 'Cloud: connected',
      };
    }
    if (this.nextRetryInSec > 0 || this.reconnectTimer !== null) {
      const sec = Math.max(1, this.nextRetryInSec);
      return {
        kind: 'retrying',
        label: uk
          ? `Хмара: офлайн, наступна спроба за ${sec} с`
          : `Cloud: offline, next retry in ${sec} s`,
      };
    }
    if (this.connectionState === 'connecting' || this.isConnectAttemptInFlight) {
      const attempt = Math.max(1, this.reconnectAttempt || 1);
      return {
        kind: 'connecting',
        label: uk
          ? `Хмара: підключаюсь… (спроба ${attempt})`
          : `Cloud: connecting… (attempt ${attempt})`,
      };
    }
    return {
      kind: 'idle',
      label: uk ? 'Хмара: не підключено' : 'Cloud: disconnected',
    };
  }

  public setAutoConnectEnabled(enabled: boolean) {
    this.autoConnectEnabled = enabled;
    safeSetItem(LS_AUTOCONNECT, enabled ? 'true' : 'false');
    if (enabled) {
      this.manuallyDisconnected = false;
      this.authFailed = false;
      this.backoffIdx = 0;
      this.reconnectAttempt = 0;
      this.clearReconnectTimers();
      if (this.isConfigComplete() && this.connectionState !== 'connected' && !this.isConnectAttemptInFlight) {
        this.connect(undefined, { isRetry: false, enableAutoConnect: false });
      } else {
        this.notify();
      }
    } else {
      this.disconnectManual();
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
    safeSetItem(LS_HOST, this.config.host);
    if (this.config.wsPort >= 1 && this.config.wsPort <= 65535) {
      safeSetItem(LS_PORT, String(this.config.wsPort));
    } else {
      safeRemoveItem(LS_PORT);
    }
    safeSetItem(LS_USER, this.config.username);
    safeSetItem(LS_PASS, this.config.password);
    safeSetItem(LS_PREFIX, this.config.prefix);
    this.notify();
  }

  public updateConfigLive(next: Partial<MqttCloudConfig>) {
    const prev = this.config;
    const mergedHost = next.host !== undefined ? sanitizeMqttHost(next.host) : prev.host;
    const mergedPrefix = next.prefix !== undefined ? sanitizeMqttPrefix(next.prefix) : prev.prefix;
    const mergedPort = next.wsPort !== undefined ? next.wsPort : prev.wsPort;
    const mergedUser = next.username !== undefined ? next.username.trim() : prev.username;
    const mergedPass = next.password !== undefined ? next.password : prev.password;

    const changed =
      mergedHost !== prev.host ||
      mergedPrefix !== prev.prefix ||
      mergedPort !== prev.wsPort ||
      mergedUser !== prev.username ||
      mergedPass !== prev.password;

    this.saveConfig({
      host: mergedHost,
      wsPort: mergedPort,
      username: mergedUser,
      password: mergedPass,
      prefix: mergedPrefix,
    });

    if (!changed) return;

    if (mergedPrefix !== prev.prefix) {
      this.clearHubsRegistry();
    }

    // Reset auth failure and backoff whenever user updates connection settings
    this.authFailed = false;
    this.backoffIdx = 0;
    this.reconnectAttempt = 0;
    this.clearReconnectTimers();

    if (!this.isConfigComplete(this.config)) {
      this.teardownClient();
      this.connectionState = 'disconnected';
      this.lastError = null;
      this.notify();
      return;
    }

    // If user hasn't explicitly chosen auto-connect yet, default to ON once config is complete
    if (safeGetItem(LS_AUTOCONNECT) === null && !this.manuallyDisconnected) {
      this.autoConnectEnabled = true;
    }

    if (this.manuallyDisconnected || !this.autoConnectEnabled) {
      this.lastError = null;
      this.notify();
      return;
    }

    const hostErr = validateMqttHostInput(this.config.host);
    const prefixErr = validateMqttPrefixInput(this.config.prefix);
    const portErr = validateMqttWsPort(this.config.wsPort || DEFAULT_MQTT_WS_PORT || SUGGESTED_MQTT_WS_PORT);
    if (hostErr || prefixErr || portErr) {
      this.teardownClient();
      this.connectionState = 'error';
      this.lastError = hostErr || prefixErr || portErr;
      this.notify();
      return;
    }

    this.connect(undefined, { isRetry: false, enableAutoConnect: false, forceReconnect: true });
  }

  public clearSavedConfig() {
    this.autoConnectEnabled = false;
    this.manuallyDisconnected = false;
    this.authFailed = false;
    this.backoffIdx = 0;
    this.reconnectAttempt = 0;
    this.clearReconnectTimers();
    this.disconnect();
    this.config = {
      host: DEFAULT_MQTT_HOST,
      wsPort: DEFAULT_MQTT_WS_PORT,
      username: DEFAULT_MQTT_READONLY_USER,
      password: '',
      prefix: DEFAULT_MQTT_PREFIX,
    };
    safeRemoveItem(LS_HOST);
    safeRemoveItem(LS_PORT);
    safeRemoveItem(LS_USER);
    safeRemoveItem(LS_PASS);
    safeRemoveItem(LS_PREFIX);
    safeRemoveItem(LS_SELECTED_HUB);
    safeRemoveItem(LS_DELETED_HUBS);
    safeRemoveItem(LS_MODE);
    safeSetItem(LS_AUTOCONNECT, 'false');
    this.cloudMode = 'view';
    this.deletedHubIds.clear();
    this.selectedHubId = '';
    this.forgetControlCredentials();
    this.notify();
  }

  public get isStale(): boolean {
    if (this.lastReceivedAt === 0) return true;
    return Date.now() - this.lastReceivedAt >= 60000;
  }

  public get isHubOnline(): boolean {
    return (
      this.connectionState === 'connected' &&
      this.hubStatus === 'online' &&
      this.lastReceivedAt > 0 &&
      Date.now() - this.lastReceivedAt < 60000
    );
  }

  private buildUrl(cfg: MqttCloudConfig): string {
    return buildMqttWssUrl(cfg.host, cfg.wsPort || DEFAULT_MQTT_WS_PORT || SUGGESTED_MQTT_WS_PORT);
  }

  private clearReconnectTimers() {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.countdownTimer !== null) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    this.nextRetryAtMs = 0;
    this.nextRetryInSec = 0;
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null) return;
    if (
      !this.autoConnectEnabled ||
      this.manuallyDisconnected ||
      this.authFailed ||
      !this.isConfigComplete()
    ) {
      return;
    }
    const delaySec = RECONNECT_DELAYS_SEC[Math.min(this.backoffIdx, RECONNECT_DELAYS_SEC.length - 1)];
    if (this.backoffIdx < RECONNECT_DELAYS_SEC.length - 1) {
      this.backoffIdx += 1;
    }
    this.nextRetryAtMs = Date.now() + delaySec * 1000;
    this.nextRetryInSec = delaySec;
    this.notify();

    this.countdownTimer = setInterval(() => {
      const rem = Math.max(0, Math.ceil((this.nextRetryAtMs - Date.now()) / 1000));
      if (rem !== this.nextRetryInSec) {
        this.nextRetryInSec = rem;
        this.notify();
      }
      if (rem <= 0 && this.countdownTimer !== null) {
        clearInterval(this.countdownTimer);
        this.countdownTimer = null;
      }
    }, 1000);

    this.reconnectTimer = setTimeout(() => {
      this.clearReconnectTimers();
      this.connect(undefined, { isRetry: true, enableAutoConnect: false });
    }, delaySec * 1000);
  }

  private tryImmediateReconnect() {
    if (
      !this.autoConnectEnabled ||
      this.manuallyDisconnected ||
      this.authFailed ||
      !this.isConfigComplete()
    ) {
      return;
    }
    if (this.connectionState === 'connected' || this.isConnectAttemptInFlight) {
      return;
    }
    const now = Date.now();
    if (now - this.lastImmediateReconnectMs < 300) return;
    this.lastImmediateReconnectMs = now;

    this.clearReconnectTimers();
    this.connect(undefined, { isRetry: true, enableAutoConnect: false });
  }

  private attachNetworkListeners() {
    if (this.networkListenersAttached || typeof window === 'undefined') return;
    this.networkListenersAttached = true;
    window.addEventListener('online', () => {
      this.tryImmediateReconnect();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.tryImmediateReconnect();
      }
    });
    window.addEventListener('pageshow', () => {
      this.tryImmediateReconnect();
    });
    window.addEventListener('focus', () => {
      this.tryImmediateReconnect();
    });
  }

  private getReaderFilters(prefix: string): string[] {
    const filters = [
      `${prefix}/hubs/+/presence`,
      `${prefix}/hubs/+/state`,
      `${prefix}/hubs/+/nodes`,
      `${prefix}/hubs/+/ota/status`,
      `${prefix}/hubs/+/ota/node`,
      `${prefix}/hubs/+/ota/available`,
      `${prefix}/hubs/+/ota`,
      `${prefix}/hubs/+/audit`,
      `${prefix}/hubs/+/result`,
      `${prefix}/nodes/+/ota/status`,
      `${prefix}/status`,
      `${prefix}/state`,
    ];
    if (this.selectedHubId) {
      filters.push(`${prefix}/hubs/${this.selectedHubId}/ota/status`);
    }
    return filters;
  }

  private getReaderFilterSummary(prefix: string): string {
    return `${prefix}/hubs/+/{presence,state,nodes,ota/status,ota/node,ota/available,ota,audit,result} + ${prefix}/nodes/+/ota/status + ${prefix}/{status,state}`;
  }

  private startLegacyDetectTimer() {
    this.clearLegacyDetectTimer();
    this.legacyTopicRxCount = 0;
    this.modernTopicRxCount = 0;
    this.legacyOnlyDetected = false;
    this.legacyDetectTimer = setTimeout(() => {
      this.legacyDetectTimer = null;
      if (
        this.connectionState === 'connected' &&
        this.legacyTopicRxCount > 0 &&
        this.modernTopicRxCount === 0
      ) {
        this.legacyOnlyDetected = true;
        this.notify();
      }
    }, 30_000);
  }

  private teardownClient() {
    this.isConnectAttemptInFlight = false;
    this.clearLegacyDetectTimer();
    if (this.client) {
      const old = this.client;
      this.client = null;
      if (this.singleSessionActive && this.ctrlClient === old) {
        this.singleSessionActive = false;
        this.ctrlClient = null;
        this.ctrlState = 'disconnected';
        this.ctrlUsername = '';
      }
      try {
        old.removeAllListeners();
        old.end(true);
      } catch {
        // ignore
      }
    }
  }

  public connect(
    overrideCfg?: MqttCloudConfig,
    opts?: { isRetry?: boolean; enableAutoConnect?: boolean; forceReconnect?: boolean }
  ) {
    const isRetry = Boolean(opts?.isRetry);
    const enableAutoConnect = opts?.enableAutoConnect !== false && !isRetry;
    const forceReconnect = Boolean(opts?.forceReconnect);

    if (isRetry && (!this.autoConnectEnabled || this.manuallyDisconnected || this.authFailed)) {
      return;
    }

    const rawCfg = overrideCfg || this.config;
    const uk = langManager.lang === 'uk';

    // Incomplete config: do not connect and do not show error
    if (!this.isConfigComplete(rawCfg)) {
      this.clearReconnectTimers();
      this.teardownClient();
      this.connectionState = 'disconnected';
      this.lastError = null;
      this.notify();
      return;
    }

    const hostErr = validateMqttHostInput(rawCfg.host, uk);
    if (hostErr) {
      this.clearReconnectTimers();
      this.teardownClient();
      this.connectionState = 'error';
      this.lastError = hostErr;
      this.notify();
      return;
    }

    const prefixErr = validateMqttPrefixInput(rawCfg.prefix, uk);
    if (prefixErr) {
      this.clearReconnectTimers();
      this.teardownClient();
      this.connectionState = 'error';
      this.lastError = prefixErr;
      this.notify();
      return;
    }

    const targetPort = rawCfg.wsPort || DEFAULT_MQTT_WS_PORT || SUGGESTED_MQTT_WS_PORT;
    const wsPortErr = validateMqttWsPort(targetPort, uk);
    if (wsPortErr) {
      this.clearReconnectTimers();
      this.teardownClient();
      this.connectionState = 'error';
      this.lastError = wsPortErr;
      this.notify();
      return;
    }

    if (!rawCfg.password || !rawCfg.password.trim()) {
      this.clearReconnectTimers();
      this.teardownClient();
      this.connectionState = 'error';
      this.lastError = uk
        ? 'Для перегляду даних через інтернет (порт 8084) потрібен пароль MQTT.'
        : 'A password is required for remote internet access (MQTT port 8084).';
      this.notify();
      return;
    }

    if (overrideCfg) {
      this.saveConfig(overrideCfg);
    }

    if (enableAutoConnect) {
      this.autoConnectEnabled = true;
      this.manuallyDisconnected = false;
      this.authFailed = false;
      this.backoffIdx = 0;
      this.reconnectAttempt = 0;
      safeSetItem(LS_AUTOCONNECT, 'true');
    } else if (!isRetry && forceReconnect) {
      this.authFailed = false;
      this.backoffIdx = 0;
      this.reconnectAttempt = 0;
    }

    // Prevent opening duplicate simultaneous MQTT clients
    if (this.client && !overrideCfg && !forceReconnect && (this.isConnectAttemptInFlight || this.client.connected)) {
      return;
    }

    this.clearReconnectTimers();
    this.teardownClient();

    const cfg = this.config;
    const prefix = sanitizeMqttPrefix(cfg.prefix);
    const host = sanitizeMqttHost(cfg.host);

    this.reconnectAttempt = isRetry ? this.reconnectAttempt + 1 : 1;
    this.isConnectAttemptInFlight = true;
    this.connectionState = 'connecting';
    this.lastError = null;
    this.notify();

    const url = this.buildUrl({ ...cfg, host, prefix });
    let client: MqttClient;
    try {
      client = mqtt.connect(url, {
        username: cfg.username || undefined,
        password: cfg.password || undefined,
        clientId: `jbd-web-${Math.random().toString(16).slice(2, 10)}`,
        clean: true,
        reconnectPeriod: 0, // Managed by our escalating backoff scheduler
        connectTimeout: 10000,
      });
    } catch (err: any) {
      this.isConnectAttemptInFlight = false;
      this.connectionState = 'error';
      this.lastError = err?.message
        ? `${err.message} (${url})`
        : (uk ? `Помилка ініціалізації MQTT (${url})` : `MQTT init error (${url})`);
      if (this.autoConnectEnabled && !this.manuallyDisconnected && !this.authFailed && this.isConfigComplete()) {
        this.scheduleReconnect();
      } else {
        this.notify();
      }
      return;
    }
    this.client = client;

    client.on('connect', () => {
      if (this.client !== client) return;
      this.isConnectAttemptInFlight = false;
      this.backoffIdx = 0;
      this.reconnectAttempt = 0;
      this.authFailed = false;
      this.clearReconnectTimers();
      this.connectionState = 'connected';
      this.lastError = null;
      const filters = this.getReaderFilters(prefix);
      this.subscribedFilter = this.getReaderFilterSummary(prefix);
      this.warnedDropTopics.clear();
      this.warnedDeletedHubs.clear();
      this.startLegacyDetectTimer();
      client.subscribe(filters, { qos: 0 }, (err, granted) => {
        if (this.client !== client) return;
        if (err) {
          this.lastError = err.message;
          console.warn('[MQTT] Subscribe error:', err.message, filters);
        } else if (Array.isArray(granted)) {
          const denied = granted.filter((g) => g.qos === 128).map((g) => g.topic);
          if (denied.length > 0) {
            const deniedList = denied.join(', ');
            this.lastError =
              langManager.lang === 'uk'
                ? `Брокер заборонив підписку на ${deniedList} (перевірте ACL у EMQX).`
                : `Broker denied subscribe permission for ${deniedList} (check EMQX ACL).`;
            console.warn('[MQTT] Subscribe denied by broker ACL:', deniedList);
          }
        }
        this.notify();
      });
      this.tryAutoConnectControl();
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
      this.isConnectAttemptInFlight = false;
      if (isMqttAuthError(err)) {
        this.authFailed = true;
        this.clearReconnectTimers();
        this.teardownClient();
        this.connectionState = 'error';
        this.lastError =
          langManager.lang === 'uk'
            ? 'Невірний логін або пароль'
            : 'Invalid username or password';
        this.notify();
        return;
      }
      this.connectionState = 'error';
      const detail = err?.message?.trim();
      this.lastError = detail
        ? `${detail} (${url})`
        : (langManager.lang === 'uk'
            ? `Помилка з'єднання WSS (${url})`
            : `WSS connection error (${url})`);
      this.teardownClient();
      if (this.autoConnectEnabled && !this.manuallyDisconnected && !this.authFailed && this.isConfigComplete()) {
        this.scheduleReconnect();
      } else {
        this.notify();
      }
    });

    client.on('close', () => {
      if (this.client !== client) return;
      this.clearLegacyDetectTimer();
      const wasConnecting = this.isConnectAttemptInFlight;
      this.client = null;
      this.isConnectAttemptInFlight = false;
      this.connectionState = 'disconnected';
      if (wasConnecting && !this.lastError) {
        this.lastError =
          langManager.lang === 'uk'
            ? `Не вдалося підключитися до ${url} (з'єднання закрито брокером або заблоковано мережею)`
            : `Could not connect to ${url} (closed by broker or blocked by network)`;
      }
      const isStaleOnClose =
        this.lastReceivedAt === 0 || Date.now() - this.lastReceivedAt >= 60000;
      if (isStaleOnClose) {
        this.hubStatus = 'offline';
        this.markAllNodesOffline();
      } else if (this.hubStatus === 'online') {
        this.hubStatus = 'unknown';
        this.markAllNodesOffline();
      }
      if (this.autoConnectEnabled && !this.manuallyDisconnected && !this.authFailed && this.isConfigComplete()) {
        this.scheduleReconnect();
      } else {
        this.notify();
      }
    });
  }

  public disconnectManual() {
    this.autoConnectEnabled = false;
    this.manuallyDisconnected = true;
    this.authFailed = false;
    this.backoffIdx = 0;
    this.reconnectAttempt = 0;
    safeSetItem(LS_AUTOCONNECT, 'false');
    this.clearReconnectTimers();
    this.disconnectControl({ manual: true });
    this.disconnect();
  }

  public disconnect() {
    this.clearReconnectTimers();
    this.teardownClient();
    this.connectionState = 'disconnected';
    this.hubStatus = 'unknown';
    this.lastUpdateMs = 0;
    this.lastReceivedAt = 0;
    this.lastState = null;
    this.lastStateUptimeSec = null;
    this.lastStateRaw = '';
    this.rxCount = 0;
    this.lastRxTopic = '';
    this.lastStatusRaw = '';
    this.lastStateRxMs = 0;
    this.lastParseError = '';
    this.lastParseErrorDetail = '';
    this.subscribedFilter = '';
    this.clearHubsRegistry();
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

  private saveDeletedHubs() {
    const arr = Array.from(this.deletedHubIds).sort();
    if (arr.length > 0) {
      safeSetItem(LS_DELETED_HUBS, JSON.stringify(arr));
    } else {
      safeRemoveItem(LS_DELETED_HUBS);
    }
  }

  private resetHubTelemetryTargets(hubIp: string = '') {
    esp32WifiService.hasHubSnapshot = false;
    esp32WifiService.knownCount = 0;
    esp32WifiService.onlineCount = 0;
    esp32WifiService.totalPower = 0;
    esp32WifiService.totalCapacityAh = 0;
    esp32WifiService.remainingCapacityAh = 0;
    esp32WifiService.breakerTotalA = 0;
    esp32WifiService.totalLoadState = 0;
    esp32WifiService.selectedNodeId = 1;
    esp32WifiService.nodesList = [];
    esp32WifiService.idConflicts = [];
    esp32WifiService.slotConflicts = [];
    esp32WifiService.reservedMask = 0;
    esp32WifiService.devicesRegistry = {
      total: 0,
      online: 0,
      counts: { hub: 0, node: 0, repeater: 0 },
      list: [],
      hubIp,
      source: 'fallback',
      updatedAt: 0,
    };
    const isDirectBle = bleManager.connectionState === 'connected' && !bleManager.isSimulationMode;
    if (!isDirectBle) {
      bleManager.resetToZero();
    } else {
      bleManager.handleSourceOffline();
    }
  }

  private resubscribeHubTopics() {
    const prefix = sanitizeMqttPrefix(this.config.prefix);
    const client = this.client;
    if (!prefix || !client || !client.connected || this.connectionState !== 'connected') return;
    const filters = [
      `${prefix}/hubs/+/presence`,
      `${prefix}/hubs/+/state`,
      `${prefix}/hubs/+/nodes`,
      `${prefix}/hubs/+/ota/status`,
      `${prefix}/hubs/+/ota/node`,
      `${prefix}/hubs/+/ota/available`,
      `${prefix}/hubs/+/ota`,
      `${prefix}/hubs/+/audit`,
      `${prefix}/hubs/+/result`,
      `${prefix}/nodes/+/ota/status`,
    ];
    try {
      client.unsubscribe(filters, () => {
        if (this.client !== client || !client.connected) return;
        client.subscribe(filters, { qos: 0 });
      });
    } catch {
      // ignore
    }
  }

  public getHubList(): HubEntry[] {
    return Array.from(this.hubs.values()).sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return a.hubId.localeCompare(b.hubId);
    });
  }

  public getDeletedHubIds(): string[] {
    return Array.from(this.deletedHubIds).sort();
  }

  public selectHub(hubId: string) {
    const clean = (hubId || '').trim();
    if (!clean || this.deletedHubIds.has(clean)) return;
    this.userSelectedHubInSession = true;
    if (clean === this.selectedHubId) return;
    if (this.selectedHubId) {
      this.syncSelectedToCache(this.selectedHubId);
    }
    this.selectedHubId = clean;
    safeSetItem(LS_SELECTED_HUB, clean);
    this.applySelectedFromCache(clean);
    if (this.client?.connected) {
      const prefix = sanitizeMqttPrefix(this.config.prefix);
      if (prefix) {
        try {
          this.client.subscribe(`${prefix}/hubs/${clean}/ota/status`, { qos: 0 });
        } catch {
          // ignore
        }
      }
    }
    this.notify();
  }

  public deleteHub(hubId: string): boolean {
    const clean = (hubId || '').trim();
    if (!clean) return false;
    this.deletedHubIds.add(clean);
    this.saveDeletedHubs();
    this.hubs.delete(clean);
    this.hubCaches.delete(clean);

    if (this.selectedHubId === clean) {
      const remaining = this.getHubList();
      if (remaining.length > 0) {
        const nextHub = remaining[0].hubId;
        this.selectedHubId = nextHub;
        safeSetItem(LS_SELECTED_HUB, nextHub);
        this.applySelectedFromCache(nextHub);
      } else {
        this.selectedHubId = '';
        this.userSelectedHubInSession = false;
        safeRemoveItem(LS_SELECTED_HUB);
        this.hubStatus = 'unknown';
        this.lastStatusRaw = '';
        this.lastUpdateMs = 0;
        this.lastState = null;
        this.lastStateUptimeSec = null;
        this.lastStateRaw = '';
        this.lastStateRxMs = 0;
        this.fwVersion = '';
        this.hubImageKey = '';
        this.otaState = 'idle';
        this.otaMessage = '';
        this.otaPercent = 0;
        this.allowMosfet = false;
        this.allowOta = false;
        this.allowEeprom = false;
        this.allowNodeDirectOta = true;
        this.cmdSubscribed = null;
        this.auditLog = [];
        this.auditSupported = null;
        this.lastResult = null;
        this.nodeOtaStatus = null;
        this.unifiedOtaStatus = null;
        this.lastOtaStatusByTarget = {};
        this.otaTrace = [];
        this.resetHubTelemetryTargets('');
        esp32WifiService.notifyExternal();
      }
    }
    this.notify();
    return true;
  }

  public restoreHub(hubId: string) {
    const clean = (hubId || '').trim();
    if (!clean || !this.deletedHubIds.delete(clean)) return;
    this.saveDeletedHubs();
    this.resubscribeHubTopics();
    this.notify();
  }

  public restoreAllDeletedHubs() {
    if (this.deletedHubIds.size === 0) return;
    this.deletedHubIds.clear();
    this.saveDeletedHubs();
    this.resubscribeHubTopics();
    this.notify();
  }

  private clearLegacyDetectTimer() {
    if (this.legacyDetectTimer !== null) {
      clearTimeout(this.legacyDetectTimer);
      this.legacyDetectTimer = null;
    }
  }

  public getLegacyMqttMessage(uk: boolean = langManager.lang === 'uk'): string {
    return uk
      ? 'Хаб працює на прошивці зі старим форматом MQTT (до 1.0.56). Віддалені команди для нього недоступні: оновіть хаб локально (Оновлення Wi-Fi → відкрити плату) або по USB.'
      : 'The Hub is running firmware with the legacy MQTT topic format (before 1.0.56). Remote commands are unavailable for it: update the Hub locally (Wi-Fi Update → open board) or via USB.';
  }

  public getCmdSubAclRule(): string {
    const p = sanitizeMqttPrefix(this.config.prefix || '');
    const root = p.split('/')[0] || 'jbd';
    return `${root}/+/hubs/+/cmd`;
  }

  public getCmdSubFailedMessage(uk: boolean = langManager.lang === 'uk'): string {
    const rule = this.getCmdSubAclRule();
    return uk
      ? `Підписка на команди не працює: перевірте права облікового запису хаба на підписку ${rule}`
      : `Command subscription failed: check the Hub account subscribe permission for ${rule}`;
  }

  public get isCmdSubBlocked(): boolean {
    return this.connectionState === 'connected' && this.cmdSubscribed === false;
  }

  public getCommandTargetBlockError(
    uk: boolean = langManager.lang === 'uk'
  ): { code: string; message: string } | null {
    if (this.legacyOnlyDetected) {
      return { code: 'legacy_mqtt_format', message: this.getLegacyMqttMessage(uk) };
    }
    if (this.cmdSubscribed === false) {
      return { code: 'cmd_not_subscribed', message: this.getCmdSubFailedMessage(uk) };
    }
    if (!this.selectedHubId) {
      return {
        code: 'no_hub_selected',
        message: uk
          ? 'Не обрано конкретний хаб. Дочекайтеся появи хаба у списку та виберіть його вгорі.'
          : 'No specific Hub is selected. Wait for a Hub to appear and select it in the header.',
      };
    }
    const fw = (this.fwVersion || this.hubs.get(this.selectedHubId)?.fw || '').trim();
    if (!fw) {
      return {
        code: 'hub_version_unknown',
        message: uk
          ? 'Версія прошивки обраного хаба ще не відома. Зачекайте оновлення статусу хаба перед відправкою команди.'
          : 'The firmware version of the selected Hub is not known yet. Wait for the Hub status update before sending a command.',
      };
    }
    return null;
  }

  private clearHubsRegistry() {
    this.clearOptimisticOtaTimer();
    this.clearLegacyDetectTimer();
    this.legacyTopicRxCount = 0;
    this.modernTopicRxCount = 0;
    this.legacyOnlyDetected = false;
    this.hubs.clear();
    this.hubCaches.clear();
    this.userSelectedHubInSession = false;
    this.auditLog = [];
    this.auditSupported = null;
    this.lastResult = null;
    this.nodeOtaStatus = null;
    this.unifiedOtaStatus = null;
    this.lastOtaStatusByTarget = {};
    this.otaTrace = [];
    this.fwVersion = '';
    this.hubImageKey = '';
    this.otaState = 'idle';
    this.otaMessage = '';
    this.otaPercent = 0;
    this.allowMosfet = false;
    this.allowOta = false;
    this.allowEeprom = false;
    this.allowNodeDirectOta = true;
    this.cmdSubscribed = null;
  }

  private getOrCreateHubCache(hubId: string): HubCachedData {
    let c = this.hubCaches.get(hubId);
    if (!c) {
      c = {
        hubStatus: 'unknown',
        lastStatusRaw: '',
        lastUpdateMs: 0,
        lastReceivedAt: 0,
        lastState: null,
        lastStateUptimeSec: null,
        lastStateRaw: '',
        lastStateRxMs: 0,
        fwVersion: '',
        hubImageKey: '',
        otaState: 'idle',
        otaMessage: '',
        otaPercent: 0,
        allowMosfet: false,
        allowOta: false,
        allowEeprom: false,
        allowNodeDirectOta: true,
        cmdSubscribed: null,
        auditLog: [],
        auditSupported: null,
        lastResult: null,
        nodeOtaStatus: null,
        unifiedOtaStatus: null,
        lastOtaStatusByTarget: {},
        otaTrace: [],
      };
      this.hubCaches.set(hubId, c);
    }
    return c;
  }

  public getLastTargetOtaStatus(target: 'hub' | 'node', nodeId: number): MqttLastTargetOtaStatus | null {
    const key = this.otaTargetKey(target, nodeId);
    return this.lastOtaStatusByTarget[key] || null;
  }

  private recordLastTargetOtaStatus(
    cache: HubCachedData,
    isSelected: boolean,
    entry: MqttLastTargetOtaStatus
  ) {
    const key = this.otaTargetKey(entry.target, entry.nodeId);
    cache.lastOtaStatusByTarget = {
      ...cache.lastOtaStatusByTarget,
      [key]: entry,
    };
    if (isSelected) {
      this.lastOtaStatusByTarget = {
        ...this.lastOtaStatusByTarget,
        [key]: entry,
      };
    }
  }

  private syncSelectedToCache(hubId: string) {
    const c = this.getOrCreateHubCache(hubId);
    c.hubStatus = this.hubStatus;
    c.lastStatusRaw = this.lastStatusRaw;
    c.lastUpdateMs = this.lastUpdateMs;
    c.lastReceivedAt = this.lastReceivedAt;
    c.lastState = this.lastState;
    c.lastStateUptimeSec = this.lastStateUptimeSec;
    c.lastStateRaw = this.lastStateRaw;
    c.lastStateRxMs = this.lastStateRxMs;
    c.fwVersion = this.fwVersion;
    c.hubImageKey = this.hubImageKey;
    c.otaState = this.otaState;
    c.otaMessage = this.otaMessage;
    c.otaPercent = this.otaPercent;
    c.allowMosfet = this.allowMosfet;
    c.allowOta = this.allowOta;
    c.allowEeprom = this.allowEeprom;
    c.allowNodeDirectOta = this.allowNodeDirectOta;
    c.cmdSubscribed = this.cmdSubscribed;
    c.auditLog = this.auditLog;
    c.auditSupported = this.auditSupported;
    c.lastResult = this.lastResult;
    c.nodeOtaStatus = this.nodeOtaStatus;
    c.unifiedOtaStatus = this.unifiedOtaStatus;
    c.lastOtaStatusByTarget = this.lastOtaStatusByTarget;
    c.otaTrace = this.otaTrace;
  }

  private applyDevicesRegistryFromState(d: any, hubIsOnline: boolean, rxMs: number = 0) {
    if (d.devices && typeof d.devices === 'object' && Array.isArray(d.devices.list)) {
      const parseRole = (r: any): number => {
        if (r === 'hub' || Number(r) === 3) return 3;
        if (r === 'repeater' || Number(r) === 2) return 2;
        return 1;
      };
      const prevList = esp32WifiService.devicesRegistry.list;
      const list: NetworkDeviceInfo[] = d.devices.list.map((dev: any) => {
        const role = parseRole(dev.role);
        const mac = String(dev.mac || '');
        const prevDev = prevList.find((x) => x.mac === mac && x.role === role);
        const devOnlineFlag = Boolean(dev.online);
        const effectiveOnline = hubIsOnline && devOnlineFlag && rxMs > 0;
        const lastReceivedAt =
          role === 3
            ? this.lastReceivedAt
            : effectiveOnline
            ? rxMs
            : (prevDev?.lastReceivedAt || 0);
        return {
          mac,
          role,
          name: String(dev.name || ''),
          version: String(dev.ver || dev.fwVersion || dev.version || ''),
          imageKey: typeof dev.imageKey === 'string' && dev.imageKey.trim() ? dev.imageKey.trim() : undefined,
          bmsSlots: Number(dev.batt ?? dev.bmsCount ?? dev.bmsSlots ?? 0),
          ip: typeof dev.ip === 'string' ? dev.ip.trim() : '',
          apSsid: typeof dev.apSsid === 'string' ? dev.apSsid.trim() : undefined,
          lastSeenSec: typeof dev.lastSeenSec === 'number' ? dev.lastSeenSec : (dev.online ? 0 : 999999),
          lastReceivedAt,
          online: effectiveOnline,
          self: role === 3,
          bound: typeof dev.bound === 'boolean' ? dev.bound : prevDev?.bound,
          hasHubBoundInfo: typeof dev.hasHubBoundInfo === 'boolean' ? dev.hasHubBoundInfo : prevDev?.hasHubBoundInfo,
          nodeHubBound: typeof dev.nodeHubBound === 'boolean' ? dev.nodeHubBound : prevDev?.nodeHubBound,
          legacyAirBindUnsupported: typeof dev.legacyAirBindUnsupported === 'boolean' ? dev.legacyAirBindUnsupported : prevDev?.legacyAirBindUnsupported,
          otaPaths:
            dev.otaPaths && typeof dev.otaPaths === 'object'
              ? { direct: Boolean(dev.otaPaths.direct), mesh: Boolean(dev.otaPaths.mesh) }
              : prevDev?.otaPaths,
          otaDirectReason: typeof dev.otaDirectReason === 'string' ? dev.otaDirectReason : prevDev?.otaDirectReason,
          otaMeshReason: typeof dev.otaMeshReason === 'string' ? dev.otaMeshReason : prevDev?.otaMeshReason,
        };
      });
      const hubEntry = list.find((x) => x.role === 3 && x.ip);
      const fallbackHubIp = typeof d.wifiInfo === 'string' ? d.wifiInfo.trim() : '';
      esp32WifiService.devicesRegistry = {
        total: typeof d.devices.total === 'number' ? Number(d.devices.total) : list.length,
        online: hubIsOnline
          ? list.filter((x) => x.online).length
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
        updatedAt: rxMs > 0 ? rxMs : esp32WifiService.devicesRegistry.updatedAt,
      };
    } else {
      esp32WifiService.devicesRegistry = esp32WifiService.buildFallbackDevicesRegistry('mqtt', hubIsOnline);
    }
  }

  private applySelectedFromCache(hubId: string) {
    const c = this.getOrCreateHubCache(hubId);
    const entry = this.hubs.get(hubId);
    this.hubStatus = c.hubStatus !== 'unknown' ? c.hubStatus : (entry?.presence || 'unknown');
    this.lastStatusRaw = c.lastStatusRaw;
    this.lastUpdateMs = c.lastUpdateMs;
    this.lastReceivedAt = c.lastReceivedAt || 0;
    this.lastState = c.lastState;
    this.lastStateUptimeSec = c.lastStateUptimeSec;
    this.lastStateRaw = c.lastStateRaw;
    this.lastStateRxMs = c.lastStateRxMs;
    this.fwVersion = c.fwVersion || entry?.fw || '';
    this.hubImageKey = c.hubImageKey;
    this.otaState = c.otaState;
    this.otaMessage = c.otaMessage;
    this.otaPercent = c.otaPercent;
    this.allowMosfet = c.allowMosfet;
    this.allowOta = c.allowOta;
    this.allowEeprom = c.allowEeprom;
    this.allowNodeDirectOta = c.allowNodeDirectOta;
    this.cmdSubscribed = c.cmdSubscribed;
    this.auditLog = c.auditLog;
    this.auditSupported = c.auditSupported;
    this.lastResult = c.lastResult;
    this.nodeOtaStatus = c.nodeOtaStatus;
    this.unifiedOtaStatus = c.unifiedOtaStatus;
    this.lastOtaStatusByTarget = c.lastOtaStatusByTarget || {};
    this.otaTrace = c.otaTrace;

    if (c.lastState) {
      const d = c.lastState;
      const hubIsOnline =
        this.connectionState === 'connected' &&
        this.hubStatus === 'online' &&
        this.lastReceivedAt > 0 &&
        Date.now() - this.lastReceivedAt < 60000;
      esp32WifiService.isDemoMode = false;
      esp32WifiService.hubRole = Number(d.role || 3);
      esp32WifiService.hubChannel = Number(d.channel || 6);
      esp32WifiService.onlineCount = hubIsOnline ? Number(d.onlineCount || 0) : 0;
      esp32WifiService.totalPower = Number(d.totalPower || 0);
      esp32WifiService.totalCapacityAh = Number(d.totalCapacityAh || 0);
      esp32WifiService.remainingCapacityAh = Number(d.remainingCapacityAh || 0);
      esp32WifiService.breakerTotalA = typeof d.breakerTotalA === 'number' ? Number(d.breakerTotalA || 0) : 0;
      esp32WifiService.totalLoadState = typeof d.totalLoadState === 'number' ? Number(d.totalLoadState || 0) : 0;
      if (Array.isArray(d.idConflicts)) {
        esp32WifiService.idConflicts = d.idConflicts
          .filter((x: any) => x && typeof x.mac === 'string' && x.mac.trim())
          .map((x: any) => ({
            mac: String(x.mac).trim(),
            ageSec: typeof x.ageSec === 'number' ? x.ageSec : undefined,
          }));
      } else {
        esp32WifiService.idConflicts = [];
      }
      if (Array.isArray(d.slotConflicts)) {
        esp32WifiService.slotConflicts = d.slotConflicts
          .filter((x: any) => x && typeof x.mac === 'string' && x.mac.trim())
          .map((x: any) => ({
            nodeId: Number(x.nodeId || 0),
            mac: String(x.mac).trim().toUpperCase(),
            ip: typeof x.ip === 'string' ? x.ip.trim() : undefined,
            name: typeof x.name === 'string' ? x.name.trim() : undefined,
            reason: typeof x.reason === 'number' ? x.reason : undefined,
            lastSeenSec: typeof x.lastSeenSec === 'number' ? x.lastSeenSec : undefined,
            lastReceivedAt: hubIsOnline ? this.lastReceivedAt : 0,
            count: typeof x.count === 'number' ? x.count : undefined,
            message: typeof x.message === 'string' ? x.message : undefined,
          }));
      } else {
        esp32WifiService.slotConflicts = [];
      }
      if (typeof d.reservedMask === 'number') {
        esp32WifiService.reservedMask = Number(d.reservedMask) || 0;
      }
      this.applyNodesFromState(d, hubIsOnline, hubIsOnline ? this.lastReceivedAt : 0);
      this.applyDevicesRegistryFromState(d, hubIsOnline, hubIsOnline ? this.lastReceivedAt : 0);
      esp32WifiService.notifyExternal();
    } else {
      this.resetHubTelemetryTargets(entry?.ip || '');
      esp32WifiService.notifyExternal();
    }
  }

  private upsertHub(hubId: string, patch: Partial<HubEntry>) {
    const prev = this.hubs.get(hubId);
    const next: HubEntry = {
      hubId,
      lastSeenMs: patch.lastSeenMs ?? prev?.lastSeenMs ?? 0,
      lastReceivedAt: patch.lastReceivedAt ?? prev?.lastReceivedAt ?? 0,
      online: patch.online ?? prev?.online ?? false,
      presence: patch.presence ?? prev?.presence ?? 'unknown',
      fw: patch.fw ?? prev?.fw,
      ip: patch.ip ?? prev?.ip,
      ch: patch.ch ?? prev?.ch,
      uptimeSec: patch.uptimeSec ?? prev?.uptimeSec,
      onlineCount: patch.onlineCount ?? prev?.onlineCount,
    };
    this.hubs.set(hubId, next);
  }

  private maybeAutoSwitchToOnlineHub(candidateHubId: string, candidateIsOnline: boolean): boolean {
    if (!candidateIsOnline || !candidateHubId || candidateHubId === this.selectedHubId) {
      return false;
    }
    if (this.userSelectedHubInSession) {
      return false;
    }
    const cur = this.selectedHubId ? this.hubs.get(this.selectedHubId) : undefined;
    if (cur && cur.online) {
      return false;
    }
    if (this.selectedHubId) {
      this.syncSelectedToCache(this.selectedHubId);
    }
    this.selectedHubId = candidateHubId;
    safeSetItem(LS_SELECTED_HUB, candidateHubId);
    this.applySelectedFromCache(candidateHubId);
    return true;
  }

  private trySwitchFromOfflineSelected(): boolean {
    if (this.userSelectedHubInSession) {
      return false;
    }
    const cur = this.selectedHubId ? this.hubs.get(this.selectedHubId) : undefined;
    if (cur && cur.online) {
      return false;
    }
    for (const entry of this.hubs.values()) {
      if (entry.online && entry.hubId !== this.selectedHubId) {
        if (this.selectedHubId) {
          this.syncSelectedToCache(this.selectedHubId);
        }
        this.selectedHubId = entry.hubId;
        safeSetItem(LS_SELECTED_HUB, entry.hubId);
        this.applySelectedFromCache(entry.hubId);
        return true;
      }
    }
    return false;
  }

  public getSelectedCmdTopic(prefix?: string): string | null {
    const cleanPrefix = sanitizeMqttPrefix(prefix ?? this.config.prefix);
    if (!cleanPrefix || !this.selectedHubId) return null;
    return `${cleanPrefix}/hubs/${this.selectedHubId}/cmd`;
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

  private applyNodesFromState(d: any, hubIsOnline: boolean, rxMs: number = 0) {
    if (!Array.isArray(d.nodes)) {
      esp32WifiService.nodesList = [];
      esp32WifiService.knownCount = 0;
      esp32WifiService.onlineCount = 0;
      const isDirectBle = bleManager.connectionState === 'connected' && !bleManager.isSimulationMode;
      if (!isDirectBle) {
        bleManager.resetToZero();
      } else {
        bleManager.handleSourceOffline();
      }
      return;
    }
    esp32WifiService.hasHubSnapshot = true;
    const prevNodes = esp32WifiService.nodesList;
    const mapped: MeshNodeInfo[] = d.nodes.slice(0, 10).map((n: any, idx: number) => {
      const id = Number(n.id || idx + 1);
      const prevNode = prevNodes.find((x) => x.id === id);
      const isLocal = Boolean(n.local) || id === 1;
      const isReserved = isLocal || Boolean(n.reserved);
      const reserveReason = typeof n.reserveReason === 'string' ? n.reserveReason : undefined;
      const isExplicitlyUnboundEmptyRemote =
        !isLocal && typeof n.bound === 'boolean' && !n.bound && !isReserved;
      const rawOnline = isExplicitlyUnboundEmptyRemote ? false : (id === 1 && n.local ? true : Boolean(n.online));
      const lastSeenSec = isExplicitlyUnboundEmptyRemote ? 999999 : Number(n.lastSeenSec ?? 999999);
      const rawName = String(n.name || `Battery-${idx + 1}`);
      const bmsName = isExplicitlyUnboundEmptyRemote ? '' : (typeof n.bmsName === 'string' ? n.bmsName.trim() : '');
      const known = isExplicitlyUnboundEmptyRemote
        ? false
        : typeof n.known === 'boolean'
        ? n.known
        : isNodeKnown({ online: rawOnline, lastSeenSec, name: rawName });
      const nodeOnline = hubIsOnline && rawOnline && rxMs > 0;
      const nodeLastReceivedAt = nodeOnline ? rxMs : (prevNode?.lastReceivedAt || 0);
      return {
        id,
        name: rawName,
        bmsName,
        known,
        reserved: isReserved,
        reserveReason,
        online: nodeOnline,
        boardOnline: hubIsOnline && rxMs > 0 && !isExplicitlyUnboundEmptyRemote ? Boolean(n.boardOnline) : false,
        bmsConnected: isExplicitlyUnboundEmptyRemote ? false : Boolean(n.bmsConnected),
        lastSeenSec,
        lastReceivedAt: nodeLastReceivedAt,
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
        protectionStatus: typeof n.protectionStatus === 'number' ? n.protectionStatus : undefined,
        temperatures: Array.isArray(n.temperatures) ? n.temperatures : [],
        cellVoltages: Array.isArray(n.cellVoltages) ? n.cellVoltages : [],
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
        hasHubBoundInfo: typeof n.hasHubBoundInfo === 'boolean' ? n.hasHubBoundInfo : prevNode?.hasHubBoundInfo,
        nodeHubBound: typeof n.nodeHubBound === 'boolean' ? n.nodeHubBound : prevNode?.nodeHubBound,
        legacyAirBindUnsupported: typeof n.legacyAirBindUnsupported === 'boolean' ? n.legacyAirBindUnsupported : prevNode?.legacyAirBindUnsupported,
        otaPaths:
          n.otaPaths && typeof n.otaPaths === 'object'
            ? { direct: Boolean(n.otaPaths.direct), mesh: Boolean(n.otaPaths.mesh) }
            : prevNode?.otaPaths,
        otaDirectReason: typeof n.otaDirectReason === 'string' ? n.otaDirectReason : prevNode?.otaDirectReason,
        otaMeshReason: typeof n.otaMeshReason === 'string' ? n.otaMeshReason : prevNode?.otaMeshReason,
        local: isLocal,
      };
    });
    mapped.sort((a, b) => a.id - b.id);
    esp32WifiService.nodesList = mapped;
    const visibleNodes = mapped.filter((n) => isNodeVisibleInFleet(n, true));
    esp32WifiService.knownCount = typeof d.knownCount === 'number'
      ? Number(d.knownCount)
      : visibleNodes.length;
    esp32WifiService.onlineCount = hubIsOnline
      ? visibleNodes.filter((n) => n.online).length
      : 0;

    if (visibleNodes.length > 0 && !visibleNodes.some((n) => n.id === esp32WifiService.selectedNodeId)) {
      const nextPreferred = visibleNodes.find((n) => n.online) || visibleNodes[0];
      esp32WifiService.selectedNodeId = nextPreferred.id;
    } else if (visibleNodes.length === 0) {
      esp32WifiService.selectedNodeId = 1;
    }

    const isDirectBle = bleManager.connectionState === 'connected' && !bleManager.isSimulationMode;
    if (hubIsOnline) {
      const active =
        visibleNodes.find((n) => n.id === esp32WifiService.selectedNodeId) ||
        visibleNodes.find((n) => n.online);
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
          chem: active.chem,
          covpMv: active.covpMv,
          cuvpMv: active.cuvpMv,
          socCurveRead: active.socCurveRead,
          socCurveMv: active.socCurveMv,
        });
      } else if (!isDirectBle) {
        bleManager.resetToZero(
          active ? getBatteryDisplayName(active.id, active.name, active.bmsName) : undefined
        );
      } else {
        bleManager.handleSourceOffline();
      }
    } else if (!isDirectBle) {
      const active = visibleNodes.find((n) => n.id === esp32WifiService.selectedNodeId) || visibleNodes[0];
      bleManager.resetToZero(
        active ? getBatteryDisplayName(active.id, active.name, active.bmsName) : undefined
      );
    } else {
      bleManager.handleSourceOffline();
    }
  }

  private handleMessage(topic: string, text: string, isRetained: boolean = false) {
    const prefix = sanitizeMqttPrefix(this.config.prefix);
    this.rxCount += 1;
    this.lastRxTopic = topic;

    // Read-only detection of legacy MQTT topics (<prefix>/status, <prefix>/state)
    if (topic === `${prefix}/status` || topic === `${prefix}/state`) {
      this.legacyTopicRxCount += 1;
      this.notify();
      return;
    }

    // Per-node direct/mesh OTA status: <prefix>/nodes/<nodeId>/ota/status
    const nodesBase = `${prefix}/nodes/`;
    if (topic.startsWith(nodesBase) && topic.endsWith('/ota/status')) {
      const nodeIdStr = topic.slice(nodesBase.length, -'/ota/status'.length);
      const nodeNum = parseInt(nodeIdStr, 10);
      if (Number.isFinite(nodeNum) && nodeNum >= 2 && nodeNum <= 10) {
        try {
          const d = JSON.parse(text);
          const src = d.source === 'direct' || d.source === 'mesh' ? d.source : undefined;
          if (src) {
            this.recordNodeOtaSource(nodeNum, src);
          }
          const rawState = String(d.state || 'idle');
          const pct = Number(d.progress ?? d.percent ?? 0);
          const verStr = typeof d.version === 'string' ? d.version : undefined;
          const nextErr = typeof d.error === 'string' && d.error.trim() ? d.error.trim() : undefined;
          if (d.result === 'ok' || rawState === 'ok') {
            otaAttemptHistory.recordAttempt({
              target: 'node',
              nodeId: nodeNum,
              status: 'success',
              version: verStr,
              timestampMs: Date.now(),
            });
          } else if (d.result === 'error' || rawState === 'error') {
            otaAttemptHistory.recordAttempt({
              target: 'node',
              nodeId: nodeNum,
              status: 'error',
              error: nextErr,
              version: verStr,
              timestampMs: Date.now(),
            });
          }
          if (!isRetained || rawState === 'downloading' || rawState === 'verifying' || rawState === 'checking') {
            this.nodeOtaStatus = {
              active: rawState === 'downloading' || rawState === 'verifying' || rawState === 'checking',
              node: nodeNum,
              state: rawState,
              percent: pct,
              version: verStr,
              error: nextErr,
              source: src,
              updatedAt: Date.now(),
            };
          }
          if (rawState !== 'idle' || nextErr) {
            const selCache = this.selectedHubId ? this.getOrCreateHubCache(this.selectedHubId) : null;
            if (selCache) {
              this.recordLastTargetOtaStatus(selCache, true, {
                target: 'node',
                nodeId: nodeNum,
                phase: nextErr ? 'error' : normalizeUnifiedOtaPhase(d.phase, rawState),
                state: rawState,
                percent: pct,
                error: nextErr,
                message: typeof d.message === 'string' && d.message.trim() ? d.message.trim() : undefined,
                version: verStr,
                source: src,
                ts: typeof d.ts === 'number' && d.ts > 1700000000 ? d.ts : undefined,
                updatedAt: Date.now(),
              });
            }
          }
        } catch {
          // ignore malformed json
        }
        this.notify();
      }
      return;
    }

    const hubsBase = `${prefix}/hubs/`;
    if (!topic.startsWith(hubsBase)) {
      if (!this.warnedDropTopics.has(topic)) {
        this.warnedDropTopics.add(topic);
        console.warn('[MQTT] Dropped message with unexpected prefix:', { topic, expected: hubsBase });
      }
      return;
    }
    const rest = topic.slice(hubsBase.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) return;
    const hubId = rest.slice(0, slashIdx);
    const subTopic = rest.slice(slashIdx + 1);
    if (this.deletedHubIds.has(hubId)) {
      if (!this.warnedDeletedHubs.has(hubId)) {
        this.warnedDeletedHubs.add(hubId);
        console.warn('[MQTT] Ignored message for deleted hub:', hubId);
      }
      return;
    }

    this.modernTopicRxCount += 1;
    if (this.legacyOnlyDetected) {
      this.legacyOnlyDetected = false;
      this.clearLegacyDetectTimer();
    }

    const nowMs = Date.now();
    this.upsertHub(hubId, {});
    if (!this.selectedHubId) {
      this.selectedHubId = hubId;
      safeSetItem(LS_SELECTED_HUB, hubId);
    }
    let isSelected = hubId === this.selectedHubId;
    const cache = this.getOrCreateHubCache(hubId);

    if (subTopic === 'presence') {
      const trimmed = text.trim();
      let isPresenceOnline = false;
      let statusRaw = trimmed.toLowerCase();
      let parsed: any = null;
      if (trimmed.startsWith('{')) {
        try {
          parsed = JSON.parse(trimmed);
          statusRaw = String(parsed.status || '').trim().toLowerCase();
        } catch {
          parsed = null;
        }
      }
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.online === 'boolean') {
          isPresenceOnline = parsed.online;
          if (!statusRaw) statusRaw = isPresenceOnline ? 'online' : 'offline';
        } else if (typeof parsed.status === 'string' && parsed.status.trim()) {
          isPresenceOnline = statusRaw !== 'offline' && statusRaw !== 'false';
        } else {
          isPresenceOnline = true;
          statusRaw = 'online';
        }
      } else {
        isPresenceOnline = statusRaw === 'online';
      }
      // Stamp lastReceivedAt ONLY when presence is live (non-retained).
      // Retained presence='online' does NOT prove the hub sent a fresh state in the last 60s.
      const nextLastRx = isPresenceOnline && !isRetained ? nowMs : cache.lastReceivedAt;
      const hubIsReallyOnline =
        isPresenceOnline && nextLastRx > 0 && nowMs - nextLastRx < 60000;
      this.upsertHub(hubId, {
        presence: isPresenceOnline ? 'online' : 'offline',
        online: hubIsReallyOnline,
        lastSeenMs: !isRetained ? nowMs : undefined,
        lastReceivedAt: nextLastRx,
        fw: typeof parsed?.fw === 'string' && parsed.fw ? parsed.fw : undefined,
        ip: typeof parsed?.ip === 'string' ? parsed.ip : undefined,
        ch: typeof parsed?.ch === 'number' ? parsed.ch : undefined,
        uptimeSec: typeof parsed?.uptimeSec === 'number' ? parsed.uptimeSec : undefined,
        onlineCount: typeof parsed?.onlineCount === 'number' ? parsed.onlineCount : undefined,
      });
      cache.hubStatus = isPresenceOnline ? 'online' : 'offline';
      cache.lastStatusRaw = statusRaw || trimmed;
      cache.lastReceivedAt = nextLastRx;
      if (hubIsReallyOnline) {
        cache.lastUpdateMs = nextLastRx;
      }
      if (typeof parsed?.fw === 'string' && parsed.fw) {
        cache.fwVersion = parsed.fw;
      }
      if (!isSelected && this.maybeAutoSwitchToOnlineHub(hubId, hubIsReallyOnline)) {
        isSelected = true;
      }
      if (isSelected) {
        this.lastStatusRaw = cache.lastStatusRaw;
        if (isPresenceOnline) {
          this.hubStatus = 'online';
          this.lastReceivedAt = nextLastRx;
          if (hubIsReallyOnline) this.lastUpdateMs = nextLastRx;
          if (typeof parsed?.fw === 'string' && parsed.fw) this.fwVersion = parsed.fw;
          if (this.lastState) {
            this.applyNodesFromState(this.lastState, hubIsReallyOnline, hubIsReallyOnline ? this.lastReceivedAt : 0);
            this.applyDevicesRegistryFromState(this.lastState, hubIsReallyOnline, hubIsReallyOnline ? this.lastReceivedAt : 0);
            esp32WifiService.notifyExternal();
          }
        } else {
          // Last Will / explicit offline: immediately mark hub & ALL nodes offline (do NOT wait 60s)
          this.hubStatus = 'offline';
          if (!this.trySwitchFromOfflineSelected()) {
            this.markAllNodesOffline();
          }
        }
      }
      this.notify();
      return;
    }

    if (subTopic === 'ota/status' || subTopic === 'ota') {
      try {
        const d = JSON.parse(text);
        if (typeof d.version === 'string') {
          cache.fwVersion = d.version;
          if (isSelected) this.fwVersion = d.version;
        }
        if (typeof d.allowOta === 'boolean') {
          cache.allowOta = d.allowOta;
          if (isSelected) this.allowOta = d.allowOta;
        }
        if (!isSelected) {
          const target: 'hub' | 'node' = d.target === 'node' ? 'node' : 'hub';
          const nodeId = Number(d.nodeId || (target === 'hub' ? 1 : 0));
          let phase = normalizeUnifiedOtaPhase(d.phase, d.state);
          const errStr = typeof d.error === 'string' && d.error.trim()
            ? d.error.trim()
            : phase === 'error' && typeof d.message === 'string' && d.message.trim()
            ? d.message.trim()
            : undefined;
          if (errStr) phase = 'error';
          const rawTs = typeof d.ts === 'number' && d.ts > 1700000000 ? d.ts : 0;
          const nextTrace = Array.isArray(d.trace)
            ? d.trace.filter((x: unknown) => typeof x === 'string' && x.length > 0).map(String)
            : undefined;
          if (nextTrace && nextTrace.length > 0) cache.otaTrace = nextTrace;
          if (phase === 'idle') {
            cache.otaState = 'idle';
            cache.otaMessage = '';
            cache.otaPercent = 0;
          } else if (!(isRetained && !rawTs)) {
            if (typeof d.state === 'string') cache.otaState = d.state;
            if (typeof d.message === 'string') cache.otaMessage = d.message;
            if (typeof d.percent === 'number') cache.otaPercent = d.percent;
            cache.unifiedOtaStatus = {
              target,
              nodeId,
              phase,
              progress: Math.max(0, Math.min(100, Number(d.progress ?? d.percent ?? 0))),
              bytesDone: Number(d.bytesDone || 0),
              bytesTotal: Number(d.bytesTotal || 0),
              error: errStr,
              message: typeof d.message === 'string' && d.message.trim() ? d.message.trim() : undefined,
              trace: nextTrace ?? cache.unifiedOtaStatus?.trace,
              version: typeof d.version === 'string' && d.version ? d.version : cache.unifiedOtaStatus?.version,
              ts: rawTs > 0 ? rawTs : Math.floor(nowMs / 1000),
              hasValidTs: rawTs > 0,
              startedInSession: false,
              updatedAt: nowMs,
              source: 'mqtt',
            };
          }
          this.notify();
          return;
        }

        const target: 'hub' | 'node' = d.target === 'node' ? 'node' : 'hub';
        const nodeId = Number(d.nodeId || (target === 'hub' ? 1 : 0));
        const tKey = this.otaTargetKey(target, nodeId);
        let phase = normalizeUnifiedOtaPhase(d.phase, d.state);
        const errStr = typeof d.error === 'string' && d.error.trim()
          ? d.error.trim()
          : phase === 'error' && typeof d.message === 'string' && d.message.trim()
          ? d.message.trim()
          : undefined;
        if (errStr) phase = 'error';

        const now = Date.now();
        const nowSec = Math.floor(now / 1000);
        const rawTs = typeof d.ts === 'number' && d.ts > 1700000000 ? d.ts : 0;
        const hasValidTs = rawTs > 0;
        if (phase !== 'idle' || errStr) {
          this.recordLastTargetOtaStatus(cache, isSelected, {
            target,
            nodeId,
            phase,
            state: typeof d.state === 'string' ? d.state : phase,
            percent: Math.max(0, Math.min(100, Number(d.progress ?? d.percent ?? 0))),
            error: errStr,
            message: typeof d.message === 'string' && d.message.trim() ? d.message.trim() : undefined,
            version: typeof d.version === 'string' && d.version ? d.version : undefined,
            source: d.source === 'direct' || d.source === 'mesh' ? d.source : undefined,
            rollback: d.rollback === true ? true : undefined,
            ts: hasValidTs ? rawTs : undefined,
            updatedAt: now,
          });
        }
        const prev = this.unifiedOtaStatus;
        const sameTarget = prev && prev.target === target && prev.nodeId === nodeId;
        const ver = typeof d.version === 'string' && d.version ? d.version : (sameTarget ? prev.version : undefined);

        // Retained messages without UTC ts on subscribe are stale: ignore error/status for banner
        if (isRetained && !hasValidTs) {
          this.notify();
          return;
        }

        const isActive = isUnifiedOtaActivePhase(phase);
        const isFinished = phase === 'done' || phase === 'error';

        // Record terminal attempt in per-device history when valid UTC ts or live session event
        if (isFinished && (hasValidTs || !isRetained)) {
          otaAttemptHistory.recordAttempt({
            target,
            nodeId,
            status: phase === 'done' ? 'success' : 'error',
            error: errStr,
            version: ver,
            timestampMs: hasValidTs ? rawTs * 1000 : now,
          });
        }

        if (phase === 'idle') {
          this.otaState = 'idle';
          this.otaMessage = '';
          this.otaPercent = 0;
          // If Hub rebooted and reconnected publishing idle /ota, verify version completion
          if (prev?.target === 'hub' && prev.phase === 'rebooting') {
            const verNow = typeof d.version === 'string' ? d.version : this.fwVersion;
            if (!prev.expectedVersion || (verNow && verNow === prev.expectedVersion)) {
              const finalVer = verNow || prev.version;
              this.unifiedOtaStatus = {
                ...prev,
                phase: 'done',
                progress: 100,
                bytesDone: prev.bytesTotal || prev.bytesDone,
                version: finalVer,
                ts: hasValidTs ? rawTs : nowSec,
                hasValidTs,
                startedInSession: true,
                updatedAt: now,
                source: 'mqtt',
              };
              otaAttemptHistory.recordAttempt({
                target: 'hub',
                nodeId: 1,
                status: 'success',
                version: finalVer,
                timestampMs: hasValidTs ? rawTs * 1000 : now,
              });
            }
          }
          this.notify();
          return;
        }

        // Freshness gating: active phases fresh for 3 min; success/error fresh for 2 min after ts AND only if started/active in this session
        if (isActive) {
          if (hasValidTs && nowSec - rawTs > 180) {
            this.notify();
            return;
          }
          this.sessionOtaTargets.add(tKey);
        } else if (isFinished) {
          const inSession = this.sessionOtaTargets.has(tKey);
          const within2Min = !hasValidTs || Math.max(0, nowSec - rawTs) <= 120;
          if (!inSession || !within2Min) {
            this.notify();
            return;
          }
        }

        if (typeof d.state === 'string') this.otaState = d.state;
        if (typeof d.message === 'string') this.otaMessage = d.message;
        if (typeof d.percent === 'number') this.otaPercent = d.percent;

        const sig = `${target}:${nodeId}:${phase}:${errStr || ''}:${ver || ''}`;
        const msgTs = hasValidTs ? rawTs : nowSec;
        if (!(isFinished && (sig === this.dismissedUnifiedOtaSig || otaAttemptHistory.isBannerDismissed(sig, msgTs)))) {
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

          const nextTrace = Array.isArray(d.trace)
            ? d.trace.filter((x: unknown) => typeof x === 'string' && x.length > 0).map(String)
            : undefined;
          if (nextTrace && nextTrace.length > 0) {
            this.otaTrace = nextTrace;
          }

          this.clearOptimisticOtaTimer();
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
            trace: nextTrace ?? (sameTarget ? prev.trace : undefined),
            version: ver,
            expectedVersion: sameTarget ? prev.expectedVersion : undefined,
            ts: msgTs,
            hasValidTs,
            startedInSession: this.sessionOtaTargets.has(tKey),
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
      } catch {
        // ignore malformed json
      }
      this.syncSelectedToCache(hubId);
      this.notify();
      return;
    }

    if (subTopic === 'ota/available') {
      try {
        this.lastOtaAvailable = JSON.parse(text);
      } catch {
        // ignore malformed json
      }
      this.notify();
      return;
    }

    if (subTopic === 'ota/node') {
      try {
        const d = JSON.parse(text);
        const nodeSrc = d.source === 'direct' || d.source === 'mesh' ? d.source : undefined;
        const parsedNodeNum = Number(d.node || 0);
        if (parsedNodeNum >= 2 && parsedNodeNum <= 10 && nodeSrc) {
          this.recordNodeOtaSource(parsedNodeNum, nodeSrc);
        }
        if (!isSelected) {
          const nextTrace = Array.isArray(d.trace)
            ? d.trace.filter((x: unknown) => typeof x === 'string' && x.length > 0).map(String)
            : undefined;
          if (nextTrace && nextTrace.length > 0) cache.otaTrace = nextTrace;
          const nodeNum = Number(d.node || 0);
          const rawState = String(d.state || 'idle');
          const nextErr = typeof d.error === 'string' && d.error.trim() ? d.error.trim() : undefined;
          const verStr = typeof d.version === 'string' ? d.version : undefined;
          cache.nodeOtaStatus = {
            active: typeof d.active === 'boolean' ? d.active : undefined,
            node: nodeNum,
            state: rawState,
            percent: Number(d.percent || 0),
            version: verStr,
            error: nextErr,
            elapsedSec: typeof d.elapsedSec === 'number' ? d.elapsedSec : undefined,
            trace: nextTrace,
            updatedAt: nowMs,
          };
          this.notify();
          return;
        }
        const nodeNum = Number(d.node || 0);
        const rawState = String(d.state || 'idle');
        const nextErr = typeof d.error === 'string' && d.error.trim() ? d.error.trim() : undefined;
        const verStr = typeof d.version === 'string' ? d.version : undefined;
        const now = Date.now();
        const nowSec = Math.floor(now / 1000);
        const rawTs = typeof d.ts === 'number' && d.ts > 1700000000 ? d.ts : 0;
        const hasValidTs = rawTs > 0;
        if (nodeNum > 0 && (rawState !== 'idle' || nextErr)) {
          this.recordLastTargetOtaStatus(cache, true, {
            target: 'node',
            nodeId: nodeNum,
            phase: nextErr ? 'error' : normalizeUnifiedOtaPhase(d.phase, rawState),
            state: rawState,
            percent: Math.max(0, Math.min(100, Number(d.percent || 0))),
            error: nextErr,
            message: typeof d.message === 'string' && d.message.trim() ? d.message.trim() : undefined,
            version: verStr,
            source: nodeSrc,
            ts: hasValidTs ? rawTs : undefined,
            updatedAt: now,
          });
        }

        // Retained messages without UTC ts are stale: ignore for banner
        if (isRetained && !hasValidTs) {
          this.notify();
          return;
        }

        let phase = normalizeUnifiedOtaPhase(d.phase, rawState);
        if (nextErr) phase = 'error';
        const isActive = isUnifiedOtaActivePhase(phase);
        const isFinished = phase === 'done' || phase === 'error';
        const tKey = this.otaTargetKey('node', nodeNum);

        if (nodeNum > 0 && isFinished && (hasValidTs || !isRetained)) {
          otaAttemptHistory.recordAttempt({
            target: 'node',
            nodeId: nodeNum,
            status: phase === 'done' ? 'success' : 'error',
            error: nextErr,
            version: verStr,
            timestampMs: hasValidTs ? rawTs * 1000 : now,
          });
        }

        if (rawState === 'idle' || phase === 'idle') {
          this.nodeOtaStatus = {
            active: false,
            node: nodeNum,
            state: 'idle',
            percent: 0,
            version: verStr,
            updatedAt: now,
          };
          this.notify();
          return;
        }

        if (isActive) {
          if (hasValidTs && nowSec - rawTs > 180) {
            this.notify();
            return;
          }
          if (nodeNum > 0) this.sessionOtaTargets.add(tKey);
        } else if (isFinished) {
          const inSession = this.sessionOtaTargets.has(tKey);
          const within2Min = !hasValidTs || Math.max(0, nowSec - rawTs) <= 120;
          if (!inSession || !within2Min) {
            this.notify();
            return;
          }
        }

        const nextTrace = Array.isArray(d.trace)
          ? d.trace.filter((x: unknown) => typeof x === 'string' && x.length > 0).map(String)
          : undefined;
        if (nextTrace && nextTrace.length > 0) {
          this.otaTrace = nextTrace;
        }

        this.nodeOtaStatus = {
          active: typeof d.active === 'boolean' ? d.active : undefined,
          node: nodeNum,
          state: rawState,
          percent: Number(d.percent || 0),
          version: verStr,
          error: nextErr,
          elapsedSec: typeof d.elapsedSec === 'number' ? d.elapsedSec : undefined,
          trace: nextTrace,
          source: nodeSrc,
          updatedAt: now,
        };
        if (nodeNum > 0) {
          const prev = this.unifiedOtaStatus;
          const sameTarget = prev && prev.target === 'node' && prev.nodeId === nodeNum;
          const effVer = verStr || (sameTarget ? prev.version : undefined);
          const sig = `node:${nodeNum}:${phase}:${nextErr || ''}:${effVer || ''}`;
          const msgTs = hasValidTs ? rawTs : nowSec;
          if (!(isFinished && (sig === this.dismissedUnifiedOtaSig || otaAttemptHistory.isBannerDismissed(sig, msgTs)))) {
            this.clearOptimisticOtaTimer();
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
              trace: nextTrace ?? (sameTarget ? prev.trace : undefined),
              version: effVer,
              expectedVersion: sameTarget ? prev.expectedVersion : undefined,
              ts: msgTs,
              hasValidTs,
              startedInSession: this.sessionOtaTargets.has(tKey),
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
      this.syncSelectedToCache(hubId);
      this.notify();
      return;
    }

    if (subTopic === 'result') {
      try {
        const d = JSON.parse(text) as MqttCommandResult;
        cache.lastResult = d;
        if (d.cmd === 'get_ota_trace' && Array.isArray(d.trace)) {
          const cleanTrace = d.trace.filter((x) => typeof x === 'string' && x.length > 0).map(String);
          cache.otaTrace = cleanTrace;
          if (cache.unifiedOtaStatus) {
            cache.unifiedOtaStatus = { ...cache.unifiedOtaStatus, trace: cleanTrace };
          }
          if (cache.nodeOtaStatus) {
            cache.nodeOtaStatus = { ...cache.nodeOtaStatus, trace: cleanTrace };
          }
          if (isSelected) {
            this.otaTrace = cleanTrace;
            if (this.unifiedOtaStatus) {
              this.unifiedOtaStatus = { ...this.unifiedOtaStatus, trace: cleanTrace };
            }
            if (this.nodeOtaStatus) {
              this.nodeOtaStatus = { ...this.nodeOtaStatus, trace: cleanTrace };
            }
          }
        }
        if (isSelected) {
          this.lastResult = d;
          const opt = this.unifiedOtaStatus?.source === 'optimistic' ? this.unifiedOtaStatus : null;
          const isSameCmdId = Boolean(opt?.cmdId && d.id && d.id === opt.cmdId);
          const isOtaCmd = d.cmd === 'ota' || d.cmd === 'ota_node';
          if (!d.ok && (isSameCmdId || isOtaCmd)) {
            const target: 'hub' | 'node' =
              d.cmd === 'ota_node' ? 'node' : d.cmd === 'ota' ? 'hub' : (opt?.target || 'hub');
            const nid =
              d.cmd === 'ota_node' ? Number(d.node || opt?.nodeId || 0) : target === 'hub' ? 1 : (opt?.nodeId || 0);
            this.setUnifiedOtaError(target, nid, d.error || 'ota_failed');
          } else if (d.ok && opt && (isSameCmdId || (!opt.cmdId && isOtaCmd))) {
            this.clearOptimisticOtaTimer();
            this.unifiedOtaStatus = null;
          }
        }
        const waiter = d.id ? this.pendingWaiters.get(d.id) : undefined;
        if (waiter) {
          this.pendingWaiters.delete(d.id);
          waiter(d);
        }
      } catch {
        // ignore malformed json
      }
      if (isSelected) this.syncSelectedToCache(hubId);
      this.notify();
      return;
    }

    if (subTopic === 'audit') {
      try {
        const arr = JSON.parse(text);
        if (Array.isArray(arr)) {
          const sliced = arr.slice(-20);
          cache.auditLog = sliced;
          cache.auditSupported = true;
          if (isSelected) {
            this.auditLog = sliced;
            this.auditSupported = true;
          }
        }
      } catch {
        // ignore malformed json
      }
      this.notify();
      return;
    }

    if (subTopic === 'nodes') {
      try {
        const d = JSON.parse(text);
        if (!isSelected) return;
        let changed = false;
        if (Array.isArray(d.nodes) && esp32WifiService.nodesList.length > 0) {
          const metaById = new Map<number, any>();
          for (const mn of d.nodes) {
            if (mn && typeof mn.id === 'number') metaById.set(mn.id, mn);
          }
          esp32WifiService.nodesList = esp32WifiService.nodesList.map((n) => {
            const m = metaById.get(n.id);
            if (!m) return n;
            changed = true;
            return {
              ...n,
              hasHubBoundInfo: typeof m.hasHubBoundInfo === 'boolean' ? m.hasHubBoundInfo : n.hasHubBoundInfo,
              nodeHubBound: typeof m.nodeHubBound === 'boolean' ? m.nodeHubBound : n.nodeHubBound,
              legacyAirBindUnsupported: typeof m.legacyAirBindUnsupported === 'boolean' ? m.legacyAirBindUnsupported : n.legacyAirBindUnsupported,
              otaPaths:
                m.otaPaths && typeof m.otaPaths === 'object'
                  ? { direct: Boolean(m.otaPaths.direct), mesh: Boolean(m.otaPaths.mesh) }
                  : n.otaPaths,
              otaDirectReason: typeof m.otaDirectReason === 'string' ? m.otaDirectReason : n.otaDirectReason,
              otaMeshReason: typeof m.otaMeshReason === 'string' ? m.otaMeshReason : n.otaMeshReason,
            };
          });
        }
        if (Array.isArray(d.devices) && esp32WifiService.devicesRegistry.list.length > 0) {
          const devByMac = new Map<string, any>();
          for (const md of d.devices) {
            if (md && typeof md.mac === 'string') devByMac.set(md.mac.trim().toUpperCase(), md);
          }
          esp32WifiService.devicesRegistry = {
            ...esp32WifiService.devicesRegistry,
            list: esp32WifiService.devicesRegistry.list.map((dev) => {
              const m = devByMac.get((dev.mac || '').trim().toUpperCase());
              if (!m) return dev;
              changed = true;
              return {
                ...dev,
                bound: typeof m.bound === 'boolean' ? m.bound : dev.bound,
                hasHubBoundInfo: typeof m.hasHubBoundInfo === 'boolean' ? m.hasHubBoundInfo : dev.hasHubBoundInfo,
                nodeHubBound: typeof m.nodeHubBound === 'boolean' ? m.nodeHubBound : dev.nodeHubBound,
                legacyAirBindUnsupported: typeof m.legacyAirBindUnsupported === 'boolean' ? m.legacyAirBindUnsupported : dev.legacyAirBindUnsupported,
                otaPaths:
                  m.otaPaths && typeof m.otaPaths === 'object'
                    ? { direct: Boolean(m.otaPaths.direct), mesh: Boolean(m.otaPaths.mesh) }
                    : dev.otaPaths,
                otaDirectReason: typeof m.otaDirectReason === 'string' ? m.otaDirectReason : dev.otaDirectReason,
                otaMeshReason: typeof m.otaMeshReason === 'string' ? m.otaMeshReason : dev.otaMeshReason,
              };
            }),
          };
        }
        if (changed) {
          esp32WifiService.notifyExternal();
          this.notify();
        }
      } catch (err) {
        console.warn('[MQTT] Failed to parse nodes meta JSON:', err);
      }
      return;
    }

    if (subTopic === 'state') {
      try {
        const d = JSON.parse(text);
        const nowSec = Math.floor(nowMs / 1000);
        const pktTs = typeof d.ts === 'number' && d.ts > 1700000000 ? d.ts : null;
        const pktUptime = typeof d.uptimeSec === 'number' ? d.uptimeSec : null;
        const isUptimeAdvancingCache =
          pktUptime !== null &&
          cache.lastStateUptimeSec !== null &&
          pktUptime !== cache.lastStateUptimeSec;
        const isPayloadChangedCache =
          cache.lastStateRaw !== '' && text !== cache.lastStateRaw;
        const isTsFreshCache = pktTs !== null && Math.abs(nowSec - pktTs) <= 60;
        // Strict freshness: do NOT treat an initial retained packet (without fresh ts or advancing uptime) as live!
        const isFreshCache =
          !isRetained ||
          isUptimeAdvancingCache ||
          isPayloadChangedCache ||
          isTsFreshCache;

        const hubIpFromList =
          d.devices && Array.isArray(d.devices.list)
            ? d.devices.list.find((dev: any) => (dev.role === 'hub' || Number(dev.role) === 3) && typeof dev.ip === 'string' && dev.ip.trim())?.ip?.trim()
            : undefined;
        const stateIp = hubIpFromList || (typeof d.wifiInfo === 'string' && d.wifiInfo.trim() ? d.wifiInfo.trim() : undefined);
        const cacheLastRx = isFreshCache ? nowMs : cache.lastReceivedAt;
        const cacheHubOnline =
          cache.hubStatus === 'online' && cacheLastRx > 0 && nowMs - cacheLastRx < 60000;
        this.upsertHub(hubId, {
          lastSeenMs: isFreshCache ? nowMs : undefined,
          lastReceivedAt: cacheLastRx,
          online: cacheHubOnline,
          fw: typeof d.fwVersion === 'string' && d.fwVersion ? d.fwVersion : undefined,
          ip: stateIp,
          ch: typeof d.channel === 'number' ? d.channel : undefined,
          uptimeSec: pktUptime ?? undefined,
          onlineCount: typeof d.onlineCount === 'number' ? d.onlineCount : undefined,
        });

        cache.lastState = d;
        cache.lastStateUptimeSec = pktUptime;
        cache.lastStateRaw = text;
        cache.lastStateRxMs = isFreshCache ? nowMs : cache.lastStateRxMs;
        if (isFreshCache) {
          cache.lastReceivedAt = nowMs;
          cache.lastUpdateMs = nowMs;
        }
        if (typeof d.fwVersion === 'string') cache.fwVersion = d.fwVersion;
        if (typeof d.imageKey === 'string') cache.hubImageKey = d.imageKey;
        if (typeof d.allowMosfet === 'boolean') cache.allowMosfet = d.allowMosfet;
        if (typeof d.allowOta === 'boolean') cache.allowOta = d.allowOta;
        if (typeof d.allowEeprom === 'boolean') cache.allowEeprom = d.allowEeprom;
        if (typeof d.allowNodeDirectOta === 'boolean') cache.allowNodeDirectOta = d.allowNodeDirectOta;
        if (typeof d.cmdSubscribed === 'boolean') cache.cmdSubscribed = d.cmdSubscribed;

        if (!isSelected && this.maybeAutoSwitchToOnlineHub(hubId, cacheHubOnline)) {
          isSelected = true;
        }
        if (!isSelected) {
          this.notify();
          return;
        }

        this.lastParseError = '';
        this.lastParseErrorDetail = '';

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

        // Non-retained packets are live; retained packets are only treated as live
        // when uptime advances, payload changes, or wall-clock ts is within 60s.
        const isFreshLiveState =
          !isRetained ||
          isUptimeAdvancing ||
          isPayloadChanged ||
          isTsFresh;

        if (isFreshLiveState) {
          this.lastStateRxMs = nowMs;
          this.lastReceivedAt = nowMs;
          this.lastUpdateMs = nowMs;
        }
        // Hub online strictly requires: presence === 'online' AND Date.now() - lastReceivedAt < 60000
        const hubIsOnline =
          this.connectionState === 'connected' &&
          this.hubStatus === 'online' &&
          this.lastReceivedAt > 0 &&
          nowMs - this.lastReceivedAt < 60000;
        const effectiveRxMs = hubIsOnline && isFreshLiveState ? nowMs : 0;
        if (typeof d.fwVersion === 'string') this.fwVersion = d.fwVersion;
        if (typeof d.imageKey === 'string') this.hubImageKey = d.imageKey;
        if (typeof d.allowMosfet === 'boolean') this.allowMosfet = d.allowMosfet;
        if (typeof d.allowOta === 'boolean') this.allowOta = d.allowOta;
        if (typeof d.allowEeprom === 'boolean') this.allowEeprom = d.allowEeprom;
        if (typeof d.allowNodeDirectOta === 'boolean') this.allowNodeDirectOta = d.allowNodeDirectOta;
        if (typeof d.cmdSubscribed === 'boolean') this.cmdSubscribed = d.cmdSubscribed;
        if (typeof d.otaState === 'string') {
          const st = String(d.otaState);
          const hubActive = isUnifiedOtaActivePhase(normalizeUnifiedOtaPhase(undefined, st));
          if (hubActive && isFreshLiveState) this.sessionOtaTargets.add('hub:1');
          if (st === 'idle' || (isFreshLiveState && (hubActive || this.sessionOtaTargets.has('hub:1')))) {
            this.otaState = st;
            if (typeof d.otaMessage === 'string') this.otaMessage = d.otaMessage;
            if (typeof d.otaPercent === 'number') this.otaPercent = d.otaPercent;
          }
        }
        if (d.nodeOta && typeof d.nodeOta === 'object' && d.nodeOta.node && d.nodeOta.state) {
          const nextState = String(d.nodeOta.state || 'idle');
          const nextNode = Number(d.nodeOta.node || 0);
          const nextVer = typeof d.nodeOta.version === 'string' ? d.nodeOta.version : undefined;
          const nextErr = typeof d.nodeOta.error === 'string' ? d.nodeOta.error : undefined;
          const nextSig = `node:${nextNode}:${nextState}:${nextErr || ''}:${nextVer || ''}`;
          const isFinished = nextState === 'ok' || nextState === 'error';
          const nextKey = this.otaTargetKey('node', nextNode);
          const nextActive = isUnifiedOtaActivePhase(normalizeUnifiedOtaPhase(undefined, nextState));
          if (nextActive && isFreshLiveState) this.sessionOtaTargets.add(nextKey);
          const allowedInState =
            nextState === 'idle' ||
            (isFreshLiveState && (nextActive || this.sessionOtaTargets.has(nextKey)));
          if (
            allowedInState &&
            !(isFinished && (nextSig === this.dismissedNodeOtaSig || otaAttemptHistory.isBannerDismissed(nextSig, pktTs || nowSec)))
          ) {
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
        esp32WifiService.breakerTotalA = typeof d.breakerTotalA === 'number' ? Number(d.breakerTotalA || 0) : 0;
        esp32WifiService.totalLoadState = typeof d.totalLoadState === 'number' ? Number(d.totalLoadState || 0) : 0;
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
        if (Array.isArray(d.slotConflicts)) {
          esp32WifiService.slotConflicts = d.slotConflicts
            .filter((c: any) => c && typeof c.mac === 'string' && c.mac.trim())
            .map((c: any) => ({
              nodeId: Number(c.nodeId || 0),
              mac: String(c.mac).trim().toUpperCase(),
              ip: typeof c.ip === 'string' ? c.ip.trim() : undefined,
              name: typeof c.name === 'string' ? c.name.trim() : undefined,
              reason: typeof c.reason === 'number' ? c.reason : undefined,
              lastSeenSec: typeof c.lastSeenSec === 'number' ? c.lastSeenSec : undefined,
              lastReceivedAt: effectiveRxMs,
              count: typeof c.count === 'number' ? c.count : undefined,
              message: typeof c.message === 'string' ? c.message : undefined,
            }));
        } else {
          esp32WifiService.slotConflicts = [];
        }
        if (typeof d.reservedMask === 'number') {
          esp32WifiService.reservedMask = Number(d.reservedMask) || 0;
        }

        this.applyNodesFromState(d, hubIsOnline, effectiveRxMs);
        if (isFreshLiveState && hubIsOnline) {
          this.checkRebootCompletionFromLiveState();
        }

        this.applyDevicesRegistryFromState(d, hubIsOnline, effectiveRxMs);

        esp32WifiService.notifyExternal();
        this.syncSelectedToCache(hubId);
      } catch (err: any) {
        const rawMsg = err?.message || 'Invalid JSON in /state';
        const posMatch = /position\s+(\d+)/i.exec(rawMsg);
        if (posMatch) {
          const pos = Number(posMatch[1]);
          const start = Math.max(0, pos - 40);
          const end = Math.min(text.length, pos + 40);
          const snippet = text
            .slice(start, end)
            .replace(/[\x00-\x1F\x7F]/g, (ch) => `\\x${ch.charCodeAt(0).toString(16).padStart(2, '0')}`);
          console.warn(`[MQTT] Invalid JSON in /state (len=${text.length}, pos=${pos}):`, rawMsg, 'near:', snippet);
        } else {
          console.warn('[MQTT] Invalid JSON in /state:', rawMsg);
        }
        // Keep MQTT subscription alive and wait for the next valid /state message
        this.lastParseErrorDetail = rawMsg;
        this.lastParseError = translations[langManager.lang].cloudData.hubDataError;
      }
      this.notify();
    }
  }

  // ─── Control Client (publish-only to <prefix>/cmd; password NEVER persisted) ──
  public get hasSavedControlCredentials(): boolean {
    return this.ctrlRemember && Boolean(this.ctrlSavedUser);
  }

  public getSavedControlUsername(): string {
    return this.ctrlSavedUser || this.ctrlUsername || DEFAULT_MQTT_ADMIN_USER || '';
  }

  public setCloudMode(mode: MqttCloudMode, ctrlUsername?: string) {
    this.cloudMode = mode;
    safeSetItem(LS_MODE, mode);
    if (ctrlUsername !== undefined) {
      this.saveControlUsernameForMode(ctrlUsername);
    }
    this.notify();
  }

  public saveControlUsernameForMode(username: string) {
    const clean = username.trim();
    safeRemoveItem(LS_CTRL_PASS);
    safeRemoveItem(LS_CTRL_REMEMBER);
    if (clean) {
      this.ctrlSavedUser = clean;
      this.ctrlRemember = true;
      safeSetItem(LS_CTRL_USER, clean);
    } else {
      this.ctrlSavedUser = '';
      this.ctrlRemember = false;
      safeRemoveItem(LS_CTRL_USER);
    }
  }

  public getPrefilledControlCredentials(): { username: string; password: string; remember: boolean } {
    if (this.ctrlRemember && this.ctrlSavedUser) {
      return {
        username: this.ctrlSavedUser,
        password: '',
        remember: true,
      };
    }
    return {
      username: this.ctrlUsername || DEFAULT_MQTT_ADMIN_USER || '',
      password: '',
      remember: false,
    };
  }

  public getControlStatusLabel(uk: boolean): string {
    return this.ctrlState === 'connected'
      ? (uk ? 'Керування: підключено' : 'Control: connected')
      : (uk ? 'Керування: не підключено' : 'Control: disconnected');
  }

  public openControlAuthModal(pendingAction?: () => void | Promise<void>, pendingLabel?: string) {
    this.ctrlAuthPendingAction = pendingAction || null;
    this.ctrlAuthHasPendingAction = Boolean(pendingAction);
    this.ctrlAuthPendingLabel = pendingLabel || '';
    this.ctrlError = null;
    this.ctrlAuthModalOpen = true;
    this.notify();
  }

  public closeControlAuthModal() {
    this.ctrlAuthModalOpen = false;
    this.ctrlAuthPendingAction = null;
    this.ctrlAuthHasPendingAction = false;
    this.ctrlAuthPendingLabel = '';
    this.notify();
  }

  public runPendingControlAction() {
    const fn = this.ctrlAuthPendingAction;
    this.ctrlAuthModalOpen = false;
    this.ctrlAuthPendingAction = null;
    this.ctrlAuthHasPendingAction = false;
    this.ctrlAuthPendingLabel = '';
    this.notify();
    if (fn) {
      try {
        const res = fn();
        if (res && typeof (res as Promise<void>).catch === 'function') {
          (res as Promise<void>).catch(() => {
            // errors handled inside the action
          });
        }
      } catch {
        // errors handled inside the action
      }
    }
  }

  public runWithControlAuth(action: () => void | Promise<void>, pendingLabel?: string) {
    // Always ask for the control password before a critical remote action
    this.openControlAuthModal(action, pendingLabel);
  }

  private tryAutoConnectControl() {
    // Disabled intentionally: control password is never persisted or auto-connected
  }

  public ensureReaderConnected(timeoutMs = 10000): Promise<{ ok: boolean; error?: string }> {
    const uk = langManager.lang === 'uk';
    if (this.connectionState === 'connected' && this.client?.connected) {
      return Promise.resolve({ ok: true });
    }
    if (!this.isConfigComplete()) {
      return Promise.resolve({
        ok: false,
        error: uk
          ? 'Спочатку налаштуйте підключення до хмари (host, префікс і логін додатка) на вкладці «Хмара (MQTT)».'
          : 'First configure the cloud connection (host, prefix, and app username) on the "Cloud (MQTT)" tab.',
      });
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok: boolean, error?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsub();
        resolve({ ok, error });
      };
      const timer = setTimeout(() => {
        finish(
          false,
          uk
            ? 'Не вдалося підключитися до хмари (тайм-аут).'
            : 'Could not connect to MQTT cloud (timeout).'
        );
      }, timeoutMs);

      const unsub = this.subscribe(() => {
        if (this.connectionState === 'connected' && this.client?.connected) {
          finish(true);
        } else if (this.connectionState === 'error') {
          finish(
            false,
            this.lastError || (uk ? 'Помилка підключення до хмари.' : 'Cloud connection error.')
          );
        }
      });

      this.connect(undefined, {
        isRetry: false,
        enableAutoConnect: false,
        forceReconnect: this.connectionState === 'error',
      });
    });
  }

  public async connectControl(
    username: string,
    password: string,
    opts?: { remember?: boolean; ensureReader?: boolean; trySingleSession?: boolean }
  ): Promise<{ ok: boolean; error?: string; singleSession?: boolean; readerError?: string }> {
    const uk = langManager.lang === 'uk';
    const cleanUser = username.trim();
    const trySingleSession = Boolean(opts?.trySingleSession);
    this.ctrlManualDisconnect = false;

    // Never store the control password or remember flag in localStorage
    safeRemoveItem(LS_CTRL_PASS);
    safeRemoveItem(LS_CTRL_REMEMBER);
    if (opts?.remember === true && cleanUser) {
      this.ctrlRemember = true;
      this.ctrlSavedUser = cleanUser;
      safeSetItem(LS_CTRL_USER, cleanUser);
    } else if (opts?.remember === false) {
      if (this.cloudMode === 'view+control' && cleanUser) {
        // Keep only login for the selected mode; password is never persisted
        this.ctrlRemember = true;
        this.ctrlSavedUser = cleanUser;
        safeSetItem(LS_CTRL_USER, cleanUser);
      } else {
        this.ctrlRemember = false;
        this.ctrlSavedUser = '';
        safeRemoveItem(LS_CTRL_USER);
      }
    }

    const host = sanitizeMqttHost(this.config.host);
    const prefix = sanitizeMqttPrefix(this.config.prefix);
    if (!host || !prefix || !cleanUser) {
      const msg = uk
        ? 'Потрібно вказати host, префікс і логін керування.'
        : 'Host, prefix, and control username are required';
      this.ctrlState = 'error';
      this.ctrlError = msg;
      this.notify();
      return { ok: false, error: msg };
    }
    if (!password) {
      const msg = translations[langManager.lang].controlAuth.passwordRequired;
      this.ctrlState = 'error';
      this.ctrlError = msg;
      this.notify();
      return { ok: false, error: msg };
    }

    const wsPortErr = validateMqttWsPort(this.config.wsPort || DEFAULT_MQTT_WS_PORT || SUGGESTED_MQTT_WS_PORT);
    if (wsPortErr) {
      this.ctrlState = 'error';
      this.ctrlError = wsPortErr;
      this.notify();
      return { ok: false, error: wsPortErr };
    }

    // When NOT probing single-session, ensure reader first as before
    if (
      !trySingleSession &&
      opts?.ensureReader !== false &&
      (this.connectionState !== 'connected' || !this.client?.connected)
    ) {
      this.ctrlState = 'connecting';
      this.ctrlError = null;
      this.notify();
      const readerRes = await this.ensureReaderConnected(10000);
      if (!readerRes.ok) {
        this.ctrlState = 'error';
        this.ctrlError = readerRes.error || (uk ? 'Помилка підключення до хмари.' : 'Cloud connection error.');
        this.notify();
        return { ok: false, error: this.ctrlError };
      }
    }

    this.disconnectControl({ manual: false });
    this.ctrlUsername = cleanUser;
    this.ctrlState = 'connecting';
    this.ctrlError = null;
    this.notify();

    return new Promise((resolve) => {
      let settled = false;
      let probing = false;
      let probeTimer: ReturnType<typeof setTimeout> | null = null;
      const probeBuffer: Array<{ topic: string; text: string; retain: boolean }> = [];
      const readerFilters = this.getReaderFilters(prefix);
      const url = this.buildUrl({ ...this.config, host, prefix });
      const client = mqtt.connect(url, {
        username: cleanUser,
        password: password || undefined,
        clientId: `jbd-web-ctrl-${Math.random().toString(16).slice(2, 10)}`,
        clean: true,
        reconnectPeriod: 0,
        connectTimeout: 10000,
      });
      this.ctrlClient = client;

      const clearProbeTimer = () => {
        if (probeTimer !== null) {
          clearTimeout(probeTimer);
          probeTimer = null;
        }
      };

      const finish = (
        ok: boolean,
        error?: string,
        extra?: { singleSession?: boolean; readerError?: string }
      ) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        clearProbeTimer();
        resolve({ ok, error, ...extra });
      };

      const finishProbe = (canRead: boolean) => {
        if (!probing) return;
        probing = false;
        clearProbeTimer();

        if (this.ctrlClient !== client) {
          probeBuffer.length = 0;
          finish(false, 'superseded');
          return;
        }

        if (canRead) {
          // Promote control client to also serve as the single reader session
          const prevReader = this.client;
          if (prevReader && prevReader !== client) {
            this.client = null;
            try {
              prevReader.removeAllListeners();
              prevReader.end(true);
            } catch {
              // ignore
            }
          }
          this.clearReconnectTimers();
          this.isConnectAttemptInFlight = false;
          this.backoffIdx = 0;
          this.reconnectAttempt = 0;
          this.authFailed = false;
          this.autoConnectEnabled = true;
          this.manuallyDisconnected = false;
          safeSetItem(LS_AUTOCONNECT, 'true');
          this.singleSessionActive = true;
          this.client = client;
          this.connectionState = 'connected';
          this.lastError = null;
          this.subscribedFilter = this.getReaderFilterSummary(prefix);
          this.warnedDropTopics.clear();
          this.warnedDeletedHubs.clear();
          this.startLegacyDetectTimer();
          this.ctrlState = 'connected';
          this.ctrlError = null;
          const buffered = probeBuffer.splice(0, probeBuffer.length);
          for (const msg of buffered) {
            this.handleMessage(msg.topic, msg.text, msg.retain);
          }
          this.notify();
          finish(true, undefined, { singleSession: true });
          return;
        }

        // Admin account cannot subscribe to state — keep control publish-only and ensure reader client
        probeBuffer.length = 0;
        this.singleSessionActive = false;
        try {
          client.unsubscribe(readerFilters);
        } catch {
          // ignore
        }
        this.ctrlState = 'connected';
        this.ctrlError = null;
        this.notify();

        if (
          opts?.ensureReader !== false &&
          (this.connectionState !== 'connected' || !this.client?.connected)
        ) {
          this.ensureReaderConnected(10000).then((readerRes) => {
            finish(true, undefined, {
              singleSession: false,
              readerError: readerRes.ok ? undefined : readerRes.error,
            });
          });
        } else {
          finish(true, undefined, { singleSession: false });
        }
      };

      const timeoutId = setTimeout(() => {
        if (this.ctrlClient === client && !client.connected) {
          const msg = uk
            ? 'Тайм-аут підключення акаунта керування (12 с).'
            : 'Control account connection timed out (12s).';
          try {
            client.removeAllListeners();
            client.end(true);
          } catch {
            // ignore
          }
          this.ctrlClient = null;
          this.ctrlState = 'error';
          this.ctrlError = msg;
          this.notify();
          finish(false, msg);
        }
      }, 12000);

      client.on('connect', () => {
        if (this.ctrlClient !== client) {
          finish(false, 'superseded');
          return;
        }
        if (!trySingleSession) {
          this.ctrlState = 'connected';
          this.ctrlError = null;
          this.notify();
          finish(true, undefined, { singleSession: false });
          return;
        }

        // Probe whether admin credentials can subscribe and actually receive state
        probing = true;
        probeTimer = setTimeout(() => {
          finishProbe(false);
        }, 3000);
        client.subscribe(readerFilters, { qos: 0 }, (err, granted) => {
          if (!probing || this.ctrlClient !== client) return;
          if (err) {
            finishProbe(false);
            return;
          }
          if (Array.isArray(granted)) {
            const hubStateTopic = `${prefix}/hubs/+/state`;
            const legacyStateTopic = `${prefix}/state`;
            const hubStateGrant = granted.find((g) => g.topic === hubStateTopic);
            const legacyStateGrant = granted.find((g) => g.topic === legacyStateTopic);
            const hubStateDenied = hubStateGrant ? hubStateGrant.qos === 128 : true;
            const legacyStateDenied = legacyStateGrant ? legacyStateGrant.qos === 128 : true;
            if (hubStateDenied && legacyStateDenied) {
              finishProbe(false);
            }
          }
        });
      });

      client.on('message', (topic: string, payload: Uint8Array | string, packet: any) => {
        if (this.ctrlClient !== client && this.client !== client) return;
        const text =
          typeof payload === 'string'
            ? payload
            : new TextDecoder('utf-8').decode(payload);
        const retain = Boolean(packet?.retain);

        if (this.singleSessionActive && this.client === client) {
          this.handleMessage(topic, text, retain);
          return;
        }

        if (probing) {
          probeBuffer.push({ topic, text, retain });
          const isStateTopic =
            topic === `${prefix}/state` ||
            (topic.startsWith(`${prefix}/hubs/`) && topic.endsWith('/state'));
          if (isStateTopic) {
            finishProbe(true);
          }
        }
      });

      client.on('error', (err) => {
        if (this.ctrlClient !== client) {
          finish(false, 'superseded');
          return;
        }
        probing = false;
        clearProbeTimer();
        probeBuffer.length = 0;
        const wasShared = this.singleSessionActive && this.client === client;
        if (wasShared) {
          this.singleSessionActive = false;
          this.client = null;
          this.connectionState = 'disconnected';
          this.isConnectAttemptInFlight = false;
          this.subscribedFilter = '';
          this.clearLegacyDetectTimer();
        }
        const msg = isMqttAuthError(err)
          ? (uk ? 'Невірний логін або пароль керування.' : 'Invalid control username or password.')
          : (err?.message || (uk ? 'Помилка підключення керування.' : 'Control auth/connection error'));
        try {
          client.removeAllListeners();
          client.end(true);
        } catch {
          // ignore
        }
        this.ctrlClient = null;
        this.ctrlState = 'error';
        this.ctrlError = msg;
        this.notify();
        finish(false, msg);
      });

      client.on('close', () => {
        if (this.ctrlClient === client) {
          probing = false;
          clearProbeTimer();
          probeBuffer.length = 0;
          const wasShared = this.singleSessionActive && this.client === client;
          if (wasShared) {
            this.singleSessionActive = false;
            this.client = null;
            this.connectionState = 'disconnected';
            this.isConnectAttemptInFlight = false;
            this.subscribedFilter = '';
            this.clearLegacyDetectTimer();
          }
          if (!settled) {
            const msg = uk ? 'З’єднання керування перервано.' : 'Control connection closed.';
            this.ctrlClient = null;
            this.ctrlState = 'error';
            this.ctrlError = msg;
            this.notify();
            finish(false, msg);
            return;
          }
          if (this.ctrlState === 'connected') {
            this.ctrlClient = null;
            this.ctrlState = 'disconnected';
            if (wasShared && this.autoConnectEnabled && !this.manuallyDisconnected && !this.authFailed && this.isConfigComplete()) {
              this.scheduleReconnect();
            } else {
              this.notify();
            }
          }
        }
      });
    });
  }

  public disconnectControl(opts?: { manual?: boolean }) {
    if (opts?.manual !== false) {
      this.ctrlManualDisconnect = true;
    }
    if (this.ctrlClient) {
      const old = this.ctrlClient;
      this.ctrlClient = null;
      const wasShared = this.singleSessionActive && this.client === old;
      if (wasShared) {
        this.singleSessionActive = false;
        this.client = null;
        this.connectionState = 'disconnected';
        this.isConnectAttemptInFlight = false;
        this.subscribedFilter = '';
        this.clearLegacyDetectTimer();
      }
      try {
        old.removeAllListeners();
        old.end(true);
      } catch {
        // ignore
      }
    }
    this.ctrlState = 'disconnected';
    this.ctrlError = null;
    this.ctrlUsername = '';
    this.notify();
  }

  public forgetControlCredentials() {
    this.ctrlRemember = false;
    this.ctrlSavedUser = '';
    safeRemoveItem(LS_CTRL_REMEMBER);
    safeRemoveItem(LS_CTRL_USER);
    safeRemoveItem(LS_CTRL_PASS);
    this.disconnectControl({ manual: true });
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
          : payload.cmd
          ? String(payload.cmd)
          : 'cmd'
      );
      if (!publisher) {
        console.warn('[MQTT] Command blocked: control_not_connected (no fallback to read client)', {
          cmd: cmdLabel,
          node: Number(payload.node || 0),
        });
        if (!this.ctrlAuthModalOpen) {
          const uk = langManager.lang === 'uk';
          const label =
            cmdLabel === 'mosfet'
              ? (uk ? 'Керування ключами заряду/розряду' : 'Charge/discharge switch control')
              : cmdLabel.startsWith('eeprom_')
              ? (uk ? 'Робота з параметрами EEPROM' : 'EEPROM parameter operation')
              : cmdLabel === 'ota' || cmdLabel === 'ota_node'
              ? (uk ? 'Оновлення прошивки (OTA)' : 'Firmware update (OTA)')
              : (uk ? 'Віддалена команда MQTT' : 'Remote MQTT command');
          this.openControlAuthModal(undefined, label);
        }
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

      const targetBlock = this.getCommandTargetBlockError();
      if (targetBlock) {
        resolve({
          id,
          cmd: cmdLabel,
          node: Number(payload.node || 0),
          ok: false,
          verified: false,
          error: targetBlock.code,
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
      const cmdTopic = this.getSelectedCmdTopic(prefix);
      if (!cmdTopic) {
        clearTimeout(timer);
        this.pendingWaiters.delete(id);
        resolve({
          id,
          cmd: cmdLabel,
          node: Number(payload.node || 0),
          ok: false,
          verified: false,
          error: 'no_hub_selected',
        });
        return;
      }
      const body = JSON.stringify({
        ...payload,
        id,
        ts: Math.floor(Date.now() / 1000),
      });
      console.log('[MQTT] Sending command via ctrlClient', {
        id,
        cmd: cmdLabel,
        node: Number(payload.node || 0),
        topic: cmdTopic,
        singleSession: this.singleSessionActive,
      });
      publisher.publish(cmdTopic, body, { qos: 1 }, (err) => {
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

  // Permission check note (uk/en): UI callers (useEnergySource, Dashboard, MqttCloudControlPanel)
  // check this.allowMosfet before sending, and the Hub firmware checks mqttAllowMosfet in mqttHandleCmd
  // returning error: "disabled" via /result (rendered to the user by formatMqttMosfetError / MqttCloudControlPanel).
  public sendMosfetCommand(node: number, mask: number): Promise<MqttCommandResult> {
    return this.sendCommandAndWait({
      id: this.nextCmdId('mos'),
      node,
      mosfet: { mask },
    }, 12000).finally(() => {
      if (!this.singleSessionActive) {
        this.disconnectControl({ manual: false });
      }
    });
  }

  public sendEepromReadCommand(node: number): Promise<MqttCommandResult> {
    return this.sendCommandAndWait({
      id: this.nextCmdId('er'),
      node,
      eeprom: 'read',
    }, 15000);
  }

  public sendEepromWriteCommand(
    node: number,
    regs: Record<string, number>,
    opts?: { keepConnected?: boolean }
  ): Promise<MqttCommandResult> {
    const req = this.sendCommandAndWait({
      id: this.nextCmdId('ew'),
      node,
      eeprom: 'write',
      regs,
    }, 25000);
    if (opts?.keepConnected) {
      return req;
    }
    return req.finally(() => {
      if (!this.singleSessionActive) {
        this.disconnectControl({ manual: false });
      }
    });
  }

  public clearLocalAuditLog() {
    this.auditLog = [];
    if (this.selectedHubId) {
      const c = this.getOrCreateHubCache(this.selectedHubId);
      c.auditLog = [];
    }
    this.notify();
  }

  public sendClearAuditCommand(): Promise<MqttCommandResult> {
    return this.sendCommandAndWait({
      id: this.nextCmdId('clraud'),
      node: 0,
      cmd: 'clear_audit',
    }, 10000).then((res) => {
      if (res.ok) {
        this.clearLocalAuditLog();
      }
      return res;
    }).finally(() => {
      this.disconnectControl({ manual: false });
    });
  }

  public getNodeOtaSource(nodeId: number): 'direct' | 'mesh' | null {
    if (!Object.keys(this.nodeOtaSources).length) {
      try {
        const raw = safeGetItem(LS_NODE_OTA_SOURCES);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            for (const [k, v] of Object.entries(parsed)) {
              const id = Number(k);
              if (id >= 2 && id <= 10 && (v === 'direct' || v === 'mesh')) {
                this.nodeOtaSources[id] = v;
              }
            }
          }
        }
      } catch {
        // ignore storage parse error
      }
    }
    return this.nodeOtaSources[nodeId] ?? null;
  }

  private recordNodeOtaSource(nodeId: number, source: 'direct' | 'mesh') {
    this.getNodeOtaSource(nodeId);
    if (this.nodeOtaSources[nodeId] === source) return;
    this.nodeOtaSources = { ...this.nodeOtaSources, [nodeId]: source };
    try {
      safeSetItem(LS_NODE_OTA_SOURCES, JSON.stringify(this.nodeOtaSources));
    } catch {
      // ignore storage write error
    }
  }

  public sendNodeOtaCommand(node: number, cmdId?: string): Promise<MqttCommandResult> {
    const id = cmdId || this.nextCmdId('nota');
    if (
      this.unifiedOtaStatus &&
      this.unifiedOtaStatus.source === 'optimistic' &&
      this.unifiedOtaStatus.target === 'node' &&
      this.unifiedOtaStatus.nodeId === node
    ) {
      this.unifiedOtaStatus = { ...this.unifiedOtaStatus, cmdId: id };
    }
    return this.sendCommandAndWait({
      id,
      node,
      ota: 'node',
    }, 60000).finally(() => {
      this.disconnectControl({ manual: false });
    });
  }

  public sendNodeDirectOtaCommand(node: number, cmdId?: string): Promise<MqttCommandResult> {
    const id = cmdId || this.nextCmdId('ndir');
    if (
      this.unifiedOtaStatus &&
      this.unifiedOtaStatus.source === 'optimistic' &&
      this.unifiedOtaStatus.target === 'node' &&
      this.unifiedOtaStatus.nodeId === node
    ) {
      this.unifiedOtaStatus = { ...this.unifiedOtaStatus, cmdId: id };
    }
    return this.sendCommandAndWait({
      id,
      node,
      ota: 'node_direct',
      forceDirect: true,
    }, 60000).finally(() => {
      this.disconnectControl({ manual: false });
    });
  }

  public sendNodeMeshOtaCommand(node: number, cmdId?: string): Promise<MqttCommandResult> {
    const id = cmdId || this.nextCmdId('nmesh');
    if (
      this.unifiedOtaStatus &&
      this.unifiedOtaStatus.source === 'optimistic' &&
      this.unifiedOtaStatus.target === 'node' &&
      this.unifiedOtaStatus.nodeId === node
    ) {
      this.unifiedOtaStatus = { ...this.unifiedOtaStatus, cmdId: id };
    }
    return this.sendCommandAndWait({
      id,
      node,
      ota: 'node',
      source: 'mesh',
    }, 60000).finally(() => {
      this.disconnectControl({ manual: false });
    });
  }

  public sendSetNodeDirectOtaPolicy(enabled: boolean): Promise<MqttCommandResult> {
    return this.sendCommandAndWait({
      id: this.nextCmdId('ndp'),
      cmd: 'set_node_direct_ota',
      enabled,
    }, 15000).then((res) => {
      if (res.ok) {
        this.allowNodeDirectOta = enabled;
        this.notify();
      }
      return res;
    });
  }

  public sendGetOtaTraceCommand(node = 0): Promise<MqttCommandResult> {
    return this.sendCommandAndWait({
      id: this.nextCmdId('otat'),
      cmd: 'get_ota_trace',
      node,
    }, 12000);
  }

  public sendRebootNodeCommand(node: number): Promise<MqttCommandResult> {
    return this.sendCommandAndWait({
      id: this.nextCmdId('rbt'),
      cmd: 'reboot_node',
      node,
    }, 12000);
  }

  public sendBindNodeCommand(node: number, mac: string): Promise<MqttCommandResult> {
    return this.sendCommandAndWait({
      id: this.nextCmdId('bnd'),
      cmd: 'bind_node',
      node,
      mac: mac.trim().toUpperCase(),
    }, 12000);
  }

  public sendUnbindNodeCommand(node: number): Promise<MqttCommandResult> {
    return this.sendCommandAndWait({
      id: this.nextCmdId('ubnd'),
      cmd: 'unbind_node',
      node,
    }, 12000);
  }

  public sendForgetNodeCommand(node: number): Promise<MqttCommandResult> {
    return this.sendCommandAndWait({
      id: this.nextCmdId('fgt'),
      cmd: 'forget_node',
      node,
    }, 12000);
  }

  public publishMosfet(node: number, mask: number): boolean {
    const publisher = this.ctrlClient?.connected ? this.ctrlClient : null;
    if (!publisher) {
      console.warn('[MQTT] Command blocked: control_not_connected (no fallback to read client)', {
        cmd: 'mosfet',
        node,
      });
      if (!this.ctrlAuthModalOpen) {
        this.openControlAuthModal(
          undefined,
          langManager.lang === 'uk'
            ? 'Керування ключами заряду/розряду'
            : 'Charge/discharge switch control'
        );
      }
      return false;
    }
    if (!this.allowMosfet || this.getCommandTargetBlockError()) return false;
    if (node < 1 || node > 10 || mask < 0 || mask > 3) return false;
    const cmdTopic = this.getSelectedCmdTopic(sanitizeMqttPrefix(this.config.prefix));
    if (!cmdTopic) return false;
    const id = this.nextCmdId('mos');
    console.log('[MQTT] Sending command via ctrlClient', {
      id,
      cmd: 'mosfet',
      node,
      mask,
      topic: cmdTopic,
      singleSession: this.singleSessionActive,
    });
    publisher.publish(
      cmdTopic,
      JSON.stringify({ id, ts: Math.floor(Date.now() / 1000), node, mosfet: { mask } })
    );
    return true;
  }

  public publishOtaUpdate(cmdId?: string): boolean {
    const publisher = this.ctrlClient?.connected ? this.ctrlClient : null;
    if (!publisher) {
      console.warn('[MQTT] Command blocked: control_not_connected (no fallback to read client)', {
        cmd: 'ota_update',
      });
      if (!this.ctrlAuthModalOpen) {
        this.openControlAuthModal(
          undefined,
          langManager.lang === 'uk'
            ? 'Оновлення прошивки хаба'
            : 'Hub firmware update'
        );
      }
      return false;
    }
    if (!this.allowOta || this.getCommandTargetBlockError()) return false;
    const cmdTopic = this.getSelectedCmdTopic(sanitizeMqttPrefix(this.config.prefix));
    if (!cmdTopic) return false;
    const id = cmdId || this.nextCmdId('ota');
    if (
      this.unifiedOtaStatus &&
      this.unifiedOtaStatus.source === 'optimistic' &&
      this.unifiedOtaStatus.target === 'hub'
    ) {
      this.unifiedOtaStatus = { ...this.unifiedOtaStatus, cmdId: id };
    }
    console.log('[MQTT] Sending command via ctrlClient', {
      id,
      cmd: 'ota_update',
      topic: cmdTopic,
      singleSession: this.singleSessionActive,
    });
    publisher.publish(
      cmdTopic,
      JSON.stringify({ id, ts: Math.floor(Date.now() / 1000), ota: 'update' })
    );
    return true;
  }

  public sendRollbackCommand(targetNode?: number, cmdId?: string): Promise<MqttCommandResult> {
    if (targetNode !== undefined && targetNode >= 2 && targetNode <= 10) {
      const id = cmdId || this.nextCmdId('nrbk');
      if (
        this.unifiedOtaStatus &&
        this.unifiedOtaStatus.source === 'optimistic' &&
        this.unifiedOtaStatus.target === 'node' &&
        this.unifiedOtaStatus.nodeId === targetNode
      ) {
        this.unifiedOtaStatus = { ...this.unifiedOtaStatus, cmdId: id };
      }
      return this.sendCommandAndWait(
        {
          id,
          node: targetNode,
          ota: 'node',
          rollback: true,
          source: 'mesh',
        },
        60000
      ).finally(() => {
        this.disconnectControl({ manual: false });
      });
    }

    const id = cmdId || this.nextCmdId('hrbk');
    if (
      this.unifiedOtaStatus &&
      this.unifiedOtaStatus.source === 'optimistic' &&
      this.unifiedOtaStatus.target === 'hub'
    ) {
      this.unifiedOtaStatus = { ...this.unifiedOtaStatus, cmdId: id };
    }
    return this.sendCommandAndWait(
      {
        id,
        ota: 'rollback',
      },
      60000
    ).finally(() => {
      this.disconnectControl({ manual: false });
    });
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
        client.subscribe(`${prefix}/hubs/+/presence`, { qos: 0 }, (err) => {
          if (err) {
            finish({ ok: false, status: 'error', error: err.message }, client);
            return;
          }
          // Wait briefly for a retained hub presence message; if none exists yet
          // (e.g. pre-flash test on a new EMQX cluster), treat broker WSS as reachable.
          if (statusWaitTimer) clearTimeout(statusWaitTimer);
          statusWaitTimer = setTimeout(() => {
            finish({ ok: false, status: 'offline' }, client);
          }, 2500);
        });
      });

      client.on('message', (topic, payload) => {
        if (topic.startsWith(`${prefix}/hubs/`) && topic.endsWith('/presence')) {
          const raw = new TextDecoder('utf-8').decode(payload).trim();
          let val = raw.toLowerCase();
          if (raw.startsWith('{')) {
            try {
              const p = JSON.parse(raw);
              if (typeof p.online === 'boolean') {
                val = p.online ? 'online' : 'offline';
              } else {
                val = String(p.status || '').trim().toLowerCase();
              }
            } catch {
              // ignore malformed json
            }
          }
          finish({ ok: val === 'online', status: val || 'offline' }, client);
        }
      });

      client.on('error', (err) => {
        finish({ ok: false, status: 'error', error: err.message }, client);
      });
    });
  }
}

export const mqttCloudService = new MqttCloudService();
