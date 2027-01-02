import {
  FIRMWARE_MANIFEST_URL,
  FirmwareManifest,
  FirmwareRole,
  ManifestImageEntry,
  ManifestRollbackEntry,
} from './espWebFlasher';
import {
  esp32WifiService,
  getBatteryDisplayName,
  MeshNodeInfo,
  NetworkDeviceInfo,
} from './esp32WifiService';
import { bleManager } from './bleManager';
import { mqttCloudService } from './mqttCloudService';
import { langManager } from './i18n';
import {
  LS_KEYS,
  onStorageCategoryReset,
  safeGetItem,
  safeRemoveItem,
  safeSetItem,
} from './storageManager';

export type DeviceUpdateStatusKind = 'update' | 'uptodate' | 'unknown';

export interface SavedFirmwareDevice {
  id: string; // 'hub', 'node_1'..'node_10', or 'local_<key>'
  nodeId?: number;
  name: string;
  role: FirmwareRole;
  imageKey: string;
  version: string;
  chip?: string;
  source: 'wifi' | 'mqtt' | 'local';
  lastSeenAt: number;
}

export interface DeviceFirmwareStatus {
  id: string;
  nodeId?: number;
  name: string;
  role: FirmwareRole;
  imageKey: string;
  chip: string;
  currentVersion: string;
  latestVersion: string;
  buildDate: string;
  notes: string;
  notesUk?: string;
  notesEn?: string;
  notesLang?: 'uk' | 'en';
  appUrl?: string;
  appMd5?: string;
  previousVersion?: ManifestRollbackEntry;
  history?: ManifestRollbackEntry[];
  isLatestKnownBad?: boolean;
  isCurrentKnownBad?: boolean;
  status: DeviceUpdateStatusKind;
  online: boolean;
  source: 'wifi' | 'mqtt' | 'saved';
}

const LS_MANIFEST_CACHE = LS_KEYS.MANIFEST_CACHE;
const LS_SAVED_DEVICES = LS_KEYS.SAVED_DEVICES;
const LS_DISMISSED_VERSIONS = LS_KEYS.DISMISSED_VERSIONS;

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MANIFEST_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const SAVED_DEVICE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/**
 * Parse a numeric dot-separated version like "1.0.12" into number segments.
 * Returns null for "unknown", "dev", empty strings, or non-numeric versions.
 */
export function parseNumericVersion(raw?: string | null): number[] | null {
  if (!raw) return null;
  const clean = raw.trim().replace(/^v/i, '');
  if (!/^\d+(?:\.\d+)+$/.test(clean)) return null;
  const parts = clean.split('.').map((p) => parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return parts;
}

/**
 * Compare two numeric version strings part-by-part (e.g. "1.0.12" > "1.0.5").
 * Returns 1 if a > b, -1 if a < b, 0 if equal, or null if either is unparseable.
 */
export function compareVersions(a?: string | null, b?: string | null): number | null {
  const pa = parseNumericVersion(a);
  const pb = parseNumericVersion(b);
  if (!pa || !pb) return null;

  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function inferRoleFromKey(imageKey: string): FirmwareRole {
  if (imageKey.includes('_hub_')) return 'hub';
  if (imageKey.includes('_repeater_')) return 'repeater';
  return 'node';
}

function inferChipFromKey(imageKey: string): string {
  if (imageKey.includes('_c3_')) return 'ESP32-C3';
  if (imageKey.includes('_s3_')) return 'ESP32-S3';
  return '';
}

const CYRILLIC_RE = /[а-яА-ЯіІїЇєЄґҐ]/;

function localizeCommitPrefix(text: string, lang: 'uk' | 'en'): string {
  if (lang === 'uk') {
    return text
      .replace(/^\s*feat(?:\([^)]*\))?:\s*/i, 'Нове: ')
      .replace(/^\s*fix(?:\([^)]*\))?:\s*/i, 'Виправлено: ')
      .replace(/^\s*perf(?:\([^)]*\))?:\s*/i, 'Оптимізація: ')
      .replace(/^\s*refactor(?:\([^)]*\))?:\s*/i, 'Покращення: ')
      .replace(/^\s*chore(?:\([^)]*\))?:\s*/i, 'Оновлення: ')
      .replace(/^\s*docs(?:\([^)]*\))?:\s*/i, 'Документація: ')
      .replace(/^\s*style(?:\([^)]*\))?:\s*/i, 'Стиль: ');
  }
  return text
    .replace(/^\s*Нове(?:\s+функціонал)?:\s*/i, 'Added: ')
    .replace(/^\s*Виправлено:\s*/i, 'Fixed: ')
    .replace(/^\s*Оптимізація:\s*/i, 'Improved: ')
    .replace(/^\s*Покращення:\s*/i, 'Improved: ')
    .replace(/^\s*Оновлення:\s*/i, 'Updated: ')
    .replace(/^\s*Документація:\s*/i, 'Docs: ');
}

