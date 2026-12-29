import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpCircle,
  Bluetooth,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Loader2,
  Lock,
  Network,
  Radio,
  RefreshCw,
  RotateCcw,
  Terminal,
  Trash2,
  Unlock,
  Usb,
  Wifi,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  DownloadProgress,
  FirmwareBoard,
  FirmwareLang,
  FirmwareManifest,
  FirmwareRole,
  FlashState,
  GITHUB_RELEASES_URL,
  VerificationCheckStatus,
  espWebFlasher,
  getFirmwareTarget,
  getGitHubReleaseAppUrl,
  isWebSerialSupported,
} from '../lib/espWebFlasher';
import {
  DeviceFirmwareStatus,
  firmwareUpdates,
  resolveLocalizedNotes,
} from '../lib/firmwareUpdates';
import { esp32WifiService } from '../lib/esp32WifiService';
import {
  DEFAULT_MQTT_HOST,
  DEFAULT_MQTT_PREFIX,
  DEFAULT_MQTT_READONLY_USER,
  DEFAULT_MQTT_WS_PORT,
  buildMqttWssUrl,
  getMissingMqttFieldsMessage,
  mqttCloudService,
  sanitizeMqttHost,
  sanitizeMqttPrefix,
  validateMqttHostInput,
  validateMqttPrefixInput,
  validateMqttWsPort,
} from '../lib/mqttCloudService';
import { bleManager } from '../lib/bleManager';
import {
  ProvisionPayload,
  ProvisionResult,
  isWebBluetoothSupported,
  provisionBoardOverBle,
} from '../lib/bleProvisioning';
import {
  SerialPongInfo,
  SerialProvisionError,
  provisionBoardOverSerial,
} from '../lib/serialProvisioning';
import { langManager, translations } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';
import { LS_KEYS, safeGetItem, safeSetItem } from '../lib/storageManager';
import { EmqxSetupGuide } from './EmqxSetupGuide';
import { NodesOtaTab } from './NodesOtaTab';
import { DevicesPage } from './DevicesPage';
import { HubOtaStatusBanner } from './HubOtaStatusBanner';
import { LegacyMqttBanner } from './LegacyMqttBanner';
import { MqttCloudControlPanel } from './MqttCloudControlPanel';

export type BoardActionMode = 'new' | 'update';
export type BoardConnectionMode = 'ble' | 'wifi' | 'wifi_mqtt';
export type BoardsViewSection = 'wizard' | 'registry';

export interface BoardsPageRequest {
  section?: BoardsViewSection;
  action?: BoardActionMode;
  connectionMode?: BoardConnectionMode;
  focusDeviceId?: string;
  seq: number;
}

interface BoardsPageProps {
  requestedState?: BoardsPageRequest | null;
}

interface DiscoveredBoardOption {
  id: string;
  label: string;
  role: FirmwareRole;
  board: FirmwareBoard;
  fwLang: FirmwareLang;
  ip: string;
  mac: string;
  online: boolean;
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  imageKey: string;
  nodeId?: number;
}

type WizardStepId =
  | 'ble_diagram'
  | 'wifi_creds'
  | 'mqtt_creds'
  | 'flash_action'
  | 'wifi_test'
  | 'ble_connect'
  | 'update_action';

function loadSavedRole(): FirmwareRole {
  const val = safeGetItem(LS_KEYS.FLASHER_ROLE);
  if (val === 'hub' || val === 'node' || val === 'repeater') return val;
  return 'hub';
}

function loadSavedBoard(): FirmwareBoard {
  const val = safeGetItem(LS_KEYS.FLASHER_BOARD);
  return val === 'c3' ? 'c3' : 's3';
}

function loadSavedFwLang(fallback: FirmwareLang): FirmwareLang {
  const val = safeGetItem(LS_KEYS.FLASHER_FW_LANG);
  if (val === 'uk' || val === 'en') return val;
  return fallback;
}

function loadSavedBoardAddress(): string {
  const val = safeGetItem(LS_KEYS.FLASHER_BOARD_ADDRESS);
  return val && val.trim() ? val.trim() : '192.168.4.1';
}

function normalizeBoardUrl(rawAddress: string): string {
  const trimmed = rawAddress.trim();
  if (!trimmed) return 'http://192.168.4.1';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const cleaned = trimmed.replace(/^\/+/, '');
  const host = cleaned.split('/')[0].split(':')[0];
  const isIpOrLocal =
    /^(\d{1,3}\.){3}\d{1,3}$/.test(host) ||
    host.toLowerCase() === 'localhost' ||
    cleaned.startsWith('[');
  return `${isIpOrLocal ? 'http://' : 'https://'}${cleaned}`;
}

function parseImageKey(imageKey?: string): {
  role?: FirmwareRole;
  board?: FirmwareBoard;
  fwLang?: FirmwareLang;
} {
  if (!imageKey) return {};
  const m = /^jbd_(hub|node|repeater)_(s3|c3)_(uk|en)$/.exec(imageKey.trim());
  if (!m) return {};
  return {
    role: m[1] as FirmwareRole,
    board: m[2] as FirmwareBoard,
    fwLang: m[3] as FirmwareLang,
  };
}

/* SVG schematic illustrating board topology & active link / SVG-схема з’єднання плат */
const BoardTopologySvg: React.FC<{
  role: FirmwareRole;
  board: FirmwareBoard;
  connectionMode: BoardConnectionMode;
  isDark: boolean;
  uk: boolean;
}> = ({ role, board, connectionMode, isDark, uk }) => {
  const stroke = isDark ? '#94a3b8' : '#475569';
  const cardFill = isDark ? '#0f172a' : '#f8fafc';
  const cyan = isDark ? '#22d3ee' : '#0284c7';
  const emerald = isDark ? '#34d399' : '#059669';
  const amber = isDark ? '#fbbf24' : '#d97706';

  const roleLabel =
    role === 'hub'
      ? uk ? 'HUB (#1)' : 'HUB (#1)'
      : role === 'node'
      ? uk ? 'NODE (#2–10)' : 'NODE (#2–10)'
      : uk ? 'REPEATER' : 'REPEATER';
  const modelLabel = board === 's3' ? 'ESP32-S3' : 'ESP32-C3';

  return (
    <svg
      viewBox="0 0 560 112"
      className="w-full max-w-2xl mx-auto h-24 sm:h-28"
      role="img"
      aria-label={
        uk
          ? `Схема: ${roleLabel} (${modelLabel}), режим ${connectionMode}`
          : `Diagram: ${roleLabel} (${modelLabel}), mode ${connectionMode}`
      }
    >
      {/* Left: Battery / BMS */}
      <rect x="12" y="24" width="106" height="64" rx="10" fill={cardFill} stroke={stroke} strokeWidth="1.6" />
      <text x="65" y="51" textAnchor="middle" fontSize="12" fontWeight="700" fill={stroke}>
        {role === 'repeater' ? (uk ? 'Вузол' : 'Node') : 'JBD BMS'}
      </text>
      <text x="65" y="70" textAnchor="middle" fontSize="10" fill={stroke} opacity="0.8">
        {role === 'hub' ? (uk ? 'Батарея #1' : 'Battery #1') : role === 'node' ? (uk ? 'Батареї #2–10' : 'Batteries #2–10') : 'ESP-NOW'}
      </text>

      {/* Link 1 */}
      <line x1="118" y1="56" x2="178" y2="56" stroke={emerald} strokeWidth="2.2" strokeDasharray="4 4" />
      <text x="148" y="45" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={emerald}>
        {role === 'repeater' ? 'Radio' : 'BLE'}
      </text>

      {/* Center: Selected ESP32 Board */}
      <rect x="178" y="16" width="136" height="80" rx="12" fill={cardFill} stroke={cyan} strokeWidth="2.2" />
      <text x="246" y="46" textAnchor="middle" fontSize="12.5" fontWeight="800" fill={cyan}>
        {roleLabel}
      </text>
      <text x="246" y="65" textAnchor="middle" fontSize="10.5" fontWeight="600" fill={stroke}>
        {modelLabel}
      </text>
      <text x="246" y="81" textAnchor="middle" fontSize="9.5" fill={stroke} opacity="0.75">
        {role === 'hub' ? (uk ? 'PSRAM обов’язкова' : 'PSRAM required') : uk ? 'Ретрансляція' : 'Relay'}
      </text>

      {/* Link 2 */}
      <line
        x1="314"
        y1="56"
        x2="386"
        y2="56"
        stroke={connectionMode === 'ble' ? emerald : connectionMode === 'wifi' ? cyan : amber}
        strokeWidth="2.2"
        strokeDasharray={connectionMode === 'ble' ? '4 4' : undefined}
      />
      <text
        x="350"
        y="44"
        textAnchor="middle"
        fontSize="9.5"
        fontWeight="700"
        fill={connectionMode === 'ble' ? emerald : connectionMode === 'wifi' ? cyan : amber}
      >
        {connectionMode === 'ble'
          ? 'Bluetooth'
          : connectionMode === 'wifi'
          ? 'Wi-Fi 2.4G'
          : 'MQTT :8084'}
      </text>

      {/* Right: Phone / Router / Cloud */}
      <rect
        x="386"
        y="24"
        width="162"
        height="64"
        rx="10"
        fill={cardFill}
        stroke={connectionMode === 'ble' ? emerald : connectionMode === 'wifi' ? cyan : amber}
        strokeWidth="1.6"
      />
      <text
        x="467"
        y="50"
        textAnchor="middle"
        fontSize="11.5"
        fontWeight="700"
        fill={connectionMode === 'ble' ? emerald : connectionMode === 'wifi' ? cyan : amber}
      >
        {connectionMode === 'ble'
          ? uk ? 'Телефон / ПК' : 'Phone / PC'
          : connectionMode === 'wifi'
          ? uk ? 'Домашній Wi-Fi' : 'Home Wi-Fi'
          : uk ? 'Інтернет (MQTT)' : 'Internet (MQTT)'}
      </text>
      <text x="467" y="69" textAnchor="middle" fontSize="9.5" fill={stroke} opacity="0.8">
        {connectionMode === 'ble'
          ? uk ? 'Прямо біля батареї' : 'Direct near battery'
          : connectionMode === 'wifi'
          ? uk ? 'Без хмари (локально)' : 'Local network only'
          : uk ? 'Порт 8084 (WSS)' : 'Port 8084 (WSS)'}
      </text>
    </svg>
  );
};

