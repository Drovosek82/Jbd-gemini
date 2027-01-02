import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpCircle,
  Bluetooth,
  Check,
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
  Monitor,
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
  FirmwareTargetConfig,
  FlashState,
  GITHUB_RELEASES_URL,
  UsbChipDetection,
  VerificationCheckStatus,
  detectBoardFromPortInfo,
  espWebFlasher,
  getFirmwareTarget,
  getGitHubReleaseAppUrl,
  isSerialOpenPortError,
  isWebSerialSupported,
} from '../lib/espWebFlasher';
import {
  DeviceFirmwareStatus,
  compareVersions,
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
import { Esp32DisplayWiringDiagram } from './Esp32DisplayWiringDiagram';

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
  | 'action'
  | 'board'
  | 'connection'
  | 'ble_diagram'
  | 'wifi_creds'
  | 'mqtt_creds'
  | 'repeater_info'
  | 'display'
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

function loadLastFlashConfig(fallbackLang: FirmwareLang): {
  role: FirmwareRole;
  board: FirmwareBoard;
  fwLang: FirmwareLang;
} {
  const raw = safeGetItem(LS_KEYS.LAST_FLASH_CONFIG);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<{
        role: string;
        board: string;
        fwLang: string;
        lang: string;
      }>;
      const b: FirmwareBoard =
        parsed.board === 'c3' ? 'c3' : parsed.board === 's3' ? 's3' : loadSavedBoard();
      const rawRole = parsed.role;
      const r: FirmwareRole =
        rawRole === 'hub' || rawRole === 'node' || rawRole === 'repeater'
          ? rawRole
          : loadSavedRole();
      const rawLang = parsed.fwLang ?? parsed.lang;
      const l: FirmwareLang =
        rawLang === 'uk' || rawLang === 'en' ? rawLang : loadSavedFwLang(fallbackLang);
      return {
        board: b,
        role: b === 'c3' && r === 'hub' ? 'node' : r,
        fwLang: l,
      };
    } catch {
      // Fall through to legacy individual keys
    }
  }
  const b = loadSavedBoard();
  const r = loadSavedRole();
  return {
    board: b,
    role: b === 'c3' && r === 'hub' ? 'node' : r,
    fwLang: loadSavedFwLang(fallbackLang),
  };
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

/* ---------- Inline Graphic SVG Illustrations (light/dark aware) ---------- */