export function resolveLocalizedNotes(
  entry:
    | { notes?: string; notesUk?: string; notesEn?: string; notesLang?: 'uk' | 'en' }
    | undefined,
  lang: 'uk' | 'en'
): { text: string; isFallbackLang: boolean; originalLang: 'uk' | 'en' | null } {
  if (!entry) return { text: '', isFallbackLang: false, originalLang: null };

  const explicitUk = entry.notesUk?.trim() || '';
  const explicitEn = entry.notesEn?.trim() || '';
  if (lang === 'uk' && explicitUk) {
    return { text: explicitUk, isFallbackLang: false, originalLang: 'uk' };
  }
  if (lang === 'en' && explicitEn) {
    return { text: explicitEn, isFallbackLang: false, originalLang: 'en' };
  }

  const raw = entry.notes?.trim() || '';
  if (raw) {
    // Support inline bilingual tags like "[uk: ...] [en: ...]" or "UK: ... | EN: ..."
    const bracketUk = raw.match(/\[uk:\s*([^\]]+)\]/i)?.[1]?.trim() || '';
    const bracketEn = raw.match(/\[en:\s*([^\]]+)\]/i)?.[1]?.trim() || '';
    if (lang === 'uk' && bracketUk) {
      return { text: bracketUk, isFallbackLang: false, originalLang: 'uk' };
    }
    if (lang === 'en' && bracketEn) {
      return { text: bracketEn, isFallbackLang: false, originalLang: 'en' };
    }

    let pipeUk = '';
    let pipeEn = '';
    for (const part of raw.split('|').map((s) => s.trim())) {
      const mUk = part.match(/^(?:uk|ua)\s*:\s*(.+)$/i);
      const mEn = part.match(/^en\s*:\s*(.+)$/i);
      if (mUk && !pipeUk) pipeUk = mUk[1].trim();
      if (mEn && !pipeEn) pipeEn = mEn[1].trim();
    }
    if (lang === 'uk' && pipeUk) {
      return { text: pipeUk, isFallbackLang: false, originalLang: 'uk' };
    }
    if (lang === 'en' && pipeEn) {
      return { text: pipeEn, isFallbackLang: false, originalLang: 'en' };
    }

    const detected: 'uk' | 'en' = entry.notesLang || (CYRILLIC_RE.test(raw) ? 'uk' : 'en');
    const localized = localizeCommitPrefix(raw, lang);
    return {
      text: localized,
      isFallbackLang: detected !== lang,
      originalLang: detected,
    };
  }

  const fallback = lang === 'uk' ? explicitEn : explicitUk;
  if (fallback) {
    return {
      text: localizeCommitPrefix(fallback, lang),
      isFallbackLang: true,
      originalLang: lang === 'uk' ? 'en' : 'uk',
    };
  }

  return { text: '', isFallbackLang: false, originalLang: null };
}

