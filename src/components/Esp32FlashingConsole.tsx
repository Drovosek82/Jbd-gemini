import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  Github,
  Globe,
  Languages,
  Loader2,
  Lock,
  Monitor,
  Radio,
  RefreshCw,
  RotateCcw,
  Router,
  Terminal,
  Trash2,
  Unlock,
  Upload,
  Usb,
  Wifi,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  espWebFlasher,
  isWebSerialSupported,
  DownloadProgress,
  FlashState,
  FirmwareBoard,
  FirmwareLang,
  FirmwareManifest,
  FirmwareRole,
  VerificationCheckStatus,
  getFirmwareTarget,
  getGitHubReleaseAppUrl,
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL,
} from '../lib/espWebFlasher';
import { firmwareUpdates, DeviceFirmwareStatus, resolveLocalizedNotes } from '../lib/firmwareUpdates';
import { esp32WifiService } from '../lib/esp32WifiService';
import { mqttCloudService } from '../lib/mqttCloudService';
import { langManager, translations } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';
import { Esp32DisplayWiringDiagram } from './Esp32DisplayWiringDiagram';
import { HubOtaStatusBanner } from './HubOtaStatusBanner';
import { LegacyMqttBanner } from './LegacyMqttBanner';
import { MqttCloudTab } from './MqttCloudTab';
import { NodesOtaTab } from './NodesOtaTab';
import { OnboardingWizard } from './OnboardingWizard';
import { LS_KEYS, safeGetItem, safeSetItem } from '../lib/storageManager';

type FlasherTab = 'usb' | 'wifi' | 'nodes' | 'cloud';

const STORAGE_KEY_ROLE = LS_KEYS.FLASHER_ROLE;
const STORAGE_KEY_BOARD = LS_KEYS.FLASHER_BOARD;
const STORAGE_KEY_FW_LANG = LS_KEYS.FLASHER_FW_LANG;
const STORAGE_KEY_BOARD_ADDRESS = LS_KEYS.FLASHER_BOARD_ADDRESS;

interface Esp32FlashingConsoleProps {
  onChangeTab?: (tab: string) => void;
  requestedSubTab?: {
    tab: FlasherTab;
    focusDeviceId?: string;
    scrollToUpdate?: boolean;
    seq: number;
  } | null;
}

function loadSavedRole(): FirmwareRole {
  const val = safeGetItem(STORAGE_KEY_ROLE);
  if (val === 'hub' || val === 'node' || val === 'repeater') return val;
  return 'hub';
}

function loadSavedBoard(): FirmwareBoard {
  const val = safeGetItem(STORAGE_KEY_BOARD);
  return val === 'c3' ? 'c3' : 's3';
}

function loadSavedFwLang(fallback: FirmwareLang): FirmwareLang {
  const val = safeGetItem(STORAGE_KEY_FW_LANG);
  if (val === 'uk' || val === 'en') return val;
  return fallback;
}