export const BoardsPage: React.FC<BoardsPageProps> = ({ requestedState }) => {
  const [, setTick] = useState(0);
  const [viewSection, setViewSection] = useState<BoardsViewSection>(
    requestedState?.section || 'wizard'
  );

  // Top 5 required dropdown selections / 5 основних випадаючих списків
  const [board, setBoard] = useState<FirmwareBoard>(() => loadSavedBoard());
  const [role, setRole] = useState<FirmwareRole>(() => {
    const b = loadSavedBoard();
    const r = loadSavedRole();
    return b === 'c3' && r === 'hub' ? 'node' : r;
  });
  const [fwLang, setFwLang] = useState<FirmwareLang>(() => loadSavedFwLang(langManager.lang));
  const [actionMode, setActionMode] = useState<BoardActionMode>(
    requestedState?.action || 'new'
  );
  const [connectionMode, setConnectionMode] = useState<BoardConnectionMode>(
    requestedState?.connectionMode || 'wifi'
  );
  const [selectedBoardId, setSelectedBoardId] = useState<string>('');
  const [stepIndex, setStepIndex] = useState<number>(0);

  // Discovery / manifest state / Стан пошуку плат та прошивок
  const [manifest, setManifest] = useState<FirmwareManifest | null>(() => firmwareUpdates.manifest);
  const [availability, setAvailability] = useState<'checking' | 'ready' | 'unavailable'>('checking');
  const [availableSizeBytes, setAvailableSizeBytes] = useState<number | null>(null);
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [githubBinUrl, setGithubBinUrl] = useState<string | null>(null);
  const [otaAppUrl, setOtaAppUrl] = useState<string>(() =>
    getGitHubReleaseAppUrl(getFirmwareTarget(role, board, fwLang))
  );
  const [isScanningBoards, setIsScanningBoards] = useState(false);

  // Wi-Fi credentials & connection check / Домашній Wi-Fi та перевірка зв'язку
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPass, setWifiPass] = useState('');
  const [showWifiPass, setShowWifiPass] = useState(false);
  const [boardIp, setBoardIp] = useState<string>(() => loadSavedBoardAddress());
  const [wifiTestState, setWifiTestState] = useState<'idle' | 'checking' | 'ok' | 'fail'>('idle');
  const [wifiTestDetail, setWifiTestDetail] = useState('');

  // MQTT settings (default port 8084) / Налаштування MQTT (порт 8084 за замовчуванням)
  const [mqttHost, setMqttHost] = useState(() => mqttCloudService.config.host || DEFAULT_MQTT_HOST);
  const [mqttWsPort, setMqttWsPort] = useState(() =>
    mqttCloudService.config.wsPort
      ? String(mqttCloudService.config.wsPort)
      : String(DEFAULT_MQTT_WS_PORT || 8084)
  );
  const [mqttTlsPort, setMqttTlsPort] = useState('8883');
  const [mqttUser, setMqttUser] = useState(
    () => mqttCloudService.config.username || DEFAULT_MQTT_READONLY_USER
  );
  const [mqttPass, setMqttPass] = useState(() => mqttCloudService.config.password || '');
  const [mqttHubUser, setMqttHubUser] = useState('');
  const [mqttHubPass, setMqttHubPass] = useState('');
  const [mqttPrefix, setMqttPrefix] = useState(
    () => mqttCloudService.config.prefix || DEFAULT_MQTT_PREFIX
  );
  const [showMqttPass, setShowMqttPass] = useState(false);
  const [showHubPass, setShowHubPass] = useState(false);
  const [mqttTestState, setMqttTestState] = useState<'idle' | 'checking' | 'ok' | 'offline' | 'fail'>('idle');
  const [mqttTestDetail, setMqttTestDetail] = useState('');
  const [mqttSavedNotice, setMqttSavedNotice] = useState(false);

  // BLE direct battery connection state / Пряме підключення по Bluetooth
  const [bleConnecting, setBleConnecting] = useState(false);
  const [bleError, setBleError] = useState<string | null>(null);

  // USB flash & provisioning state / Прошивка через USB та запис налаштувань
  const [flashState, setFlashState] = useState<FlashState>(espWebFlasher.state);
  const [flashLogs, setFlashLogs] = useState<string[]>([...espWebFlasher.logs]);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress>({
    loaded: 0,
    total: 0,
    percent: null,
  });
  const [flashUiError, setFlashUiError] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [customFile, setCustomFile] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [flashAddress, setFlashAddress] = useState<0x0 | 0x10000>(0x0);
  const [baudrate, setBaudrate] = useState<921600 | 460800 | 115200>(921600);
  const [eraseAll, setEraseAll] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Provisioning state after USB flash / Передача Wi-Fi та MQTT на плату
  const [provStage, setProvStage] = useState<string>('idle');
  const [provTransport, setProvTransport] = useState<'none' | 'usb' | 'ble'>('none');
  const [provResult, setProvResult] = useState<ProvisionResult | null>(null);
  const [provError, setProvError] = useState<string | null>(null);
  const [provPong, setProvPong] = useState<SerialPongInfo | null>(null);

  // Confirmation modal/dialog state before overwriting board / Підтвердження перезапису плати
  const [confirmOverwrite, setConfirmOverwrite] = useState<{
    open: boolean;
    kind: 'usb_flash' | 'hub_mqtt_ota';
  }>({ open: false, kind: 'usb_flash' });
  const [hubOtaNotice, setHubOtaNotice] = useState<string | null>(null);

  const effectiveRole: FirmwareRole = board === 'c3' && role === 'hub' ? 'node' : role;
  const target = useMemo(
    () => getFirmwareTarget(effectiveRole, board, fwLang),
    [effectiveRole, board, fwLang]
  );

  // Subscribe to services / Підписка на сервіси
  useEffect(() => {
    const u1 = langManager.subscribe(() => setTick((t) => t + 1));
    const u2 = themeManager.subscribe(() => setTick((t) => t + 1));
    const u3 = espWebFlasher.subscribe(() => {
      setFlashState({ ...espWebFlasher.state });
      setFlashLogs([...espWebFlasher.logs]);
    });
    const u4 = firmwareUpdates.subscribe(() => {
      setTick((t) => t + 1);
      if (firmwareUpdates.manifest) setManifest(firmwareUpdates.manifest);
    });
    const u5 = esp32WifiService.subscribe(() => setTick((t) => t + 1));
    const u6 = mqttCloudService.subscribe(() => setTick((t) => t + 1));
    const u7 = bleManager.subscribe(() => setTick((t) => t + 1));
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
      u7();
    };
  }, []);

  // Refresh manifest once on mount / Перевірити список прошивок при відкритті
  useEffect(() => {
    let cancelled = false;
    firmwareUpdates.checkForUpdates().then((mf) => {
      if (!cancelled && mf) setManifest(mf);
    });
    if (esp32WifiService.isConnected()) {
      esp32WifiService.fetchDevices();
      esp32WifiService.fetchOtaStatus();
    }
    return () => {
      cancelled = true;
    };
  }, []);

  // Apply external navigation requests / Застосувати зовнішні переходи на вкладку
  useEffect(() => {
    if (!requestedState) return;
    if (requestedState.section) setViewSection(requestedState.section);
    if (requestedState.action) setActionMode(requestedState.action);
    if (requestedState.connectionMode) setConnectionMode(requestedState.connectionMode);
    if (requestedState.focusDeviceId) setSelectedBoardId(requestedState.focusDeviceId);
    setStepIndex(0);
  }, [requestedState]);

  // Persist selections / Зберігати вибрані параметри
  useEffect(() => {
    safeSetItem(LS_KEYS.FLASHER_ROLE, effectiveRole);
    safeSetItem(LS_KEYS.FLASHER_BOARD, board);
    safeSetItem(LS_KEYS.FLASHER_FW_LANG, fwLang);
  }, [effectiveRole, board, fwLang]);

  useEffect(() => {
    safeSetItem(LS_KEYS.FLASHER_BOARD_ADDRESS, boardIp);
  }, [boardIp]);

  // Check GitHub binary availability whenever target changes / Перевірка файлу прошивки
  useEffect(() => {
    let cancelled = false;
    setAvailability('checking');
    setAvailableSizeBytes(null);
    setAvailableVersion(null);
    setGithubBinUrl(null);
    espWebFlasher.checkGitHubRawAvailability(target.mergedFile, manifest).then((res) => {
      if (cancelled) return;
      if (res.available && res.url) {
        setAvailability('ready');
        setGithubBinUrl(res.url);
        setOtaAppUrl(res.appUrl || getGitHubReleaseAppUrl(target));
        setAvailableSizeBytes(res.sizeBytes);
        setAvailableVersion(res.version || null);
      } else {
        setOtaAppUrl(getGitHubReleaseAppUrl(target));
        setAvailability('unavailable');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [target, manifest]);

  const lang = langManager.lang;
  const uk = lang === 'uk';
  const isDark = themeManager.theme === 'dark';
  const tFlash = translations[lang].flasherPage;

  // Build unified discovered boards list for "Update existing board" / Список знайдених плат
  const discoveredBoards = useMemo<DiscoveredBoardOption[]>(() => {
    const map = new Map<string, DiscoveredBoardOption>();

    const tracked: DeviceFirmwareStatus[] = firmwareUpdates.getDevices();
    for (const dev of tracked) {
      const parsed = parseImageKey(dev.imageKey);
      const devRole: FirmwareRole =
        parsed.role || (dev.role === 'hub' || dev.role === 'node' || dev.role === 'repeater' ? dev.role : 'node');
      const devBoard: FirmwareBoard =
        parsed.board || (dev.chip?.toLowerCase().includes('c3') ? 'c3' : 's3');
      const devLang: FirmwareLang = parsed.fwLang || lang;
      const matchingWifiNode =
        dev.nodeId !== undefined
          ? esp32WifiService.nodesList.find((n) => n.id === dev.nodeId)
          : esp32WifiService.nodesList.find((n) => n.id === 1 || n.local);
      const matchingReg = esp32WifiService.devicesRegistry.list.find(
        (r) =>
          (dev.role === 'hub' && (r.self || r.role === 3)) ||
          (matchingWifiNode?.mac &&
            r.mac &&
            r.mac.toUpperCase() === matchingWifiNode.mac.toUpperCase())
      );

      map.set(dev.id, {
        id: dev.id,
        label: dev.name,
        role: devRole,
        board: devRole === 'hub' ? 's3' : devBoard,
        fwLang: devLang,
        ip:
          matchingReg?.ip ||
          matchingWifiNode?.ip ||
          (devRole === 'hub' ? esp32WifiService.getHubWebIp() || '' : ''),
        mac: matchingReg?.mac || matchingWifiNode?.mac || '',
        online: dev.online,
        currentVersion: dev.currentVersion || 'unknown',
        latestVersion: dev.latestVersion || '—',
        hasUpdate: dev.status === 'update',
        imageKey: dev.imageKey || '',
        nodeId: dev.nodeId,
      });
    }

    for (const reg of esp32WifiService.devicesRegistry.list) {
      const regRole: FirmwareRole =
        reg.role === 3 || reg.self ? 'hub' : reg.role === 2 ? 'repeater' : 'node';
      const parsedReg = parseImageKey(reg.imageKey);
      const id = `reg_${reg.mac || reg.ip || reg.name}`;
      if (
        Array.from(map.values()).some(
          (x) =>
            (reg.mac && x.mac && x.mac.toUpperCase() === reg.mac.toUpperCase()) ||
            (regRole === 'hub' && x.role === 'hub')
        )
      ) {
        continue;
      }
      map.set(id, {
        id,
        label: reg.name || (regRole === 'hub' ? 'Hub' : regRole === 'repeater' ? 'Repeater' : 'Node'),
        role: parsedReg.role || regRole,
        board: regRole === 'hub' ? 's3' : parsedReg.board || 's3',
        fwLang: parsedReg.fwLang || lang,
        ip: reg.ip || '',
        mac: reg.mac || '',
        online: reg.online,
        currentVersion: reg.version || 'unknown',
        latestVersion: '—',
        hasUpdate: false,
        imageKey: reg.imageKey || '',
      });
    }

    for (const wifiDev of esp32WifiService.discoveredDevices) {
      const id = `scan_${wifiDev.ip}`;
      if (Array.from(map.values()).some((x) => x.ip === wifiDev.ip)) continue;
      map.set(id, {
        id,
        label: wifiDev.name || `ESP32 (${wifiDev.ip})`,
        role: 'hub',
        board: 's3',
        fwLang: lang,
        ip: wifiDev.ip,
        mac: '',
        online: wifiDev.isOnline,
        currentVersion: 'unknown',
        latestVersion: '—',
        hasUpdate: false,
        imageKey: '',
      });
    }

    return Array.from(map.values());
  }, [
    firmwareUpdates.lastCheckedAt,
    esp32WifiService.devicesRegistry.updatedAt,
    esp32WifiService.nodesList,
    esp32WifiService.discoveredDevices,
    mqttCloudService.hubStatus,
    lang,
  ]);

  const selectedDiscoveredBoard = useMemo(
    () => discoveredBoards.find((d) => d.id === selectedBoardId) || discoveredBoards[0] || null,
    [discoveredBoards, selectedBoardId]
  );

  // Sync role/board/fwLang/IP when user picks a discovered board in Update mode / Синхронізація вибраної плати
  const applyDiscoveredBoard = useCallback((dev: DiscoveredBoardOption) => {
    setSelectedBoardId(dev.id);
    setRole(dev.role);
    setBoard(dev.role === 'hub' ? 's3' : dev.board);
    setFwLang(dev.fwLang);
    if (dev.ip) setBoardIp(dev.ip);
  }, []);

  useEffect(() => {
    if (actionMode === 'update' && !selectedBoardId && discoveredBoards.length > 0) {
      applyDiscoveredBoard(discoveredBoards[0]);
    }
  }, [actionMode, selectedBoardId, discoveredBoards, applyDiscoveredBoard]);

  // Dynamic step sequence depending on actionMode & connectionMode / Динамічні кроки майстра
  const steps = useMemo<Array<{ id: WizardStepId; title: string }>>(() => {
    if (connectionMode === 'ble') {
      if (actionMode === 'new') {
        return [
          {
            id: 'ble_diagram',
            title: uk ? '1. Схема підключення Bluetooth' : '1. Bluetooth connection diagram',
          },
          {
            id: 'flash_action',
            title: uk ? '2. Прошивка плати (за потреби)' : '2. Flash board (if needed)',
          },
          {
            id: 'ble_connect',
            title: uk ? '3. Підключення до батареї' : '3. Connect to battery',
          },
        ];
      }
      return [
        {
          id: 'ble_diagram',
          title: uk ? '1. Перевірка вибраної плати' : '1. Selected board check',
        },
        {
          id: 'flash_action',
          title: uk ? '2. Оновлення плати через USB' : '2. Update board via USB',
        },
      ];
    }

    if (connectionMode === 'wifi') {
      if (actionMode === 'new') {
        return [
          {
            id: 'wifi_creds',
            title: uk ? '1. Домашній Wi-Fi' : '1. Home Wi-Fi',
          },
          {
            id: 'flash_action',
            title: uk ? '2. Прошивка та запис Wi-Fi' : '2. Flash & write Wi-Fi',
          },
          {
            id: 'wifi_test',
            title: uk ? '3. Перевірка зв’язку з платою' : '3. Check board connection',
          },
        ];
      }
      return [
        {
          id: 'wifi_test',
          title: uk ? '1. Перевірка зв’язку по Wi-Fi' : '1. Check board over Wi-Fi',
        },
        {
          id: 'update_action',
          title: uk ? '2. Підтвердження та оновлення' : '2. Confirm & update',
        },
      ];
    }

    // connectionMode === 'wifi_mqtt'
    if (actionMode === 'new') {
      return [
        {
          id: 'wifi_creds',
          title: uk ? '1. Домашній Wi-Fi' : '1. Home Wi-Fi',
        },
        {
          id: 'mqtt_creds',
          title: uk ? '2. Налаштування MQTT (порт 8084)' : '2. MQTT setup (port 8084)',
        },
        {
          id: 'flash_action',
          title: uk ? '3. Прошивка та запис налаштувань' : '3. Flash & send settings',
        },
        {
          id: 'wifi_test',
          title: uk ? '4. Перевірка Wi-Fi та MQTT' : '4. Verify Wi-Fi & MQTT',
        },
      ];
    }

    return [
      {
        id: 'wifi_test',
        title: uk ? '1. Перевірка зв’язку по Wi-Fi' : '1. Check board over Wi-Fi',
      },
      {
        id: 'mqtt_creds',
        title: uk ? '2. Налаштування MQTT (порт 8084)' : '2. MQTT setup (port 8084)',
      },
      {
        id: 'update_action',
        title: uk ? '3. Підтвердження та оновлення' : '3. Confirm & update',
      },
    ];
  }, [connectionMode, actionMode, uk]);

  const clampedStepIndex = Math.min(stepIndex, Math.max(0, steps.length - 1));
  const currentStep = steps[clampedStepIndex];

  useEffect(() => {
    if (stepIndex >= steps.length) {
      setStepIndex(0);
    }
  }, [steps.length, stepIndex]);

  // Handlers for dropdown changes / Обробники зміни випадаючих списків
  const handleRoleChange = (nextRole: FirmwareRole) => {
    setRole(nextRole);
    if (nextRole === 'hub' && board === 'c3') {
      setBoard('s3');
    }
    setFlashUiError(null);
  };

  const handleModelChange = (nextBoard: FirmwareBoard) => {
    setBoard(nextBoard);
    if (nextBoard === 'c3' && role === 'hub') {
      setRole('node');
    }
    setFlashUiError(null);
  };

  const handleRefreshBoards = async () => {
    setIsScanningBoards(true);
    try {
      await Promise.allSettled([
        firmwareUpdates.checkForUpdates(),
        esp32WifiService.scanWifiDevices(),
        esp32WifiService.isConnected() ? esp32WifiService.fetchDevices() : Promise.resolve(),
        esp32WifiService.isConnected() ? esp32WifiService.fetchNodes() : Promise.resolve(),
      ]);
    } finally {
      setIsScanningBoards(false);
    }
  };

  // Wi-Fi reachability test / Перевірка зв'язку з платою в мережі Wi-Fi
  const handleTestWifiBoard = async () => {
    const cleanIp = boardIp.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    if (!cleanIp) {
      setWifiTestState('fail');
      setWifiTestDetail(
        uk
          ? 'Вкажіть IP-адресу плати (наприклад 192.168.1.100 або 192.168.4.1).'
          : 'Enter the board IP address (for example 192.168.1.100 or 192.168.4.1).'
      );
      return;
    }
    setWifiTestState('checking');
    setWifiTestDetail('');
    const ok = await esp32WifiService.connectToEsp32(cleanIp);
    if (ok) {
      setWifiTestState('ok');
      setWifiTestDetail(
        uk
          ? `Плата відповіла за адресою http://${cleanIp}.`
          : `Board responded at http://${cleanIp}.`
      );
    } else {
      setWifiTestState('fail');
      setWifiTestDetail(
        uk
          ? 'Перевірте, чи плата під живленням і чи правильний пароль Wi-Fi.'
          : 'Check that the board is powered on and the Wi-Fi password is correct.'
      );
    }
  };

  // MQTT validation & test (default port 8084) / Перевірка і збереження MQTT
  const handleSaveAndTestMqtt = async (runTest: boolean) => {
    const missing = getMissingMqttFieldsMessage(
      { host: mqttHost, prefix: mqttPrefix, username: mqttUser },
      uk
    );
    if (missing) {
      setMqttTestState('fail');
      setMqttTestDetail(missing.message);
      return;
    }
    const hostErr = validateMqttHostInput(mqttHost, uk);
    if (hostErr) {
      setMqttTestState('fail');
      setMqttTestDetail(hostErr);
      return;
    }
    const prefixErr = validateMqttPrefixInput(mqttPrefix, uk);
    if (prefixErr) {
      setMqttTestState('fail');
      setMqttTestDetail(prefixErr);
      return;
    }
    const portNum = mqttWsPort.trim() === '' ? 8084 : Number(mqttWsPort);
    const portErr = validateMqttWsPort(portNum, uk);
    if (portErr) {
      setMqttTestState('fail');
      setMqttTestDetail(portErr);
      return;
    }

    const cleanHost = sanitizeMqttHost(mqttHost);
    const cleanPrefix = sanitizeMqttPrefix(mqttPrefix);
    const cleanPort = Math.min(65535, Math.max(1, Math.floor(portNum)));

    mqttCloudService.saveConfig({
      host: cleanHost,
      wsPort: cleanPort,
      username: mqttUser.trim(),
      password: mqttPass,
      prefix: cleanPrefix,
    });
    setMqttSavedNotice(true);

    if (!runTest) return;

    setMqttTestState('checking');
    setMqttTestDetail('');
    const res = await mqttCloudService.testConnection({
      host: cleanHost,
      wsPort: cleanPort,
      username: mqttUser.trim(),
      password: mqttPass,
      prefix: cleanPrefix,
    });
    if (res.ok) {
      setMqttTestState('ok');
      setMqttTestDetail(uk ? 'Зв’язок з MQTT і хабом працює.' : 'MQTT and Hub connection OK.');
    } else if (res.status === 'offline') {
      setMqttTestState('offline');
      setMqttTestDetail(
        uk
          ? 'Сервер MQTT прийняв логін і пароль (хаб ще не в мережі).'
          : 'MQTT broker accepted login and password (Hub is not online yet).'
      );
    } else {
      setMqttTestState('fail');
      setMqttTestDetail(res.error || res.status);
    }
  };

  // USB flashing execution (only called AFTER confirmation dialog) / Запуск прошивки після підтвердження
  const isFlashing =
    isDownloading ||
    [
      'connecting',
      'erasing',
      'flashing',
      'verifying_md5',
      'resetting',
      'verifying_boot',
      'verifying_erase',
    ].includes(flashState.status);

  const webSerialSupported = isWebSerialSupported();

  const executeUsbFlash = async () => {
    setConfirmOverwrite({ open: false, kind: 'usb_flash' });
    if (isFlashing) return;
    setFlashUiError(null);
    espWebFlasher.resetState();

    if (!webSerialSupported) {
      setFlashUiError(tFlash.errNoWebSerial);
      return;
    }

    let port: SerialPort | null = null;
    try {
      port = await espWebFlasher.requestSerialPort();
      if (!port) {
        setFlashUiError(tFlash.errCancelled);
        return;
      }

      let binaryData: Uint8Array;
      let fileName: string;
      let targetAddress: number;

      if (customFile) {
        binaryData = customFile.data;
        fileName = customFile.name;
        targetAddress = flashAddress;
      } else {
        setIsDownloading(true);
        setDownloadProgress({ loaded: 0, total: availableSizeBytes || 0, percent: 0 });
        try {
          const downloaded = await espWebFlasher.loadGitHubRawBinary(
            target.mergedFile,
            githubBinUrl,
            (prog) => setDownloadProgress(prog),
            availableSizeBytes
          );
          binaryData = downloaded.data;
          fileName = downloaded.name;
          targetAddress = 0x0;
          setGithubBinUrl(downloaded.url);
          setAvailability('ready');
        } finally {
          setIsDownloading(false);
        }
      }

      await espWebFlasher.flashBinary({
        data: binaryData,
        address: targetAddress,
        baudrate,
        eraseAll,
        fileName,
        port,
        expectedChip: target.expectedChip,
        expectedTarget: target,
        expectedVersion: customFile
          ? null
          : availableVersion || manifest?.images?.[target.key]?.version || null,
      });
      port = null;

      if (!customFile) {
        firmwareUpdates.recordLocalDevice({
          imageKey: target.key,
          version: availableVersion || '',
          chip: target.chipLabel,
        });
      }
    } catch (err: any) {
      if (port && port.readable) {
        try {
          await port.close();
        } catch {
          // ignore close cleanup
        }
      }
      setFlashUiError(err?.message || String(err));
    }
  };

  // Provision Wi-Fi / MQTT to freshly flashed board / Запис Wi-Fi та MQTT у плату
  const buildProvisionPayload = (): ProvisionPayload => ({
    cmd: 'provision',
    wifi_ssid: wifiSsid.trim(),
    wifi_pass: wifiPass,
    mqtt_enable: effectiveRole === 'hub' && connectionMode === 'wifi_mqtt',
    ...(effectiveRole === 'hub' && connectionMode === 'wifi_mqtt'
      ? {
          mqtt_host: sanitizeMqttHost(mqttHost),
          mqtt_port: Math.min(65535, Math.max(1, Number(mqttTlsPort) || 8883)),
          mqtt_user: mqttHubUser.trim(),
          mqtt_pass: mqttHubPass,
          mqtt_prefix: sanitizeMqttPrefix(mqttPrefix),
        }
      : {}),
  });

  const handleProvisionUsb = async () => {
    if (!wifiSsid.trim()) {
      setProvError(uk ? 'Спочатку введіть назву домашнього Wi-Fi.' : 'Enter your home Wi-Fi SSID first.');
      setProvStage('error');
      return;
    }
    setProvTransport('usb');
    setProvError(null);
    setProvResult(null);
    setProvPong(null);

    let port = espWebFlasher.lastFlashedPort;
    if (!port) {
      try {
        port = await espWebFlasher.requestSerialPort();
      } catch (e: any) {
        setProvStage('error');
        setProvError(e?.message || (uk ? 'Не вдалося відкрити USB-порт.' : 'Failed to open USB port.'));
        return;
      }
      if (!port) {
        setProvStage('idle');
        return;
      }
    }

    try {
      const res = await provisionBoardOverSerial(port, buildProvisionPayload(), (s) => setProvStage(s), {
        pingTimeoutMs: 25000,
        timeoutMs: 60000,
        onPong: (info) => setProvPong(info),
      });
      setProvResult(res);
      if (res.ip) setBoardIp(res.ip);
      if (res.wifi) {
        setProvStage('done');
      } else {
        setProvStage('error');
        setProvError(res.errorText || res.error || (uk ? 'Плата не підключилась до Wi-Fi.' : 'Board could not join Wi-Fi.'));
      }
    } catch (e: any) {
      setProvStage('error');
      if (e instanceof SerialProvisionError && e.phase === 'ping_timeout') {
        setProvError(
          uk
            ? 'Плата не відповіла по USB. Натисніть RESET або передайте налаштування по BLE.'
            : 'Board did not reply via USB. Press RESET or send settings via BLE.'
        );
      } else {
        setProvError(e?.message || (uk ? 'Помилка запису по USB.' : 'USB provisioning failed.'));
      }
    }
  };

  const handleProvisionBle = async () => {
    if (!wifiSsid.trim()) {
      setProvError(uk ? 'Спочатку введіть назву домашнього Wi-Fi.' : 'Enter your home Wi-Fi SSID first.');
      setProvStage('error');
      return;
    }
    setProvTransport('ble');
    setProvError(null);
    setProvResult(null);
    try {
      const res = await provisionBoardOverBle(buildProvisionPayload(), (s) => setProvStage(s));
      setProvResult(res);
      if (res.ip) setBoardIp(res.ip);
      if (res.wifi) {
        setProvStage('done');
      } else {
        setProvStage('error');
        setProvError(res.errorText || res.error || (uk ? 'Помилка Wi-Fi або MQTT на платі.' : 'Board reported Wi-Fi/MQTT error.'));
      }
    } catch (e: any) {
      setProvStage('error');
      setProvError(e?.message || (uk ? 'Не вдалося передати по BLE.' : 'BLE provisioning failed.'));
    }
  };

  // Hub MQTT OTA after confirmation / Запуск OTA хаба по MQTT після підтвердження
  const executeHubMqttOta = () => {
    setConfirmOverwrite({ open: false, kind: 'hub_mqtt_ota' });
    const expectedVer = availableVersion || manifest?.images?.[target.key]?.version;
    const targetBlock = mqttCloudService.getCommandTargetBlockError(uk);
    if (targetBlock) {
      mqttCloudService.setUnifiedOtaError('hub', 1, targetBlock.code);
      setHubOtaNotice(targetBlock.message);
      return;
    }
    mqttCloudService.runWithControlAuth(() => {
      mqttCloudService.startOptimisticOta('hub', 1, expectedVer);
      const sent = mqttCloudService.publishOtaUpdate();
      if (sent) {
        setHubOtaNotice(
          uk
            ? 'Команду оновлення (OTA) надіслано на Хаб по MQTT.'
            : 'OTA update command sent to Hub via MQTT.'
        );
      } else {
        const block = mqttCloudService.getCommandTargetBlockError(uk);
        setHubOtaNotice(
          block?.message ||
            (uk
              ? 'Не вдалося надіслати OTA (перевірте дозвіл allowOta та вхід керування).'
              : 'Could not send OTA (check allowOta and control sign-in).')
        );
      }
    }, uk ? 'Оновлення прошивки хаба' : 'Hub firmware update');
  };

  const handleLocalFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setCustomFile({ name: file.name, data: new Uint8Array(buffer) });
    const lower = file.name.toLowerCase();
    if (lower.includes('merged')) setFlashAddress(0x0);
    else if (lower.includes('app')) setFlashAddress(0x10000);
    e.target.value = '';
  };

  const renderCheckIcon = (st: VerificationCheckStatus) => {
    if (st === 'pass') return <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />;
    if (st === 'warn') return <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />;
    if (st === 'fail') return <XCircle className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />;
    return <Loader2 className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />;
  };

  const selectClass = `w-full min-h-[44px] px-3 py-2 rounded-xl border text-sm font-medium outline-none cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-cyan-500 ${
    isDark
      ? 'bg-slate-950 border-slate-700 text-slate-100'
      : 'bg-white border-slate-300 text-slate-900'
  }`;

  const inputClass = `w-full min-h-[44px] px-3 py-2 rounded-xl border text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-cyan-500 ${
    isDark
      ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500'
      : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
  }`;

  const boardUrl = normalizeBoardUrl(boardIp);
  const fwUpdateCount = firmwareUpdates.getUpdateCount();

  return (
    <div className="max-w-4xl mx-auto pb-12 space-y-5">
      {/* Header + internal view toggle (Wizard vs Discovered Boards Registry) */}
      <section className="jbd-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-lg sm:text-xl font-extrabold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            {uk ? 'Плати' : 'Boards'}
          </h1>
          <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {uk
              ? 'Єдине налаштування, прошивка та оновлення плат ESP32 за простими кроками.'
              : 'One place to configure, flash, and update ESP32 boards step by step.'}
          </p>
        </div>

        {/* Functional segmented view toggle (Wizard vs Network boards registry) */}
        <div
          className={`inline-flex p-1 rounded-xl border shrink-0 self-start sm:self-center ${
            isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={() => setViewSection('wizard')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              viewSection === 'wizard'
                ? 'bg-cyan-600 text-white shadow-sm'
                : isDark
                ? 'text-slate-300 hover:text-white'
                : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            {uk ? 'Майстер налаштування' : 'Setup wizard'}
          </button>
          <button
            type="button"
            onClick={() => setViewSection('registry')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer transition-colors tabular-nums ${
              viewSection === 'registry'
                ? 'bg-cyan-600 text-white shadow-sm'
                : isDark
                ? 'text-slate-300 hover:text-white'
                : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            <Network className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              {uk
                ? `Знайдені плати (${discoveredBoards.length})`
                : `Discovered boards (${discoveredBoards.length})`}
            </span>
            {fwUpdateCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[10px] font-bold leading-none">
                {fwUpdateCount}
              </span>
            )}
          </button>
        </div>
      </section>

      {viewSection === 'registry' ? (
        <div className="space-y-5">
          <DevicesPage onBack={() => setViewSection('wizard')} />
          <div className="jbd-card rounded-2xl p-5 space-y-4">
            <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              {uk ? 'Оновлення вузлів по повітрю (OTA)' : 'Over-the-air node updates (OTA)'}
            </h2>
            <NodesOtaTab
              isDark={isDark}
              manifest={manifest}
              onNavigateToMqtt={() => {
                setViewSection('wizard');
                setActionMode('update');
                setConnectionMode('wifi_mqtt');
                setStepIndex(1);
              }}
              onTriggerHubOta={() => {
                setViewSection('wizard');
                setActionMode('update');
                setConnectionMode('wifi_mqtt');
                setStepIndex(2);
              }}
            />
          </div>
          <div className="jbd-card rounded-2xl p-5">
            <MqttCloudControlPanel isDark={isDark} />
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Top Dropdown Controls / Верхні випадаючі списки */}
          <section className="jbd-card rounded-2xl p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* 1. Role dropdown */}
              <div className="space-y-1.5">
                <label
                  htmlFor="boards-role-select"
                  className="block text-xs font-bold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {uk ? '1. Вибір плати (роль)' : '1. Board role'}
                </label>
                <select
                  id="boards-role-select"
                  value={effectiveRole}
                  disabled={isFlashing}
                  onChange={(e) => handleRoleChange(e.target.value as FirmwareRole)}
                  className={selectClass}
                >
                  <option value="hub">
                    {uk ? 'hub — Хаб (головна, батарея №1)' : 'hub — Hub (main, battery #1)'}
                  </option>
                  <option value="node">
                    {uk ? 'node — Нод (батареї №2–10)' : 'node — Node (batteries #2–10)'}
                  </option>
                  <option value="repeater">
                    {uk ? 'repeater — Репітер (ретранслятор)' : 'repeater — Repeater (range relay)'}
                  </option>
                </select>
              </div>

              {/* 2. Model dropdown (s3 / c3) */}
              <div className="space-y-1.5">
                <label
                  htmlFor="boards-model-select"
                  className="block text-xs font-bold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {uk ? '2. Модель плати' : '2. Board model'}
                </label>
                <select
                  id="boards-model-select"
                  value={board}
                  disabled={isFlashing}
                  onChange={(e) => handleModelChange(e.target.value as FirmwareBoard)}
                  className={selectClass}
                >
                  <option value="s3">
                    {uk ? 's3 — ESP32-S3 (з PSRAM)' : 's3 — ESP32-S3 (with PSRAM)'}
                  </option>
                  <option value="c3">
                    {uk ? 'c3 — ESP32-C3 (лише node / repeater)' : 'c3 — ESP32-C3 (node / repeater only)'}
                  </option>
                </select>
              </div>

              {/* 3. Firmware language dropdown */}
              <div className="space-y-1.5">
                <label
                  htmlFor="boards-lang-select"
                  className="block text-xs font-bold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {uk ? '3. Мова прошивки' : '3. Firmware language'}
                </label>
                <select
                  id="boards-lang-select"
                  value={fwLang}
                  disabled={isFlashing}
                  onChange={(e) => setFwLang(e.target.value as FirmwareLang)}
                  className={selectClass}
                >
                  <option value="uk">uk — Українська</option>
                  <option value="en">en — English</option>
                </select>
              </div>

              {/* 4. Action dropdown (new vs update) */}
              <div className="space-y-1.5">
                <label
                  htmlFor="boards-action-select"
                  className="block text-xs font-bold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {uk ? '4. Спосіб (дія)' : '4. Action'}
                </label>
                <select
                  id="boards-action-select"
                  value={actionMode}
                  disabled={isFlashing}
                  onChange={(e) => {
                    setActionMode(e.target.value as BoardActionMode);
                    setStepIndex(0);
                  }}
                  className={selectClass}
                >
                  <option value="new">
                    {uk ? 'Нова прошивка (USB)' : 'New firmware (USB)'}
                  </option>
                  <option value="update">
                    {uk
                      ? `Оновлення існуючої плати (${discoveredBoards.length})`
                      : `Update existing board (${discoveredBoards.length})`}
                  </option>
                </select>
              </div>

              {/* 5. Connection mode dropdown */}
              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="boards-conn-select"
                  className="block text-xs font-bold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {uk ? '5. Спосіб зв’язку (визначає кроки нижче)' : '5. Connection mode (sets steps below)'}
                </label>
                <select
                  id="boards-conn-select"
                  value={connectionMode}
                  onChange={(e) => {
                    setConnectionMode(e.target.value as BoardConnectionMode);
                    setStepIndex(0);
                  }}
                  className={selectClass}
                >
                  <option value="ble">
                    {uk
                      ? 'Лише Bluetooth до батареї (без Wi-Fi та MQTT)'
                      : 'Bluetooth only to battery (no Wi-Fi or MQTT)'}
                  </option>
                  <option value="wifi">
                    {uk
                      ? 'Wi-Fi — домашня мережа (без MQTT)'
                      : 'Wi-Fi — home network (no MQTT)'}
                  </option>
                  <option value="wifi_mqtt">
                    {uk
                      ? 'Wi-Fi + MQTT — доступ через інтернет (порт 8084)'
                      : 'Wi-Fi + MQTT — internet access (port 8084)'}
                  </option>
                </select>
              </div>
            </div>

            {/* Discovered boards picker when Action = Update */}
            {actionMode === 'update' && (
              <div className="pt-3 border-t flex flex-col sm:flex-row sm:items-end gap-3" style={{ borderColor: 'var(--border-card)' }}>
                <div className="flex-1 space-y-1.5">
                  <label
                    htmlFor="boards-discovered-select"
                    className="block text-xs font-bold"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {uk ? 'Знайдені плати для оновлення' : 'Discovered boards to update'}
                  </label>
                  {discoveredBoards.length > 0 ? (
                    <select
                      id="boards-discovered-select"
                      value={selectedDiscoveredBoard?.id || ''}
                      onChange={(e) => {
                        const found = discoveredBoards.find((d) => d.id === e.target.value);
                        if (found) applyDiscoveredBoard(found);
                      }}
                      className={`${selectClass} tabular-nums`}
                    >
                      {discoveredBoards.map((dev) => (
                        <option key={dev.id} value={dev.id}>
                          {dev.online ? (uk ? '[Онлайн] ' : '[Online] ') : (uk ? '[Офлайн] ' : '[Offline] ')}
                          {dev.label}
                          {dev.ip ? ` · ${dev.ip}` : ''}
                          {dev.currentVersion !== 'unknown' ? ` · v${dev.currentVersion}` : ''}
                          {dev.hasUpdate && dev.latestVersion !== '—' ? ` → v${dev.latestVersion}` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div
                      className="min-h-[44px] px-3 py-2.5 rounded-xl border text-xs flex items-center"
                      style={{ borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
                    >
                      {uk
                        ? 'Знайдених плат ще немає. Натисніть «Пошук плат» або підключіть хаб по Wi-Fi / MQTT.'
                        : 'No discovered boards yet. Click "Scan boards" or connect your Hub via Wi-Fi / MQTT.'}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isScanningBoards}
                  onClick={handleRefreshBoards}
                  className="min-h-[44px] px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 hover:bg-slate-500/10"
                  style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                >
                  <RefreshCw className={`w-4 h-4 ${isScanningBoards ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{isScanningBoards ? (uk ? 'Пошук…' : 'Scanning…') : (uk ? 'Оновити список' : 'Scan boards')}</span>
                </button>
              </div>
            )}

            {/* Plain-language S3/PSRAM hint + target metadata */}
            <div
              className="pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
              style={{ borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
            >
              <span>
                {uk
                  ? 'Підказка: роль hub працює лише на ESP32-S3 з PSRAM (ESP32-C3 підтримує тільки node і repeater).'
                  : 'Hint: the hub role only runs on ESP32-S3 with PSRAM (ESP32-C3 supports node and repeater only).'}
              </span>
              <span className="font-mono tabular-nums">
                {target.mergedFile}
                {availableVersion ? ` · v${availableVersion}` : ''}
              </span>
            </div>

            {effectiveRole !== 'hub' && connectionMode === 'wifi_mqtt' && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  isDark
                    ? 'bg-amber-950/30 border-amber-700/50 text-amber-200'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                {uk
                  ? 'Зверніть увагу: в інтернет по MQTT виходить лише Хаб (hub). Нод (node) або репітер (repeater) передають дані на Хаб, а локальний Wi-Fi на ноді може працювати для перегляду поруч.'
                  : 'Note: only the Hub connects to cloud MQTT. Nodes and repeaters talk to the Hub over ESP-NOW, while local Wi-Fi on a node works for nearby monitoring.'}
              </div>
            )}
          </section>

          {/* Dynamic Wizard Card: shows ONLY current step / Поточний крок майстра */}
          <section className="jbd-card rounded-2xl p-5 sm:p-6 space-y-5">
            {/* Step Progress Strip (clickable step tabs) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b" style={{ borderColor: 'var(--border-card)' }}>
              <div className="flex flex-wrap items-center gap-1.5">
                {steps.map((st, idx) => {
                  const active = idx === clampedStepIndex;
                  const passed = idx < clampedStepIndex;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStepIndex(idx)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                        active
                          ? 'bg-cyan-600 text-white'
                          : passed
                          ? isDark
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : isDark
                          ? 'bg-slate-800/70 text-slate-300 hover:bg-slate-800'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {st.title}
                    </button>
                  );
                })}
              </div>
              <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {uk
                  ? `Крок ${clampedStepIndex + 1} з ${steps.length}`
                  : `Step ${clampedStepIndex + 1} of ${steps.length}`}
              </span>
            </div>

            {/* STEP CONTENT: BLE Diagram */}
            {currentStep?.id === 'ble_diagram' && (
              <div className="space-y-4">
                <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  {currentStep.title}
                </h2>
                <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {uk
                    ? 'У цьому режимі Wi-Fi та інтернет не потрібні: ви підключаєтесь напряму по Bluetooth до батареї або переглядаєте її з плати поруч. Наступний крок дозволить за потреби прошити плату по USB або відразу під’єднатися до батареї.'
                    : 'No Wi-Fi or internet is needed in this mode: you connect directly over Bluetooth to the battery or monitor it from a nearby board. Next, you can flash a board via USB if needed or connect straight to the battery.'}
                </p>
                <BoardTopologySvg
                  role={effectiveRole}
                  board={board}
                  connectionMode={connectionMode}
                  isDark={isDark}
                  uk={uk}
                />
              </div>
            )}

            {/* STEP CONTENT: Home Wi-Fi credentials */}
            {currentStep?.id === 'wifi_creds' && (
              <div className="space-y-4">
                <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  {currentStep.title}
                </h2>
                <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {uk
                    ? 'Плата має бути в тій самій домашній мережі (2,4 ГГц), що й телефон або комп’ютер. Ці дані знадобляться після прошивки, щоб плата сама під’єдналася до роутера.'
                    : 'The board must be on the same 2.4 GHz home network as your phone or computer. These credentials are sent to the board right after flashing so it joins your router.'}
                </p>

                <BoardTopologySvg
                  role={effectiveRole}
                  board={board}
                  connectionMode={connectionMode}
                  isDark={isDark}
                  uk={uk}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div className="space-y-1.5">
                    <label htmlFor="boards-wifi-ssid" className="block text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                      {uk ? 'Назва мережі Wi-Fi (SSID)' : 'Wi-Fi network name (SSID)'}
                    </label>
                    <input
                      id="boards-wifi-ssid"
                      type="text"
                      value={wifiSsid}
                      onChange={(e) => setWifiSsid(e.target.value)}
                      placeholder={uk ? 'Наприклад, Home_2.4G' : 'For example, Home_2.4G'}
                      className={inputClass}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="boards-wifi-pass" className="block text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                      {uk ? 'Пароль Wi-Fi' : 'Wi-Fi password'}
                    </label>
                    <div className="relative">
                      <input
                        id="boards-wifi-pass"
                        type={showWifiPass ? 'text' : 'password'}
                        value={wifiPass}
                        onChange={(e) => setWifiPass(e.target.value)}
                        placeholder="••••••••"
                        className={`${inputClass} pr-10`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowWifiPass((v) => !v)}
                        aria-label={uk ? 'Показати або сховати пароль' : 'Show or hide password'}
                        className="absolute right-2.5 top-2.5 p-1 opacity-70 hover:opacity-100 cursor-pointer"
                      >
                        {showWifiPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* STEP CONTENT: MQTT credentials (default port 8084) */}
            {currentStep?.id === 'mqtt_creds' && (
              <div className="space-y-4">
                <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  {currentStep.title}
                </h2>
                <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {uk
                    ? 'Це облікові дані вашого MQTT-брокера (адреса сервера, порт 8084 за замовчуванням, логін і пароль) для доступу до батарей через інтернет. Після заповнення натисніть «Перевірити MQTT», щоб переконатися, що сервер відповідає.'
                    : 'These are your MQTT broker credentials (server host, default port 8084, username, and password) for monitoring batteries over the internet. Click "Test MQTT" to confirm the server responds.'}
                </p>

                <EmqxSetupGuide isDark={isDark} compact />

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="sm:col-span-2 space-y-1">
                    <label htmlFor="boards-mqtt-host" className="block text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                      {uk ? 'Сервер MQTT (Host)' : 'MQTT server (Host)'}
                    </label>
                    <input
                      id="boards-mqtt-host"
                      type="text"
                      value={mqttHost}
                      onChange={(e) => {
                        setMqttHost(e.target.value);
                        setMqttSavedNotice(false);
                      }}
                      placeholder={DEFAULT_MQTT_HOST || 'your-broker.emqx.io'}
                      className={`${inputClass} font-mono text-xs`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="boards-mqtt-port" className="block text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                      {uk ? 'Порт сайту (WSS)' : 'Web port (WSS)'}
                    </label>
                    <input
                      id="boards-mqtt-port"
                      type="number"
                      value={mqttWsPort}
                      onChange={(e) => {
                        setMqttWsPort(e.target.value);
                        setMqttSavedNotice(false);
                      }}
                      placeholder="8084"
                      className={`${inputClass} font-mono text-xs tabular-nums`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="boards-mqtt-prefix" className="block text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                      {uk ? 'Префікс топіків' : 'Topic prefix'}
                    </label>
                    <input
                      id="boards-mqtt-prefix"
                      type="text"
                      value={mqttPrefix}
                      onChange={(e) => {
                        setMqttPrefix(e.target.value);
                        setMqttSavedNotice(false);
                      }}
                      placeholder={DEFAULT_MQTT_PREFIX || 'jbd/my-hub'}
                      className={`${inputClass} font-mono text-xs`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="boards-mqtt-user" className="block text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                      {uk ? 'Логін перегляду (для сайту)' : 'Viewer username (for website)'}
                    </label>
                    <input
                      id="boards-mqtt-user"
                      type="text"
                      value={mqttUser}
                      onChange={(e) => setMqttUser(e.target.value)}
                      placeholder={DEFAULT_MQTT_READONLY_USER || 'viewer_user'}
                      className={`${inputClass} font-mono text-xs`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="boards-mqtt-pass" className="block text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                      {uk ? 'Пароль перегляду (для сайту)' : 'Viewer password (for website)'}
                    </label>
                    <div className="relative">
                      <input
                        id="boards-mqtt-pass"
                        type={showMqttPass ? 'text' : 'password'}
                        value={mqttPass}
                        onChange={(e) => setMqttPass(e.target.value)}
                        placeholder="••••••••"
                        className={`${inputClass} font-mono text-xs pr-10`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowMqttPass((v) => !v)}
                        aria-label={uk ? 'Показати або сховати пароль' : 'Show or hide password'}
                        className="absolute right-2.5 top-2.5 p-1 opacity-70 hover:opacity-100 cursor-pointer"
                      >
                        {showMqttPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Hub TLS credentials when flashing a new hub */}
                {actionMode === 'new' && effectiveRole === 'hub' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t" style={{ borderColor: 'var(--border-card)' }}>
                    <div className="space-y-1">
                      <label htmlFor="boards-mqtt-hub-user" className="block text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                        {uk ? 'Логін плати хаба' : 'Hub board username'}
                      </label>
                      <input
                        id="boards-mqtt-hub-user"
                        type="text"
                        value={mqttHubUser}
                        onChange={(e) => setMqttHubUser(e.target.value)}
                        placeholder="hub_user"
                        className={`${inputClass} font-mono text-xs`}
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="boards-mqtt-hub-pass" className="block text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                        {uk ? 'Пароль плати хаба' : 'Hub board password'}
                      </label>
                      <div className="relative">
                        <input
                          id="boards-mqtt-hub-pass"
                          type={showHubPass ? 'text' : 'password'}
                          value={mqttHubPass}
                          onChange={(e) => setMqttHubPass(e.target.value)}
                          placeholder="••••••••"
                          className={`${inputClass} font-mono text-xs pr-10`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowHubPass((v) => !v)}
                          aria-label={uk ? 'Показати або сховати пароль хаба' : 'Show or hide hub password'}
                          className="absolute right-2.5 top-2.5 p-1 opacity-70 hover:opacity-100 cursor-pointer"
                        >
                          {showHubPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="boards-mqtt-tls-port" className="block text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                        {uk ? 'Порт плати (TLS)' : 'Board TLS port'}
                      </label>
                      <input
                        id="boards-mqtt-tls-port"
                        type="number"
                        value={mqttTlsPort}
                        onChange={(e) => setMqttTlsPort(e.target.value)}
                        placeholder="8883"
                        className={`${inputClass} font-mono text-xs tabular-nums`}
                      />
                    </div>
                  </div>
                )}

                {sanitizeMqttHost(mqttHost) && (
                  <p className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {buildMqttWssUrl(
                      sanitizeMqttHost(mqttHost),
                      Number(mqttWsPort) || 8084
                    )}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={mqttTestState === 'checking'}
                    onClick={() => handleSaveAndTestMqtt(true)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 ${mqttTestState === 'checking' ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>
                      {mqttTestState === 'checking'
                        ? uk ? 'Перевірка MQTT…' : 'Testing MQTT…'
                        : uk ? 'Зберегти й перевірити MQTT' : 'Save & test MQTT'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => mqttCloudService.openControlAuthModal()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {mqttCloudService.ctrlState === 'connected' ? (
                      <Unlock className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Lock className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>{uk ? 'Вхід керування' : 'Control sign-in'}</span>
                  </button>

                  {mqttSavedNotice && mqttTestState === 'idle' && (
                    <span className="text-xs font-semibold text-emerald-500">
                      {uk ? 'Збережено' : 'Saved'}
                    </span>
                  )}
                </div>

                {mqttTestState !== 'idle' && mqttTestDetail && (
                  <div
                    className={`rounded-xl border p-3 text-xs font-semibold flex items-start gap-2 ${
                      mqttTestState === 'ok' || mqttTestState === 'offline'
                        ? isDark
                          ? 'bg-emerald-950/35 border-emerald-700/50 text-emerald-200'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : mqttTestState === 'fail'
                        ? isDark
                          ? 'bg-rose-950/35 border-rose-700/50 text-rose-200'
                          : 'bg-rose-50 border-rose-200 text-rose-900'
                        : isDark
                        ? 'bg-slate-900 border-slate-700 text-slate-300'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    {mqttTestState === 'fail' ? (
                      <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <span>{mqttTestDetail}</span>
                  </div>
                )}
              </div>
            )}

            {/* STEP CONTENT: USB Flash & Provisioning (New board) */}
            {currentStep?.id === 'flash_action' && (
              <div className="space-y-4">
                <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  {currentStep.title}
                </h2>
                <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {uk
                    ? 'Підключіть плату ESP32 USB-кабелем до комп’ютера і натисніть кнопку прошивки. Перед перезаписом з’явиться вікно підтвердження.'
                    : 'Connect the ESP32 board to your computer using a USB data cable and press Flash. You will be asked to confirm before overwriting the board.'}
                </p>

                {/* Target image readiness */}
                <div
                  className="rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  style={{ borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-card-alt)' }}
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    {availability === 'checking' && <Loader2 className="w-4 h-4 animate-spin text-cyan-500" aria-hidden="true" />}
                    {availability === 'ready' && <CheckCircle2 className="w-4 h-4 text-emerald-500" aria-hidden="true" />}
                    {availability === 'unavailable' && <AlertTriangle className="w-4 h-4 text-amber-500" aria-hidden="true" />}
                    <span className="font-bold" style={{ color: 'var(--text-primary)' }}>
                      {availability === 'checking'
                        ? tFlash.fileChecking
                        : availability === 'ready'
                        ? tFlash.fileReady
                        : tFlash.fileUnavailable}
                    </span>
                    <span className="font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {customFile ? customFile.name : target.mergedFile}
                      {availableVersion && !customFile ? ` · v${availableVersion}` : ''}
                      {availableSizeBytes && !customFile
                        ? ` · ${(availableSizeBytes / 1024 / 1024).toFixed(2)} MB`
                        : ''}
                    </span>
                  </div>
                  {availability === 'unavailable' && (
                    <a
                      href={GITHUB_RELEASES_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-cyan-500 font-bold hover:underline"
                    >
                      <span>{tFlash.githubReleasesLink}</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>

                {!webSerialSupported && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400 font-semibold">
                    {tFlash.usbWarningBrowserUnsupported}
                  </div>
                )}

                {/* Main Launch Flash Button (opens confirmation first!) */}
                <button
                  type="button"
                  disabled={!webSerialSupported || isFlashing}
                  onClick={() => setConfirmOverwrite({ open: true, kind: 'usb_flash' })}
                  className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm sm:text-base font-extrabold flex items-center justify-center gap-2.5 cursor-pointer transition-colors"
                >
                  {isFlashing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Zap className="w-5 h-5" />}
                  <span>
                    {isDownloading
                      ? `${tFlash.flashingDownloading} ${downloadProgress.percent ?? ''}%`
                      : isFlashing
                      ? `${tFlash.flashingWriting} ${flashState.percent}%`
                      : uk
                      ? 'Запустити прошивку по USB'
                      : 'Start USB flashing'}
                  </span>
                </button>

                {/* Progress bar */}
                {(isFlashing || flashState.status === 'done') && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold tabular-nums">
                      <span style={{ color: 'var(--text-primary)' }}>
                        {flashState.status === 'done'
                          ? tFlash.flashDoneTitle
                          : isDownloading
                          ? tFlash.flashingDownloading
                          : tFlash.flashingWriting}
                      </span>
                      <span className="font-mono text-cyan-500">
                        {isDownloading
                          ? downloadProgress.percent !== null
                            ? `${downloadProgress.percent}%`
                            : '…'
                          : `${flashState.percent}%`}
                      </span>
                    </div>
                    <div className={`w-full h-2.5 rounded-full overflow-hidden ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`}>
                      <div
                        className={`h-full transition-all duration-150 ${
                          flashState.status === 'done' ? 'bg-emerald-500' : 'bg-cyan-500'
                        }`}
                        style={{
                          width: `${
                            isDownloading
                              ? downloadProgress.percent ?? 50
                              : flashState.percent
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Verification checklist */}
                {flashState.verificationReport && (
                  <div
                    className="rounded-xl border p-3.5 space-y-1.5 text-xs"
                    style={{ borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-card-alt)' }}
                  >
                    <div className="font-bold">{tFlash.verifyChecklistTitle}</div>
                    <ul className="space-y-1">
                      {[
                        { label: tFlash.verifyChipMatch, status: flashState.verificationReport.chipMatch },
                        { label: tFlash.verifyWriteImage, status: flashState.verificationReport.writeImage },
                        { label: tFlash.verifyMd5Match, status: flashState.verificationReport.md5Match },
                        { label: tFlash.verifyBoardBooted, status: flashState.verificationReport.boardBooted },
                        { label: tFlash.verifyRoleVersionMatch, status: flashState.verificationReport.roleVersionMatch },
                      ].map((item, idx) => (
                        <li key={idx} className="flex items-center gap-2">
                          {renderCheckIcon(item.status)}
                          <span>{item.label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {flashUiError && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400 font-semibold">
                    {flashUiError}
                  </div>
                )}

                {/* Provision Wi-Fi/MQTT onto board when in wifi or wifi_mqtt mode */}
                {(connectionMode === 'wifi' || connectionMode === 'wifi_mqtt') && (
                  <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--border-card)' }}>
                    <div className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                      {effectiveRole === 'repeater'
                        ? uk
                          ? 'Для репітера: після прошивки відкрийте тимчасову точку JBD-Repeater-Setup (пароль 12345678) на 192.168.4.1.'
                          : 'For Repeater: after flashing, join the temporary AP JBD-Repeater-Setup (password 12345678) at 192.168.4.1.'
                        : uk
                        ? 'Передати введені налаштування Wi-Fi (та MQTT) на плату:'
                        : 'Send entered Wi-Fi (and MQTT) settings to the board:'}
                    </div>
                    {effectiveRole !== 'repeater' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!webSerialSupported || !wifiSsid.trim()}
                          onClick={handleProvisionUsb}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Usb className="w-4 h-4" aria-hidden="true" />
                          <span>{uk ? 'Надіслати по USB' : 'Send via USB'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!isWebBluetoothSupported() || !wifiSsid.trim()}
                          onClick={handleProvisionBle}
                          className="min-h-[44px] px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
                          style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                        >
                          <Bluetooth className="w-4 h-4 text-cyan-500" aria-hidden="true" />
                          <span>{uk ? 'Надіслати по Bluetooth' : 'Send via BLE'}</span>
                        </button>
                      </div>
                    )}
                    {provStage !== 'idle' && (
                      <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                        {provStage === 'done' && provResult?.ip
                          ? uk
                            ? `Налаштування записано (${provTransport.toUpperCase()}). IP плати: ${provResult.ip}${provPong?.version ? ` · v${provPong.version}` : ''}`
                            : `Settings saved (${provTransport.toUpperCase()}). Board IP: ${provResult.ip}`
                          : provError
                          ? provError
                          : uk
                          ? `Стан передачі: ${provStage}`
                          : `Provisioning status: ${provStage}`}
                      </div>
                    )}
                  </div>
                )}

                {/* Collapsible Advanced USB Options */}
                <div className="pt-2 border-t" style={{ borderColor: 'var(--border-card)' }}>
                  <button
                    type="button"
                    onClick={() => setAdvancedOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {advancedOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    <span>{tFlash.advancedToggle}</span>
                  </button>
                  {advancedOpen && (
                    <div className="mt-3 space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".bin"
                          onChange={handleLocalFileChange}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-cyan-500" aria-hidden="true" />
                          <span>{tFlash.pickLocalBtn}</span>
                        </button>
                        {customFile && (
                          <button
                            type="button"
                            onClick={() => {
                              setCustomFile(null);
                              setFlashAddress(0x0);
                            }}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{tFlash.resetToGithubBtn}</span>
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <select
                          value={flashAddress}
                          onChange={(e) => setFlashAddress(Number(e.target.value) as 0x0 | 0x10000)}
                          className={selectClass}
                        >
                          <option value={0x0}>{tFlash.addressMerged}</option>
                          <option value={0x10000}>{tFlash.addressApp}</option>
                        </select>
                        <select
                          value={baudrate}
                          onChange={(e) => setBaudrate(Number(e.target.value) as 921600 | 460800 | 115200)}
                          className={selectClass}
                        >
                          <option value={921600}>{tFlash.baudFast}</option>
                          <option value={460800}>{tFlash.baudStable}</option>
                          <option value={115200}>{tFlash.baudMaxStable}</option>
                        </select>
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={eraseAll}
                          onChange={(e) => setEraseAll(e.target.checked)}
                          className="w-4 h-4 accent-cyan-600"
                        />
                        <span>{tFlash.eraseAllLabel}</span>
                      </label>

                      {flashLogs.length > 0 && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                            <span className="inline-flex items-center gap-1">
                              <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{tFlash.logLabel}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => espWebFlasher.clearLogs()}
                              className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                              <span>{tFlash.clearLog}</span>
                            </button>
                          </div>
                          <pre className="h-36 overflow-y-auto rounded-xl bg-slate-950 text-slate-200 p-2.5 text-[11px] font-mono whitespace-pre-wrap break-all">
                            {flashLogs.join('\n')}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* STEP CONTENT: Direct Bluetooth battery connection */}
            {currentStep?.id === 'ble_connect' && (
              <div className="space-y-4">
                <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  {currentStep.title}
                </h2>
                <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {uk
                    ? 'Підійдіть на 3–5 метрів до батареї з увімкненим Bluetooth і натисніть кнопку нижче. Якщо відкриється список пристроїв, оберіть вашу JBD BMS.'
                    : 'Stand within 3–5 meters of the battery with Bluetooth enabled and press the button below. Pick your JBD BMS from the browser popup.'}
                </p>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={bleConnecting}
                    onClick={async () => {
                      setBleConnecting(true);
                      setBleError(null);
                      try {
                        await bleManager.connectRealDevice();
                      } catch (e: any) {
                        setBleError(e?.message || String(e));
                      } finally {
                        setBleConnecting(false);
                      }
                    }}
                    className="min-h-[48px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {bleConnecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bluetooth className="w-4 h-4" />}
                    <span>
                      {bleManager.connectionState === 'connected' && !bleManager.isSimulationMode
                        ? uk ? 'Bluetooth підключено' : 'Bluetooth connected'
                        : uk ? 'Підключитися по Bluetooth' : 'Connect via Bluetooth'}
                    </span>
                  </button>
                </div>

                {bleError && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400 font-semibold">
                    {bleError}
                  </div>
                )}
              </div>
            )}

            {/* STEP CONTENT: Wi-Fi connection test */}
            {currentStep?.id === 'wifi_test' && (
              <div className="space-y-4">
                <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  {currentStep.title}
                </h2>
                <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {uk
                    ? 'Плата має бути в тій самій мережі, що й телефон або комп’ютер. Натисніть «Перевірити зв’язок», щоб сайт під’єднався до плати.'
                    : 'The board must be on the same network as your phone or computer. Click "Test connection" to check if the website can reach the board.'}
                </p>

                <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="flex-1 space-y-1.5">
                    <label htmlFor="boards-ip-input" className="block text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                      {uk ? 'IP-адреса плати у Wi-Fi' : 'Board Wi-Fi IP address'}
                    </label>
                    <input
                      id="boards-ip-input"
                      type="text"
                      value={boardIp}
                      onChange={(e) => {
                        setBoardIp(e.target.value);
                        setWifiTestState('idle');
                      }}
                      placeholder="192.168.1.100"
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={wifiTestState === 'checking'}
                    onClick={handleTestWifiBoard}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
                  >
                    {wifiTestState === 'checking' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Wifi className="w-4 h-4" />
                    )}
                    <span>{uk ? 'Перевірити зв’язок' : 'Test connection'}</span>
                  </button>
                  <a
                    href={boardUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
                    style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                  >
                    <ExternalLink className="w-4 h-4 text-cyan-500" aria-hidden="true" />
                    <span>{uk ? 'Веб-інтерфейс' : 'Web UI'}</span>
                  </a>
                </div>

                {wifiTestState === 'ok' && (
                  <div
                    className={`rounded-xl border p-3.5 text-xs font-semibold flex items-start gap-2 ${
                      isDark
                        ? 'bg-emerald-950/35 border-emerald-700/50 text-emerald-200'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{wifiTestDetail}</span>
                  </div>
                )}

                {wifiTestState === 'fail' && (
                  <div
                    className={`rounded-xl border p-3.5 text-xs font-semibold flex items-start gap-2 ${
                      isDark
                        ? 'bg-rose-950/35 border-rose-700/50 text-rose-200'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      {wifiTestDetail ||
                        (uk
                          ? 'Перевірте, чи плата під живленням і чи правильний пароль.'
                          : 'Check that the board is powered on and the password is correct.')}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* STEP CONTENT: Update Existing Board (OTA or USB) */}
            {currentStep?.id === 'update_action' && (
              <div className="space-y-4">
                <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  {currentStep.title}
                </h2>
                <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {uk
                    ? 'Перевірте вибрану плату та версію прошивки, після чого запустіть оновлення. Перед перезаписом плати система запитає підтвердження.'
                    : 'Review the selected board and firmware version, then start the update. You will be asked to confirm before overwriting the board.'}
                </p>

                <LegacyMqttBanner />
                <HubOtaStatusBanner />

                {selectedDiscoveredBoard && (
                  <div
                    className="rounded-xl border p-4 space-y-2 text-xs"
                    style={{ borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-card-alt)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                        {selectedDiscoveredBoard.label}
                      </span>
                      <span className="font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {selectedDiscoveredBoard.currentVersion !== 'unknown'
                          ? `v${selectedDiscoveredBoard.currentVersion}`
                          : uk ? 'версія невідома' : 'unknown'}
                        {selectedDiscoveredBoard.latestVersion !== '—'
                          ? ` → v${selectedDiscoveredBoard.latestVersion}`
                          : ''}
                      </span>
                    </div>
                    {(() => {
                      const entry = manifest?.images?.[target.key];
                      const notes = resolveLocalizedNotes(entry, lang);
                      if (!notes.text) return null;
                      return (
                        <p style={{ color: 'var(--text-muted)' }}>{notes.text}</p>
                      );
                    })()}
                  </div>
                )}

                {hubOtaNotice && (
                  <div className="rounded-xl border p-3 text-xs font-semibold" style={{ borderColor: 'var(--border-card)' }}>
                    {hubOtaNotice}
                  </div>
                )}

                {/* Action buttons depending on role & connection mode */}
                <div className="flex flex-wrap items-center gap-3">
                  {effectiveRole === 'hub' && connectionMode === 'wifi_mqtt' && (
                    <button
                      type="button"
                      onClick={() => setConfirmOverwrite({ open: true, kind: 'hub_mqtt_ota' })}
                      className="min-h-[46px] px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Cloud className="w-4 h-4" aria-hidden="true" />
                      <span>{uk ? 'Оновити Хаб через MQTT' : 'Update Hub via MQTT'}</span>
                    </button>
                  )}

                  <a
                    href={otaAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[46px] px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center gap-2"
                    style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                  >
                    <Download className="w-4 h-4 text-cyan-500" aria-hidden="true" />
                    <span>
                      {uk
                        ? `Завантажити ${target.appFile} (для Wi-Fi OTA)`
                        : `Download ${target.appFile} (for Wi-Fi OTA)`}
                    </span>
                  </a>

                  <button
                    type="button"
                    disabled={!webSerialSupported || isFlashing}
                    onClick={() => setConfirmOverwrite({ open: true, kind: 'usb_flash' })}
                    className="min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-700 hover:bg-slate-600 disabled:opacity-45 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Usb className="w-4 h-4" aria-hidden="true" />
                    <span>{uk ? 'Прошити через USB-кабель' : 'Flash via USB cable'}</span>
                  </button>
                </div>

                {/* Node batch/single OTA section when updating a node */}
                {effectiveRole === 'node' && (
                  <div className="pt-3 border-t" style={{ borderColor: 'var(--border-card)' }}>
                    <NodesOtaTab
                      isDark={isDark}
                      manifest={manifest}
                      onNavigateToMqtt={() => {
                        setConnectionMode('wifi_mqtt');
                        setStepIndex(1);
                      }}
                    />
                  </div>
                )}

                {flashUiError && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400 font-semibold">
                    {flashUiError}
                  </div>
                )}
              </div>
            )}

            {/* Step Navigation Footer: Back & Next */}
            <div className="pt-4 border-t flex items-center justify-between gap-3" style={{ borderColor: 'var(--border-card)' }}>
              <button
                type="button"
                disabled={clampedStepIndex === 0}
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="min-h-[44px] px-4 py-2 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>{uk ? 'Назад' : 'Back'}</span>
              </button>

              {clampedStepIndex < steps.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.min(steps.length - 1, i + 1))}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>{uk ? 'Далі' : 'Next'}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <span className="text-xs font-semibold inline-flex items-center gap-1.5 text-emerald-500">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>{uk ? 'Останній крок' : 'Final step'}</span>
                </span>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Mandatory Overwrite Confirmation Dialog / Підтвердження перед перезаписом плати */}
      {confirmOverwrite.open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="boards-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
        >
          <div
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-xl ${
              isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1.5">
                <h3 id="boards-confirm-title" className="text-base font-extrabold">
                  {uk
                    ? 'Ви впевнені? Плата буде перезаписана'
                    : 'Are you sure? The board will be overwritten'}
                </h3>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {uk
                    ? `Буде записано прошивку для ${effectiveRole.toUpperCase()} (${board.toUpperCase()}, ${fwLang}). Не від’єднуйте живлення під час запису.`
                    : `Firmware for ${effectiveRole.toUpperCase()} (${board.toUpperCase()}, ${fwLang}) will be written. Do not disconnect power during flashing.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOverwrite({ open: false, kind: 'usb_flash' })}
                className="min-h-[44px] px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer"
                style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
              >
                {uk ? 'Скасувати' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmOverwrite.kind === 'hub_mqtt_ota') executeHubMqttOta();
                  else executeUsbFlash();
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowUpCircle className="w-4 h-4" aria-hidden="true" />
                <span>{uk ? 'Так, перезаписати' : 'Yes, overwrite board'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