function normalizeRollbackEntry(raw: any): ManifestRollbackEntry | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const version = String(raw.version || '').trim();
  const appUrl = String(raw.appUrl || '').trim();
  if (!version || !appUrl) return undefined;
  return {
    version,
    date: raw.date ? String(raw.date) : undefined,
    appUrl,
    mergedUrl: raw.mergedUrl ? String(raw.mergedUrl) : undefined,
    sizeApp: typeof raw.sizeApp === 'number' ? raw.sizeApp : undefined,
    sizeMerged: typeof raw.sizeMerged === 'number' ? raw.sizeMerged : undefined,
    sha256App: raw.sha256App ? String(raw.sha256App) : undefined,
    sha256Merged: raw.sha256Merged ? String(raw.sha256Merged) : undefined,
    appMd5: raw.appMd5 ? String(raw.appMd5) : undefined,
  };
}

function parseManifestResponse(data: any): FirmwareManifest | null {
  if (!data || typeof data !== 'object') return null;
  const images: Record<string, ManifestImageEntry> = {};

  if (data.images && typeof data.images === 'object') {
    for (const [k, v] of Object.entries<any>(data.images)) {
      if (v && (v.mergedUrl || v.appUrl || v.version)) {
        images[k] = { ...(v as ManifestImageEntry) };
      }
    }
  }
  for (const [k, v] of Object.entries<any>(data)) {
    if (!k.startsWith('jbd_') || !v || typeof v !== 'object') continue;
    if (v.latest && !images[k]) {
      images[k] = { ...(v.latest as ManifestImageEntry) };
    }
    if (images[k]) {
      const prev = normalizeRollbackEntry(v.previousVersion ?? images[k].previousVersion);
      if (prev) images[k].previousVersion = prev;
      const rawHist = Array.isArray(v.history)
        ? v.history
        : Array.isArray(images[k].history)
        ? images[k].history
        : [];
      const hist = rawHist
        .map(normalizeRollbackEntry)
        .filter((x: ManifestRollbackEntry | undefined): x is ManifestRollbackEntry => Boolean(x))
        .slice(0, 3);
      if (hist.length > 0) images[k].history = hist;
    }
  }
  if (Object.keys(images).length === 0) return null;

  const knownBadVersions = Array.isArray(data.knownBadVersions)
    ? data.knownBadVersions
        .map((v: unknown) => String(v || '').trim().replace(/^v/i, ''))
        .filter((v: string) => v.length > 0)
    : [];

  return {
    version: String(data.version || Object.values(images)[0]?.version || ''),
    generatedAt: data.generatedAt ? String(data.generatedAt) : undefined,
    knownBadVersions,
    images,
  };
}

class FirmwareUpdatesService {
  public manifest: FirmwareManifest | null = null;
  public lastCheckedAt: number | null = null;
  public lastCheckFailed: boolean = false;
  public isChecking: boolean = false;

  private savedDevices: Record<string, SavedFirmwareDevice> = {};
  private dismissedVersions: Record<string, string> = {};
  private listeners: Set<() => void> = new Set();
  private inFlight: Promise<FirmwareManifest | null> | null = null;
  private periodicTimer: ReturnType<typeof setInterval> | null = null;
  private initialized: boolean = false;

  constructor() {
    this.loadFromStorage();
    this.setupListeners();
    onStorageCategoryReset('manifest_cache', () => {
      this.manifest = null;
      this.lastCheckedAt = null;
      this.lastCheckFailed = false;
      this.notify();
    });
    onStorageCategoryReset('saved_devices', () => {
      this.savedDevices = {};
      this.notify();
    });
    onStorageCategoryReset('settings', () => {
      this.dismissedVersions = {};
      this.notify();
    });
  }

