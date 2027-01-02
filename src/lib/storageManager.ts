// Centralized localStorage management, quota-safe writes, size accounting, and category clearing

export type StorageCategoryId =
  | 'history'
  | 'notifications'
  | 'saved_devices'
  | 'manifest_cache'
  | 'thresholds'
  | 'settings';

export const LS_KEYS = {
  HISTORY: 'jbd_bms_history',
  NOTIFICATIONS: 'jbd_bms_notifications',
  SAVED_DEVICES: 'jbd_fw_saved_devices_v1',
  MANIFEST_CACHE: 'jbd_fw_manifest_cache_v1',
  THRESHOLDS: 'jbd_bms_thresholds',
  CURRENT_LIMITS: 'jbd_current_limits_v1',
  CLOUD_HOST: 'jbd_mqtt_host',
  CLOUD_PORT: 'jbd_mqtt_ws_port',
  CLOUD_USER: 'jbd_mqtt_user',
  CLOUD_PASS: 'jbd_mqtt_pass',
  CLOUD_PREFIX: 'jbd_mqtt_prefix',
  CLOUD_AUTOCONNECT: 'jbd_mqtt_autoconnect',
  CLOUD_MODE: 'jbd_mqtt_mode',
  CLOUD_CTRL_USER: 'jbd_mqtt_ctrl_user',
  CLOUD_CTRL_PASS: 'jbd_mqtt_ctrl_pass',
  CLOUD_CTRL_REMEMBER: 'jbd_mqtt_ctrl_remember',
  CLOUD_SELECTED_HUB: 'jbd_mqtt_selected_hub',
  CLOUD_DELETED_HUBS: 'jbd_mqtt_deleted_hubs_v1',
  APP_LANG: 'jbd_app_lang',
  APP_THEME: 'jbd_app_theme',
  EXPERT_MODE: 'jbd_expert_mode_v1',
  FONT_SCALE: 'jbd_font_scale_v1',
  AUTO_RECONNECT: 'jbd_bms_auto_reconnect',
  LAST_DEVICE: 'jbd_bms_last_device',
  FLASHER_ROLE: 'jbd_flasher_role',
  FLASHER_BOARD: 'jbd_flasher_board',
  FLASHER_FW_LANG: 'jbd_flasher_fw_lang',
  LAST_FLASH_CONFIG: 'jbd_last_flash_config',
  FLASHER_BOARD_ADDRESS: 'jbd_flasher_board_address',
  ESP32_CONN_TYPE: 'esp32_conn_type',
  ESP32_LAST_IP: 'esp32_last_ip',
  ESP32_SELECTED_NODE: 'esp32_selected_node',
  DISMISSED_VERSIONS: 'jbd_fw_dismissed_versions_v1',
  OTA_BANNER_DISMISSED: 'jbd_ota_banner_dismissed_v1',
  OTA_LAST_ATTEMPTS: 'jbd_ota_last_attempts_v1',
} as const;

export const CLOUD_LOGIN_KEYS: readonly string[] = [
  LS_KEYS.CLOUD_HOST,
  LS_KEYS.CLOUD_PORT,
  LS_KEYS.CLOUD_USER,
  LS_KEYS.CLOUD_PASS,
  LS_KEYS.CLOUD_PREFIX,
  LS_KEYS.CLOUD_AUTOCONNECT,
  LS_KEYS.CLOUD_MODE,
  LS_KEYS.CLOUD_CTRL_USER,
  LS_KEYS.CLOUD_CTRL_PASS,
  LS_KEYS.CLOUD_CTRL_REMEMBER,
];