function loadSavedBoardAddress(): string {
  const val = safeGetItem(STORAGE_KEY_BOARD_ADDRESS);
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

interface FormattedError {
  title: string;
  tips?: string[];
}

function formatErrorMessage(rawError: string | null, lang: 'uk' | 'en'): FormattedError | null {
  if (!rawError) return null;
  const lower = rawError.toLowerCase();
  const errs = translations[lang].flasherPage.errors;

  if (lower.includes('невідповідність плати') || lower.includes('chip mismatch')) {
    return {
      title: rawError,
    };
  }

  if (lower.includes('notfounderror') || lower.includes('скасовано') || lower.includes('cancelled')) {
    return {
      title: errs.portCancelledTitle,
    };
  }

  if (
    lower.includes('failed to open serial port') ||
    lower.includes('не вдалося відкрити послідовний порт') ||
    lower.includes('serialport') ||
    lower.includes('already open') ||
    lower.includes('invalidstateerror') ||
    lower.includes('in use') ||
    lower.includes('access')
  ) {
    return {
      title: errs.openPortTitle,
      tips: errs.openPortTips,
    };
  }

  if (lower.includes('failed to connect') || lower.includes('timed out') || lower.includes('sync')) {
    return {
      title: errs.noResponseTitle,
      tips: errs.noResponseTips,
    };
  }

  return { title: rawError };
}

type AvailabilityStatus = 'checking' | 'ready' | 'unavailable';

export const Esp32FlashingConsole: React.FC<Esp32FlashingConsoleProps> = ({
  requestedSubTab,
}) => {
  const [activeTab, setActiveTab] = useState<FlasherTab>(requestedSubTab?.tab || 'usb');
  const [isDark, setIsDark] = useState(themeManager.theme === 'dark');

  // Target selection (Role x Board x Firmware Language = 10 images)
  const [board, setBoard] = useState<FirmwareBoard>(() => loadSavedBoard());
  const [role, setRole] = useState<FirmwareRole>(() => {
    const savedBoard = loadSavedBoard();
    const savedRole = loadSavedRole();
    return savedBoard === 'c3' && savedRole === 'hub' ? 'node' : savedRole;
  });
  const [fwLang, setFwLang] = useState<FirmwareLang>(() => loadSavedFwLang(langManager.lang));
  const [showWiring, setShowWiring] = useState(false);

  const effectiveRole: FirmwareRole = board === 'c3' && role === 'hub' ? 'node' : role;
  const target = useMemo(
    () => getFirmwareTarget(effectiveRole, board, fwLang),
    [effectiveRole, board, fwLang]
  );

  // Manifest & availability state
  const [manifest, setManifest] = useState<FirmwareManifest | null>(() => firmwareUpdates.manifest);
  const [availability, setAvailability] = useState<AvailabilityStatus>('checking');
  const [availableSizeBytes, setAvailableSizeBytes] = useState<number | null>(null);
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [githubBinUrl, setGithubBinUrl] = useState<string | null>(null);
  const [otaAppUrl, setOtaAppUrl] = useState<string>(() => getGitHubReleaseAppUrl(target));

  // Flasher service state
  const [flashState, setFlashState] = useState<FlashState>(espWebFlasher.state);
  const [logs, setLogs] = useState<string[]>([...espWebFlasher.logs]);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress>({
    loaded: 0,
    total: 0,
    percent: null,
  });
  const [uiError, setUiError] = useState<string | null>(null);

  // Advanced USB options (collapsed by default)
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [customFile, setCustomFile] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [flashAddress, setFlashAddress] = useState<0x0 | 0x10000>(0x0);
  const [baudrate, setBaudrate] = useState<921600 | 460800 | 115200>(921600);
  const [eraseAll, setEraseAll] = useState<boolean>(false);
  const [serialOpMode, setSerialOpMode] = useState<'flash' | 'erase'>('flash');
  const [confirmEraseOnly, setConfirmEraseOnly] = useState<boolean>(false);

  // WiFi OTA tab state
  const [boardIp, setBoardIp] = useState<string>(() => loadSavedBoardAddress());
  const [expandedNotesIds, setExpandedNotesIds] = useState<Record<string, boolean>>({});
  const [highlightedDeviceId, setHighlightedDeviceId] = useState<string | null>(null);
  const [showTargetNotes, setShowTargetNotes] = useState(false);
  const [confirmHubOta, setConfirmHubOta] = useState(false);
  const [hubOtaNotice, setHubOtaNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const logContainerRef = useRef<HTMLDivElement>(null);
  const wifiStep1Ref = useRef<HTMLDivElement>(null);
  const updatesSectionRef = useRef<HTMLDivElement>(null);
  const deviceCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const autoScrollLogsRef = useRef<boolean>(true);

  const lang = langManager.lang;
  const t = translations[lang].flasherPage;
  const webSerialSupported = isWebSerialSupported();

  const checkAvailability = useCallback(async (mergedFile: string, currentManifest?: FirmwareManifest | null) => {
    setAvailability('checking');
    setAvailableSizeBytes(null);
    setAvailableVersion(null);
    setGithubBinUrl(null);
    const mf = currentManifest !== undefined ? currentManifest : await firmwareUpdates.checkForUpdates();
    if (mf) setManifest(mf);
    const res = await espWebFlasher.checkGitHubRawAvailability(mergedFile, mf);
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
  }, [target]);

  const [, setLangTick] = useState(0);

  useEffect(() => {
    if (!requestedSubTab?.tab) return;
    setActiveTab(requestedSubTab.tab);

    if (requestedSubTab.tab === 'wifi' && (requestedSubTab.scrollToUpdate || requestedSubTab.focusDeviceId)) {
      const targetId =
        requestedSubTab.focusDeviceId ||
        firmwareUpdates.getUpdatableDevices()[0]?.id ||
        null;
      setHighlightedDeviceId(targetId);

      const scrollTimer = window.setTimeout(() => {
        const cardEl = targetId ? deviceCardRefs.current[targetId] : null;
        const scrollEl = cardEl || updatesSectionRef.current;
        scrollEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);

      const clearTimer = window.setTimeout(() => {
        setHighlightedDeviceId((cur) => (cur === targetId ? null : cur));
      }, 9000);

      return () => {
        window.clearTimeout(scrollTimer);
        window.clearTimeout(clearTimer);
      };
    }
  }, [requestedSubTab]);

  useEffect(() => {
    const unsubLang = langManager.subscribe(() => {
      setLangTick((tick) => tick + 1);
    });
    const unsubTheme = themeManager.subscribe(() => {
      setIsDark(themeManager.theme === 'dark');
    });
    const unsubFlasher = espWebFlasher.subscribe(() => {
      setFlashState({ ...espWebFlasher.state });
      setLogs([...espWebFlasher.logs]);
    });
    const unsubUpdates = firmwareUpdates.subscribe(() => {
      setLangTick((tick) => tick + 1);
      if (firmwareUpdates.manifest) {
        setManifest(firmwareUpdates.manifest);
      }
    });
    const unsubMqtt = mqttCloudService.subscribe(() => {
      setLangTick((tick) => tick + 1);
    });
    const unsubWifi = esp32WifiService.subscribe(() => {
      setLangTick((tick) => tick + 1);
    });
    return () => {
      unsubLang();
      unsubTheme();
      unsubFlasher();
      unsubUpdates();
      unsubMqtt();
      unsubWifi();
    };
  }, []);

  useEffect(() => {
    if (activeTab === 'wifi' && esp32WifiService.isConnected()) {
      esp32WifiService.fetchOtaStatus();
    }
  }, [activeTab]);

  // Trigger fresh manifest check whenever opening the Flasher tab (mount)
  useEffect(() => {
    let cancelled = false;
    firmwareUpdates.checkForUpdates().then((mf) => {
      if (!cancelled && mf) setManifest(mf);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist role, board & firmware language choices in localStorage
  useEffect(() => {
    safeSetItem(STORAGE_KEY_ROLE, effectiveRole);
    safeSetItem(STORAGE_KEY_BOARD, board);
    safeSetItem(STORAGE_KEY_FW_LANG, fwLang);
  }, [effectiveRole, board, fwLang]);

  // Persist last board IP address in localStorage
  useEffect(() => {
    safeSetItem(STORAGE_KEY_BOARD_ADDRESS, boardIp);
  }, [boardIp]);

  // Check file availability whenever target or manifest changes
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

  useEffect(() => {
    const el = logContainerRef.current;
    if (advancedOpen && el && autoScrollLogsRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs, advancedOpen]);

  const handleSelectRole = (nextRole: FirmwareRole) => {
    setRole(nextRole);
    if (nextRole === 'hub' && board === 'c3') {
      setBoard('s3');
    }
    setUiError(null);
  };

  const handleSelectBoard = (nextBoard: FirmwareBoard) => {
    setBoard(nextBoard);
    if (nextBoard === 'c3' && role === 'hub') {
      setRole('node');
    }
    setUiError(null);
  };

  const handleSelectFwLang = (nextLang: FirmwareLang) => {
    setFwLang(nextLang);
    setUiError(null);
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

  const boardUrl = useMemo(() => normalizeBoardUrl(boardIp), [boardIp]);

  const displayedError = useMemo(
    () => formatErrorMessage(uiError || flashState.error, lang),
    [uiError, flashState.error, lang]
  );

  const handleLocalFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const data = new Uint8Array(buffer);
    setCustomFile({ name: file.name, data });
    setUiError(null);
    espWebFlasher.resetState();

    const lower = file.name.toLowerCase();
    if (lower.includes('merged')) {
      setFlashAddress(0x0);
    } else if (lower.includes('app')) {
      setFlashAddress(0x10000);
    }
    e.target.value = '';
  };

  const handleFlash = async () => {
    if (isFlashing) return;
    setSerialOpMode('flash');
    setConfirmEraseOnly(false);
    setUiError(null);
    espWebFlasher.resetState();

    if (!webSerialSupported) {
      setUiError(t.errNoWebSerial);
      return;
    }

    let port: SerialPort | null = null;
    try {
      // Request USB port immediately inside the user click gesture
      port = await espWebFlasher.requestSerialPort();
      if (!port) {
        setUiError(t.errCancelled);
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
        setDownloadProgress({
          loaded: 0,
          total: availableSizeBytes || 0,
          percent: 0,
        });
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
          // ignore cleanup close error
        }
      }
      setUiError(err?.message || String(err));
    }
  };

  const handleEraseOnly = async () => {
    if (isFlashing) return;
    setSerialOpMode('erase');
    setConfirmEraseOnly(false);
    setUiError(null);
    espWebFlasher.resetState();

    if (!webSerialSupported) {
      setUiError(t.errNoWebSerial);
      return;
    }

    let port: SerialPort | null = null;
    try {
      port = await espWebFlasher.requestSerialPort();
      if (!port) {
        setUiError(t.errCancelled);
        return;
      }
      await espWebFlasher.eraseFlashOnly({ baudrate, port });
      port = null;
    } catch (err: any) {
      if (port && port.readable) {
        try {
          await port.close();
        } catch {
          // ignore cleanup close error
        }
      }
      setUiError(err?.message || String(err));
    }
  };

  const downloadDetail = (() => {
    if (!isDownloading) return '';
    const loadedKb = Math.round(downloadProgress.loaded / 1024);
    const totalKb = downloadProgress.total > 0 ? Math.round(downloadProgress.total / 1024) : 0;
    if (downloadProgress.percent !== null) {
      return totalKb > 0
        ? `${downloadProgress.percent}% (${loadedKb}/${totalKb} KB)`
        : `${downloadProgress.percent}%`;
    }
    return loadedKb > 0 ? `${loadedKb} KB` : '...';
  })();

  const statusLabel = (() => {
    if (isDownloading) {
      return downloadProgress.percent !== null
        ? `${t.flashingDownloading} ${downloadProgress.percent}%`
        : t.flashingDownloading;
    }
    switch (flashState.status) {
      case 'connecting':
        return t.flashingConnecting;
      case 'erasing':
        return t.flashingErasing;
      case 'flashing':
        return `${t.flashingWriting}... ${flashState.percent}%`;
      case 'verifying_md5':
        return t.flashingVerifyingMd5;
      case 'resetting':
        return t.flashingResetting;
      case 'verifying_boot':
        return t.flashingVerifyingBoot;
      case 'verifying_erase':
        return t.flashingVerifyingErase;
      default:
        return t.flashBtn;
    }
  })();

  const formatPongRole = (r?: string) => {
    if (r === 'hub') return lang === 'uk' ? 'хаб' : 'hub';
    if (r === 'node') return lang === 'uk' ? 'вузол' : 'node';
    if (r === 'repeater') return lang === 'uk' ? 'репітер' : 'repeater';
    return r || '—';
  };

  const renderCheckIcon = (st: VerificationCheckStatus) => {
    if (st === 'pass') return <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />;
    if (st === 'warn') return <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />;
    if (st === 'fail') return <XCircle className="w-4 h-4 text-red-500 shrink-0" />;
    return <Clock className="w-4 h-4 text-slate-400 shrink-0" />;
  };

  const cardClass = isDark
    ? 'bg-slate-900/90 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900 shadow-sm';

  const subtleCardClass = isDark
    ? 'bg-slate-950/70 border-slate-800 text-slate-300'
    : 'bg-slate-50 border-slate-200 text-slate-700';

  const inputClass = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-100 focus:border-cyan-500'
    : 'bg-white border-slate-300 text-slate-900 focus:border-cyan-600';

  const optionBtnClass = (selected: boolean, disabled = false) =>
    `flex-1 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
      disabled
        ? isDark
          ? 'bg-slate-900/40 border-slate-800 text-slate-600 cursor-not-allowed opacity-60'
          : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed opacity-70'
        : selected
        ? 'bg-cyan-600 border-cyan-500 text-white shadow-sm cursor-pointer'
        : isDark
        ? 'bg-slate-950/70 border-slate-700 text-slate-300 hover:border-cyan-500/60 cursor-pointer'
        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-cyan-500/60 cursor-pointer'
    }`;

  return (
    <div className="max-w-3xl mx-auto pb-10 space-y-5 animate-fadeIn">
      {/* Mode switcher: First Install (USB) / WiFi Update / Nodes (OTA) / Cloud (MQTT) */}
      <div
        className={`grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 rounded-2xl border ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
        }`}
      >
        <button
          type="button"
          onClick={() => setActiveTab('usb')}
          className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'usb'
              ? 'bg-cyan-600 text-white shadow-md shadow-cyan-500/20'
              : isDark
              ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <Usb className="w-4 h-4 shrink-0" />
          <span className="truncate">{t.tabUsb}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('wifi')}
          className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'wifi'
              ? 'bg-cyan-600 text-white shadow-md shadow-cyan-500/20'
              : isDark
              ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <Wifi className="w-4 h-4 shrink-0" />
          <span className="truncate">{t.tabWifi}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('nodes')}
          className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'nodes'
              ? 'bg-cyan-600 text-white shadow-md shadow-cyan-500/20'
              : isDark
              ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <Cpu className="w-4 h-4 shrink-0" />
          <span className="truncate">{t.tabNodes}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('cloud')}
          className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'cloud'
              ? 'bg-cyan-600 text-white shadow-md shadow-cyan-500/20'
              : isDark
              ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <Globe className="w-4 h-4 shrink-0" />
          <span className="truncate">{t.tabCloud}</span>
        </button>
      </div>

      {/* Role, Board & Firmware Language Selector (shared between USB and WiFi tabs) */}
      {(activeTab === 'usb' || activeTab === 'wifi') && (
      <div className={`rounded-2xl border p-5 space-y-4 ${cardClass}`}>
        {/* 1. Compile-time Role Selector */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-xs font-bold uppercase tracking-wider opacity-70">
              {t.roleLabel}
            </label>
            <span className="text-[11px] opacity-70">{t.roleLockedNote}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {([
              { id: 'hub' as FirmwareRole, label: t.roleHub, desc: t.roleHubDesc, icon: Router },
              { id: 'node' as FirmwareRole, label: t.roleNode, desc: t.roleNodeDesc, icon: Cpu },
              { id: 'repeater' as FirmwareRole, label: t.roleRepeater, desc: t.roleRepeaterDesc, icon: Radio },
            ]).map((item) => {
              const Icon = item.icon;
              const selected = effectiveRole === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isFlashing}
                  onClick={() => handleSelectRole(item.id)}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer space-y-1 ${
                    isFlashing
                      ? 'opacity-60 cursor-not-allowed'
                      : selected
                      ? 'bg-cyan-600/15 border-cyan-500 ring-1 ring-cyan-500/40'
                      : isDark
                      ? 'bg-slate-950/70 border-slate-700 hover:border-cyan-500/60'
                      : 'bg-slate-50 border-slate-200 hover:border-cyan-500/60'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-bold">
                    <Icon className={`w-4 h-4 shrink-0 ${selected ? 'text-cyan-400' : 'opacity-75'}`} />
                    <span>{item.label}</span>
                  </div>
                  <p className="text-[11px] opacity-75 leading-snug">{item.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Board & Language Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider opacity-70">
              {t.boardLabel}
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={isFlashing}
                onClick={() => handleSelectBoard('s3')}
                className={optionBtnClass(board === 's3', isFlashing)}
              >
                <Cpu className="w-4 h-4 shrink-0" />
                <span>{t.boardS3}</span>
              </button>
              <button
                type="button"
                disabled={isFlashing}
                onClick={() => handleSelectBoard('c3')}
                className={optionBtnClass(board === 'c3', isFlashing)}
              >
                <Cpu className="w-4 h-4 shrink-0" />
                <span>{t.boardC3}</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider opacity-70">
              {t.fwLangLabel}
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={isFlashing}
                onClick={() => handleSelectFwLang('uk')}
                className={optionBtnClass(fwLang === 'uk', isFlashing)}
              >
                <Languages className="w-4 h-4 shrink-0" />
                <span>{t.fwLangUk}</span>
              </button>
              <button
                type="button"
                disabled={isFlashing}
                onClick={() => handleSelectFwLang('en')}
                className={optionBtnClass(fwLang === 'en', isFlashing)}
              >
                <Languages className="w-4 h-4 shrink-0" />
                <span>{t.fwLangEn}</span>
              </button>
            </div>
          </div>
        </div>

        {/* ESP32-C3 constraints note */}
        {board === 'c3' && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              isDark
                ? 'bg-sky-950/35 border-sky-700/50 text-sky-200'
                : 'bg-sky-50 border-sky-200 text-sky-900'
            }`}
          >
            <p className="font-semibold">{t.c3RolesNote}</p>
          </div>
        )}

        {/* Runtime Display Driver info note */}
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
            isDark
              ? 'bg-slate-950/60 border-slate-800 text-slate-300'
              : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <Monitor className="w-4 h-4 text-cyan-500 shrink-0 mt-0.5" />
          <p className="leading-relaxed">{t.displayRuntimeNote}</p>
        </div>

        {/* Availability status bar (USB tab) */}
        {activeTab === 'usb' && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${subtleCardClass}`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {availability === 'checking' && (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-500 shrink-0" />
                  <span>{t.fileChecking}</span>
                </>
              )}
              {availability === 'ready' && (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span className="font-bold text-emerald-500">{t.fileReady}</span>
                  {availableVersion && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-mono text-[11px] font-semibold">
                      v{availableVersion}
                    </span>
                  )}
                  <span className="font-mono opacity-80 truncate">{target.mergedFile}</span>
                  {availableSizeBytes !== null && (
                    <span className="opacity-65">
                      ({(availableSizeBytes / 1024 / 1024).toFixed(2)} MB)
                    </span>
                  )}
                </>
              )}
              {availability === 'unavailable' && (
                <>
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                  <span className="font-bold text-amber-500">{t.fileUnavailable}</span>
                  <span className="font-mono opacity-80 truncate">{target.mergedFile}</span>
                </>
              )}
            </div>

            {availability === 'unavailable' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => checkAvailability(target.mergedFile, null)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                    isDark
                      ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                      : 'border-slate-300 hover:bg-white text-slate-700'
                  }`}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t.recheckBtn}</span>
                </button>
                <a
                  href={GITHUB_RELEASES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-cyan-500/40 text-cyan-500 hover:bg-cyan-500/10 text-xs font-semibold"
                >
                  <span>{t.githubReleasesLink}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}
          </div>
        )}

        {/* Collapsible release notes ("Що нового") for selected target when present in manifest */}
        {(() => {
          const entry = manifest?.images?.[target.key];
          const localized = resolveLocalizedNotes(entry, lang);
          if (!localized.text) return null;
          return (
            <div className={`rounded-xl border px-3.5 py-2 text-xs ${subtleCardClass}`}>
              <button
                type="button"
                onClick={() => setShowTargetNotes((prev) => !prev)}
                className="inline-flex items-center gap-1.5 font-semibold cursor-pointer hover:text-cyan-400 transition-colors"
              >
                {showTargetNotes ? (
                  <ChevronDown className="w-3.5 h-3.5 text-cyan-500" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-cyan-500" />
                )}
                <span>{t.whatsNewToggle}</span>
                {entry?.version && (
                  <span className="font-mono opacity-75">v{entry.version}</span>
                )}
              </button>
              {showTargetNotes && (
                <p className="mt-1.5 pl-5 opacity-85 leading-relaxed">
                  {localized.isFallbackLang && localized.originalLang && (
                    <span className="mr-1.5 px-1 py-0.5 rounded bg-slate-500/20 text-[10px] font-mono uppercase opacity-80">
                      {localized.originalLang}
                    </span>
                  )}
                  {localized.text}
                </p>
              )}
            </div>
          );
        })()}
      </div>
      )}

      {/* TAB 1: FIRST INSTALL (USB) */}
      {activeTab === 'usb' && (
        <div className="space-y-4">
          {/* Browser & Reset Warning */}
          <div
            className={`rounded-2xl border p-4 flex items-start gap-3 ${
              !webSerialSupported
                ? isDark
                  ? 'bg-red-950/40 border-red-700/60 text-red-200'
                  : 'bg-red-50 border-red-200 text-red-900'
                : isDark
                ? 'bg-amber-950/30 border-amber-700/50 text-amber-200'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <AlertTriangle
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                !webSerialSupported ? 'text-red-500' : 'text-amber-500'
              }`}
            />
            <div className="text-xs sm:text-sm space-y-1">
              <div className="font-bold">{t.usbWarningTitle}</div>
              <p>
                {!webSerialSupported ? t.usbWarningBrowserUnsupported : t.usbWarningBrowser}
              </p>
              <p className="opacity-90">{t.usbWarningReset}</p>
            </div>
          </div>

          {/* Onboarding Wizard (mode selector + pre-flash WSS check + USB/BLE auto-provisioning) */}
          <OnboardingWizard
            isDark={isDark}
            flashDone={flashState.status === 'done'}
            selectedRole={effectiveRole}
            onSaveBoardIp={(ip) => setBoardIp(ip)}
          />

          {/* Step 1: Connect board via USB */}
          <div className={`rounded-2xl border p-5 space-y-2.5 ${cardClass}`}>
            <div className="flex items-center gap-2.5">
              <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-cyan-500/15 text-cyan-500 border border-cyan-500/30">
                {t.step1Label}
              </span>
              <h2 className="text-base font-bold">{t.step1Title}</h2>
            </div>
            <p
              className={`text-xs sm:text-sm leading-relaxed ${
                isDark ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              {t.step1Hint}
            </p>
          </div>

          {/* Step 2: Big Flash Button + Progress + Done / Error */}
          <div className={`rounded-2xl border p-5 space-y-4 ${cardClass}`}>
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-cyan-500/15 text-cyan-500 border border-cyan-500/30">
                  {t.step2Label}
                </span>
                <h2 className="text-base font-bold">{t.step2Title}</h2>
              </div>
              <p className={`text-xs sm:text-sm ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                {customFile ? (
                  `${customFile.name} • 0x${flashAddress.toString(16).toUpperCase()}`
                ) : (
                  <>
                    {t.step2DescPrefix}{' '}
                    <span className="font-mono font-semibold">{target.mergedFile}</span>{' '}
                    {t.step2DescSuffix}
                  </>
                )}
              </p>
            </div>

            <button
              type="button"
              onClick={handleFlash}
              disabled={!webSerialSupported || isFlashing}
              className={`w-full py-4 px-6 rounded-2xl text-base font-extrabold flex items-center justify-center gap-3 transition-all cursor-pointer ${
                !webSerialSupported || isFlashing
                  ? isDark
                    ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  : 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white shadow-lg shadow-cyan-500/25 active:scale-[0.99]'
              }`}
            >
              {isFlashing ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Zap className="w-5 h-5" />
              )}
              <span>{statusLabel}</span>
            </button>

            {/* Progress bar (Step 2 flashing only) */}
            {serialOpMode === 'flash' && (isFlashing || flashState.status === 'done') && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium gap-2">
                  <span className={isDark ? 'text-slate-300' : 'text-slate-700'}>
                    {statusLabel}
                  </span>
                  <span className="font-mono font-bold text-cyan-500 shrink-0">
                    {isDownloading
                      ? downloadDetail
                      : flashState.status === 'connecting' || flashState.status === 'erasing'
                      ? '...'
                      : `${flashState.percent}%`}
                  </span>
                </div>
                <div
                  className={`w-full h-3 rounded-full overflow-hidden ${
                    isDark ? 'bg-slate-800' : 'bg-slate-200'
                  }`}
                >
                  <div
                    className={`h-full transition-all duration-150 ${
                      flashState.status === 'done'
                        ? 'bg-emerald-500'
                        : (isDownloading && downloadProgress.percent === null) ||
                          flashState.status === 'connecting' ||
                          flashState.status === 'erasing'
                        ? 'bg-gradient-to-r from-cyan-500 via-sky-400 to-blue-500 animate-pulse'
                        : 'bg-gradient-to-r from-cyan-500 to-blue-500'
                    }`}
                    style={{
                      width: `${
                        isDownloading
                          ? downloadProgress.percent !== null
                            ? Math.max(4, downloadProgress.percent)
                            : 100
                          : flashState.status === 'connecting' || flashState.status === 'erasing'
                          ? 100
                          : flashState.percent
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Success state (Step 2 flashing only) */}
            {serialOpMode === 'flash' && flashState.status === 'done' && !displayedError && (
              <div
                className={`rounded-xl border p-3.5 flex items-start gap-3 ${
                  isDark
                    ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
                <div className="text-xs sm:text-sm space-y-1">
                  <div className="font-bold">{t.flashDoneTitle}</div>
                  <p className="opacity-90">{t.flashDoneDesc}</p>
                  {flashState.verificationReport?.bootInfo && (
                    <p className="font-mono text-xs font-semibold pt-0.5">
                      {t.bootSuccessPrefix}{' '}
                      {formatPongRole(flashState.verificationReport.bootInfo.role)}, v
                      {flashState.verificationReport.bootInfo.version || '?'},{' '}
                      {flashState.verificationReport.bootInfo.imageKey || '—'}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Verification checklist (shown after flash start/finish/fail) */}
            {serialOpMode === 'flash' && flashState.verificationReport && (
              <div className={`rounded-xl border p-3.5 space-y-2 text-xs ${subtleCardClass}`}>
                <div className="font-bold opacity-90">{t.verifyChecklistTitle}</div>
                <ul className="space-y-1.5">
                  {([
                    { label: t.verifyChipMatch, status: flashState.verificationReport.chipMatch },
                    { label: t.verifyWriteImage, status: flashState.verificationReport.writeImage },
                    {
                      label: flashState.verificationReport.flashMd5
                        ? `${t.verifyMd5Match} (${flashState.verificationReport.flashMd5.slice(0, 8)}…)`
                        : t.verifyMd5Match,
                      status: flashState.verificationReport.md5Match,
                    },
                    { label: t.verifyBoardBooted, status: flashState.verificationReport.boardBooted },
                    { label: t.verifyRoleVersionMatch, status: flashState.verificationReport.roleVersionMatch },
                  ] as const).map((item, idx) => (
                    <li key={idx} className="flex items-center gap-2">
                      {renderCheckIcon(item.status)}
                      <span
                        className={
                          item.status === 'fail'
                            ? 'text-red-400 font-semibold'
                            : item.status === 'warn'
                            ? 'text-amber-400 font-semibold'
                            : item.status === 'pass'
                            ? 'font-medium'
                            : 'opacity-65'
                        }
                      >
                        {item.label}
                      </span>
                    </li>
                  ))}
                </ul>

                {flashState.verificationReport.bootTimedOut && (
                  <div
                    className={`rounded-lg border px-3 py-2 flex items-center gap-2 text-xs font-semibold ${
                      isDark
                        ? 'bg-amber-950/35 border-amber-700/50 text-amber-200'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>{t.bootTimeoutHint}</span>
                  </div>
                )}

                {flashState.verificationReport.mismatchWarnings &&
                  flashState.verificationReport.mismatchWarnings.length > 0 && (
                    <div
                      className={`rounded-lg border px-3 py-2 space-y-1 text-xs ${
                        isDark
                          ? 'bg-amber-950/35 border-amber-700/50 text-amber-200'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      {flashState.verificationReport.mismatchWarnings.map((w, idx) => (
                        <div key={idx} className="flex items-center gap-2 font-semibold">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}
              </div>
            )}

            {/* Human-readable error (Step 2 flashing only) */}
            {serialOpMode === 'flash' && displayedError && (
              <div
                className={`rounded-xl border p-3.5 flex items-start gap-3 ${
                  isDark
                    ? 'bg-red-950/40 border-red-700/60 text-red-200'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                <div className="flex-1 text-xs sm:text-sm leading-relaxed space-y-2">
                  <p className="font-bold">{displayedError.title}</p>
                  {displayedError.tips && displayedError.tips.length > 0 && (
                    <ul className="list-disc pl-4 space-y-1 opacity-95">
                      {displayedError.tips.map((tip, idx) => (
                        <li key={idx}>{tip}</li>
                      ))}
                    </ul>
                  )}
                  <div>
                    <button
                      type="button"
                      disabled={!webSerialSupported || isFlashing}
                      onClick={handleFlash}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{t.retryFlashBtn}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Step 3: RESET & Wi-Fi AP */}
          <div className={`rounded-2xl border p-5 space-y-2 ${cardClass}`}>
            <div className="flex items-center gap-2.5">
              <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-cyan-500/15 text-cyan-500 border border-cyan-500/30">
                {t.step3Label}
              </span>
              <h2 className="text-base font-bold">{t.step3Title}</h2>
            </div>
            <p
              className={`text-xs sm:text-sm leading-relaxed ${
                isDark ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              {t.step3Desc}
            </p>
          </div>

          {/* Collapsed "Advanced" accordion */}
          <div className={`rounded-2xl border overflow-hidden ${cardClass}`}>
            <button
              type="button"
              onClick={() => setAdvancedOpen((prev) => !prev)}
              className={`w-full px-5 py-3.5 flex items-center justify-between text-sm font-semibold transition-colors cursor-pointer ${
                isDark ? 'hover:bg-slate-800/60 text-slate-300' : 'hover:bg-slate-50 text-slate-700'
              }`}
            >
              <span className="flex items-center gap-2">
                {advancedOpen ? (
                  <ChevronDown className="w-4 h-4 text-cyan-500" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-cyan-500" />
                )}
                <span>{t.advancedToggle}</span>
              </span>
              {customFile && (
                <span className="text-xs font-mono text-cyan-500 truncate max-w-[200px]">
                  {customFile.name}
                </span>
              )}
            </button>

            {advancedOpen && (
              <div
                className={`p-5 border-t space-y-4 ${
                  isDark ? 'border-slate-800' : 'border-slate-200'
                }`}
              >
                {/* Local .bin picker */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold opacity-80">
                    {t.localFileLabel}
                  </label>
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
                      className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors ${subtleCardClass}`}
                    >
                      <FolderOpen className="w-4 h-4 text-cyan-500" />
                      <span>{t.pickLocalBtn}</span>
                    </button>

                    {customFile && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomFile(null);
                          setFlashAddress(0x0);
                        }}
                        className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${subtleCardClass}`}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{t.resetToGithubBtn}</span>
                      </button>
                    )}
                  </div>
                  <p className="text-xs opacity-70">
                    {customFile
                      ? `${customFile.name} (${(customFile.data.length / 1024).toFixed(1)} KB)`
                      : `${t.usingGithubAuto} ${target.mergedFile}`}
                  </p>
                </div>

                {/* Address & Baudrate */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold opacity-80 mb-1.5">
                      {t.addressLabel}
                    </label>
                    <select
                      value={flashAddress}
                      onChange={(e) => setFlashAddress(Number(e.target.value) as 0x0 | 0x10000)}
                      disabled={isFlashing}
                      className={`w-full px-3 py-2 rounded-xl border text-xs font-medium outline-none ${inputClass}`}
                    >
                      <option value={0x0}>{t.addressMerged}</option>
                      <option value={0x10000}>{t.addressApp}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold opacity-80 mb-1.5">
                      {t.baudLabel}
                    </label>
                    <select
                      value={baudrate}
                      onChange={(e) => setBaudrate(Number(e.target.value) as 921600 | 460800 | 115200)}
                      disabled={isFlashing}
                      className={`w-full px-3 py-2 rounded-xl border text-xs font-medium outline-none ${inputClass}`}
                    >
                      <option value={921600}>{t.baudFast}</option>
                      <option value={460800}>{t.baudStable}</option>
                      <option value={115200}>{t.baudMaxStable}</option>
                    </select>
                  </div>
                </div>

                {/* Erase All Flash before write (existing option) */}
                <label className="inline-flex items-center gap-2.5 text-xs font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={eraseAll}
                    onChange={(e) => setEraseAll(e.target.checked)}
                    disabled={isFlashing}
                    className="w-4 h-4 rounded accent-cyan-600"
                  />
                  <span>{t.eraseAllLabel}</span>
                </label>

                {/* Standalone full flash erase (erase only) */}
                <div
                  className={`rounded-xl border p-3.5 space-y-2.5 ${
                    isDark
                      ? 'bg-red-950/25 border-red-800/60 text-red-100'
                      : 'bg-red-50/70 border-red-200 text-red-950'
                  }`}
                >
                  <div className="flex items-start gap-2 text-xs leading-relaxed">
                    <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                    <p>{t.eraseOnlyWarning}</p>
                  </div>

                  {!confirmEraseOnly ? (
                    <button
                      type="button"
                      disabled={!webSerialSupported || isFlashing}
                      onClick={() => {
                        setConfirmEraseOnly(true);
                        setUiError(null);
                      }}
                      className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                        !webSerialSupported || isFlashing
                          ? 'opacity-50 cursor-not-allowed'
                          : isDark
                          ? 'border-red-500/60 bg-red-500/15 text-red-300 hover:bg-red-500/25'
                          : 'border-red-400 bg-white text-red-700 hover:bg-red-100/70'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t.eraseOnlyBtn}</span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!webSerialSupported || isFlashing}
                        onClick={handleEraseOnly}
                        className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t.eraseOnlyConfirmBtn}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isFlashing}
                        onClick={() => setConfirmEraseOnly(false)}
                        className={`px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${subtleCardClass}`}
                      >
                        <span>{t.eraseOnlyCancelBtn}</span>
                      </button>
                    </div>
                  )}

                  {serialOpMode === 'erase' && isFlashing && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-xs font-medium">
                        <span className="flex items-center gap-1.5">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-red-400" />
                          <span>
                            {flashState.status === 'connecting'
                              ? t.flashingConnecting
                              : flashState.status === 'verifying_erase'
                              ? t.flashingVerifyingErase
                              : t.flashingErasing}
                          </span>
                        </span>
                        <span className="font-mono text-red-400">...</span>
                      </div>
                      <div className={`w-full h-2.5 rounded-full overflow-hidden ${isDark ? 'bg-slate-800' : 'bg-red-200/70'}`}>
                        <div className="h-full w-full bg-gradient-to-r from-red-500 via-amber-400 to-red-500 animate-pulse" />
                      </div>
                    </div>
                  )}

                  {serialOpMode === 'erase' && flashState.status === 'done' && !displayedError && (
                    <div
                      className={`rounded-lg border p-2.5 space-y-1 text-xs ${
                        isDark
                          ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      }`}
                    >
                      {flashState.eraseVerified && (
                        <div className="flex items-center gap-2 font-bold">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span>{t.eraseVerifiedBadge}</span>
                        </div>
                      )}
                      <p className="opacity-95 pl-6">{t.eraseOnlyDoneMsg}</p>
                    </div>
                  )}

                  {serialOpMode === 'erase' && displayedError && (
                    <div
                      className={`rounded-lg border p-2.5 flex items-start gap-2 text-xs ${
                        isDark
                          ? 'bg-red-950/50 border-red-700/60 text-red-200'
                          : 'bg-red-100 border-red-300 text-red-900'
                      }`}
                    >
                      <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                      <div className="flex-1 space-y-1.5">
                        <p className="font-bold">{displayedError.title}</p>
                        {displayedError.tips && displayedError.tips.length > 0 && (
                          <ul className="list-disc pl-4 mt-1 space-y-0.5">
                            {displayedError.tips.map((tip, idx) => (
                              <li key={idx}>{tip}</li>
                            ))}
                          </ul>
                        )}
                        <div>
                          <button
                            type="button"
                            disabled={!webSerialSupported || isFlashing}
                            onClick={handleEraseOnly}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer transition-colors"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{t.retryFlashBtn}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Manual & web bootloader instructions alongside erase */}
                  <div className={`rounded-lg border p-2.5 text-xs space-y-1 ${subtleCardClass}`}>
                    <div className="font-bold">{t.downloadGuideTitle}</div>
                    <ol className="list-decimal pl-4 space-y-0.5 opacity-90">
                      {t.downloadGuideSteps.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ol>
                  </div>
                </div>

                {/* Troubleshooting hint */}
                <div className={`rounded-xl border p-3 text-xs leading-relaxed ${subtleCardClass}`}>
                  <div className="font-bold mb-0.5">{t.troubleshootTitle}</div>
                  <p className="opacity-85">{t.troubleshootHint}</p>
                </div>

                {/* esptool log viewer */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold flex items-center gap-1.5 opacity-80">
                      <Terminal className="w-3.5 h-3.5 text-cyan-500" />
                      <span>{t.logLabel}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => espWebFlasher.clearLogs()}
                      className="text-xs opacity-70 hover:opacity-100 flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{t.clearLog}</span>
                    </button>
                  </div>
                  <div
                    ref={logContainerRef}
                    onScroll={() => {
                      const el = logContainerRef.current;
                      if (!el) return;
                      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                      autoScrollLogsRef.current = distFromBottom < 24;
                    }}
                    className={`h-44 overflow-y-auto rounded-xl border p-3 font-mono text-[11px] leading-relaxed ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-slate-300'
                        : 'bg-slate-900 border-slate-300 text-slate-100'
                    }`}
                  >
                    {logs.length === 0 ? (
                      <div className="opacity-50">{t.emptyLog}</div>
                    ) : (
                      logs.map((line, idx) => (
                        <div key={idx} className="whitespace-pre-wrap break-all">
                          {line}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Collapsible Visual ST7789 Display Wiring Reference */}
          <div className={`rounded-2xl border overflow-hidden ${cardClass}`}>
            <button
              type="button"
              onClick={() => setShowWiring((prev) => !prev)}
              className={`w-full px-5 py-3.5 flex items-center justify-between text-sm font-semibold transition-colors cursor-pointer ${
                isDark ? 'hover:bg-slate-800/60 text-slate-300' : 'hover:bg-slate-50 text-slate-700'
              }`}
            >
              <span className="flex items-center gap-2">
                {showWiring ? (
                  <ChevronDown className="w-4 h-4 text-cyan-500" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-cyan-500" />
                )}
                <Monitor className="w-4 h-4 text-cyan-500" />
                <span>ST7789 (240×320 SPI)</span>
              </span>
            </button>
            {showWiring && (
              <div className="p-4 pt-0">
                <Esp32DisplayWiringDiagram isDark={isDark} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: WIFI UPDATE (OTA) */}
      {activeTab === 'wifi' && (() => {
        const trackedDevices = firmwareUpdates.getDevices();
        const lastCheckText = firmwareUpdates.lastCheckedAt
          ? new Date(firmwareUpdates.lastCheckedAt).toLocaleString(
              lang === 'uk' ? 'uk-UA' : 'en-GB',
              { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
            )
          : t.neverChecked;

        const selectTargetFromImageKey = (imageKey: string) => {
          const m = /^jbd_(hub|node|repeater)_(s3|c3)_(uk|en)$/.exec(imageKey);
          if (m) {
            setRole(m[1] as FirmwareRole);
            setBoard(m[2] as FirmwareBoard);
            setFwLang(m[3] as FirmwareLang);
          }
        };

        const handleDeviceUpdateClick = (device: DeviceFirmwareStatus) => {
          if (device.imageKey) {
            selectTargetFromImageKey(device.imageKey);
          }
          setHubOtaNotice(null);

          if (device.nodeId !== undefined) {
            setActiveTab('nodes');
            return;
          }

          if (
            device.role === 'hub' &&
            !mqttCloudService.legacyOnlyDetected &&
            !mqttCloudService.isCmdSubBlocked &&
            mqttCloudService.isConfigComplete() &&
            (mqttCloudService.connectionState !== 'connected' || mqttCloudService.allowOta)
          ) {
            mqttCloudService.runWithControlAuth(
              () => setConfirmHubOta(true),
              lang === 'uk' ? 'Оновлення прошивки хаба' : 'Hub firmware update'
            );
            return;
          }

          wifiStep1Ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        };

        const handleStartHubMqttOta = () => {
          const uk = lang === 'uk';
          const expectedVer =
            availableVersion || manifest?.images?.[target.key]?.version;
          setConfirmHubOta(false);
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
                  ? 'Команду віддаленого OTA надіслано на Хаб по MQTT.'
                  : 'Remote OTA command sent to Hub via MQTT.'
              );
            } else {
              const block = mqttCloudService.getCommandTargetBlockError(uk);
              mqttCloudService.setUnifiedOtaError(
                'hub',
                1,
                block?.code || (mqttCloudService.allowOta ? 'control_not_connected' : 'disabled')
              );
              setHubOtaNotice(
                block?.message ||
                  (uk
                    ? 'Не вдалося надіслати команду OTA (перевірте дозвіл allowOta та права керування).'
                    : 'Could not send OTA command (check allowOta and control permissions).')
              );
            }
          }, uk ? 'Оновлення прошивки хаба' : 'Hub firmware update');
        };

        const isRemoteOtaDisabled =
          (mqttCloudService.connectionState === 'connected' && !mqttCloudService.allowOta) ||
          (esp32WifiService.isConnected() && esp32WifiService.hubAllowOta === false);

        return (
        <div className="space-y-4">
          {/* 0. Device Firmware Versions & Update Check */}
          <div ref={updatesSectionRef} className={`rounded-2xl border p-5 space-y-4 ${cardClass}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-base font-bold flex items-center gap-2">
                  <ArrowUpCircle className="w-4 h-4 text-cyan-500 shrink-0" />
                  <span>{t.updatesSectionTitle}</span>
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs opacity-75">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {t.lastCheckLabel} {lastCheckText}
                  </span>
                  {firmwareUpdates.lastCheckFailed && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30 text-[11px] font-semibold">
                      {t.checkFailedBadge}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 ${
                    mqttCloudService.ctrlState === 'connected'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                      : 'border-slate-500/30 bg-slate-500/10 opacity-80'
                  }`}
                >
                  {mqttCloudService.ctrlState === 'connected' ? (
                    <Unlock className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <Lock className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>{mqttCloudService.getControlStatusLabel(lang === 'uk')}</span>
                </span>

                <button
                  type="button"
                  onClick={() => mqttCloudService.openControlAuthModal()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{lang === 'uk' ? 'Вхід керування' : 'Control sign-in'}</span>
                </button>

                <button
                  type="button"
                  disabled={firmwareUpdates.isChecking}
                  onClick={() => firmwareUpdates.checkForUpdates()}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                    firmwareUpdates.isChecking
                      ? 'opacity-60 cursor-not-allowed'
                      : isDark
                      ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                      : 'border-slate-300 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${firmwareUpdates.isChecking ? 'animate-spin' : ''}`}
                  />
                  <span>{firmwareUpdates.isChecking ? t.checkingNowBtn : t.checkNowBtn}</span>
                </button>
              </div>
            </div>

            {confirmHubOta && (
              <div
                className={`rounded-xl border p-3.5 space-y-2.5 text-xs ${
                  isDark
                    ? 'bg-cyan-950/30 border-cyan-700/50 text-cyan-100'
                    : 'bg-cyan-50 border-cyan-200 text-cyan-950'
                }`}
              >
                <p className="font-semibold">
                  {lang === 'uk'
                    ? 'Надіслати команду віддаленого оновлення (OTA) на Wi-Fi Хаб по MQTT?'
                    : 'Send remote OTA update command to the Wi-Fi Hub via MQTT?'}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleStartHubMqttOta}
                    className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold cursor-pointer"
                  >
                    {t.nodeOtaConfirmBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmHubOta(false)}
                    className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                      isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-white'
                    }`}
                  >
                    {t.nodeOtaCancelBtn}
                  </button>
                </div>
              </div>
            )}

            {hubOtaNotice && (
              <div className={`rounded-xl border p-3 text-xs font-semibold ${subtleCardClass}`}>
                {hubOtaNotice}
              </div>
            )}

            <LegacyMqttBanner />
            <HubOtaStatusBanner />

            {/* Beginner 1-2-3 Update Guide */}
            <div
              className={`rounded-xl border p-3.5 space-y-2 text-xs leading-relaxed ${
                isDark
                  ? 'bg-cyan-950/25 border-cyan-800/50 text-slate-200'
                  : 'bg-cyan-50/70 border-cyan-200 text-slate-800'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-cyan-500">{t.quickGuideTitle}</div>
                <button
                  type="button"
                  onClick={() => setActiveTab('usb')}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-500 hover:text-cyan-400 underline underline-offset-2 cursor-pointer"
                >
                  <Usb className="w-3 h-3" />
                  <span>{t.quickGuideUsbBtn}</span>
                </button>
              </div>
              <ol className="list-decimal pl-4 space-y-1 opacity-90">
                {t.quickGuideSteps.map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ol>
            </div>

            {trackedDevices.length === 0 ? (
              <div className="rounded-xl border border-dashed p-5 text-center space-y-3 opacity-85">
                <p className="text-xs sm:text-sm">{t.updatesEmpty}</p>
                <button
                  type="button"
                  disabled={firmwareUpdates.isChecking}
                  onClick={() => {
                    firmwareUpdates.checkForUpdates();
                    if (esp32WifiService.isConnected()) {
                      esp32WifiService.fetchNodes();
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                    firmwareUpdates.isChecking
                      ? 'opacity-60 cursor-not-allowed'
                      : isDark
                      ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                      : 'border-slate-300 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${firmwareUpdates.isChecking ? 'animate-spin' : ''}`}
                  />
                  <span>{firmwareUpdates.isChecking ? t.checkingNowBtn : t.checkNowBtn}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {trackedDevices.map((dev) => {
                  const notesOpen = Boolean(expandedNotesIds[dev.id]);
                  const isHighlighted = highlightedDeviceId === dev.id;
                  const showAllowOtaHint = dev.status === 'update' && isRemoteOtaDisabled;
                  return (
                    <div
                      key={dev.id}
                      ref={(el) => {
                        deviceCardRefs.current[dev.id] = el;
                      }}
                      className={`rounded-xl border p-3.5 space-y-2 transition-all duration-300 ${subtleCardClass} ${
                        isHighlighted
                          ? 'ring-2 ring-cyan-400 border-cyan-400 shadow-lg shadow-cyan-500/20'
                          : ''
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                dev.online ? 'bg-emerald-400' : 'bg-slate-500'
                              }`}
                            />
                            <span className="font-bold text-sm">{dev.name}</span>
                            {dev.imageKey && (
                              <span className="font-mono text-[11px] opacity-70">{dev.imageKey}</span>
                            )}
                            {dev.status === 'update' ? (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30 font-bold">
                                {isHighlighted ? t.foundUpdateBadge : t.statusUpdate}
                              </span>
                            ) : dev.status === 'uptodate' ? (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-semibold">
                                {t.statusUpToDate}
                              </span>
                            ) : (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-500/20 text-slate-400 border border-slate-500/30 font-semibold">
                                {t.statusUnknown}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs opacity-85">
                            {dev.status === 'update' && dev.latestVersion !== '—' ? (
                              <span className="inline-flex items-center gap-1.5 font-mono font-bold text-cyan-400">
                                <span>{dev.currentVersion !== 'unknown' ? `v${dev.currentVersion}` : 'unknown'}</span>
                                <span>→</span>
                                <span className="text-amber-400">v{dev.latestVersion}</span>
                              </span>
                            ) : (
                              <>
                                <span>
                                  {t.currentVerShort}{' '}
                                  <span className="font-mono font-semibold">
                                    {dev.currentVersion !== 'unknown' ? `v${dev.currentVersion}` : 'unknown'}
                                  </span>
                                </span>
                                <span>
                                  {t.latestVerShort}{' '}
                                  <span className="font-mono font-semibold">
                                    {dev.latestVersion !== '—' ? `v${dev.latestVersion}` : '—'}
                                  </span>
                                </span>
                              </>
                            )}
                            {dev.buildDate && (
                              <span className="opacity-80">
                                {t.buildDateLabel}{' '}
                                <span className="font-mono">{dev.buildDate}</span>
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDeviceUpdateClick(dev)}
                            className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                              dev.status === 'update'
                                ? 'bg-cyan-600 hover:bg-cyan-500 text-white shadow-sm'
                                : isDark
                                ? 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                                : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                            }`}
                          >
                            <ArrowUpCircle className="w-3.5 h-3.5" />
                            <span>{t.nodeUpdateBtn}</span>
                          </button>
                          {mqttCloudService.legacyOnlyDetected ? (
                            <p className="text-[11px] text-amber-400 max-w-xs sm:text-right leading-snug">
                              {mqttCloudService.getLegacyMqttMessage(lang === 'uk')}
                            </p>
                          ) : showAllowOtaHint ? (
                            <p className="text-[11px] text-amber-400 max-w-xs sm:text-right leading-snug">
                              {t.allowOtaDisabledHint}
                            </p>
                          ) : dev.status === 'update' && mqttCloudService.ctrlState !== 'connected' ? (
                            <p className="text-[11px] opacity-70 max-w-xs sm:text-right leading-snug">
                              {mqttCloudService.getControlStatusLabel(lang === 'uk')}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      {(() => {
                        const localized = resolveLocalizedNotes(dev, lang);
                        if (!localized.text) return null;
                        return (
                          <div className="pt-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedNotesIds((prev) => ({
                                  ...prev,
                                  [dev.id]: !prev[dev.id],
                                }))
                              }
                              className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-500 hover:text-cyan-400 cursor-pointer"
                            >
                              {notesOpen ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                              <span>{t.whatsNewToggle}</span>
                            </button>
                            {notesOpen && (
                              <p className="mt-1 pl-4 text-xs opacity-85 leading-relaxed">
                                {localized.isFallbackLang && localized.originalLang && (
                                  <span className="mr-1.5 px-1 py-0.5 rounded bg-slate-500/20 text-[10px] font-mono uppercase opacity-80">
                                    {localized.originalLang}
                                  </span>
                                )}
                                {localized.text}
                              </p>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 1. Download app.bin */}
          <div ref={wifiStep1Ref} className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
            <div className="space-y-1">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Upload className="w-4 h-4 text-cyan-500" />
                <span>{t.wifiStep1Title}</span>
              </h2>
              <p className={`text-xs sm:text-sm ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                {t.wifiStep1Desc}
              </p>
              <p className="text-xs font-mono text-cyan-500">{target.appFile}</p>
            </div>

            <a
              href={otaAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold shadow-md shadow-cyan-500/20 transition-all"
            >
              <Download className="w-4 h-4" />
              <span>{t.downloadUpdateBtn}</span>
            </a>
          </div>

          {/* 2. Open board web interface */}
          <div className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Wifi className="w-4 h-4 text-cyan-500" />
              <span>{t.wifiStep2Title}</span>
            </h2>

            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1">
                  <label className="block text-xs font-semibold opacity-80 mb-1.5">
                    {t.wifiIpLabel}
                  </label>
                  <input
                    type="text"
                    value={boardIp}
                    onChange={(e) => setBoardIp(e.target.value)}
                    placeholder={t.wifiIpPlaceholder}
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
                  />
                </div>

                <a
                  href={boardUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold shadow-md shadow-emerald-500/20 transition-all"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>{t.openBoardBtn}</span>
                </a>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs opacity-75">{t.wifiBoardHint}</p>
              </div>
            </div>
          </div>

          {/* Instructions & Warnings */}
          <div className={`rounded-2xl border p-5 space-y-2.5 ${subtleCardClass}`}>
            <h3 className="text-sm font-bold">{t.wifiInstrTitle}</h3>
            <p className="text-xs sm:text-sm leading-relaxed">{t.wifiInstrText}</p>
            <div
              className={`rounded-xl border p-3 flex items-start gap-2.5 text-xs sm:text-sm font-semibold ${
                isDark
                  ? 'bg-amber-950/35 border-amber-700/50 text-amber-200'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <span>{t.wifiInstrWarn}</span>
            </div>
            <div
              className={`rounded-xl border p-3 flex items-start gap-2.5 text-xs sm:text-sm ${
                isDark
                  ? 'bg-sky-950/35 border-sky-700/50 text-sky-200'
                  : 'bg-sky-50 border-sky-200 text-sky-900'
              }`}
            >
              <AlertTriangle className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
              <span>{t.wifiPartitionNote}</span>
            </div>
          </div>
        </div>
        );
      })()}

      {/* TAB 3: MESH NODES (OTA) */}
      {activeTab === 'nodes' && (
        <NodesOtaTab
          isDark={isDark}
          manifest={manifest}
          onNavigateToMqtt={() => setActiveTab('cloud')}
          onTriggerHubOta={() => setActiveTab('wifi')}
        />
      )}

      {/* TAB 4: MQTT CLOUD */}
      {activeTab === 'cloud' && <MqttCloudTab boardIp={boardIp} isDark={isDark} />}

      {/* Page Footer */}
      <div className="pt-2 flex justify-center">
        <a
          href={GITHUB_REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-semibold transition-colors ${
            isDark
              ? 'border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              : 'border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-white'
          }`}
        >
          <Github className="w-4 h-4" />
          <span>{t.githubProject}</span>
          <ExternalLink className="w-3.5 h-3.5 opacity-70" />
        </a>
      </div>
    </div>
  );
};