  private pruneSavedDevices(devices: Record<string, SavedFirmwareDevice>, now: number): boolean {
    let pruned = false;
    for (const [key, dev] of Object.entries(devices)) {
      if (
        !dev ||
        typeof dev.lastSeenAt !== 'number' ||
        now - dev.lastSeenAt > SAVED_DEVICE_MAX_AGE_MS
      ) {
        delete devices[key];
        pruned = true;
      }
    }
    return pruned;
  }

  private loadFromStorage() {
    const now = Date.now();
    try {
      const rawCache = safeGetItem(LS_MANIFEST_CACHE);
      if (rawCache) {
        const parsed = JSON.parse(rawCache);
        if (
          parsed &&
          parsed.manifest &&
          typeof parsed.checkedAt === 'number' &&
          now - parsed.checkedAt <= MANIFEST_CACHE_TTL_MS
        ) {
          this.manifest = parsed.manifest as FirmwareManifest;
          this.lastCheckedAt = parsed.checkedAt;
        } else {
          safeRemoveItem(LS_MANIFEST_CACHE);
        }
      }
    } catch {
      safeRemoveItem(LS_MANIFEST_CACHE);
    }

    try {
      const rawDevices = safeGetItem(LS_SAVED_DEVICES);
      if (rawDevices) {
        const parsed = JSON.parse(rawDevices);
        if (parsed && typeof parsed === 'object') {
          let pruned = false;
          if ('node_1' in parsed) {
            delete parsed['node_1'];
            pruned = true;
          }
          const map = parsed as Record<string, SavedFirmwareDevice>;
          if (this.pruneSavedDevices(map, now)) pruned = true;
          this.savedDevices = map;
          if (pruned) this.saveDevicesToStorage();
        }
      }
    } catch {
      this.savedDevices = {};
    }

    try {
      const rawDismissed = safeGetItem(LS_DISMISSED_VERSIONS);
      if (rawDismissed) {
        const parsed = JSON.parse(rawDismissed);
        if (parsed && typeof parsed === 'object') {
          this.dismissedVersions = parsed as Record<string, string>;
        }
      }
    } catch {
      this.dismissedVersions = {};
    }
  }

  private saveManifestCache() {
    if (!this.manifest || !this.lastCheckedAt) return;
    safeSetItem(
      LS_MANIFEST_CACHE,
      JSON.stringify({
        manifest: this.manifest,
        checkedAt: this.lastCheckedAt,
      })
    );
  }

  private saveDevicesToStorage() {
    safeSetItem(LS_SAVED_DEVICES, JSON.stringify(this.savedDevices));
  }

  private saveDismissedToStorage() {
    safeSetItem(LS_DISMISSED_VERSIONS, JSON.stringify(this.dismissedVersions));
  }