export const CATEGORY_KEYS: Record<StorageCategoryId, readonly string[]> = {
  history: [LS_KEYS.HISTORY],
  notifications: [LS_KEYS.NOTIFICATIONS],
  saved_devices: [LS_KEYS.SAVED_DEVICES],
  manifest_cache: [LS_KEYS.MANIFEST_CACHE],
  thresholds: [LS_KEYS.THRESHOLDS, LS_KEYS.CURRENT_LIMITS],
  settings: [
    LS_KEYS.APP_LANG,
    LS_KEYS.APP_THEME,
    LS_KEYS.EXPERT_MODE,
    LS_KEYS.FONT_SCALE,
    LS_KEYS.AUTO_RECONNECT,
    LS_KEYS.LAST_DEVICE,
    LS_KEYS.FLASHER_ROLE,
    LS_KEYS.FLASHER_BOARD,
    LS_KEYS.FLASHER_FW_LANG,
    LS_KEYS.LAST_FLASH_CONFIG,
    LS_KEYS.FLASHER_BOARD_ADDRESS,
    LS_KEYS.ESP32_CONN_TYPE,
    LS_KEYS.ESP32_LAST_IP,
    LS_KEYS.ESP32_SELECTED_NODE,
    LS_KEYS.DISMISSED_VERSIONS,
    LS_KEYS.OTA_BANNER_DISMISSED,
    LS_KEYS.OTA_LAST_ATTEMPTS,
    LS_KEYS.CLOUD_SELECTED_HUB,
    LS_KEYS.CLOUD_DELETED_HUBS,
  ],
};

export type ResetHandlerCategory = StorageCategoryId | 'cloud';

type ResetCallback = () => void;
const resetListeners: Map<ResetHandlerCategory, Set<ResetCallback>> = new Map();
const storageChangeListeners: Set<() => void> = new Set();

export function onStorageCategoryReset(
  category: ResetHandlerCategory,
  cb: ResetCallback
): () => void {
  let set = resetListeners.get(category);
  if (!set) {
    set = new Set();
    resetListeners.set(category, set);
  }
  set.add(cb);
  return () => {
    set?.delete(cb);
  };
}

export function subscribeStorageChanges(cb: () => void): () => void {
  storageChangeListeners.add(cb);
  return () => storageChangeListeners.delete(cb);
}

function notifyStorageChanges() {
  storageChangeListeners.forEach((fn) => fn());
}

function emitCategoryReset(category: ResetHandlerCategory) {
  resetListeners.get(category)?.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

export function safeGetItem(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeRemoveItem(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

/**
 * Safe localStorage write with QuotaExceededError recovery:
 * automatically purges chart history (`jbd_bms_history`) and retries once.
 */
export function safeSetItem(key: string, value: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    // QuotaExceededError or storage full — purge chart history first and retry
    try {
      window.localStorage.removeItem(LS_KEYS.HISTORY);
      emitCategoryReset('history');
      if (key === LS_KEYS.HISTORY) {
        // When writing history itself overflows, try saving only the newest tail (or stay empty)
        try {
          const arr = JSON.parse(value);
          if (Array.isArray(arr) && arr.length > 200) {
            const smaller = JSON.stringify(arr.slice(-Math.min(1000, Math.floor(arr.length / 2))));
            window.localStorage.setItem(key, smaller);
            notifyStorageChanges();
            return true;
          }
        } catch {
          // fall through
        }
        notifyStorageChanges();
        return false;
      }
      window.localStorage.setItem(key, value);
      notifyStorageChanges();
      return true;
    } catch {
      return false;
    }
  }
}

function measureKeyBytes(key: string): number {
  if (typeof window === 'undefined') return 0;
  try {
    const val = window.localStorage.getItem(key);
    if (val === null) return 0;
    // localStorage uses UTF-16 code units (2 bytes per character)
    return (key.length + val.length) * 2;
  } catch {
    return 0;
  }
}

export interface StorageCategoryStat {
  id: StorageCategoryId;
  bytes: number;
  kb: number;
}

export interface StorageBreakdown {
  categories: Record<StorageCategoryId, StorageCategoryStat>;
  cloudBytes: number;
  cloudKb: number;
  otherBytes: number;
  totalBytes: number;
  totalKb: number;
}

export function getStorageBreakdown(): StorageBreakdown {
  const categories = {} as Record<StorageCategoryId, StorageCategoryStat>;
  const knownKeys = new Set<string>(CLOUD_LOGIN_KEYS);
  let knownNonCloudBytes = 0;

  (Object.keys(CATEGORY_KEYS) as StorageCategoryId[]).forEach((cat) => {
    let bytes = 0;
    for (const k of CATEGORY_KEYS[cat]) {
      knownKeys.add(k);
      bytes += measureKeyBytes(k);
    }
    knownNonCloudBytes += bytes;
    categories[cat] = {
      id: cat,
      bytes,
      kb: bytes / 1024,
    };
  });

  let cloudBytes = 0;
  for (const k of CLOUD_LOGIN_KEYS) {
    cloudBytes += measureKeyBytes(k);
  }

  // Account for any stray legacy keys in total
  let otherBytes = 0;
  if (typeof window !== 'undefined') {
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && !knownKeys.has(k)) {
          otherBytes += measureKeyBytes(k);
        }
      }
    } catch {
      // ignore
    }
  }

  const totalBytes = knownNonCloudBytes + cloudBytes + otherBytes;
  return {
    categories,
    cloudBytes,
    cloudKb: cloudBytes / 1024,
    otherBytes,
    totalBytes,
    totalKb: totalBytes / 1024,
  };
}

