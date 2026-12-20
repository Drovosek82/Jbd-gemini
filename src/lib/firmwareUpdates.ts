import {
  FIRMWARE_MANIFEST_URL,
  FirmwareManifest,
  FirmwareRole,
  ManifestImageEntry,
} from './espWebFlasher';
import { esp32WifiService } from './esp32WifiService';
import { mqttCloudService } from './mqttCloudService';
import { langManager } from './i18n';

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
  status: DeviceUpdateStatusKind;
  online: boolean;
  source: 'wifi' | 'mqtt' | 'saved';
}

const LS_MANIFEST_CACHE = 'jbd_fw_manifest_cache_v1';
const LS_SAVED_DEVICES = 'jbd_fw_saved_devices_v1';
const LS_DISMISSED_VERSIONS = 'jbd_fw_dismissed_versions_v1';

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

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

function parseManifestResponse(data: any): FirmwareManifest | null {
  if (!data || typeof data !== 'object') return null;
  const images: Record<string, ManifestImageEntry> = {};

  if (data.images && typeof data.images === 'object') {
    for (const [k, v] of Object.entries<any>(data.images)) {
      if (v && (v.mergedUrl || v.appUrl || v.version)) {
        images[k] = v as ManifestImageEntry;
      }
    }
  }
  for (const [k, v] of Object.entries<any>(data)) {
    if (k.startsWith('jbd_') && v?.latest && !images[k]) {
      images[k] = v.latest as ManifestImageEntry;
    }
  }
  if (Object.keys(images).length === 0) return null;

  return {
    version: String(data.version || Object.values(images)[0]?.version || ''),
    generatedAt: data.generatedAt ? String(data.generatedAt) : undefined,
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
  }

  private loadFromStorage() {
    try {
      const rawCache = localStorage.getItem(LS_MANIFEST_CACHE);
      if (rawCache) {
        const parsed = JSON.parse(rawCache);
        if (parsed && parsed.manifest && typeof parsed.checkedAt === 'number') {
          this.manifest = parsed.manifest as FirmwareManifest;
          this.lastCheckedAt = parsed.checkedAt;
        }
      }
    } catch {
      // ignore corrupted cache
    }

    try {
      const rawDevices = localStorage.getItem(LS_SAVED_DEVICES);
      if (rawDevices) {
        const parsed = JSON.parse(rawDevices);
        if (parsed && typeof parsed === 'object') {
          delete parsed['node_1'];
          this.savedDevices = parsed as Record<string, SavedFirmwareDevice>;
        }
      }
    } catch {
      this.savedDevices = {};
    }

    try {
      const rawDismissed = localStorage.getItem(LS_DISMISSED_VERSIONS);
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
    try {
      localStorage.setItem(
        LS_MANIFEST_CACHE,
        JSON.stringify({
          manifest: this.manifest,
          checkedAt: this.lastCheckedAt,
        })
      );
    } catch {
      // ignore quota errors
    }
  }

  private saveDevicesToStorage() {
    try {
      localStorage.setItem(LS_SAVED_DEVICES, JSON.stringify(this.savedDevices));
    } catch {
      // ignore
    }
  }

  private saveDismissedToStorage() {
    try {
      localStorage.setItem(LS_DISMISSED_VERSIONS, JSON.stringify(this.dismissedVersions));
    } catch {
      // ignore
    }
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

    // 2. Mesh Nodes
    const wifiOrMqttActive = wifiConn || mqttActive;
    if (wifiOrMqttActive) {
      for (const n of esp32WifiService.nodesList) {
        if (n.local || n.id === 1) continue;
        if (!n.online) continue;
        const devId = `node_${n.id}`;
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

    // Unknown if imageKey is missing or current version isn't a valid numeric version
    if (!key || !parseNumericVersion(curVer)) {
      return {
        status: 'unknown',
        latestVersion: latestVer || '—',
        buildDate,
        ...notesMeta,
        appUrl: entry?.appUrl,
        appMd5: entry?.appMd5,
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
      };
    }

    return {
      status: cmp > 0 ? 'update' : 'uptodate',
      latestVersion: latestVer,
      buildDate,
      ...notesMeta,
      appUrl: entry.appUrl,
      appMd5: entry.appMd5,
    };
  }

  /**
   * Build deduplicated list of known devices (live Hub + live Nodes + saved local devices)
   */
  public getDevices(): DeviceFirmwareStatus[] {
    const map = new Map<string, DeviceFirmwareStatus>();
    const isDemo = esp32WifiService.isDemoMode;
    const wifiConn = !isDemo && esp32WifiService.isConnected();
    const mqttLive = !isDemo && mqttCloudService.isHubOnline;
    const mqttConn = !isDemo && mqttCloudService.connectionState === 'connected';

    // 1. Seed with saved local devices first (offline — NEVER flagged as 'update')
    for (const saved of Object.values(this.savedDevices)) {
      if (saved.id === 'node_1' || saved.nodeId === 1) continue;
      const ev = this.evaluateVersion(saved.imageKey, saved.version);
      map.set(saved.id, {
        id: saved.id,
        nodeId: saved.nodeId,
        name: saved.name,
        role: saved.role,
        imageKey: saved.imageKey,
        chip: saved.chip || inferChipFromKey(saved.imageKey),
        currentVersion: saved.version || 'unknown',
        latestVersion: ev.latestVersion,
        buildDate: ev.buildDate,
        notes: ev.notes,
        notesUk: ev.notesUk,
        notesEn: ev.notesEn,
        notesLang: ev.notesLang,
        appUrl: ev.appUrl,
        appMd5: ev.appMd5,
        status: ev.status === 'update' ? 'unknown' : ev.status,
        online: false,
        source: 'saved',
      });
    }

    if (!isDemo) {
      // 2. Overlay live Hub
      const hubOnline = wifiConn || mqttLive;
      const hubVer = wifiConn
        ? esp32WifiService.hubVersion
        : mqttConn || mqttCloudService.fwVersion
        ? mqttCloudService.fwVersion
        : '';
      const hubKey = wifiConn
        ? esp32WifiService.hubImageKey
        : mqttConn || mqttCloudService.hubImageKey
        ? mqttCloudService.hubImageKey
        : '';

      if (wifiConn || mqttConn || hubVer || hubKey) {
        const existingHub = map.get('hub');
        const effectiveKey = hubKey || existingHub?.imageKey || '';
        const effectiveVer = hubVer || existingHub?.currentVersion || 'unknown';
        const role: FirmwareRole =
          esp32WifiService.hubRole === 1
            ? 'node'
            : esp32WifiService.hubRole === 2
            ? 'repeater'
            : effectiveKey
            ? inferRoleFromKey(effectiveKey)
            : 'hub';
        const ev = this.evaluateVersion(effectiveKey, effectiveVer);
        map.set('hub', {
          id: 'hub',
          name: role === 'hub' ? 'Wi-Fi Hub' : role === 'repeater' ? 'ESP-NOW Repeater' : 'BMS Node',
          role,
          imageKey: effectiveKey,
          chip: inferChipFromKey(effectiveKey) || 'ESP32-S3',
          currentVersion: effectiveVer,
          latestVersion: ev.latestVersion,
          buildDate: ev.buildDate,
          notes: ev.notes,
          notesUk: ev.notesUk,
          notesEn: ev.notesEn,
          notesLang: ev.notesLang,
          appUrl: ev.appUrl,
          appMd5: ev.appMd5,
          status: hubOnline ? ev.status : ev.status === 'update' ? 'unknown' : ev.status,
          online: hubOnline,
          source: hubOnline ? (wifiConn ? 'wifi' : 'mqtt') : 'saved',
        });
      }

      // 3. Overlay live Nodes
      if (wifiConn || mqttConn) {
        for (const n of esp32WifiService.nodesList) {
          if (n.local || n.id === 1) continue;
          if (!n.online && !n.imageKey && n.lastSeenSec >= 9999) continue;
          const devId = `node_${n.id}`;
          const existingNode = map.get(devId);
          const effectiveKey = n.imageKey || existingNode?.imageKey || '';
          const effectiveVer = n.version || existingNode?.currentVersion || 'unknown';
          const ev = this.evaluateVersion(effectiveKey, effectiveVer);
          const nodeOnline = (wifiConn || mqttLive) && Boolean(n.online);
          map.set(devId, {
            id: devId,
            nodeId: n.id,
            name: n.name || `Node #${n.id}`,
            role: effectiveKey ? inferRoleFromKey(effectiveKey) : 'node',
            imageKey: effectiveKey,
            chip: n.chip || inferChipFromKey(effectiveKey) || existingNode?.chip || '',
            currentVersion: effectiveVer,
            latestVersion: ev.latestVersion,
            buildDate: ev.buildDate,
            notes: ev.notes,
            notesUk: ev.notesUk,
            notesEn: ev.notesEn,
            notesLang: ev.notesLang,
            appUrl: ev.appUrl,
            appMd5: ev.appMd5,
            status: nodeOnline ? ev.status : ev.status === 'update' ? 'unknown' : ev.status,
            online: nodeOnline,
            source: nodeOnline ? (wifiConn ? 'wifi' : 'mqtt') : 'saved',
          });
        }
      }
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
    if (esp32WifiService.isDemoMode) return [];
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

export const firmwareUpdates = new FirmwareUpdatesService();