  private setupListeners() {
    if (this.initialized) return;
    this.initialized = true;

    // Sync saved local devices whenever Wi-Fi or MQTT telemetry arrives
    esp32WifiService.subscribe(() => {
      if (this.captureLiveDevices()) {
        this.notify();
      }
    });
    mqttCloudService.subscribe(() => {
      if (this.captureLiveDevices()) {
        this.notify();
      }
    });

    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          this.checkForUpdates();
        }
      });

      this.periodicTimer = setInterval(() => {
        this.checkForUpdates();
      }, CHECK_INTERVAL_MS);

      // Initial check on app launch
      setTimeout(() => {
        this.captureLiveDevices();
        this.checkForUpdates();
      }, 150);
    }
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

  /**
   * Captures currently connected Hub and Node versions/imageKeys into savedDevices.
   * Returns true if savedDevices changed.
   */
  public captureLiveDevices(): boolean {
    if (esp32WifiService.isDemoMode) return false;
    let changed = false;
    const now = Date.now();

    // 1. Hub (prefer Wi-Fi if connected, otherwise MQTT if online and fresh)
    const wifiConn = esp32WifiService.isConnected();
    const mqttActive = mqttCloudService.isHubOnline;

    const hubVer = wifiConn
      ? esp32WifiService.hubVersion
      : mqttActive
      ? mqttCloudService.fwVersion
      : '';
    const hubKey = wifiConn
      ? esp32WifiService.hubImageKey
      : mqttActive
      ? mqttCloudService.hubImageKey
      : '';

    if (hubVer || hubKey) {
      const role: FirmwareRole =
        esp32WifiService.hubRole === 1
          ? 'node'
          : esp32WifiService.hubRole === 2
          ? 'repeater'
          : hubKey
          ? inferRoleFromKey(hubKey)
          : 'hub';
      const nextHub: SavedFirmwareDevice = {
        id: 'hub',
        name: role === 'hub' ? 'Wi-Fi Hub' : role === 'repeater' ? 'ESP-NOW Repeater' : 'BMS Node',
        role,
        imageKey: hubKey || this.savedDevices['hub']?.imageKey || '',
        version: hubVer || this.savedDevices['hub']?.version || '',
        chip: inferChipFromKey(hubKey) || 'ESP32-S3',
        source: wifiConn ? 'wifi' : 'mqtt',
        lastSeenAt: now,
      };
      const prev = this.savedDevices['hub'];
      if (
        !prev ||
        prev.imageKey !== nextHub.imageKey ||
        prev.version !== nextHub.version ||
        prev.role !== nextHub.role
      ) {
        changed = true;
      }
      this.savedDevices['hub'] = nextHub;
    }

    // 2. Mesh Nodes (deduplicated by MAC address / board)
    const wifiOrMqttActive = wifiConn || mqttActive;
    if (wifiOrMqttActive) {
      const seenBoardKeys = new Set<string>();
      for (const n of esp32WifiService.nodesList) {
        if (n.local || n.id === 1) continue;
        if (!n.online) continue;
        const boardKey = (n.boundMac || n.mac || `node_${n.id}`).trim().toUpperCase();
        if (seenBoardKeys.has(boardKey)) continue;
        seenBoardKeys.add(boardKey);

        const devId = `node_board_${boardKey.replace(/[:]/g, '')}`;
        const prev = this.savedDevices[devId];
        const imgKey = n.imageKey || prev?.imageKey || '';
        const ver = n.version || prev?.version || '';
        const nextNode: SavedFirmwareDevice = {
          id: devId,
          nodeId: n.id,
          name: n.name || `Node #${n.id}`,
          role: imgKey ? inferRoleFromKey(imgKey) : 'node',
          imageKey: imgKey,
          version: ver,
          chip: n.chip || inferChipFromKey(imgKey) || prev?.chip || '',
          source: wifiConn ? 'wifi' : 'mqtt',
          lastSeenAt: now,
        };
        if (
          !prev ||
          prev.imageKey !== nextNode.imageKey ||
          prev.version !== nextNode.version ||
          prev.name !== nextNode.name ||
          prev.chip !== nextNode.chip
        ) {
          changed = true;
        }
        this.savedDevices[devId] = nextNode;
      }
    }

    if (this.pruneSavedDevices(this.savedDevices, now)) {
      changed = true;
    }

    if (changed) {
      this.saveDevicesToStorage();
    }
    return changed;
  }

  /**
   * Record a locally flashed device (e.g. via USB or local Wi-Fi flasher)
   */
  public recordLocalDevice(params: {
    imageKey: string;
    version: string;
    name?: string;
    chip?: string;
  }) {
    const key = params.imageKey.trim();
    const ver = params.version.trim();
    if (!key) return;
    const role = inferRoleFromKey(key);
    const id = role === 'hub' ? 'hub' : `local_${key}`;
    this.savedDevices[id] = {
      id,
      name: params.name || `${role.toUpperCase()} (${key})`,
      role,
      imageKey: key,
      version: ver,
      chip: params.chip || inferChipFromKey(key),
      source: 'local',
      lastSeenAt: Date.now(),
    };
    this.saveDevicesToStorage();
    this.notify();
  }

  /**
   * Fetch manifest.json with cache-busting query (?t=timestamp).
   * Preserves cached manifest on network failure and sets lastCheckFailed=true.
   */
  public async checkForUpdates(): Promise<FirmwareManifest | null> {
    if (this.inFlight) return this.inFlight;

    this.isChecking = true;
    this.notify();

    this.inFlight = (async () => {
      try {
        const res = await fetch(`${FIRMWARE_MANIFEST_URL}?t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        const parsed = parseManifestResponse(data);
        if (!parsed) {
          throw new Error('Invalid manifest format');
        }
        this.manifest = parsed;
        this.lastCheckedAt = Date.now();
        this.lastCheckFailed = false;
        this.saveManifestCache();
        return this.manifest;
      } catch {
        this.lastCheckFailed = true;
        return this.manifest;
      } finally {
        this.isChecking = false;
        this.inFlight = null;
        this.notify();
      }
    })();

    return this.inFlight;
  }

  /**
   * Evaluate status for a single (imageKey, currentVersion) against manifest
   */
  public isKnownBadVersion(version?: string | null): boolean {
    const clean = String(version || '').trim().replace(/^v/i, '');
    if (!clean || !this.manifest?.knownBadVersions?.length) return false;
    return this.manifest.knownBadVersions.some(
      (b) => String(b).trim().replace(/^v/i, '') === clean
    );
  }

  public evaluateVersion(
    imageKey?: string | null,
    currentVersion?: string | null
  ): {
    status: DeviceUpdateStatusKind;
    latestVersion: string;
    buildDate: string;
    notes: string;
    notesUk?: string;
    notesEn?: string;
    notesLang?: 'uk' | 'en';
    appUrl?: string;
    appMd5?: string;
    previousVersion?: ManifestRollbackEntry;
    history?: ManifestRollbackEntry[];
    isLatestKnownBad: boolean;
    isCurrentKnownBad: boolean;
  } {
    const key = (imageKey || '').trim();
    const curVer = (currentVersion || '').trim();

    const entry = key && this.manifest?.images ? this.manifest.images[key] : undefined;
    const latestVer = entry?.version?.trim() || '';
    const buildDate = entry?.date || this.manifest?.generatedAt || '';
    const resolved = resolveLocalizedNotes(entry, langManager.lang);
    const notes = resolved.text;
    const notesMeta = {
      notes,
      notesUk: entry?.notesUk,
      notesEn: entry?.notesEn,
      notesLang: entry?.notesLang,
    };
    const isLatestKnownBad = this.isKnownBadVersion(latestVer);
    const isCurrentKnownBad = this.isKnownBadVersion(curVer);
    const rollbackMeta = {
      previousVersion: entry?.previousVersion,
      history: entry?.history,
      isLatestKnownBad,
      isCurrentKnownBad,
    };

    // Unknown if imageKey is missing or current version isn't a valid numeric version
    if (!key || !parseNumericVersion(curVer)) {
      return {
        status: 'unknown',
        latestVersion: latestVer || '—',
        buildDate,
        ...notesMeta,
        appUrl: entry?.appUrl,
        appMd5: entry?.appMd5,
        ...rollbackMeta,
      };
    }

    // If manifest not loaded or entry missing or latest version missing -> unknown
    if (!entry || !parseNumericVersion(latestVer)) {
      return {
        status: 'unknown',
        latestVersion: latestVer || '—',
        buildDate,
        ...notesMeta,
        appUrl: entry?.appUrl,
        appMd5: entry?.appMd5,
        ...rollbackMeta,
      };
    }

    const cmp = compareVersions(latestVer, curVer);
    if (cmp === null) {
      return {
        status: 'unknown',
        latestVersion: latestVer,
        buildDate,
        ...notesMeta,
        appUrl: entry.appUrl,
        appMd5: entry.appMd5,
        ...rollbackMeta,
      };
    }

    // Never offer updating to a known-bad version listed in manifest.knownBadVersions
    const status: DeviceUpdateStatusKind =
      cmp > 0 && !isLatestKnownBad ? 'update' : 'uptodate';

    return {
      status,
      latestVersion: latestVer,
      buildDate,
      ...notesMeta,
      appUrl: entry.appUrl,
      appMd5: entry.appMd5,
      ...rollbackMeta,
    };
  }

  /**
   * Build deduplicated list of currently ONLINE devices only (live Hub + live Nodes).
   * Offline or previously saved devices must NOT be included here.
   */
  public getDevices(): DeviceFirmwareStatus[] {
    const map = new Map<string, DeviceFirmwareStatus>();
    const isDemo = esp32WifiService.isDemoMode || bleManager.isSimulationMode;
    if (isDemo) return [];

    const wifiLive =
      esp32WifiService.isConnected() &&
      (esp32WifiService.lastNodesFetchMs === 0 ||
        Date.now() - esp32WifiService.lastNodesFetchMs <= 30000);
    const mqttLive = mqttCloudService.isHubOnline;
    if (!wifiLive && !mqttLive) return [];

    const activeSource: 'wifi' | 'mqtt' = wifiLive ? 'wifi' : 'mqtt';
    const localSlot = esp32WifiService.nodesList.find((n) => n.local || n.id === 1);

    // 1. Live Hub
    const hubVer =
      (wifiLive ? esp32WifiService.hubVersion : mqttCloudService.fwVersion) ||
      localSlot?.version ||
      'unknown';
    const hubKey =
      (wifiLive ? esp32WifiService.hubImageKey : mqttCloudService.hubImageKey) ||
      localSlot?.imageKey ||
      '';
    const hubRole: FirmwareRole =
      esp32WifiService.hubRole === 1
        ? 'node'
        : esp32WifiService.hubRole === 2
        ? 'repeater'
        : hubKey
        ? inferRoleFromKey(hubKey)
        : 'hub';
    const hubEv = this.evaluateVersion(hubKey, hubVer);
    map.set('hub', {
      id: 'hub',
      name:
        hubRole === 'hub'
          ? 'Wi-Fi Hub'
          : hubRole === 'repeater'
          ? 'ESP-NOW Repeater'
          : 'BMS Node',
      role: hubRole,
      imageKey: hubKey,
      chip: inferChipFromKey(hubKey) || localSlot?.chip || 'ESP32-S3',
      currentVersion: hubVer,
      latestVersion: hubEv.latestVersion,
      buildDate: hubEv.buildDate,
      notes: hubEv.notes,
      notesUk: hubEv.notesUk,
      notesEn: hubEv.notesEn,
      notesLang: hubEv.notesLang,
      appUrl: hubEv.appUrl,
      appMd5: hubEv.appMd5,
      previousVersion: hubEv.previousVersion,
      history: hubEv.history,
      isLatestKnownBad: hubEv.isLatestKnownBad,
      isCurrentKnownBad: hubEv.isCurrentKnownBad,
      status: hubEv.status,
      online: true,
      source: activeSource,
    });

    // 2. Live online Node boards (deduplicated by MAC address / board)
    const seenBoardKeys = new Set<string>();
    for (const n of esp32WifiService.nodesList) {
      if (n.local || n.id === 1) continue;
      const live = resolveBoundNodeLiveState(n);
      if (!live.online) continue;
      const boardKey = (n.boundMac || n.mac || live.matchedDevice?.mac || `node_${n.id}`).trim().toUpperCase();
      if (seenBoardKeys.has(boardKey)) continue;
      seenBoardKeys.add(boardKey);

      const devId = `node_board_${boardKey.replace(/[:]/g, '')}`;
      const effectiveKey = live.imageKey;
      const effectiveVer = live.version;
      const ev = this.evaluateVersion(effectiveKey, effectiveVer);
      map.set(devId, {
        id: devId,
        nodeId: n.id,
        name: n.name || live.name || `Node #${n.id}`,
        role: effectiveKey ? inferRoleFromKey(effectiveKey) : 'node',
        imageKey: effectiveKey,
        chip: live.chip || inferChipFromKey(effectiveKey) || '',
        currentVersion: effectiveVer,
        latestVersion: ev.latestVersion,
        buildDate: ev.buildDate,
        notes: ev.notes,
        notesUk: ev.notesUk,
        notesEn: ev.notesEn,
        notesLang: ev.notesLang,
        appUrl: ev.appUrl,
        appMd5: ev.appMd5,
        previousVersion: ev.previousVersion,
        history: ev.history,
        isLatestKnownBad: ev.isLatestKnownBad,
        isCurrentKnownBad: ev.isCurrentKnownBad,
        status: ev.status,
        online: true,
        source: activeSource,
      });
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.id === 'hub') return -1;
      if (b.id === 'hub') return 1;
      if (a.nodeId !== undefined && b.nodeId !== undefined) return a.nodeId - b.nodeId;
      if (a.nodeId !== undefined) return -1;
      if (b.nodeId !== undefined) return 1;
      return a.name.localeCompare(b.name);
    });
  }

  public getUpdatableDevices(): DeviceFirmwareStatus[] {
    if (esp32WifiService.isDemoMode || bleManager.isSimulationMode) return [];
    return this.getDevices().filter((d) => d.online && d.status === 'update');
  }

  public getUpdateCount(): number {
    return this.getUpdatableDevices().length;
  }

  /**
   * Returns updatable devices whose latestVersion hasn't been dismissed yet.
   */
  public getVisibleBannerUpdates(): DeviceFirmwareStatus[] {
    return this.getUpdatableDevices().filter(
      (d) => this.dismissedVersions[d.id] !== d.latestVersion
    );
  }

  /**
   * Dismiss current update versions per device ("Пізніше" button on Home banner).
   */
  public dismissCurrentUpdates() {
    const updatable = this.getUpdatableDevices();
    if (updatable.length === 0) return;
    for (const d of updatable) {
      if (d.latestVersion && d.latestVersion !== '—') {
        this.dismissedVersions[d.id] = d.latestVersion;
      }
    }
    this.saveDismissedToStorage();
    this.notify();
  }
}