export function formatStorageKb(bytes: number, uk: boolean): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return uk ? '0 КБ' : '0 KB';
  }
  const kb = bytes / 1024;
  const formatted = kb >= 100 ? String(Math.round(kb)) : kb >= 10 ? kb.toFixed(1) : kb.toFixed(1);
  return uk ? `${formatted} КБ` : `${formatted} KB`;
}

export function clearStorageCategory(category: StorageCategoryId): void {
  for (const key of CATEGORY_KEYS[category]) {
    safeRemoveItem(key);
  }
  if (category === 'settings' && typeof window !== 'undefined') {
    // Also remove any unexpected unknown keys not belonging to other categories or cloud login
    const protectedKeys = new Set<string>([
      ...CLOUD_LOGIN_KEYS,
      ...CATEGORY_KEYS.history,
      ...CATEGORY_KEYS.notifications,
      ...CATEGORY_KEYS.saved_devices,
      ...CATEGORY_KEYS.manifest_cache,
      ...CATEGORY_KEYS.thresholds,
    ]);
    try {
      const toDelete: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && !protectedKeys.has(k)) toDelete.push(k);
      }
      toDelete.forEach((k) => safeRemoveItem(k));
    } catch {
      // ignore
    }
  }
  emitCategoryReset(category);
  notifyStorageChanges();
}

export function clearAllExceptCloud(): void {
  const cats: StorageCategoryId[] = [
    'history',
    'notifications',
    'saved_devices',
    'manifest_cache',
    'thresholds',
    'settings',
  ];
  for (const c of cats) {
    for (const k of CATEGORY_KEYS[c]) {
      safeRemoveItem(k);
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const keep = new Set<string>(CLOUD_LOGIN_KEYS);
      const toDelete: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && !keep.has(k)) toDelete.push(k);
      }
      toDelete.forEach((k) => safeRemoveItem(k));
    } catch {
      // ignore
    }
  }
  for (const c of cats) {
    emitCategoryReset(c);
  }
  notifyStorageChanges();
}

export function resetAllStorage(): void {
  const cats: ResetHandlerCategory[] = [
    'history',
    'notifications',
    'saved_devices',
    'manifest_cache',
    'thresholds',
    'settings',
    'cloud',
  ];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.clear();
    } catch {
      for (const c of Object.keys(CATEGORY_KEYS) as StorageCategoryId[]) {
        CATEGORY_KEYS[c].forEach(safeRemoveItem);
      }
      CLOUD_LOGIN_KEYS.forEach(safeRemoveItem);
    }
  }
  for (const c of cats) {
    emitCategoryReset(c);
  }
  notifyStorageChanges();
}