const ActionModeSvg: React.FC<{ mode: BoardActionMode; isDark: boolean }> = ({ mode, isDark }) => {
  const stroke = isDark ? '#94a3b8' : '#475569';
  const fill = isDark ? '#0f172a' : '#f8fafc';
  const ac = mode === 'new' ? (isDark ? '#22d3ee' : '#0284c7') : (isDark ? '#34d399' : '#059669');

  if (mode === 'new') {
    return (
      <svg viewBox="0 0 220 84" className="w-full h-20" aria-hidden="true">
        <rect x="14" y="18" width="54" height="44" rx="6" fill={fill} stroke={stroke} strokeWidth="1.6" />
        <line x1="22" y1="62" x2="60" y2="62" stroke={ac} strokeWidth="2.5" strokeLinecap="round" />
        <rect x="24" y="26" width="34" height="24" rx="2" fill={isDark ? '#1e293b' : '#e2e8f0'} />
        <path d="M68 40 H102" stroke={ac} strokeWidth="2.4" strokeLinecap="round" />
        <rect x="102" y="34" width="16" height="12" rx="2" fill={ac} />
        <rect x="122" y="16" width="84" height="52" rx="9" fill={fill} stroke={ac} strokeWidth="2" />
        <rect x="140" y="28" width="38" height="28" rx="4" fill={isDark ? '#1e293b' : '#e2e8f0'} stroke={stroke} strokeWidth="1.2" />
        <text x="159" y="46" textAnchor="middle" fontSize="9" fontWeight="800" fill={ac}>ESP</text>
        <path d="M188 26 V58" stroke={stroke} strokeWidth="1.6" strokeDasharray="3 3" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 220 84" className="w-full h-20" aria-hidden="true">
      <rect x="16" y="18" width="66" height="48" rx="8" fill={fill} stroke={stroke} strokeWidth="1.6" />
      <text x="49" y="40" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={stroke}>v1.0</text>
      <text x="49" y="54" textAnchor="middle" fontSize="8.5" fill={stroke} opacity="0.7">ESP32</text>
      <path d="M88 42 H132" stroke={ac} strokeWidth="2.4" strokeLinecap="round" strokeDasharray="4 4" />
      <path d="M124 35 L133 42 L124 49" fill="none" stroke={ac} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="138" y="18" width="66" height="48" rx="8" fill={fill} stroke={ac} strokeWidth="2" />
      <text x="171" y="40" textAnchor="middle" fontSize="10" fontWeight="800" fill={ac}>v2.x</text>
      <text x="171" y="54" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={ac}>OTA</text>
    </svg>
  );
};

const RoleCardSvg: React.FC<{ role: FirmwareRole; isDark: boolean }> = ({ role, isDark }) => {
  const stroke = isDark ? '#94a3b8' : '#475569';
  const fill = isDark ? '#0f172a' : '#f8fafc';
  const ac = isDark ? '#22d3ee' : '#0284c7';
  const em = isDark ? '#34d399' : '#059669';
  const vi = isDark ? '#a78bfa' : '#7c3aed';

  if (role === 'hub') {
    return (
      <svg viewBox="0 0 210 74" className="w-full h-16" aria-hidden="true">
        <rect x="6" y="18" width="48" height="38" rx="7" fill={fill} stroke={stroke} strokeWidth="1.5" />
        <text x="30" y="41" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={stroke}>BMS</text>
        <line x1="54" y1="37" x2="76" y2="37" stroke={em} strokeWidth="2" strokeDasharray="3 3" />
        <rect x="76" y="12" width="58" height="50" rx="9" fill={fill} stroke={ac} strokeWidth="2.1" />
        <text x="105" y="36" textAnchor="middle" fontSize="11" fontWeight="800" fill={ac}>HUB</text>
        <text x="105" y="50" textAnchor="middle" fontSize="9" fill={stroke}>#1</text>
        <line x1="134" y1="37" x2="156" y2="37" stroke={ac} strokeWidth="2" />
        <rect x="156" y="18" width="48" height="38" rx="7" fill={fill} stroke={em} strokeWidth="1.5" />
        <text x="180" y="36" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={em}>Wi-Fi</text>
        <text x="180" y="48" textAnchor="middle" fontSize="8" fill={stroke}>MQTT</text>
      </svg>
    );
  }
  if (role === 'node') {
    return (
      <svg viewBox="0 0 210 74" className="w-full h-16" aria-hidden="true">
        <rect x="6" y="18" width="48" height="38" rx="7" fill={fill} stroke={stroke} strokeWidth="1.5" />
        <text x="30" y="41" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={stroke}>BMS</text>
        <line x1="54" y1="37" x2="76" y2="37" stroke={em} strokeWidth="2" strokeDasharray="3 3" />
        <rect x="76" y="12" width="58" height="50" rx="9" fill={fill} stroke={em} strokeWidth="2.1" />
        <text x="105" y="36" textAnchor="middle" fontSize="10.5" fontWeight="800" fill={em}>NODE</text>
        <text x="105" y="50" textAnchor="middle" fontSize="9" fill={stroke}>#2–10</text>
        <line x1="134" y1="37" x2="156" y2="37" stroke={ac} strokeWidth="2" strokeDasharray="4 3" />
        <rect x="156" y="18" width="48" height="38" rx="7" fill={fill} stroke={ac} strokeWidth="1.5" />
        <text x="180" y="41" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={ac}>HUB</text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 210 74" className="w-full h-16" aria-hidden="true">
      <rect x="6" y="18" width="48" height="38" rx="7" fill={fill} stroke={em} strokeWidth="1.5" />
      <text x="30" y="41" textAnchor="middle" fontSize="9" fontWeight="700" fill={em}>NODE</text>
      <line x1="54" y1="37" x2="76" y2="37" stroke={vi} strokeWidth="2" strokeDasharray="4 3" />
      <rect x="76" y="12" width="58" height="50" rx="9" fill={fill} stroke={vi} strokeWidth="2.1" />
      <text x="105" y="35" textAnchor="middle" fontSize="9.5" fontWeight="800" fill={vi}>RELAY</text>
      <text x="105" y="49" textAnchor="middle" fontSize="8" fill={stroke}>ESP-NOW</text>
      <line x1="134" y1="37" x2="156" y2="37" stroke={vi} strokeWidth="2" strokeDasharray="4 3" />
      <rect x="156" y="18" width="48" height="38" rx="7" fill={fill} stroke={ac} strokeWidth="1.5" />
      <text x="180" y="41" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={ac}>HUB</text>
    </svg>
  );
};

const ChipModelSvg: React.FC<{ model: FirmwareBoard; isDark: boolean }> = ({ model, isDark }) => {
  const stroke = isDark ? '#94a3b8' : '#475569';
  const pcb = isDark ? '#0f172a' : '#f1f5f9';
  const ac = model === 's3' ? (isDark ? '#22d3ee' : '#0284c7') : (isDark ? '#34d399' : '#059669');
  if (model === 's3') {
    return (
      <svg viewBox="0 0 180 68" className="w-full h-14" aria-hidden="true">
        <rect x="18" y="10" width="144" height="48" rx="8" fill={pcb} stroke={ac} strokeWidth="1.8" />
        {/* Pins */}
        {[34, 48, 62, 76, 90, 104, 118, 132, 146].map((x) => (
          <React.Fragment key={x}>
            <line x1={x} y1="4" x2={x} y2="10" stroke={stroke} strokeWidth="2" />
            <line x1={x} y1="58" x2={x} y2="64" stroke={stroke} strokeWidth="2" />
          </React.Fragment>
        ))}
        <rect x="34" y="20" width="50" height="28" rx="4" fill={isDark ? '#1e293b' : '#ffffff'} stroke={ac} strokeWidth="1.3" />
        <text x="59" y="37" textAnchor="middle" fontSize="9" fontWeight="800" fill={ac}>S3</text>
        <rect x="92" y="22" width="38" height="24" rx="3" fill={isDark ? '#164e63' : '#e0f2fe'} stroke={ac} strokeWidth="1.2" />
        <text x="111" y="37" textAnchor="middle" fontSize="7.5" fontWeight="800" fill={ac}>PSRAM</text>
        <rect x="140" y="24" width="12" height="20" rx="2" fill={stroke} opacity="0.5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 180 68" className="w-full h-14" aria-hidden="true">
      <rect x="44" y="14" width="92" height="40" rx="7" fill={pcb} stroke={ac} strokeWidth="1.8" />
      {[58, 72, 86, 100, 114].map((x) => (
        <React.Fragment key={x}>
          <line x1={x} y1="8" x2={x} y2="14" stroke={stroke} strokeWidth="2" />
          <line x1={x} y1="54" x2={x} y2="60" stroke={stroke} strokeWidth="2" />
        </React.Fragment>
      ))}
      <rect x="64" y="22" width="38" height="24" rx="4" fill={isDark ? '#1e293b' : '#ffffff'} stroke={ac} strokeWidth="1.3" />
      <text x="83" y="37" textAnchor="middle" fontSize="9" fontWeight="800" fill={ac}>C3</text>
      <path d="M112 24 H122 V44 H112" fill="none" stroke={stroke} strokeWidth="1.6" />
    </svg>
  );
};

const ConnectionModeSvg: React.FC<{ mode: BoardConnectionMode; isDark: boolean }> = ({ mode, isDark }) => {
  const stroke = isDark ? '#94a3b8' : '#475569';
  const fill = isDark ? '#0f172a' : '#f8fafc';
  const em = isDark ? '#34d399' : '#059669';
  const cy = isDark ? '#22d3ee' : '#0284c7';
  const am = isDark ? '#fbbf24' : '#d97706';

  if (mode === 'ble') {
    return (
      <svg viewBox="0 0 210 74" className="w-full h-16" aria-hidden="true">
        <rect x="14" y="18" width="58" height="38" rx="8" fill={fill} stroke={em} strokeWidth="1.8" />
        <text x="43" y="41" textAnchor="middle" fontSize="10" fontWeight="800" fill={em}>BMS</text>
        <path d="M76 37 H134" stroke={em} strokeWidth="2" strokeDasharray="3 4" />
        <text x="105" y="28" textAnchor="middle" fontSize="9" fontWeight="700" fill={em}>BLE</text>
        <rect x="138" y="16" width="58" height="42" rx="8" fill={fill} stroke={stroke} strokeWidth="1.6" />
        <text x="167" y="41" textAnchor="middle" fontSize="9" fontWeight="700" fill={stroke}>Phone</text>
      </svg>
    );
  }
  if (mode === 'wifi') {
    return (
      <svg viewBox="0 0 210 74" className="w-full h-16" aria-hidden="true">
        <rect x="8" y="18" width="48" height="38" rx="7" fill={fill} stroke={cy} strokeWidth="1.8" />
        <text x="32" y="41" textAnchor="middle" fontSize="9" fontWeight="800" fill={cy}>ESP32</text>
        <line x1="56" y1="37" x2="80" y2="37" stroke={cy} strokeWidth="2" />
        <rect x="80" y="18" width="50" height="38" rx="7" fill={fill} stroke={cy} strokeWidth="1.8" />
        <text x="105" y="36" textAnchor="middle" fontSize="8.5" fontWeight="800" fill={cy}>Wi-Fi</text>
        <text x="105" y="48" textAnchor="middle" fontSize="7.5" fill={stroke}>2.4G</text>
        <line x1="130" y1="37" x2="154" y2="37" stroke={stroke} strokeWidth="2" />
        <rect x="154" y="18" width="48" height="38" rx="7" fill={fill} stroke={stroke} strokeWidth="1.6" />
        <text x="178" y="41" textAnchor="middle" fontSize="9" fontWeight="700" fill={stroke}>LAN</text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 210 74" className="w-full h-16" aria-hidden="true">
      <rect x="6" y="18" width="46" height="38" rx="7" fill={fill} stroke={cy} strokeWidth="1.8" />
      <text x="29" y="41" textAnchor="middle" fontSize="9" fontWeight="800" fill={cy}>HUB</text>
      <line x1="52" y1="37" x2="72" y2="37" stroke={cy} strokeWidth="2" />
      <rect x="72" y="18" width="46" height="38" rx="7" fill={fill} stroke={stroke} strokeWidth="1.5" />
      <text x="95" y="41" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={stroke}>Wi-Fi</text>
      <line x1="118" y1="37" x2="138" y2="37" stroke={am} strokeWidth="2" strokeDasharray="3 3" />
      <rect x="138" y="14" width="66" height="46" rx="10" fill={fill} stroke={am} strokeWidth="2" />
      <text x="171" y="36" textAnchor="middle" fontSize="9.5" fontWeight="800" fill={am}>MQTT</text>
      <text x="171" y="49" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={stroke}>:8084</text>
    </svg>
  );
};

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
    role === 'hub' ? 'HUB (#1)' : role === 'node' ? 'NODE (#2–10)' : 'REPEATER';
  const modelLabel = board === 's3' ? 'ESP32-S3' : 'ESP32-C3';

  return (
    <svg
      viewBox="0 0 560 108"
      className="w-full max-w-2xl mx-auto h-24 sm:h-28"
      role="img"
      aria-label={
        uk
          ? `Схема: ${roleLabel} (${modelLabel}), режим ${connectionMode}`
          : `Diagram: ${roleLabel} (${modelLabel}), mode ${connectionMode}`
      }
    >
      <rect x="12" y="22" width="106" height="64" rx="10" fill={cardFill} stroke={stroke} strokeWidth="1.6" />
      <text x="65" y="49" textAnchor="middle" fontSize="12" fontWeight="700" fill={stroke}>
        {role === 'repeater' ? (uk ? 'Вузол' : 'Node') : 'JBD BMS'}
      </text>
      <text x="65" y="68" textAnchor="middle" fontSize="10" fill={stroke} opacity="0.8">
        {role === 'hub'
          ? uk ? 'Батарея #1' : 'Battery #1'
          : role === 'node'
          ? uk ? 'Батареї #2–10' : 'Batteries #2–10'
          : 'ESP-NOW'}
      </text>

      <line x1="118" y1="54" x2="178" y2="54" stroke={emerald} strokeWidth="2.2" strokeDasharray="4 4" />
      <text x="148" y="43" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={emerald}>
        {role === 'repeater' ? 'Radio' : 'BLE'}
      </text>

      <rect x="178" y="14" width="136" height="80" rx="12" fill={cardFill} stroke={cyan} strokeWidth="2.2" />
      <text x="246" y="44" textAnchor="middle" fontSize="12.5" fontWeight="800" fill={cyan}>
        {roleLabel}
      </text>
      <text x="246" y="63" textAnchor="middle" fontSize="10.5" fontWeight="600" fill={stroke}>
        {modelLabel}
      </text>
      <text x="246" y="79" textAnchor="middle" fontSize="9.5" fill={stroke} opacity="0.75">
        {role === 'hub'
          ? uk ? 'PSRAM обов’язкова' : 'PSRAM required'
          : role === 'node'
          ? uk ? 'BLE → ESP-NOW' : 'BLE → ESP-NOW'
          : uk ? 'Ретранслятор' : 'Range relay'}
      </text>

      <line
        x1="314"
        y1="54"
        x2="386"
        y2="54"
        stroke={connectionMode === 'ble' ? emerald : connectionMode === 'wifi' ? cyan : amber}
        strokeWidth="2.2"
        strokeDasharray={connectionMode === 'ble' ? '4 4' : undefined}
      />
      <text
        x="350"
        y="42"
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

      <rect
        x="386"
        y="22"
        width="162"
        height="64"
        rx="10"
        fill={cardFill}
        stroke={connectionMode === 'ble' ? emerald : connectionMode === 'wifi' ? cyan : amber}
        strokeWidth="1.6"
      />
      <text
        x="467"
        y="48"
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
      <text x="467" y="67" textAnchor="middle" fontSize="9.5" fill={stroke} opacity="0.8">
        {connectionMode === 'ble'
          ? uk ? 'Прямо біля батареї' : 'Direct near battery'
          : connectionMode === 'wifi'
          ? uk ? 'Без хмари (локально)' : 'Local network only'
          : uk ? 'Порт 8084 (WSS)' : 'Port 8084 (WSS)'}
      </text>
    </svg>
  );
};

const UsbCableDiagramSvg: React.FC<{ isDark: boolean; uk: boolean }> = ({ isDark, uk }) => {
  const stroke = isDark ? '#94a3b8' : '#475569';
  const fill = isDark ? '#0f172a' : '#f8fafc';
  const cy = isDark ? '#22d3ee' : '#0284c7';
  const em = isDark ? '#34d399' : '#059669';
  return (
    <svg viewBox="0 0 460 88" className="w-full max-w-lg mx-auto h-20" aria-hidden="true">
      <rect x="16" y="16" width="110" height="56" rx="10" fill={fill} stroke={stroke} strokeWidth="1.6" />
      <text x="71" y="41" textAnchor="middle" fontSize="11" fontWeight="800" fill={stroke}>
        {uk ? 'Комп’ютер' : 'Computer'}
      </text>
      <text x="71" y="57" textAnchor="middle" fontSize="9" fill={stroke} opacity="0.8">
        Chrome / Edge
      </text>
      <path d="M126 44 H222" stroke={cy} strokeWidth="3.5" strokeLinecap="round" />
      <rect x="222" y="34" width="26" height="20" rx="3" fill={cy} />
      <text x="174" y="32" textAnchor="middle" fontSize="9" fontWeight="700" fill={cy}>
        {uk ? 'USB-кабель (дані)' : 'USB data cable'}
      </text>
      <line x1="248" y1="44" x2="292" y2="44" stroke={em} strokeWidth="2.4" strokeDasharray="4 3" />
      <rect x="292" y="14" width="152" height="60" rx="11" fill={fill} stroke={em} strokeWidth="2" />
      <text x="368" y="40" textAnchor="middle" fontSize="11.5" fontWeight="800" fill={em}>
        ESP32
      </text>
      <text x="368" y="57" textAnchor="middle" fontSize="9" fill={stroke}>
        {uk ? 'За потреби утримуйте BOOT' : 'Hold BOOT if prompted'}
      </text>
    </svg>
  );
};

const DisplayOptionSvg: React.FC<{ withDisplay: boolean; isDark: boolean }> = ({
  withDisplay,
  isDark,
}) => {
  const stroke = isDark ? '#94a3b8' : '#475569';
  const fill = isDark ? '#0f172a' : '#f8fafc';
  const ac = withDisplay ? (isDark ? '#22d3ee' : '#0284c7') : stroke;

  if (withDisplay) {
    return (
      <svg viewBox="0 0 220 84" className="w-full h-20" aria-hidden="true">
        <rect x="20" y="18" width="66" height="48" rx="8" fill={fill} stroke={stroke} strokeWidth="1.6" />
        <text x="53" y="46" textAnchor="middle" fontSize="9.5" fontWeight="800" fill={stroke}>
          ESP32
        </text>
        <path d="M86 30 H122 M86 42 H122 M86 54 H122" stroke={ac} strokeWidth="2" strokeDasharray="3 2" />
        <rect x="122" y="12" width="78" height="60" rx="8" fill={fill} stroke={ac} strokeWidth="2" />
        <rect x="131" y="20" width="60" height="44" rx="4" fill={isDark ? '#0a111b' : '#e0f2fe'} />
        <text x="161" y="37" textAnchor="middle" fontSize="9" fontWeight="800" fill={ac}>
          52.4 V
        </text>
        <text x="161" y="51" textAnchor="middle" fontSize="8" fontWeight="700" fill={isDark ? '#34d399' : '#059669'}>
          86%
        </text>
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 220 84" className="w-full h-20" aria-hidden="true">
      <rect x="64" y="16" width="92" height="52" rx="9" fill={fill} stroke={stroke} strokeWidth="1.8" />
      <text x="110" y="40" textAnchor="middle" fontSize="10" fontWeight="800" fill={stroke}>
        ESP32
      </text>
      <text x="110" y="55" textAnchor="middle" fontSize="8.5" fill={stroke} opacity="0.75">
        Wi-Fi / BLE
      </text>
      <line x1="168" y1="30" x2="188" y2="50" stroke={stroke} strokeWidth="1.8" opacity="0.5" />
      <line x1="188" y1="30" x2="168" y2="50" stroke={stroke} strokeWidth="1.8" opacity="0.5" />
      <rect x="165" y="27" width="26" height="26" rx="4" fill="none" stroke={stroke} strokeWidth="1.4" strokeDasharray="3 3" opacity="0.5" />
    </svg>
  );
};

/* ---------- Main Unified Boards Page ---------- */

export const BoardsPage: React.FC<BoardsPageProps> = ({ requestedState }) => {
  const [, setTick] = useState(0);
  const [viewSection, setViewSection] = useState<BoardsViewSection>(
    requestedState?.section || 'wizard'
  );

  // Core selections across wizard windows
  const [actionMode, setActionMode] = useState<BoardActionMode>(
    requestedState?.action || 'new'
  );
  const initialFlashConfig = useMemo(() => loadLastFlashConfig(langManager.lang), []);
  const [board, setBoard] = useState<FirmwareBoard>(initialFlashConfig.board);
  const [role, setRole] = useState<FirmwareRole>(initialFlashConfig.role);
  const [fwLang, setFwLang] = useState<FirmwareLang>(initialFlashConfig.fwLang);
  const [connectionMode, setConnectionMode] = useState<BoardConnectionMode>(
    requestedState?.connectionMode || 'wifi'
  );
  const [selectedBoardId, setSelectedBoardId] = useState<string>('');
  const [manualBoardUnlock, setManualBoardUnlock] = useState<boolean>(false);
  const [withDisplay, setWithDisplay] = useState<boolean>(false);
  const [stepIndex, setStepIndex] = useState<number>(0);

  // Discovery / manifest state
  const [manifest, setManifest] = useState<FirmwareManifest | null>(() => firmwareUpdates.manifest);
  const [availability, setAvailability] = useState<'checking' | 'ready' | 'unavailable'>('checking');
  const [availableSizeBytes, setAvailableSizeBytes] = useState<number | null>(null);
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [githubBinUrl, setGithubBinUrl] = useState<string | null>(null);
  const [otaAppUrl, setOtaAppUrl] = useState<string>(() =>
    getGitHubReleaseAppUrl(getFirmwareTarget(role, board, fwLang))
  );
  const [isScanningBoards, setIsScanningBoards] = useState(false);

  // Wi-Fi credentials & test
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPass, setWifiPass] = useState('');
  const [showWifiPass, setShowWifiPass] = useState(false);
  const [boardIp, setBoardIp] = useState<string>(() => loadSavedBoardAddress());
  const [wifiTestState, setWifiTestState] = useState<'idle' | 'checking' | 'ok' | 'fail' | 'mixed_content'>('idle');
  const [wifiTestDetail, setWifiTestDetail] = useState('');

  // MQTT settings (default port 8084)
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

  // Direct BLE connect
  const [bleConnecting, setBleConnecting] = useState(false);
  const [bleError, setBleError] = useState<string | null>(null);

  // USB flash & provisioning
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

  const [provStage, setProvStage] = useState<string>('idle');
  const [provTransport, setProvTransport] = useState<'none' | 'usb' | 'ble'>('none');
  const [provResult, setProvResult] = useState<ProvisionResult | null>(null);
  const [provError, setProvError] = useState<string | null>(null);
  const [provPong, setProvPong] = useState<SerialPongInfo | null>(null);

  // Overwrite confirmation dialog
  const [confirmOverwrite, setConfirmOverwrite] = useState<{
    open: boolean;
    kind: 'usb_flash' | 'hub_mqtt_ota';
  }>({ open: false, kind: 'usb_flash' });
  const [hubOtaNotice, setHubOtaNotice] = useState<string | null>(null);

  // Quick USB Connect / Auto-Detect / Version Check (Installer Mode)
  const [usbPort, setUsbPort] = useState<SerialPort | null>(null);
  const [usbDetection, setUsbDetection] = useState<UsbChipDetection | null>(null);
  const [usbProbing, setUsbProbing] = useState(false);
  const [usbProbeVersion, setUsbProbeVersion] = useState<string | null>(null);
  const [usbProbeRole, setUsbProbeRole] = useState<FirmwareRole | null>(null);
  const [usbProbeBoard, setUsbProbeBoard] = useState<FirmwareBoard | null>(null);
  const [usbProbeLang, setUsbProbeLang] = useState<FirmwareLang | null>(null);
  const [usbProbeImageKey, setUsbProbeImageKey] = useState<string | null>(null);
  const [usbChipRefined, setUsbChipRefined] = useState(false);
  const [usbManifestLoading, setUsbManifestLoading] = useState(false);
  const [usbProbeError, setUsbProbeError] = useState<string | null>(null);

  const effectiveRole: FirmwareRole = board === 'c3' && role === 'hub' ? 'node' : role;
  const target = useMemo(
    () => getFirmwareTarget(effectiveRole, board, fwLang),
    [effectiveRole, board, fwLang]
  );

  // Auto-enforce valid connection mode when role changes
  useEffect(() => {
    if (effectiveRole === 'repeater' && connectionMode !== 'wifi') {
      setConnectionMode('wifi');
    } else if (effectiveRole === 'node' && connectionMode === 'wifi_mqtt') {
      setConnectionMode('wifi');
    }
  }, [effectiveRole, connectionMode]);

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

  useEffect(() => {
    if (!requestedState) return;
    if (requestedState.section) setViewSection(requestedState.section);
    if (requestedState.action) setActionMode(requestedState.action);
    if (requestedState.connectionMode) setConnectionMode(requestedState.connectionMode);
    if (requestedState.focusDeviceId) {
      setSelectedBoardId(requestedState.focusDeviceId);
      setManualBoardUnlock(false);
    }
    if (requestedState.action === 'update' && requestedState.focusDeviceId) {
      setStepIndex(3);
    } else if (requestedState.connectionMode === 'wifi_mqtt' && !requestedState.action) {
      setStepIndex(2);
    } else {
      setStepIndex(0);
    }
  }, [requestedState]);

  useEffect(() => {
    safeSetItem(LS_KEYS.FLASHER_ROLE, effectiveRole);
    safeSetItem(LS_KEYS.FLASHER_BOARD, board);
    safeSetItem(LS_KEYS.FLASHER_FW_LANG, fwLang);
    safeSetItem(
      LS_KEYS.LAST_FLASH_CONFIG,
      JSON.stringify({ role: effectiveRole, board, fwLang })
    );
  }, [effectiveRole, board, fwLang]);

  useEffect(() => {
    safeSetItem(LS_KEYS.FLASHER_BOARD_ADDRESS, boardIp);
  }, [boardIp]);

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
  const tBoards = translations[lang].boardsWizard;

  // Discovered boards list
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

  const applyDiscoveredBoard = useCallback((dev: DiscoveredBoardOption) => {
    setSelectedBoardId(dev.id);
    setRole(dev.role);
    setBoard(dev.role === 'hub' ? 's3' : dev.board);
    setFwLang(dev.fwLang);
    if (dev.ip) setBoardIp(dev.ip);
    setManualBoardUnlock(false);
  }, []);

  useEffect(() => {
    if (actionMode === 'update' && !selectedBoardId && discoveredBoards.length > 0) {
      applyDiscoveredBoard(discoveredBoards[0]);
    }
  }, [actionMode, selectedBoardId, discoveredBoards, applyDiscoveredBoard]);

  // Derived locking flags based on previous window choices
  const boardAutoLocked = actionMode === 'update' && Boolean(selectedDiscoveredBoard) && !manualBoardUnlock;
  const c3Locked = effectiveRole === 'hub';
  const hubLocked = board === 'c3';
  const mqttLocked = effectiveRole !== 'hub';
  const bleModeLocked = effectiveRole === 'repeater';

  // Separate wizard window sequence
  const steps = useMemo<Array<{ id: WizardStepId; shortLabel: string; title: string }>>(() => {
    const base: Array<{ id: WizardStepId; shortLabel: string; title: string }> = [
      {
        id: 'action',
        shortLabel: uk ? 'Дія' : 'Action',
        title: uk ? 'Що ви хочете зробити?' : 'What would you like to do?',
      },
      {
        id: 'board',
        shortLabel: uk ? 'Плата' : 'Board',
        title: uk ? 'Оберіть роль, модель і мову плати' : 'Choose board role, model, and language',
      },
      {
        id: 'connection',
        shortLabel: uk ? 'Зв’язок' : 'Link',
        title: uk ? 'Як плата буде підключатися?' : 'How will the board connect?',
      },
    ];

    if (effectiveRole === 'repeater') {
      if (actionMode === 'new') {
        return [
          ...base,
          {
            id: 'repeater_info',
            shortLabel: uk ? 'Точка AP' : 'Setup AP',
            title: uk ? 'Як налаштувати репітер після прошивки' : 'How to configure the repeater',
          },
          {
            id: 'flash_action',
            shortLabel: uk ? 'Прошивка' : 'Flash',
            title: uk ? 'Прошивка репітера по USB' : 'Flash repeater via USB',
          },
        ];
      }
      return [
        ...base,
        {
          id: 'wifi_test',
          shortLabel: uk ? 'Перевірка' : 'Check',
          title: uk ? 'Перевірка зв’язку з репітером' : 'Check repeater connection',
        },
        {
          id: 'update_action',
          shortLabel: uk ? 'Оновлення' : 'Update',
          title: uk ? 'Підтвердження та оновлення репітера' : 'Confirm and update repeater',
        },
      ];
    }

    const displayStep = {
      id: 'display' as WizardStepId,
      shortLabel: tBoards.displayStepShort,
      title: tBoards.displayStepTitle,
    };

    if (connectionMode === 'ble') {
      if (actionMode === 'new') {
        return [
          ...base,
          {
            id: 'ble_diagram',
            shortLabel: 'Bluetooth',
            title: uk ? 'Пряма схема Bluetooth' : 'Direct Bluetooth diagram',
          },
          displayStep,
          {
            id: 'flash_action',
            shortLabel: uk ? 'USB' : 'USB',
            title: uk ? 'Прошивка плати (за потреби)' : 'Flash board via USB (if needed)',
          },
          {
            id: 'ble_connect',
            shortLabel: uk ? 'Старт' : 'Connect',
            title: uk ? 'Підключення до батареї' : 'Connect to battery',
          },
        ];
      }
      return [
        ...base,
        {
          id: 'ble_diagram',
          shortLabel: 'Bluetooth',
          title: uk ? 'Перевірка плати для Bluetooth' : 'Check board for Bluetooth',
        },
        displayStep,
        {
          id: 'flash_action',
          shortLabel: uk ? 'USB' : 'USB',
          title: uk ? 'Оновлення плати через USB' : 'Update board via USB',
        },
      ];
    }

    if (connectionMode === 'wifi') {
      if (actionMode === 'new') {
        return [
          ...base,
          {
            id: 'wifi_creds',
            shortLabel: 'Wi-Fi',
            title: uk ? 'Домашня мережа Wi-Fi' : 'Home Wi-Fi network',
          },
          displayStep,
          {
            id: 'flash_action',
            shortLabel: uk ? 'Прошивка' : 'Flash',
            title: uk ? 'Прошивка та запис Wi-Fi' : 'Flash and send Wi-Fi settings',
          },
          {
            id: 'wifi_test',
            shortLabel: uk ? 'Перевірка' : 'Verify',
            title: uk ? 'Перевірка зв’язку з платою' : 'Verify board connection',
          },
        ];
      }
      return [
        ...base,
        {
          id: 'wifi_test',
          shortLabel: 'Wi-Fi',
          title: uk ? 'Перевірка зв’язку по Wi-Fi' : 'Check board over Wi-Fi',
        },
        displayStep,
        {
          id: 'update_action',
          shortLabel: uk ? 'Оновлення' : 'Update',
          title: uk ? 'Підтвердження та оновлення' : 'Confirm and update',
        },
      ];
    }

    // wifi_mqtt (hub only)
    if (actionMode === 'new') {
      return [
        ...base,
        {
          id: 'wifi_creds',
          shortLabel: 'Wi-Fi',
          title: uk ? 'Домашня мережа Wi-Fi' : 'Home Wi-Fi network',
        },
        {
          id: 'mqtt_creds',
          shortLabel: 'MQTT',
          title: uk ? 'Інтернет через MQTT (порт 8084)' : 'Internet via MQTT (port 8084)',
        },
        displayStep,
        {
          id: 'flash_action',
          shortLabel: uk ? 'Прошивка' : 'Flash',
          title: uk ? 'Прошивка та передача налаштувань' : 'Flash and send settings',
        },
        {
          id: 'wifi_test',
          shortLabel: uk ? 'Перевірка' : 'Verify',
          title: uk ? 'Перевірка Wi-Fi та MQTT' : 'Verify Wi-Fi and MQTT',
        },
      ];
    }

    return [
      ...base,
      {
        id: 'wifi_test',
        shortLabel: 'Wi-Fi',
        title: uk ? 'Перевірка зв’язку по Wi-Fi' : 'Check board over Wi-Fi',
      },
      {
        id: 'mqtt_creds',
        shortLabel: 'MQTT',
        title: uk ? 'Налаштування MQTT (порт 8084)' : 'MQTT settings (port 8084)',
      },
      displayStep,
      {
        id: 'update_action',
        shortLabel: uk ? 'Оновлення' : 'Update',
        title: uk ? 'Підтвердження та оновлення' : 'Confirm and update',
      },
    ];
  }, [actionMode, connectionMode, effectiveRole, uk, tBoards.displayStepShort, tBoards.displayStepTitle]);

  const clampedStepIndex = Math.min(stepIndex, Math.max(0, steps.length - 1));
  const currentStep = steps[clampedStepIndex];

  useEffect(() => {
    if (stepIndex >= steps.length) setStepIndex(Math.max(0, steps.length - 1));
  }, [steps.length, stepIndex]);

  const handleRoleChange = (nextRole: FirmwareRole) => {
    if (boardAutoLocked) return;
    if (nextRole === 'hub' && board === 'c3') return;
    setRole(nextRole);
    setFlashUiError(null);
  };

  const handleModelChange = (nextBoard: FirmwareBoard) => {
    if (boardAutoLocked) return;
    if (nextBoard === 'c3' && effectiveRole === 'hub') return;
    setBoard(nextBoard);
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

  const isHttpsPage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const isLocalBoardHost = (ip: string) =>
    /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(ip.trim());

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
    if (isHttpsPage && !isLocalBoardHost(cleanIp)) {
      setWifiTestState('mixed_content');
      setWifiTestDetail(
        uk
          ? 'Браузер блокує прямий HTTP-запит з HTTPS-сторінки. Відкрийте веб-інтерфейс окремо або використовуйте хмару.'
          : 'Browser blocks direct HTTP requests from an HTTPS page. Open the web UI separately or use the cloud.'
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
          ? 'Плата не відповіла на локальний запит. Перевірте живлення та що телефон і плата в одній мережі, або скористайтеся хмарою.'
          : 'Board did not respond to the local request. Check power and that your device is on the same network, or use the cloud.'
      );
    }
  };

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

  const getFlashStageLabel = (): string => {
    if (isDownloading) {
      const pct = downloadProgress.percent !== null ? String(downloadProgress.percent) : '…';
      return tBoards.stageDownloading.replace('{pct}', pct);
    }
    switch (flashState.status) {
      case 'connecting':
        return tBoards.stageConnecting;
      case 'erasing':
        return tBoards.stageErasing;
      case 'flashing':
        return tBoards.stageWriting.replace('{pct}', String(flashState.percent));
      case 'verifying_md5':
      case 'verifying_boot':
      case 'verifying_erase':
        return tBoards.stageVerifying;
      case 'resetting':
        return tBoards.stageResetting;
      case 'done':
        return tBoards.stageDone;
      default:
        return tFlash.flashingWriting;
    }
  };

  const handleConnectUsbPort = async () => {
    if (!webSerialSupported || isFlashing || usbProbing) return;
    setUsbProbeError(null);
    setFlashUiError(null);

    let selectedPort: SerialPort | null = null;
    try {
      selectedPort = await espWebFlasher.requestSerialPort();
    } catch (err: any) {
      setUsbProbeError(err?.message || (uk ? 'Не вдалося відкрити USB-порт.' : 'Failed to open USB port.'));
      return;
    }
    if (!selectedPort) return;

    setUsbPort(selectedPort);
    setUsbProbeVersion(null);
    setUsbProbeRole(null);
    setUsbProbeBoard(null);
    setUsbProbeLang(null);
    setUsbProbeImageKey(null);
    setUsbChipRefined(false);

    // 1) Auto-detect board type via port.getInfo() (backwards compatible when IDs are missing)
    const detected = detectBoardFromPortInfo(selectedPort);
    setUsbDetection(detected);
    if (detected.board) {
      setBoard(detected.board);
      if (detected.board === 'c3') {
        setRole((prev) => (prev === 'hub' ? 'node' : prev));
      }
      setManualBoardUnlock(true);
    }

    // 2) Parallel: probe boot log / ping for FW_VERSION + fetch manifest.json
    setUsbProbing(true);
    setUsbManifestLoading(true);
    try {
      const [probe, freshManifest] = await Promise.all([
        espWebFlasher.probeConnectedPort(selectedPort, 3500),
        espWebFlasher.fetchFirmwareManifest().finally(() => setUsbManifestLoading(false)),
      ]);
      if (freshManifest) {
        setManifest(freshManifest);
      }
      if (probe.version) setUsbProbeVersion(probe.version);
      if (probe.imageKey) setUsbProbeImageKey(probe.imageKey);
      if (probe.role) setUsbProbeRole(probe.role);
      if (probe.lang) setUsbProbeLang(probe.lang);
      if (probe.board) {
        setUsbProbeBoard(probe.board);
        if (detected.board && probe.board !== detected.board) {
          setUsbChipRefined(true);
        }
        setBoard(probe.board);
        if (probe.role) {
          setRole(probe.board === 'c3' && probe.role === 'hub' ? 'node' : probe.role);
        } else if (probe.board === 'c3') {
          setRole((prev) => (prev === 'hub' ? 'node' : prev));
        }
      } else if (probe.role) {
        setRole((prev) => {
          const activeBoard = detected.board || board;
          return activeBoard === 'c3' && probe.role === 'hub' ? prev : probe.role!;
        });
      }
      if (probe.lang) {
        setFwLang(probe.lang);
      }
    } catch (err: any) {
      setUsbProbeError(err?.message || String(err));
    } finally {
      setUsbProbing(false);
    }
  };

  const handleReconnectNextBoard = async () => {
    if (isFlashing || usbProbing) return;
    await espWebFlasher.releaseConnectedPort();
    setUsbPort(null);
    setUsbDetection(null);
    setUsbProbeVersion(null);
    setUsbProbeRole(null);
    setUsbProbeBoard(null);
    setUsbProbeLang(null);
    setUsbProbeImageKey(null);
    setUsbChipRefined(false);
    setUsbProbeError(null);
    setFlashUiError(null);
    setProvStage('idle');
    setProvTransport('none');
    setProvResult(null);
    setProvError(null);
    setProvPong(null);
    // Intentionally preserves role, board, fwLang, wifiSsid, wifiPass, MQTT settings, and jbd_last_flash_config
  };

  const executeUsbFlash = async (
    preselectedPort?: SerialPort | null,
    overrideTarget?: FirmwareTargetConfig | null
  ) => {
    setConfirmOverwrite({ open: false, kind: 'usb_flash' });
    if (isFlashing) return;
    setFlashUiError(null);
    espWebFlasher.resetState();

    if (!webSerialSupported) {
      setFlashUiError(tFlash.errNoWebSerial);
      return;
    }

    const activeTarget = overrideTarget || target;
    let port: SerialPort | null = preselectedPort || null;
    try {
      if (!port) {
        port = await espWebFlasher.requestSerialPort();
        if (!port) {
          setFlashUiError(tFlash.errCancelled);
          return;
        }
        const det = detectBoardFromPortInfo(port);
        setUsbPort(port);
        setUsbDetection(det);
      }

      let binaryData: Uint8Array;
      let fileName: string;
      let targetAddress: number;

      if (customFile && !overrideTarget) {
        binaryData = customFile.data;
        fileName = customFile.name;
        targetAddress = flashAddress;
      } else {
        setIsDownloading(true);
        setDownloadProgress({
          loaded: 0,
          total:
            overrideTarget
              ? manifest?.images?.[activeTarget.key]?.sizeMerged || 0
              : availableSizeBytes || 0,
          percent: 0,
        });
        try {
          const preferredUrl = overrideTarget
            ? manifest?.images?.[activeTarget.key]?.mergedUrl || null
            : githubBinUrl;
          const knownSize = overrideTarget
            ? manifest?.images?.[activeTarget.key]?.sizeMerged || null
            : availableSizeBytes;
          const downloaded = await espWebFlasher.loadGitHubRawBinary(
            activeTarget.mergedFile,
            preferredUrl,
            (prog) => setDownloadProgress(prog),
            knownSize
          );
          binaryData = downloaded.data;
          fileName = downloaded.name;
          targetAddress = 0x0;
          if (!overrideTarget) {
            setGithubBinUrl(downloaded.url);
            setAvailability('ready');
          }
        } finally {
          setIsDownloading(false);
        }
      }

      const expectedVer =
        customFile && !overrideTarget
          ? null
          : manifest?.images?.[activeTarget.key]?.version || availableVersion || null;

      const flashOk = await espWebFlasher.flashBinary({
        data: binaryData,
        address: targetAddress,
        baudrate,
        eraseAll,
        fileName,
        port,
        expectedChip: activeTarget.expectedChip,
        expectedTarget: activeTarget,
        expectedVersion: expectedVer,
      });
      port = null;

      if (!flashOk) {
        const errMsg = espWebFlasher.state.error || '';
        if (isSerialOpenPortError(errMsg)) {
          // Reset saved port handle so after manual BOOT+RESET re-enumeration the next click picks the fresh COM port
          setUsbPort(null);
          setFlashUiError(
            uk
              ? 'Порт не вдалося відкрити, тому збережений USB-порт скинуто. Переведіть плату в режим прошивки (BOOT + RESET) і натисніть «Запустити прошивку по USB» ще раз, щоб вибрати порт наново.'
              : 'Could not open the port, so the saved USB port reference was cleared. Enter bootloader mode (BOOT + RESET) and click "Start USB flashing" again to pick the port fresh.'
          );
        }
      }

      if (flashOk && (!customFile || overrideTarget)) {
        firmwareUpdates.recordLocalDevice({
          imageKey: activeTarget.key,
          version: expectedVer || '',
          chip: activeTarget.chipLabel,
        });
        if (expectedVer) {
          setUsbProbeVersion(expectedVer);
        }
      }

      if (
        flashOk &&
        activeTarget.role !== 'repeater' &&
        (connectionMode === 'wifi' || connectionMode === 'wifi_mqtt') &&
        wifiSsid.trim()
      ) {
        await handleProvisionUsb(true);
      }
    } catch (err: any) {
      if (port && port.readable) {
        try {
          await port.close();
        } catch {
          // ignore close cleanup
        }
      }
      const errMsg = err?.message || String(err);
      if (isSerialOpenPortError(errMsg)) {
        setUsbPort(null);
      }
      setFlashUiError(errMsg);
    }
  };

  const handleQuickUsbFlash = () => {
    const resolvedBoard: FirmwareBoard = usbProbeBoard || usbDetection?.board || board;
    const resolvedRoleRaw: FirmwareRole = usbProbeRole || effectiveRole;
    const resolvedRole: FirmwareRole =
      resolvedBoard === 'c3' && resolvedRoleRaw === 'hub' ? 'node' : resolvedRoleRaw;
    const resolvedLang: FirmwareLang = usbProbeLang || fwLang;
    const quickTarget = getFirmwareTarget(resolvedRole, resolvedBoard, resolvedLang);

    setViewSection('wizard');
    const flashStepIdx = steps.findIndex((s) => s.id === 'flash_action');
    if (flashStepIdx >= 0) setStepIndex(flashStepIdx);
    void executeUsbFlash(usbPort, quickTarget);
  };

  const usbTargetKey = useMemo(() => {
    if (usbProbeImageKey) return usbProbeImageKey;
    const b: FirmwareBoard = usbProbeBoard || usbDetection?.board || board;
    const rRaw: FirmwareRole = usbProbeRole || effectiveRole;
    const r: FirmwareRole = b === 'c3' && rRaw === 'hub' ? 'node' : rRaw;
    const l: FirmwareLang = usbProbeLang || fwLang;
    return getFirmwareTarget(r, b, l).key;
  }, [usbProbeImageKey, usbProbeBoard, usbDetection, board, usbProbeRole, effectiveRole, usbProbeLang, fwLang]);

  const usbLatestVersion = useMemo(() => {
    return manifest?.images?.[usbTargetKey]?.version || manifest?.version || null;
  }, [manifest, usbTargetKey]);

  const usbVersionStatus = useMemo<'up_to_date' | 'update_available' | 'unknown'>(() => {
    if (!usbProbeVersion || !usbLatestVersion) return 'unknown';
    const cmp = compareVersions(usbLatestVersion, usbProbeVersion);
    if (cmp === null) return 'unknown';
    return cmp > 0 ? 'update_available' : 'up_to_date';
  }, [usbProbeVersion, usbLatestVersion]);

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

  const handleProvisionUsb = async (autoMode: boolean = false) => {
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
      if (autoMode) {
        setProvStage('error');
        setProvError(
          uk
            ? 'Прошивка завершена, але відкритий USB-порт недоступний. Натисніть «Надіслати по USB» або «Надіслати по Bluetooth».'
            : 'Flashing finished, but no open USB port is available. Click "Send via USB" or "Send via BLE".'
        );
        return;
      }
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
        rebootDelayMs: autoMode ? 500 : 0,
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

  const executeHubMqttOta = () => {
    setConfirmOverwrite({ open: false, kind: 'hub_mqtt_ota' });
    const expectedVer = availableVersion || manifest?.images?.[target.key]?.version;
    const targetBlock = mqttCloudService.getCommandTargetBlockError(uk);
    if (targetBlock) {
      mqttCloudService.setUnifiedOtaError('hub', 1, targetBlock.code);
      setHubOtaNotice(targetBlock.message);
      return;
    }
    const doPublish = () => {
      mqttCloudService.startOptimisticOta('hub', 1, expectedVer);
      const sent = mqttCloudService.publishOtaUpdate();
      if (sent) {
        setHubOtaNotice(
          uk
            ? 'Команду оновлення (OTA) надіслано на Хаб по MQTT.'
            : 'OTA update command sent to Hub via MQTT.'
        );
      } else if (mqttCloudService.ctrlState !== 'connected') {
        mqttCloudService.openControlAuthModal(
          doPublish,
          uk ? 'Оновлення прошивки хаба' : 'Hub firmware update'
        );
      } else {
        const block = mqttCloudService.getCommandTargetBlockError(uk);
        const errCode = block?.code || (mqttCloudService.allowOta ? 'hub_offline' : 'disabled');
        mqttCloudService.setUnifiedOtaError('hub', 1, errCode);
        setHubOtaNotice(
          block?.message ||
            (uk
              ? `Не вдалося надіслати OTA (код: ${errCode}).`
              : `Could not send OTA (code: ${errCode}).`)
        );
      }
    };
    if (mqttCloudService.ctrlState !== 'connected') {
      mqttCloudService.openControlAuthModal(
        doPublish,
        uk ? 'Оновлення прошивки хаба' : 'Hub firmware update'
      );
      return;
    }
    doPublish();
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

  const inputClass = `w-full min-h-[44px] px-3 py-2 rounded-xl border text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-cyan-500 ${
    isDark
      ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500'
      : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
  }`;

  const selectClass = `${inputClass} font-medium cursor-pointer`;

  const boardUrl = normalizeBoardUrl(boardIp);
  const fwUpdateCount = firmwareUpdates.getUpdateCount();

  // Compute plain summary of locked / unused parameters based on selections
  const lockedReasons = useMemo<string[]>(() => {
    const list: string[] = [];
    if (boardAutoLocked) {
      list.push(
        uk ? 'Параметри плати зафіксовані зі знайденого пристрою' : 'Board params locked from selected device'
      );
    }
    if (effectiveRole === 'hub') {
      list.push(uk ? 'Модель C3 заблокована (hub потребує S3 з PSRAM)' : 'Model C3 locked (hub needs S3 PSRAM)');
    } else if (board === 'c3') {
      list.push(uk ? 'Роль hub заблокована на C3' : 'Role hub locked on C3');
    }
    if (effectiveRole === 'repeater') {
      list.push(uk ? 'Bluetooth і MQTT не використовуються репітером' : 'Bluetooth and MQTT unused by repeater');
    } else if (effectiveRole === 'node') {
      list.push(uk ? 'MQTT заблокований для вузла' : 'MQTT locked for node');
    }
    if (effectiveRole === 'hub' && connectionMode === 'ble') {
      list.push(uk ? 'Wi-Fi та MQTT не використовуються (режим Bluetooth)' : 'Wi-Fi and MQTT unused (Bluetooth mode)');
    } else if (effectiveRole === 'hub' && connectionMode === 'wifi') {
      list.push(uk ? 'MQTT не використовується (локальний Wi-Fi)' : 'MQTT unused (local Wi-Fi)');
    }
    return list;
  }, [boardAutoLocked, effectiveRole, board, connectionMode, uk]);

  const cardInteractive = (selected: boolean, locked: boolean) =>
    `relative rounded-2xl border p-4 sm:p-5 text-left transition-all flex flex-col gap-2.5 ${
      locked
        ? isDark
          ? 'bg-slate-900/40 border-slate-800 text-slate-500 cursor-not-allowed opacity-65'
          : 'bg-slate-100/80 border-slate-200 text-slate-400 cursor-not-allowed opacity-70'
        : selected
        ? isDark
          ? 'bg-cyan-500/12 border-cyan-500 text-slate-100 cursor-pointer ring-1 ring-cyan-500/40'
          : 'bg-cyan-50 border-cyan-600 text-slate-900 cursor-pointer ring-1 ring-cyan-500/30'
        : isDark
        ? 'bg-slate-950/60 border-slate-800 text-slate-200 hover:border-cyan-500/60 cursor-pointer'
        : 'bg-white border-slate-200 text-slate-800 hover:border-cyan-500/60 cursor-pointer'
    }`;

  return (
    <div className="max-w-4xl mx-auto pb-12 space-y-5">
      {/* Top Bar: Title + Wizard/Registry Switch */}
      <section className="jbd-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="text-lg sm:text-xl font-extrabold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            {uk ? 'Плати' : 'Boards'}
          </h1>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--text-muted)' }}>
            {uk
              ? 'Покрокове налаштування в окремих вікнах із блокуванням зайвих параметрів.'
              : 'Step-by-step setup in separate screens with automatic locking of unused options.'}
          </p>
        </div>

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
            {uk ? 'Майстер' : 'Wizard'}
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
                ? `Знайдені (${discoveredBoards.length})`
                : `Discovered (${discoveredBoards.length})`}
            </span>
            {fwUpdateCount > 0 && (
              <span className="text-[10px] font-extrabold text-amber-400">
                · {fwUpdateCount}
              </span>
            )}
          </button>
        </div>
      </section>

      {/* Quick USB Auto-Detect, Version Check & Installer Mode Bar */}
      <section
        className="jbd-card rounded-2xl p-4 space-y-3"
        aria-label={tBoards.usbQuickBarTitle}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Usb className="w-4 h-4 text-cyan-500 shrink-0" aria-hidden="true" />
              <span className="text-xs sm:text-sm font-extrabold" style={{ color: 'var(--text-primary)' }}>
                {tBoards.usbQuickBarTitle}
              </span>
              <span
                className="text-[11px] font-mono font-semibold tabular-nums"
                style={{ color: 'var(--text-muted)' }}
              >
                {tBoards.usbInstallerModeSaved}{' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  {effectiveRole} · {board.toUpperCase()} · {fwLang}
                </strong>
              </span>
            </div>

            {usbDetection?.label && !usbChipRefined && (
              <p className="text-[11px] font-medium flex flex-wrap items-center gap-x-2 gap-y-0.5" style={{ color: 'var(--text-muted)' }}>
                <span className="text-cyan-500 font-semibold">
                  {tBoards.usbAutoDetected.replace('{chip}', usbDetection.label)}
                </span>
                {usbDetection.vendorId !== null && usbDetection.productId !== null && (
                  <span className="font-mono opacity-75">
                    0x{usbDetection.vendorId.toString(16).toUpperCase().padStart(4, '0')}:0x
                    {usbDetection.productId.toString(16).toUpperCase().padStart(4, '0')}
                  </span>
                )}
                {usbDetection.ambiguousNativeUsb && (
                  <span className="opacity-80">· {tBoards.usbAutoDetectedSharedNote}</span>
                )}
              </p>
            )}

            {usbChipRefined && usbProbeBoard && (
              <p className="text-[11px] font-semibold text-emerald-500">
                {tBoards.usbChipRefined.replace(
                  '{chip}',
                  usbProbeBoard === 'c3' ? 'ESP32-C3' : 'ESP32-S3'
                )}
              </p>
            )}

            {usbPort && usbDetection && !usbDetection.label && !usbProbeBoard && (
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {tBoards.usbNoIdFallback}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!usbPort ? (
              <button
                type="button"
                disabled={!webSerialSupported || isFlashing || usbProbing}
                onClick={handleConnectUsbPort}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Usb className="w-4 h-4" aria-hidden="true" />
                <span>{tBoards.usbConnectBtn}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isFlashing || usbProbing}
                  onClick={handleReconnectNextBoard}
                  className="min-h-[40px] px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                  style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${usbProbing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{usbProbing ? tBoards.usbProbingBtn : tBoards.usbDisconnectBtn}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Version check status bar after Serial connect */}
        {usbPort && !isFlashing && flashState.status !== 'done' && (
          <div
            role="status"
            className={`rounded-xl border px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs font-bold ${
              usbVersionStatus === 'up_to_date'
                ? isDark
                  ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : usbVersionStatus === 'update_available'
                ? isDark
                  ? 'bg-amber-950/40 border-amber-500/50 text-amber-200'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
                : isDark
                ? 'bg-slate-900/70 border-slate-700 text-slate-200'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {usbProbing || usbManifestLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-cyan-500 shrink-0" aria-hidden="true" />
              ) : usbVersionStatus === 'up_to_date' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
              ) : usbVersionStatus === 'update_available' ? (
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
              ) : (
                <Cpu className="w-4 h-4 text-cyan-500 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">
                {usbProbing
                  ? tBoards.usbProbingBtn
                  : usbManifestLoading
                  ? tBoards.usbStatusCheckingManifest
                  : usbVersionStatus === 'up_to_date' && usbProbeVersion
                  ? tBoards.usbStatusUpToDate.replace('{cur}', usbProbeVersion)
                  : usbVersionStatus === 'update_available' && usbProbeVersion && usbLatestVersion
                  ? tBoards.usbStatusUpdateAvail
                      .replace('{cur}', usbProbeVersion)
                      .replace('{latest}', usbLatestVersion)
                  : usbProbeVersion
                  ? tBoards.usbStatusOfflineManifest.replace('{cur}', usbProbeVersion)
                  : tBoards.usbStatusNoVersion}
              </span>
            </div>

            {!usbProbing && (usbVersionStatus === 'update_available' || usbVersionStatus === 'unknown') && (
              <button
                type="button"
                disabled={isFlashing || !webSerialSupported}
                onClick={handleQuickUsbFlash}
                className={`min-h-[38px] px-4 py-1.5 rounded-lg text-white text-xs font-extrabold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-45 ${
                  usbVersionStatus === 'update_available'
                    ? 'bg-amber-600 hover:bg-amber-500'
                    : 'bg-cyan-600 hover:bg-cyan-500'
                }`}
              >
                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {usbVersionStatus === 'update_available'
                    ? tBoards.usbUpdateNowBtn
                    : tBoards.usbQuickFlashBtn}
                </span>
              </button>
            )}
          </div>
        )}

        {/* Live stage progress bar directly in top bar when flashing via Quick Flash / Update now */}
        {isFlashing && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-xs font-bold tabular-nums">
              <span className="inline-flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-500" aria-hidden="true" />
                {getFlashStageLabel()}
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
                className="h-full bg-cyan-500 transition-all duration-150"
                style={{
                  width: `${isDownloading ? downloadProgress.percent ?? 50 : flashState.status === 'connecting' ? 10 : flashState.status === 'erasing' ? 20 : flashState.percent}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Top success summary for sequential flashing */}
        {flashState.status === 'done' && (
          <div
            className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              isDark
                ? 'bg-emerald-950/35 border-emerald-500/45 text-emerald-100'
                : 'bg-emerald-50 border-emerald-300 text-emerald-950'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-sm font-extrabold">{tBoards.flashSuccessTitle}</div>
                <p className={`text-xs ${isDark ? 'text-emerald-200/80' : 'text-emerald-900/80'}`}>
                  {tBoards.flashSuccessDesc}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleReconnectNextBoard}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold whitespace-nowrap shrink-0 inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>{tBoards.reconnectNextBoardBtn}</span>
            </button>
          </div>
        )}

        {usbProbeError && (
          <div className="text-xs font-semibold text-rose-400">{usbProbeError}</div>
        )}
      </section>

      {/* Top Update Banner when firmware updates are available */}
      {fwUpdateCount > 0 && (
        <div
          role="status"
          className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            isDark
              ? 'bg-amber-950/35 border-amber-600/50 text-amber-100'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <ArrowUpCircle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-sm font-extrabold tabular-nums">
                {fwUpdateCount === 1
                  ? tBoards.updateBannerSingle
                  : tBoards.updateBannerPlural.replace('{n}', String(fwUpdateCount))}
              </div>
              <p className={`text-xs mt-0.5 ${isDark ? 'text-amber-200/80' : 'text-amber-900/80'}`}>
                {tBoards.updateBannerDesc}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const firstUpdatable = discoveredBoards.find((d) => d.hasUpdate);
              setViewSection('wizard');
              setActionMode('update');
              if (firstUpdatable) {
                applyDiscoveredBoard(firstUpdatable);
              }
              setStepIndex(0);
            }}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            {tBoards.updateBannerBtn}
          </button>
        </div>
      )}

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
                const idx = steps.findIndex((s) => s.id === 'mqtt_creds');
                setStepIndex(idx >= 0 ? idx : 0);
              }}
              onTriggerHubOta={() => {
                setViewSection('wizard');
                setActionMode('update');
                setConnectionMode('wifi_mqtt');
                const idx = steps.findIndex((s) => s.id === 'update_action');
                setStepIndex(idx >= 0 ? idx : 0);
              }}
              onNavigateToUsb={() => {
                setViewSection('wizard');
                setActionMode('update');
                setConnectionMode('wifi');
                setStepIndex(0);
              }}
            />
          </div>
          <div className="jbd-card rounded-2xl p-5">
            <MqttCloudControlPanel isDark={isDark} />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Compact Graphic Stepper + Current Selection Summary */}
          <div className="jbd-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {steps.map((st, idx) => {
                const active = idx === clampedStepIndex;
                const done = idx < clampedStepIndex;
                return (
                  <React.Fragment key={st.id}>
                    <button
                      type="button"
                      onClick={() => setStepIndex(idx)}
                      className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        active
                          ? 'bg-cyan-600 text-white'
                          : done
                          ? isDark
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : isDark
                          ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
                          : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full text-[11px] font-extrabold inline-flex items-center justify-center shrink-0 tabular-nums ${
                          active
                            ? 'bg-white/20 text-white'
                            : done
                            ? 'bg-emerald-500/20 text-emerald-500'
                            : isDark
                            ? 'bg-slate-800 text-slate-400'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {done ? <Check className="w-3 h-3" aria-hidden="true" /> : idx + 1}
                      </span>
                      <span>{st.shortLabel}</span>
                    </button>
                    {idx < steps.length - 1 && (
                      <ChevronRight
                        className="w-3.5 h-3.5 shrink-0 opacity-40"
                        style={{ color: 'var(--text-muted)' }}
                        aria-hidden="true"
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {/* Quiet unboxed metadata line showing chosen configuration */}
            <div
              className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-xs tabular-nums"
              style={{ borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {actionMode === 'new'
                    ? uk ? 'Нова прошивка' : 'New flash'
                    : uk ? 'Оновлення плати' : 'Update board'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{effectiveRole}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono uppercase">{board}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{fwLang}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {connectionMode === 'ble'
                    ? 'Bluetooth'
                    : connectionMode === 'wifi'
                    ? 'Wi-Fi'
                    : 'Wi-Fi + MQTT :8084'}
                </span>
                {effectiveRole !== 'repeater' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{withDisplay ? tBoards.displayMetaOn : tBoards.displayMetaOff}</span>
                  </>
                )}
              </div>
              <span className="font-semibold shrink-0">
                {uk
                  ? `Вікно ${clampedStepIndex + 1} з ${steps.length}`
                  : `Step ${clampedStepIndex + 1} of ${steps.length}`}
              </span>
            </div>
          </div>

          {/* Standalone Current Step Window */}
          <section
            key={currentStep?.id}
            className="jbd-card rounded-2xl p-5 sm:p-7 space-y-6 min-h-[360px] flex flex-col justify-between"
          >
            <div className="space-y-5">
              {/* Window Title */}
              <div className="space-y-1">
                <div className="text-xs font-bold" style={{ color: 'var(--accent-cyan)' }}>
                  {uk
                    ? `Крок ${clampedStepIndex + 1} · ${currentStep?.shortLabel}`
                    : `Step ${clampedStepIndex + 1} · ${currentStep?.shortLabel}`}
                </div>
                <h2
                  className="text-lg sm:text-xl font-extrabold tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {currentStep?.title}
                </h2>
              </div>

              {/* WINDOW 1: Action (New USB Flash vs Update Existing Board) */}
              {currentStep?.id === 'action' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <button
                      type="button"
                      onClick={() => {
                        setActionMode('new');
                        setManualBoardUnlock(false);
                      }}
                      className={cardInteractive(actionMode === 'new', false)}
                    >
                      <ActionModeSvg mode="new" isDark={isDark} />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-base font-extrabold">
                          {uk ? 'Нова прошивка (USB)' : 'New firmware (USB)'}
                        </span>
                        {actionMode === 'new' && (
                          <CheckCircle2 className="w-5 h-5 text-cyan-500 shrink-0" aria-hidden="true" />
                        )}
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                        {uk
                          ? 'Для нової або чистої плати ESP32. Підключіть її кабелем USB до комп’ютера.'
                          : 'For a fresh or blank ESP32 board. Connect it to your computer via USB cable.'}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActionMode('update')}
                      className={cardInteractive(actionMode === 'update', false)}
                    >
                      <ActionModeSvg mode="update" isDark={isDark} />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-base font-extrabold">
                          {uk ? 'Оновити наявну плату' : 'Update existing board'}
                        </span>
                        {actionMode === 'update' && (
                          <CheckCircle2 className="w-5 h-5 text-cyan-500 shrink-0" aria-hidden="true" />
                        )}
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                        {uk
                          ? 'Для плати, яка вже працює. Можна оновити по Wi-Fi, MQTT або USB.'
                          : 'For an already configured board. Update over Wi-Fi, MQTT, or USB.'}
                      </p>
                    </button>
                  </div>

                  {/* Discovered boards picker shown only when Update is selected */}
                  {actionMode === 'update' && (
                    <div
                      className="pt-4 border-t space-y-3"
                      style={{ borderColor: 'var(--border-card)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className="text-xs font-bold"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {uk ? 'Оберіть знайдену плату' : 'Select a discovered board'}
                        </span>
                        <button
                          type="button"
                          disabled={isScanningBoards}
                          onClick={handleRefreshBoards}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-500/10"
                          style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isScanningBoards ? 'animate-spin' : ''}`} aria-hidden="true" />
                          <span>{isScanningBoards ? (uk ? 'Пошук…' : 'Scanning…') : (uk ? 'Знайти плати' : 'Scan boards')}</span>
                        </button>
                      </div>

                      {discoveredBoards.length > 0 ? (
                        <div className="space-y-2" role="radiogroup" aria-label={uk ? 'Оберіть знайдену плату' : 'Select a discovered board'}>
                          {discoveredBoards.map((dev) => {
                            const isSelected = selectedDiscoveredBoard?.id === dev.id;
                            return (
                              <button
                                key={dev.id}
                                type="button"
                                role="radio"
                                aria-checked={isSelected}
                                onClick={() => applyDiscoveredBoard(dev)}
                                className={`w-full rounded-xl border p-3 text-left flex flex-wrap items-center justify-between gap-2 transition-colors cursor-pointer ${
                                  isSelected
                                    ? isDark
                                      ? 'bg-cyan-500/12 border-cyan-500 text-slate-100'
                                      : 'bg-cyan-50 border-cyan-600 text-slate-900'
                                    : isDark
                                    ? 'bg-slate-950/60 border-slate-800 text-slate-200 hover:border-cyan-500/50'
                                    : 'bg-white border-slate-200 text-slate-800 hover:border-cyan-500/50'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span
                                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                      dev.online ? 'bg-emerald-500' : 'bg-slate-400'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-xs sm:text-sm font-bold truncate">
                                        {dev.label}
                                      </span>
                                      {dev.hasUpdate && (
                                        <span className="px-2 py-0.5 rounded-md bg-amber-600 text-white text-[11px] font-bold whitespace-nowrap">
                                          {tBoards.updateBadge}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] font-mono tabular-nums mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                      {dev.role} · {dev.board.toUpperCase()} · {dev.fwLang}
                                      {dev.ip ? ` · ${dev.ip}` : ''}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span
                                    className={`text-xs font-mono font-bold tabular-nums ${
                                      dev.hasUpdate ? 'text-amber-500' : ''
                                    }`}
                                    style={!dev.hasUpdate ? { color: 'var(--text-muted)' } : undefined}
                                  >
                                    {dev.currentVersion !== 'unknown'
                                      ? `v${dev.currentVersion}`
                                      : uk ? 'невідомо' : 'unknown'}
                                    {dev.hasUpdate && dev.latestVersion !== '—'
                                      ? ` → v${dev.latestVersion}`
                                      : ''}
                                  </span>
                                  {isSelected && (
                                    <CheckCircle2 className="w-4 h-4 text-cyan-500 shrink-0" aria-hidden="true" />
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                          {uk
                            ? 'Плати ще не знайдені. Натисніть «Знайти плати» або перейдіть далі, щоб вибрати модель і IP вручну.'
                            : 'No boards discovered yet. Click "Scan boards" or continue to enter the model and IP manually.'}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* WINDOW 2: Board (Role, Model, Language with smart locking) */}
              {currentStep?.id === 'board' && (
                <div className="space-y-5">
                  {boardAutoLocked && selectedDiscoveredBoard && (
                    <div
                      className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
                        isDark
                          ? 'bg-slate-900 border-slate-700 text-slate-200'
                          : 'bg-slate-50 border-slate-200 text-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Lock className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                        <span>
                          {uk
                            ? `Параметри заблоковано, бо вони підставлені автоматично з плати «${selectedDiscoveredBoard.label}».`
                            : `Options are locked because they were auto-filled from "${selectedDiscoveredBoard.label}".`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setManualBoardUnlock(true)}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-500/10 shrink-0"
                        style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                      >
                        <Unlock className="w-3.5 h-3.5 text-cyan-500" aria-hidden="true" />
                        <span>{uk ? 'Змінити вручну' : 'Edit manually'}</span>
                      </button>
                    </div>
                  )}

                  {/* Role cards */}
                  <div className="space-y-2">
                    <div className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                      {uk ? 'Роль плати' : 'Board role'}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {(
                        [
                          {
                            id: 'hub' as FirmwareRole,
                            title: uk ? 'Хаб (hub)' : 'Hub (hub)',
                            desc: uk ? 'Головна плата · батарея №1' : 'Main board · battery #1',
                            locked: boardAutoLocked || hubLocked,
                            reason: boardAutoLocked
                              ? uk ? 'Зафіксовано з плати' : 'Auto-filled'
                              : uk ? 'Потрібен ESP32-S3' : 'Requires ESP32-S3',
                          },
                          {
                            id: 'node' as FirmwareRole,
                            title: uk ? 'Нод (node)' : 'Node (node)',
                            desc: uk ? 'Вузол · батареї №2–10' : 'Node · batteries #2–10',
                            locked: boardAutoLocked,
                            reason: uk ? 'Зафіксовано з плати' : 'Auto-filled',
                          },
                          {
                            id: 'repeater' as FirmwareRole,
                            title: uk ? 'Репітер (repeater)' : 'Repeater',
                            desc: uk ? 'Посилювач ESP-NOW' : 'ESP-NOW range relay',
                            locked: boardAutoLocked,
                            reason: uk ? 'Зафіксовано з плати' : 'Auto-filled',
                          },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          disabled={item.locked}
                          onClick={() => handleRoleChange(item.id)}
                          className={cardInteractive(effectiveRole === item.id, item.locked)}
                        >
                          <RoleCardSvg role={item.id} isDark={isDark} />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-extrabold">{item.title}</span>
                            {item.locked ? (
                              <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                            ) : effectiveRole === item.id ? (
                              <CheckCircle2 className="w-4 h-4 text-cyan-500 shrink-0" aria-hidden="true" />
                            ) : null}
                          </div>
                          <p className="text-xs leading-snug" style={{ color: 'var(--text-muted)' }}>
                            {item.locked ? item.reason : item.desc}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Chip Model cards (S3 vs C3) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t" style={{ borderColor: 'var(--border-card)' }}>
                    <div className="space-y-2">
                      <div className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                        {uk ? 'Модель чипа' : 'Chip model'}
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={boardAutoLocked}
                          onClick={() => handleModelChange('s3')}
                          className={cardInteractive(board === 's3', boardAutoLocked)}
                        >
                          <ChipModelSvg model="s3" isDark={isDark} />
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-sm font-extrabold">ESP32-S3</span>
                            {boardAutoLocked ? (
                              <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : board === 's3' ? (
                              <CheckCircle2 className="w-4 h-4 text-cyan-500 shrink-0" aria-hidden="true" />
                            ) : null}
                          </div>
                          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {uk ? 'З PSRAM · усі ролі' : 'PSRAM · all roles'}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={boardAutoLocked || c3Locked}
                          onClick={() => handleModelChange('c3')}
                          className={cardInteractive(board === 'c3', boardAutoLocked || c3Locked)}
                        >
                          <ChipModelSvg model="c3" isDark={isDark} />
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-sm font-extrabold">ESP32-C3</span>
                            {boardAutoLocked || c3Locked ? (
                              <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : board === 'c3' ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                            ) : null}
                          </div>
                          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {c3Locked
                              ? uk ? 'Недоступно для hub' : 'Locked for hub'
                              : uk ? 'Лише node / repeater' : 'node / repeater only'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Firmware Language cards */}
                    <div className="space-y-2">
                      <div className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                        {uk ? 'Мова меню плати' : 'Firmware language'}
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        {(['uk', 'en'] as const).map((code) => (
                          <button
                            key={code}
                            type="button"
                            disabled={boardAutoLocked}
                            onClick={() => setFwLang(code)}
                            className={cardInteractive(fwLang === code, boardAutoLocked)}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-base font-extrabold uppercase">{code}</span>
                              {boardAutoLocked ? (
                                <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              ) : fwLang === code ? (
                                <CheckCircle2 className="w-4 h-4 text-cyan-500 shrink-0" aria-hidden="true" />
                              ) : null}
                            </div>
                            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                              {code === 'uk' ? 'Українська' : 'English'}
                            </span>
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] font-mono tabular-nums pt-1" style={{ color: 'var(--text-muted)' }}>
                        {target.mergedFile}
                        {availableVersion ? ` · v${availableVersion}` : ''}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* WINDOW 3: Connection mode with intelligent locking */}
              {currentStep?.id === 'connection' && (
                <div className="space-y-4">
                  <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {uk
                      ? 'Несумісні з вибраною платою варіанти заблоковані автоматично. Наступні вікна покажуть лише потрібні кроки.'
                      : 'Options incompatible with the selected board are locked automatically. Next screens will show only the needed steps.'}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <button
                      type="button"
                      disabled={bleModeLocked}
                      onClick={() => setConnectionMode('ble')}
                      className={cardInteractive(connectionMode === 'ble', bleModeLocked)}
                    >
                      <ConnectionModeSvg mode="ble" isDark={isDark} />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-extrabold">Bluetooth</span>
                        {bleModeLocked ? (
                          <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                        ) : connectionMode === 'ble' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                        ) : null}
                      </div>
                      <p className="text-xs leading-snug" style={{ color: 'var(--text-muted)' }}>
                        {bleModeLocked
                          ? uk
                            ? 'Заблоковано: репітер не має Bluetooth до BMS.'
                            : 'Locked: repeater has no BMS Bluetooth link.'
                          : uk
                          ? 'Прямо до батареї поруч. Wi-Fi і MQTT не потрібні.'
                          : 'Direct to battery nearby. Wi-Fi and MQTT skipped.'}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setConnectionMode('wifi')}
                      className={cardInteractive(connectionMode === 'wifi', false)}
                    >
                      <ConnectionModeSvg mode="wifi" isDark={isDark} />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-extrabold">
                          {effectiveRole === 'repeater'
                            ? uk ? 'Локальна точка (AP)' : 'Local setup AP'
                            : uk ? 'Домашній Wi-Fi' : 'Home Wi-Fi'}
                        </span>
                        {connectionMode === 'wifi' && (
                          <CheckCircle2 className="w-4 h-4 text-cyan-500 shrink-0" aria-hidden="true" />
                        )}
                      </div>
                      <p className="text-xs leading-snug" style={{ color: 'var(--text-muted)' }}>
                        {effectiveRole === 'repeater'
                          ? uk
                            ? 'Точка 192.168.4.1 для вибору каналу ESP-NOW.'
                            : '192.168.4.1 AP to configure ESP-NOW channel.'
                          : uk
                          ? 'Робота вдома в одній мережі. Поля MQTT заблоковані.'
                          : 'Local home network only. MQTT fields stay locked.'}
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={mqttLocked}
                      onClick={() => setConnectionMode('wifi_mqtt')}
                      className={cardInteractive(connectionMode === 'wifi_mqtt', mqttLocked)}
                    >
                      <ConnectionModeSvg mode="wifi_mqtt" isDark={isDark} />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-extrabold">Wi-Fi + MQTT</span>
                        {mqttLocked ? (
                          <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                        ) : connectionMode === 'wifi_mqtt' ? (
                          <CheckCircle2 className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                        ) : null}
                      </div>
                      <p className="text-xs leading-snug" style={{ color: 'var(--text-muted)' }}>
                        {mqttLocked
                          ? uk
                            ? `Заблоковано: у мережу MQTT виходить лише hub (не ${effectiveRole}).`
                            : `Locked: only hub connects to MQTT (not ${effectiveRole}).`
                          : uk
                          ? 'Доступ через інтернет (порт 8084 за замовчуванням).'
                          : 'Remote internet access (default port 8084).'}
                      </p>
                    </button>
                  </div>

                  {/* Visual note listing locked/unused params */}
                  {lockedReasons.length > 0 && (
                    <div
                      className={`rounded-xl border p-3.5 text-xs space-y-1 ${
                        isDark
                          ? 'bg-slate-950/60 border-slate-800 text-slate-300'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="font-bold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                        <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                        <span>{uk ? 'Заблоковані параметри:' : 'Locked parameters:'}</span>
                      </div>
                      <ul className="list-disc pl-5 space-y-0.5" style={{ color: 'var(--text-muted)' }}>
                        {lockedReasons.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* WINDOW: BLE Diagram */}
              {currentStep?.id === 'ble_diagram' && (
                <div className="space-y-4">
                  <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {uk
                      ? 'Wi-Fi та MQTT не використовуються — ви підключаєтесь напряму по Bluetooth до батареї поруч.'
                      : 'Wi-Fi and MQTT are not used — you connect directly over Bluetooth to the nearby battery.'}
                  </p>
                  <BoardTopologySvg
                    role={effectiveRole}
                    board={board}
                    connectionMode="ble"
                    isDark={isDark}
                    uk={uk}
                  />
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div
                      className="rounded-xl border p-3 flex items-center gap-2 opacity-60"
                      style={{ borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
                    >
                      <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{uk ? 'Домашній Wi-Fi — вимкнено' : 'Home Wi-Fi — locked'}</span>
                    </div>
                    <div
                      className="rounded-xl border p-3 flex items-center gap-2 opacity-60"
                      style={{ borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
                    >
                      <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{uk ? 'MQTT (8084) — вимкнено' : 'MQTT (8084) — locked'}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* WINDOW: Repeater setup AP info */}
              {currentStep?.id === 'repeater_info' && (
                <div className="space-y-4">
                  <BoardTopologySvg
                    role="repeater"
                    board={board}
                    connectionMode="wifi"
                    isDark={isDark}
                    uk={uk}
                  />
                  <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {uk
                      ? 'Репітер не потребує домашнього Wi-Fi чи MQTT. Після прошивки він на 60 секунд піднімає власну точку доступу JBD-Repeater-Setup (пароль 12345678) за адресою 192.168.4.1 для вибору каналу ESP-NOW.'
                      : 'The repeater does not need home Wi-Fi or MQTT. After flashing it opens JBD-Repeater-Setup (password 12345678) at 192.168.4.1 for 60 seconds to set the ESP-NOW channel.'}
                  </p>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div
                      className="rounded-xl border p-3 flex items-center gap-2 opacity-60"
                      style={{ borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
                    >
                      <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{uk ? 'Bluetooth BMS — не використовується' : 'BMS Bluetooth — locked'}</span>
                    </div>
                    <div
                      className="rounded-xl border p-3 flex items-center gap-2 opacity-60"
                      style={{ borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
                    >
                      <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{uk ? 'MQTT (8084) — не використовується' : 'MQTT (8084) — locked'}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* WINDOW: Home Wi-Fi Credentials */}
              {currentStep?.id === 'wifi_creds' && (
                <div className="space-y-4">
                  <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {uk
                      ? 'Плата має бути в тій самій мережі (2,4 ГГц), що й телефон або комп’ютер. Ці дані будуть записані у плату після прошивки.'
                      : 'The board must join the same 2.4 GHz network as your phone or computer. These credentials will be written after flashing.'}
                  </p>

                  <BoardTopologySvg
                    role={effectiveRole}
                    board={board}
                    connectionMode={connectionMode}
                    isDark={isDark}
                    uk={uk}
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

                  {connectionMode === 'wifi' && (
                    <div
                      className="rounded-xl border p-3 flex items-center gap-2 text-xs opacity-65"
                      style={{ borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
                    >
                      <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>
                        {uk
                          ? 'Поля MQTT заблоковані, бо на попередньому кроці вибрано лише домашній Wi-Fi.'
                          : 'MQTT fields are locked because you selected home Wi-Fi only in the previous step.'}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* WINDOW: MQTT Credentials (default port 8084) */}
              {currentStep?.id === 'mqtt_creds' && (
                <div className="space-y-4">
                  <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {uk
                      ? 'Введіть дані вашого MQTT-брокера (адреса сервера, порт 8084 за замовчуванням, логін і пароль) для доступу через інтернет.'
                      : 'Enter your MQTT broker details (server host, default port 8084, username, and password) for internet access.'}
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
                        {uk ? 'Логін перегляду (viewer_user)' : 'Viewer username (viewer_user)'}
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
                        {uk ? 'Пароль перегляду' : 'Viewer password'}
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

                  {actionMode === 'new' && (
                    <div
                      className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t"
                      style={{ borderColor: 'var(--border-card)' }}
                    >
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
                      {buildMqttWssUrl(sanitizeMqttHost(mqttHost), Number(mqttWsPort) || 8084)}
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
                          : isDark
                          ? 'bg-rose-950/35 border-rose-700/50 text-rose-200'
                          : 'bg-rose-50 border-rose-200 text-rose-900'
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

              {/* WINDOW: Display Selection (hub and node only; omitted for repeater) */}
              {currentStep?.id === 'display' && (
                <div className="space-y-5">
                  <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {tBoards.displayStepHint}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <button
                      type="button"
                      onClick={() => setWithDisplay(true)}
                      className={cardInteractive(withDisplay, false)}
                    >
                      <DisplayOptionSvg withDisplay={true} isDark={isDark} />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-base font-extrabold inline-flex items-center gap-2">
                          <Monitor className="w-4 h-4 text-cyan-500 shrink-0" aria-hidden="true" />
                          <span>{tBoards.withDisplayTitle}</span>
                        </span>
                        {withDisplay && (
                          <CheckCircle2 className="w-5 h-5 text-cyan-500 shrink-0" aria-hidden="true" />
                        )}
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                        {tBoards.withDisplayDesc}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setWithDisplay(false)}
                      className={cardInteractive(!withDisplay, false)}
                    >
                      <DisplayOptionSvg withDisplay={false} isDark={isDark} />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-base font-extrabold">{tBoards.withoutDisplayTitle}</span>
                        {!withDisplay && (
                          <CheckCircle2 className="w-5 h-5 text-cyan-500 shrink-0" aria-hidden="true" />
                        )}
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                        {tBoards.withoutDisplayDesc}
                      </p>
                    </button>
                  </div>

                  {/* Runtime driver note (same 10 existing builds, no new .bin files) */}
                  <div
                    className={`rounded-xl border p-3.5 text-xs space-y-1 leading-relaxed ${
                      isDark
                        ? 'bg-slate-950/60 border-slate-800 text-slate-300'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    <div className="font-bold flex flex-wrap items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                      <span>{tBoards.displayRuntimeTitle}</span>
                      <span className="font-mono text-[11px]" style={{ color: 'var(--accent-cyan)' }}>
                        {target.mergedFile}
                      </span>
                    </div>
                    <p style={{ color: 'var(--text-muted)' }}>{tBoards.displayRuntimeBody}</p>
                    <p className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {board === 'c3' ? tBoards.displayPinNoteC3 : tBoards.displayPinNoteS3}
                    </p>
                  </div>

                  {/* Wiring diagram rendered ONLY when "With display" is selected */}
                  {withDisplay ? (
                    <Esp32DisplayWiringDiagram isDark={isDark} board={board} visible={true} />
                  ) : (
                    <div
                      className="rounded-xl border p-3 text-xs leading-relaxed"
                      style={{ borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
                    >
                      {tBoards.displayHiddenNote}
                    </div>
                  )}
                </div>
              )}

              {/* WINDOW: USB Flash */}
              {currentStep?.id === 'flash_action' && (
                <div className="space-y-4">
                  <UsbCableDiagramSvg isDark={isDark} uk={uk} />
                  <p className="text-xs sm:text-sm leading-relaxed text-center max-w-xl mx-auto" style={{ color: 'var(--text-muted)' }}>
                    {uk
                      ? 'Підключіть плату USB-кабелем до комп’ютера і натисніть кнопку запуску. Перед записом з’явиться вікно підтвердження.'
                      : 'Connect your board via USB data cable and click Start. You will confirm before overwriting the board.'}
                  </p>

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

                  <button
                    type="button"
                    disabled={!webSerialSupported || isFlashing}
                    onClick={() => setConfirmOverwrite({ open: true, kind: 'usb_flash' })}
                    className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm sm:text-base font-extrabold flex items-center justify-center gap-2.5 cursor-pointer transition-colors"
                  >
                    {isFlashing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Zap className="w-5 h-5" />}
                    <span>
                      {isFlashing
                        ? getFlashStageLabel()
                        : uk
                        ? 'Запустити прошивку по USB'
                        : 'Start USB flashing'}
                    </span>
                  </button>

                  {isFlashing && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold tabular-nums">
                        <span style={{ color: 'var(--text-primary)' }}>
                          {getFlashStageLabel()}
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
                          className="h-full bg-cyan-500 transition-all duration-150"
                          style={{
                            width: `${isDownloading ? downloadProgress.percent ?? 50 : flashState.status === 'connecting' ? 10 : flashState.status === 'erasing' ? 20 : flashState.percent}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {flashState.status === 'done' && (
                    <div
                      className={`rounded-2xl border p-5 text-center space-y-3 ${
                        isDark
                          ? 'bg-emerald-950/35 border-emerald-500/45 text-emerald-100'
                          : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                      }`}
                    >
                      <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" aria-hidden="true" />
                      <div className="space-y-1">
                        <div className="text-base font-extrabold">{tBoards.flashSuccessTitle}</div>
                        <p className={`text-xs max-w-md mx-auto ${isDark ? 'text-emerald-200/80' : 'text-emerald-900/80'}`}>
                          {tBoards.flashSuccessDesc}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleReconnectNextBoard}
                        className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <RefreshCw className="w-4 h-4" aria-hidden="true" />
                        <span>{tBoards.reconnectNextBoardBtn}</span>
                      </button>
                    </div>
                  )}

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

                  {/* Send entered Wi-Fi / MQTT right after flashing */}
                  {effectiveRole !== 'repeater' && (connectionMode === 'wifi' || connectionMode === 'wifi_mqtt') && (
                    <div className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--border-card)' }}>
                      <div className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                        {uk
                          ? 'Записати введені Wi-Fi' + (connectionMode === 'wifi_mqtt' ? ' та MQTT' : '') + ' у плату:'
                          : 'Send entered Wi-Fi' + (connectionMode === 'wifi_mqtt' ? ' & MQTT' : '') + ' to board:'}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!webSerialSupported || !wifiSsid.trim() || isFlashing}
                          onClick={() => handleProvisionUsb(false)}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Usb className="w-4 h-4" aria-hidden="true" />
                          <span>{uk ? 'Надіслати по USB' : 'Send via USB'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!isWebBluetoothSupported() || !wifiSsid.trim() || isFlashing}
                          onClick={handleProvisionBle}
                          className="min-h-[44px] px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
                          style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                        >
                          <Bluetooth className="w-4 h-4 text-cyan-500" aria-hidden="true" />
                          <span>{uk ? 'Надіслати по Bluetooth' : 'Send via BLE'}</span>
                        </button>
                      </div>
                      {provStage !== 'idle' && (
                        <div
                          className={`text-xs font-medium ${
                            provStage === 'done'
                              ? 'text-emerald-500'
                              : provStage === 'error'
                              ? 'text-rose-400'
                              : ''
                          }`}
                          style={
                            provStage !== 'done' && provStage !== 'error'
                              ? { color: 'var(--text-muted)' }
                              : undefined
                          }
                        >
                          {provStage === 'done' && provResult?.ip ? (
                            <>
                              {uk
                                ? `Wi-Fi збережено (${provTransport.toUpperCase()}). IP плати: ${provResult.ip}${provPong?.version ? ` · v${provPong.version}` : ''}`
                                : `Wi-Fi saved (${provTransport.toUpperCase()}). Board IP: ${provResult.ip}${provPong?.version ? ` · v${provPong.version}` : ''}`}
                              {effectiveRole === 'hub' &&
                                connectionMode === 'wifi_mqtt' &&
                                !provResult.mqtt && (
                                  <span className="block text-amber-400 mt-1">
                                    {provResult.errorText ||
                                      provResult.error ||
                                      (uk
                                        ? 'Wi-Fi підключено, але MQTT ще не з’єднався — перевірте логін/пароль/префікс.'
                                        : 'Wi-Fi connected, but MQTT did not connect yet — check login/password/prefix.')}
                                  </span>
                                )}
                            </>
                          ) : provStage === 'error' ? (
                            provError || (uk ? 'Помилка передачі налаштувань.' : 'Failed to send settings.')
                          ) : (
                            ({
                              waiting_reboot: uk ? 'Очікування перезавантаження плати…' : 'Waiting for board reboot…',
                              opening: uk ? 'Відкриття USB-порту…' : 'Opening USB port…',
                              waiting_boot: uk ? 'Очікування відповіді плати по USB…' : 'Waiting for board reply over USB…',
                              board_replied: uk ? 'Плата відповіла, підготовка налаштувань…' : 'Board replied, preparing settings…',
                              sending: uk ? 'Надсилання Wi-Fi/MQTT налаштувань…' : 'Sending Wi-Fi/MQTT settings…',
                              waiting: uk ? 'Плата підключається до Wi-Fi та зберігає налаштування…' : 'Board is connecting to Wi-Fi and saving settings…',
                              connecting: uk ? 'Підключення по Bluetooth…' : 'Connecting via Bluetooth…',
                            } as Record<string, string>)[provStage] ||
                            `${uk ? 'Стан:' : 'Status:'} ${provStage}`
                          )}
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

              {/* WINDOW: Direct Bluetooth Connect */}
              {currentStep?.id === 'ble_connect' && (
                <div className="space-y-4">
                  <BoardTopologySvg
                    role={effectiveRole}
                    board={board}
                    connectionMode="ble"
                    isDark={isDark}
                    uk={uk}
                  />
                  <p className="text-xs sm:text-sm leading-relaxed text-center max-w-xl mx-auto" style={{ color: 'var(--text-muted)' }}>
                    {uk
                      ? 'Підійдіть на 3–5 метрів до батареї з увімкненим Bluetooth і натисніть кнопку нижче.'
                      : 'Stand within 3–5 meters of your battery with Bluetooth enabled and press the button below.'}
                  </p>
                  <div className="flex justify-center">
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
                      className="min-h-[48px] px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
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

              {/* WINDOW: Wi-Fi Reachability Check */}
              {currentStep?.id === 'wifi_test' && (
                <div className="space-y-4">
                  <BoardTopologySvg
                    role={effectiveRole}
                    board={board}
                    connectionMode={connectionMode}
                    isDark={isDark}
                    uk={uk}
                  />
                  <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {isHttpsPage && !isLocalBoardHost(boardIp)
                      ? uk
                        ? 'Браузер блокує прямий HTTP-запит з HTTPS-сторінки. Відкрийте веб-інтерфейс окремо або використовуйте хмару. Цей крок не блокує перехід далі.'
                        : 'Browser blocks direct HTTP requests from an HTTPS page. Open the web UI separately or use the cloud. This step does not block continuing.'
                      : uk
                        ? 'Плата має бути в тій самій мережі, що й телефон або комп’ютер. Натисніть «Перевірити зв’язок» або відкрийте веб-інтерфейс.'
                        : 'The board must be on the same network as your phone or computer. Click "Test connection" or open the web UI.'}
                  </p>
                  <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                    <div className="flex-1 space-y-1.5">
                      <label htmlFor="boards-ip-input" className="block text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                        {uk ? 'IP-адреса плати' : 'Board IP address'}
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
                    {isHttpsPage && !isLocalBoardHost(boardIp) ? (
                      <a
                        href={boardUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          const cleanIp = boardIp.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
                          if (!cleanIp) return;
                          setWifiTestState('ok');
                          setWifiTestDetail(
                            uk
                              ? `Веб-інтерфейс http://${cleanIp} відкрито у новій вкладці.`
                              : `Web UI http://${cleanIp} opened in a new tab.`
                          );
                        }}
                        className="min-h-[44px] px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0"
                      >
                        <ExternalLink className="w-4 h-4" aria-hidden="true" />
                        <span>{uk ? 'Веб-інтерфейс' : 'Web UI'}</span>
                      </a>
                    ) : (
                      <>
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
                          onClick={() => {
                            const cleanIp = boardIp.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
                            if (!cleanIp) return;
                            setWifiTestState('ok');
                            setWifiTestDetail(
                              uk
                                ? `Веб-інтерфейс http://${cleanIp} відкрито у новій вкладці.`
                                : `Web UI http://${cleanIp} opened in a new tab.`
                            );
                          }}
                          className="min-h-[44px] px-4 py-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
                          style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                        >
                          <ExternalLink className="w-4 h-4 text-cyan-500" aria-hidden="true" />
                          <span>{uk ? 'Веб-інтерфейс' : 'Web UI'}</span>
                        </a>
                      </>
                    )}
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
                  {(wifiTestState === 'mixed_content' || (isHttpsPage && !isLocalBoardHost(boardIp) && wifiTestState === 'idle')) && (
                    <div
                      className={`rounded-xl border p-3.5 text-xs font-semibold flex items-start gap-2 ${
                        isDark
                          ? 'bg-amber-950/35 border-amber-700/50 text-amber-200'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        {wifiTestDetail ||
                          (uk
                            ? 'Браузер блокує прямий HTTP-запит з HTTPS-сторінки. Відкрийте веб-інтерфейс окремо або використовуйте хмару.'
                            : 'Browser blocks direct HTTP requests from an HTTPS page. Open the web UI separately or use the cloud.')}
                      </span>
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
                            ? 'Плата не відповіла на локальний запит. Перевірте живлення та мережу або використовуйте хмару.'
                            : 'Board did not respond to the local request. Check power and network or use the cloud.')}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* WINDOW: Update Existing Board */}
              {currentStep?.id === 'update_action' && (
                <div className="space-y-4">
                  <LegacyMqttBanner />
                  <HubOtaStatusBanner />

                  {selectedDiscoveredBoard && (
                    <div
                      className="rounded-xl border p-4 space-y-1.5 text-xs"
                      style={{ borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-card-alt)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                            {selectedDiscoveredBoard.label}
                          </span>
                          {selectedDiscoveredBoard.hasUpdate && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-600 text-white text-[11px] font-bold">
                              {tBoards.updateBadge}
                            </span>
                          )}
                        </div>
                        <span
                          className={`font-mono tabular-nums font-bold ${
                            selectedDiscoveredBoard.hasUpdate ? 'text-amber-500' : ''
                          }`}
                          style={!selectedDiscoveredBoard.hasUpdate ? { color: 'var(--text-muted)' } : undefined}
                        >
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
                        return <p style={{ color: 'var(--text-muted)' }}>{notes.text}</p>;
                      })()}
                    </div>
                  )}

                  {hubOtaNotice && (
                    <div className="rounded-xl border p-3 text-xs font-semibold" style={{ borderColor: 'var(--border-card)' }}>
                      {hubOtaNotice}
                    </div>
                  )}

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
                          ? `Завантажити ${target.appFile}`
                          : `Download ${target.appFile}`}
                      </span>
                    </a>

                    <button
                      type="button"
                      disabled={!webSerialSupported || isFlashing}
                      onClick={() => setConfirmOverwrite({ open: true, kind: 'usb_flash' })}
                      className="min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-700 hover:bg-slate-600 disabled:opacity-45 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Usb className="w-4 h-4" aria-hidden="true" />
                      <span>{uk ? 'Прошити по USB' : 'Flash via USB'}</span>
                    </button>
                  </div>

                  {effectiveRole === 'node' && (
                    <div className="pt-3 border-t" style={{ borderColor: 'var(--border-card)' }}>
                      <NodesOtaTab
                        isDark={isDark}
                        manifest={manifest}
                        onNavigateToMqtt={() => {
                          setConnectionMode('wifi_mqtt');
                        }}
                        onNavigateToUsb={() => {
                          setViewSection('wizard');
                          setActionMode('update');
                          setConnectionMode('wifi');
                          setStepIndex(0);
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
            </div>

            {/* Bottom Back / Next Navigation Bar inside the Step Window */}
            <div
              className="pt-4 border-t flex items-center justify-between gap-3"
              style={{ borderColor: 'var(--border-card)' }}
            >
              <button
                type="button"
                disabled={clampedStepIndex === 0}
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="min-h-[44px] px-4 py-2 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>{uk ? 'Назад' : 'Back'}</span>
              </button>

              {clampedStepIndex < steps.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.min(steps.length - 1, i + 1))}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>{uk ? 'Далі' : 'Next'}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <span className="text-xs font-bold inline-flex items-center gap-1.5 text-emerald-500 whitespace-nowrap shrink-0">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>{uk ? 'Завершальний крок' : 'Final step'}</span>
                </span>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Mandatory Overwrite Confirmation Dialog */}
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
                  else executeUsbFlash(usbPort);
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