export interface ResolvedBoundNodeLiveState {
  online: boolean;
  name: string;
  version: string;
  imageKey: string;
  chip: string;
  matchedDevice?: NetworkDeviceInfo;
}

/**
 * Resolve effective online status & firmware metadata for a remote Node (#2..#10).
 * Empty bound Nodes without BMS telemetry do not report online in nodes[], so fall
 * back to the matching online entry in devicesRegistry (by boundMac/mac).
 */
export function resolveBoundNodeLiveState(
  node?: Partial<MeshNodeInfo>
): ResolvedBoundNodeLiveState {
  if (!node) {
    return { online: false, name: '', version: 'unknown', imageKey: '', chip: '' };
  }
  const mac = (node.boundMac || node.mac || '').trim().toUpperCase();
  const matchedDevice: NetworkDeviceInfo | undefined = mac
    ? esp32WifiService.devicesRegistry.list.find(
        (d) =>
          d.role === 1 &&
          !d.self &&
          d.online &&
          (d.mac || '').trim().toUpperCase() === mac
      )
    : undefined;
  const online = Boolean(
    node.online || node.boardOnline || (node.bound && matchedDevice)
  );
  const rawVer =
    node.version && node.version !== 'unknown' ? node.version : '';
  const version = rawVer || matchedDevice?.version || 'unknown';
  const imageKey = node.imageKey || matchedDevice?.imageKey || '';
  const name = node.name || matchedDevice?.name || '';
  const chip = node.chip || inferChipFromKey(imageKey) || '';
  return { online, name, version, imageKey, chip, matchedDevice };
}

export const firmwareUpdates = new FirmwareUpdatesService();
