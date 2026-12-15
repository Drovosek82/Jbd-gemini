import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Github,
  Globe,
  Info,
  Loader2,
  Monitor,
  MonitorOff,
  RefreshCw,
  RotateCcw,
  Terminal,
  Trash2,
  Upload,
  Usb,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  espWebFlasher,
  isWebSerialSupported,
  FlashState,
  FirmwareBoard,
  getFirmwareTarget,
  getGitHubReleaseAppUrl,
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL,
} from '../lib/espWebFlasher';
import { langManager, translations } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';
import { Esp32DisplayWiringDiagram } from './Esp32DisplayWiringDiagram';

type FlasherTab = 'usb' | 'wifi' | 'tunnel';

const STORAGE_KEY_BOARD = 'jbd_flasher_board';
const STORAGE_KEY_DISPLAY = 'jbd_flasher_display';
const STORAGE_KEY_BOARD_ADDRESS = 'jbd_flasher_board_address';
const STORAGE_KEY_TUNNEL_DOMAIN = 'jbd_tunnel_domain';
const STORAGE_KEY_TUNNEL_DEVICE = 'jbd_tunnel_device';
const STORAGE_KEY_TUNNEL_SECRET = 'jbd_tunnel_secret';
const STORAGE_KEY_TUNNEL_ENABLED = 'jbd_tunnel_enabled';
const TUNNEL_SERVICE_URL = 'https://device-tunnel.top/';

function sanitizeTunnelDomain(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/[/?#].*$/, '')
    .replace(/\s+/g, '');
}

function isValidTunnelDomain(domain: string): boolean {
  if (!domain || domain.length > 128) return false;
  if (/\s/.test(domain) || /[/:?#]/.test(domain)) return false;
  return /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(domain);
}

function isValidTunnelDevice(device: string): boolean {
  return /^[a-zA-Z0-9-]{1,24}$/.test(device);
}

function encodeBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function extractBoardHttpBase(rawAddress: string): string {
  const trimmed = rawAddress.trim();
  if (!trimmed) return 'http://192.168.4.1';
  if (/^https?:\/\//i.test(trimmed)) return trimmed.replace(/\/+$/, '');
  const cleaned = trimmed.replace(/^\/+/, '').replace(/\/+$/, '');
  return `http://${cleaned}`;
}

interface Esp32FlashingConsoleProps {
  onChangeTab?: (tab: string) => void;
}

function loadSavedBoard(): FirmwareBoard {
  try {
    const val = localStorage.getItem(STORAGE_KEY_BOARD);
    return val === 'c3' ? 'c3' : 's3';
  } catch {
    return 's3';
  }
}

function loadSavedDisplay(): boolean {
  try {
    const val = localStorage.getItem(STORAGE_KEY_DISPLAY);
    return val === 'false' ? false : true;
  } catch {
    return true;
  }
}

function loadSavedBoardAddress(): string {
  try {
    const val = localStorage.getItem(STORAGE_KEY_BOARD_ADDRESS);
    return val && val.trim() ? val.trim() : '192.168.4.1';
  } catch {
    return '192.168.4.1';
  }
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

function formatErrorMessage(rawError: string | null): FormattedError | null {
  if (!rawError) return null;
  const lower = rawError.toLowerCase();

  if (lower.includes('невідповідність плати') || lower.includes('chip mismatch')) {
    return {
      title: rawError,
    };
  }

  if (lower.includes('notfounderror') || lower.includes('скасовано') || lower.includes('cancelled')) {
    return {
      title: 'Вибір USB-порту скасовано. Натисніть «Прошити» та оберіть порт плати ESP32.',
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
      title: 'Не вдалося відкрити USB-порт плати.',
      tips: [
        'Закрийте програми, які можуть займати COM-порт (Arduino IDE, Монітор порту, PlatformIO, PuTTY або інші вкладки браузера).',
        'Переведіть плату у режим прошивки вручну: затисніть BOOT, коротко натисніть і відпустіть RESET, відпустіть BOOT — і знову натисніть «Прошити».',
        'Підключіть плату напряму до USB-порту ПК (без хаба) кабелем із передачею даних. На Linux перевірте права групи dialout.',
      ],
    };
  }

  if (lower.includes('failed to connect') || lower.includes('timed out') || lower.includes('sync')) {
    return {
      title: 'Плата не відповідає на запит завантажувача.',
      tips: [
        'Затисніть кнопку BOOT на платі, коротко натисніть і відпустіть RESET, потім відпустіть BOOT і натисніть «Прошити» ще раз.',
      ],
    };
  }

  return { title: rawError };
}

type AvailabilityStatus = 'checking' | 'ready' | 'unavailable';

export const Esp32FlashingConsole: React.FC<Esp32FlashingConsoleProps> = () => {
  const [activeTab, setActiveTab] = useState<FlasherTab>('usb');
  const [isDark, setIsDark] = useState(themeManager.theme === 'dark');

  // Target selection (persisted in localStorage, default: S3 with display)
  const [board, setBoard] = useState<FirmwareBoard>(() => loadSavedBoard());
  const [hasDisplay, setHasDisplay] = useState<boolean>(() =>
    loadSavedBoard() === 'c3' ? false : loadSavedDisplay()
  );

  const effectiveDisplay = board === 'c3' ? false : hasDisplay;
  const target = useMemo(
    () => getFirmwareTarget(board, effectiveDisplay),
    [board, effectiveDisplay]
  );
  const otaAppUrl = useMemo(() => getGitHubReleaseAppUrl(target), [target]);

  // File availability check state
  const [availability, setAvailability] = useState<AvailabilityStatus>('checking');
  const [availableSizeBytes, setAvailableSizeBytes] = useState<number | null>(null);
  const [githubBinUrl, setGithubBinUrl] = useState<string | null>(null);

  // Flasher service state
  const [flashState, setFlashState] = useState<FlashState>(espWebFlasher.state);
  const [logs, setLogs] = useState<string[]>([...espWebFlasher.logs]);
  const [isDownloading, setIsDownloading] = useState(false);
  const [uiError, setUiError] = useState<string | null>(null);

  // Advanced USB options (collapsed by default)
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [customFile, setCustomFile] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [flashAddress, setFlashAddress] = useState<0x0 | 0x10000>(0x0);
  const [baudrate, setBaudrate] = useState<921600 | 460800>(921600);
  const [eraseAll, setEraseAll] = useState<boolean>(false);

  // WiFi OTA tab state
  const [boardIp, setBoardIp] = useState<string>(() => loadSavedBoardAddress());

  // Tunnel wizard tab state (persisted in localStorage)
  const [tunnelDomain, setTunnelDomain] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_TUNNEL_DOMAIN) || '';
    } catch {
      return '';
    }
  });
  const [tunnelDevice, setTunnelDevice] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_TUNNEL_DEVICE) || 'jbd-hub';
    } catch {
      return 'jbd-hub';
    }
  });
  const [tunnelSecret, setTunnelSecret] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_TUNNEL_SECRET) || '';
    } catch {
      return '';
    }
  });
  const [tunnelEnabled, setTunnelEnabled] = useState<boolean>(() => {
    try {
      const val = localStorage.getItem(STORAGE_KEY_TUNNEL_ENABLED);
      return val === 'false' ? false : true;
    } catch {
      return true;
    }
  });
  const [showTunnelSecret, setShowTunnelSecret] = useState(false);
  const [copiedField, setCopiedField] = useState<'domain' | 'device' | 'secret' | null>(null);
  const [tunnelCheckState, setTunnelCheckState] = useState<
    'idle' | 'checking' | 'ok' | 'auth' | 'fail'
  >('idle');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const logEndRef = useRef<HTMLDivElement>(null);

  const lang = langManager.lang;
  const t = translations[lang].flasherPage;
  const webSerialSupported = isWebSerialSupported();

  const checkAvailability = useCallback(async (mergedFile: string) => {
    setAvailability('checking');
    setAvailableSizeBytes(null);
    setGithubBinUrl(null);
    const res = await espWebFlasher.checkGitHubRawAvailability(mergedFile);
    if (res.available && res.url) {
      setAvailability('ready');
      setGithubBinUrl(res.url);
      setAvailableSizeBytes(res.sizeBytes);
    } else {
      setAvailability('unavailable');
    }
  }, []);

  const [, setLangTick] = useState(0);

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
    return () => {
      unsubLang();
      unsubTheme();
      unsubFlasher();
    };
  }, []);

  // Persist board & display choices in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_BOARD, board);
      localStorage.setItem(STORAGE_KEY_DISPLAY, String(effectiveDisplay));
    } catch {
      // ignore storage errors
    }
  }, [board, effectiveDisplay]);

  // Persist last board address (IP or tunnel domain) in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_BOARD_ADDRESS, boardIp);
    } catch {
      // ignore storage errors
    }
  }, [boardIp]);

  // Persist tunnel wizard fields in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_TUNNEL_DOMAIN, tunnelDomain);
      localStorage.setItem(STORAGE_KEY_TUNNEL_DEVICE, tunnelDevice);
      localStorage.setItem(STORAGE_KEY_TUNNEL_SECRET, tunnelSecret);
      localStorage.setItem(STORAGE_KEY_TUNNEL_ENABLED, String(tunnelEnabled));
    } catch {
      // ignore storage errors
    }
  }, [tunnelDomain, tunnelDevice, tunnelSecret, tunnelEnabled]);

  const cleanTunnelDomain = useMemo(() => sanitizeTunnelDomain(tunnelDomain), [tunnelDomain]);
  const cleanTunnelDevice = tunnelDevice.trim();
  const domainValid = cleanTunnelDomain.length > 0 && isValidTunnelDomain(cleanTunnelDomain);
  const deviceValid = isValidTunnelDevice(cleanTunnelDevice);
  const secretValid = tunnelSecret.length > 0;
  const tunnelFormValid = domainValid && deviceValid && secretValid;

  const handleCopyTunnelField = async (
    field: 'domain' | 'device' | 'secret',
    value: string
  ) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleClearTunnelSaved = () => {
    setTunnelDomain('');
    setTunnelDevice('jbd-hub');
    setTunnelSecret('');
    setTunnelEnabled(true);
    setTunnelCheckState('idle');
    try {
      localStorage.removeItem(STORAGE_KEY_TUNNEL_DOMAIN);
      localStorage.removeItem(STORAGE_KEY_TUNNEL_DEVICE);
      localStorage.removeItem(STORAGE_KEY_TUNNEL_SECRET);
      localStorage.removeItem(STORAGE_KEY_TUNNEL_ENABLED);
    } catch {
      // ignore storage errors
    }
  };

  const handleOpenBoardWithTunnel = () => {
    if (!tunnelFormValid) return;
    const payload = JSON.stringify({
      domain: cleanTunnelDomain,
      device: cleanTunnelDevice,
      secret: tunnelSecret,
      enabled: tunnelEnabled,
    });
    const encoded = encodeURIComponent(encodeBase64Utf8(payload));
    const url = `${extractBoardHttpBase(boardIp)}/#tunnel=${encoded}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleCheckTunnel = async () => {
    if (!domainValid) {
      setTunnelCheckState('fail');
      return;
    }
    setTunnelCheckState('checking');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`https://${cleanTunnelDomain}/data`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (res.status === 401 || res.status === 403) {
        setTunnelCheckState('auth');
        return;
      }
      if (res.ok) {
        setTunnelCheckState('ok');
        return;
      }
      setTunnelCheckState('fail');
    } catch {
      setTunnelCheckState('fail');
    } finally {
      clearTimeout(timer);
    }
  };

  // Check file availability whenever target changes
  useEffect(() => {
    let cancelled = false;
    setAvailability('checking');
    setAvailableSizeBytes(null);
    setGithubBinUrl(null);
    espWebFlasher.checkGitHubRawAvailability(target.mergedFile).then((res) => {
      if (cancelled) return;
      if (res.available && res.url) {
        setAvailability('ready');
        setGithubBinUrl(res.url);
        setAvailableSizeBytes(res.sizeBytes);
      } else {
        setAvailability('unavailable');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [target.mergedFile]);

  useEffect(() => {
    if (advancedOpen && logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs, advancedOpen]);

  const handleSelectBoard = (nextBoard: FirmwareBoard) => {
    setBoard(nextBoard);
    if (nextBoard === 'c3') {
      setHasDisplay(false);
    }
    setUiError(null);
  };

  const handleSelectDisplay = (withDisplay: boolean) => {
    if (board === 'c3') return;
    setHasDisplay(withDisplay);
    setUiError(null);
  };

  const isFlashing =
    isDownloading ||
    ['connecting', 'erasing', 'flashing', 'resetting'].includes(flashState.status);

  const boardUrl = useMemo(() => normalizeBoardUrl(boardIp), [boardIp]);

  const displayedError = useMemo(
    () => formatErrorMessage(uiError || flashState.error),
    [uiError, flashState.error]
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
        try {
          const downloaded = await espWebFlasher.loadGitHubRawBinary(
            target.mergedFile,
            githubBinUrl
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
      });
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

  const statusLabel = (() => {
    if (isDownloading) return t.flashingDownloading;
    switch (flashState.status) {
      case 'connecting':
        return t.flashingConnecting;
      case 'erasing':
        return t.flashingErasing;
      case 'flashing':
        return `${t.flashingWriting}... ${flashState.percent}%`;
      case 'resetting':
        return t.flashingResetting;
      default:
        return t.flashBtn;
    }
  })();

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
      {/* Mode switcher: First Install (USB) / WiFi Update / Tunnel */}
      <div
        className={`grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl border ${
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
          onClick={() => setActiveTab('tunnel')}
          className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'tunnel'
              ? 'bg-cyan-600 text-white shadow-md shadow-cyan-500/20'
              : isDark
              ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <Globe className="w-4 h-4 shrink-0" />
          <span className="truncate">{t.tabTunnel}</span>
        </button>
      </div>

      {/* Board & Display Selector (shared between USB and WiFi tabs) */}
      {activeTab !== 'tunnel' && (
      <div className={`rounded-2xl border p-5 space-y-4 ${cardClass}`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Board selector */}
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

          {/* Display selector */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider opacity-70">
              {t.displayLabel}
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={isFlashing || board === 'c3'}
                onClick={() => handleSelectDisplay(true)}
                className={optionBtnClass(effectiveDisplay, isFlashing || board === 'c3')}
              >
                <Monitor className="w-4 h-4 shrink-0" />
                <span>{t.displayWith}</span>
              </button>
              <button
                type="button"
                disabled={isFlashing}
                onClick={() => handleSelectDisplay(false)}
                className={optionBtnClass(!effectiveDisplay, isFlashing)}
              >
                <MonitorOff className="w-4 h-4 shrink-0" />
                <span>{t.displayWithout}</span>
              </button>
            </div>
          </div>
        </div>

        {/* ESP32-C3 constraints note */}
        {board === 'c3' && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-1 ${
              isDark
                ? 'bg-sky-950/35 border-sky-700/50 text-sky-200'
                : 'bg-sky-50 border-sky-200 text-sky-900'
            }`}
          >
            <p className="font-semibold">{t.c3DisplayLockedHint}</p>
            <p className="opacity-90">{t.c3RolesNote}</p>
          </div>
        )}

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
                  onClick={() => checkAvailability(target.mergedFile)}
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

            {/* Progress bar */}
            {(isFlashing || flashState.status === 'done') && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span className={isDark ? 'text-slate-300' : 'text-slate-700'}>
                    {statusLabel}
                  </span>
                  <span className="font-mono font-bold text-cyan-500">
                    {isDownloading ? '...' : `${flashState.percent}%`}
                  </span>
                </div>
                <div
                  className={`w-full h-3 rounded-full overflow-hidden ${
                    isDark ? 'bg-slate-800' : 'bg-slate-200'
                  }`}
                >
                  <div
                    className={`h-full transition-all duration-200 ${
                      flashState.status === 'done'
                        ? 'bg-emerald-500'
                        : 'bg-gradient-to-r from-cyan-500 to-blue-500'
                    }`}
                    style={{
                      width: `${isDownloading ? 12 : flashState.percent}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Success state */}
            {flashState.status === 'done' && !displayedError && (
              <div
                className={`rounded-xl border p-3.5 flex items-start gap-3 ${
                  isDark
                    ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
                <div className="text-xs sm:text-sm">
                  <div className="font-bold">{t.flashDoneTitle}</div>
                  <p className="opacity-90">{t.flashDoneDesc}</p>
                </div>
              </div>
            )}

            {/* Human-readable error */}
            {displayedError && (
              <div
                className={`rounded-xl border p-3.5 flex items-start gap-3 ${
                  isDark
                    ? 'bg-red-950/40 border-red-700/60 text-red-200'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                <div className="text-xs sm:text-sm leading-relaxed space-y-1.5">
                  <p className="font-bold">{displayedError.title}</p>
                  {displayedError.tips && displayedError.tips.length > 0 && (
                    <ul className="list-disc pl-4 space-y-1 opacity-95">
                      {displayedError.tips.map((tip, idx) => (
                        <li key={idx}>{tip}</li>
                      ))}
                    </ul>
                  )}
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
                      onChange={(e) => setBaudrate(Number(e.target.value) as 921600 | 460800)}
                      disabled={isFlashing}
                      className={`w-full px-3 py-2 rounded-xl border text-xs font-medium outline-none ${inputClass}`}
                    >
                      <option value={921600}>{t.baudFast}</option>
                      <option value={460800}>{t.baudStable}</option>
                    </select>
                  </div>
                </div>

                {/* Erase All Flash */}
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
                    <div ref={logEndRef} />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Visual ESP32-S3 + Display Wiring Diagram (shown for S3 with display) */}
          {board === 's3' && effectiveDisplay && (
            <Esp32DisplayWiringDiagram isDark={isDark} />
          )}
        </div>
      )}

      {/* TAB 2: WIFI UPDATE (OTA) */}
      {activeTab === 'wifi' && (
        <div className="space-y-4">
          {/* 1. Download app.bin */}
          <div className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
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
                    placeholder="192.168.4.1 / ваш-домен"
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
                <p className="text-xs opacity-75">{t.wifiTunnelHint}</p>
                {domainValid && (
                  <button
                    type="button"
                    onClick={() => setBoardIp(`https://${cleanTunnelDomain}`)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-cyan-500/40 text-cyan-500 hover:bg-cyan-500/10 text-xs font-semibold cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>{t.useTunnelAddressBtn}</span>
                  </button>
                )}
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
      )}

      {/* TAB 3: TUNNEL SETUP WIZARD */}
      {activeTab === 'tunnel' && (
        <div className="space-y-4">
          {/* Step 1: Domain */}
          <div className={`rounded-2xl border p-5 space-y-1.5 ${cardClass}`}>
            <h2 className="text-base font-bold">{t.tunnelStep1Title}</h2>
            <p className="text-xs sm:text-sm opacity-80 flex items-start gap-2">
              <Info className="w-4 h-4 text-cyan-500 shrink-0 mt-0.5" />
              <span>{t.tunnelStep1Hint}</span>
            </p>
          </div>

          {/* Step 2: Service */}
          <div className={`rounded-2xl border p-5 space-y-2.5 ${cardClass}`}>
            <h2 className="text-base font-bold">{t.tunnelStep2Title}</h2>
            <p className="text-xs sm:text-sm opacity-80 flex items-start gap-2">
              <Info className="w-4 h-4 text-cyan-500 shrink-0 mt-0.5" />
              <span>{t.tunnelStep2Hint}</span>
            </p>
            <a
              href={TUNNEL_SERVICE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-cyan-500/40 text-cyan-500 hover:bg-cyan-500/10 text-xs sm:text-sm font-bold transition-colors"
            >
              <Globe className="w-4 h-4" />
              <span>{TUNNEL_SERVICE_URL}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          {/* Step 3: Form fields */}
          <div className={`rounded-2xl border p-5 space-y-4 ${cardClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold">{t.tunnelStep3Title}</h2>
              <button
                type="button"
                onClick={handleClearTunnelSaved}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${subtleCardClass}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t.tunnelClearBtn}</span>
              </button>
            </div>

            {/* Domain */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold opacity-80">
                {t.tunnelDomainLabel}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={tunnelDomain}
                  onChange={(e) => setTunnelDomain(sanitizeTunnelDomain(e.target.value))}
                  onBlur={() => setTunnelDomain((v) => sanitizeTunnelDomain(v))}
                  placeholder={t.tunnelDomainPlaceholder}
                  className={`flex-1 px-3.5 py-2.5 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
                />
                <button
                  type="button"
                  disabled={!cleanTunnelDomain}
                  onClick={() => handleCopyTunnelField('domain', cleanTunnelDomain)}
                  className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-40 ${subtleCardClass}`}
                >
                  {copiedField === 'domain' ? (
                    <Check className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span className="hidden sm:inline">
                    {copiedField === 'domain' ? t.tunnelCopiedBtn : t.tunnelCopyBtn}
                  </span>
                </button>
              </div>
              <p className="text-xs opacity-70">{t.tunnelDomainHint}</p>
              {tunnelDomain.length > 0 && !domainValid && (
                <p className="text-xs text-red-500 font-medium">{t.tunnelDomainErr}</p>
              )}
            </div>

            {/* Device ID */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold opacity-80">
                {t.tunnelDeviceLabel}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={24}
                  value={tunnelDevice}
                  onChange={(e) => setTunnelDevice(e.target.value.trim())}
                  placeholder="jbd-hub"
                  className={`flex-1 px-3.5 py-2.5 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
                />
                <button
                  type="button"
                  disabled={!cleanTunnelDevice}
                  onClick={() => handleCopyTunnelField('device', cleanTunnelDevice)}
                  className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-40 ${subtleCardClass}`}
                >
                  {copiedField === 'device' ? (
                    <Check className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span className="hidden sm:inline">
                    {copiedField === 'device' ? t.tunnelCopiedBtn : t.tunnelCopyBtn}
                  </span>
                </button>
              </div>
              <p className="text-xs opacity-70">{t.tunnelDeviceHint}</p>
              {!deviceValid && (
                <p className="text-xs text-red-500 font-medium">{t.tunnelDeviceErr}</p>
              )}
            </div>

            {/* Secret key */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold opacity-80">
                {t.tunnelSecretLabel}
              </label>
              <div className="flex gap-2">
                <input
                  type={showTunnelSecret ? 'text' : 'password'}
                  value={tunnelSecret}
                  onChange={(e) => setTunnelSecret(e.target.value)}
                  placeholder={t.tunnelSecretPlaceholder}
                  autoComplete="off"
                  className={`flex-1 px-3.5 py-2.5 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
                />
                <button
                  type="button"
                  onClick={() => setShowTunnelSecret((v) => !v)}
                  title={showTunnelSecret ? t.tunnelHideSecret : t.tunnelShowSecret}
                  className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer ${subtleCardClass}`}
                >
                  {showTunnelSecret ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={!tunnelSecret}
                  onClick={() => handleCopyTunnelField('secret', tunnelSecret)}
                  className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-40 ${subtleCardClass}`}
                >
                  {copiedField === 'secret' ? (
                    <Check className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span className="hidden sm:inline">
                    {copiedField === 'secret' ? t.tunnelCopiedBtn : t.tunnelCopyBtn}
                  </span>
                </button>
              </div>
              {tunnelSecret.length === 0 && (
                <p className="text-xs opacity-65">{t.tunnelSecretErr}</p>
              )}
            </div>

            {/* Auto-start toggle */}
            <label className="inline-flex items-center gap-2.5 text-sm font-semibold cursor-pointer select-none">
              <input
                type="checkbox"
                checked={tunnelEnabled}
                onChange={(e) => setTunnelEnabled(e.target.checked)}
                className="w-4 h-4 rounded accent-cyan-600"
              />
              <span>{t.tunnelAutoStartLabel}</span>
            </label>

            <p className="text-xs opacity-75">{t.tunnelLocalNote}</p>

            {/* Open board with pre-filled settings */}
            <div className="pt-1 space-y-2">
              <button
                type="button"
                disabled={!tunnelFormValid}
                onClick={handleOpenBoardWithTunnel}
                className={`w-full py-3.5 px-5 rounded-2xl text-sm font-bold flex items-center justify-center gap-2.5 transition-all ${
                  tunnelFormValid
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-500/20 cursor-pointer'
                    : isDark
                    ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                }`}
              >
                <ExternalLink className="w-4 h-4" />
                <span>{t.tunnelOpenBoardBtn}</span>
              </button>
              <p className="text-xs opacity-70">
                {t.tunnelOpenBoardHint}{' '}
                <span className="font-mono">{extractBoardHttpBase(boardIp)}</span>
              </p>
            </div>
          </div>

          {/* Step 4: Verify tunnel */}
          <div className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
            <h2 className="text-base font-bold">{t.tunnelStep4Title}</h2>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!domainValid || tunnelCheckState === 'checking'}
                onClick={handleCheckTunnel}
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-all ${
                  domainValid && tunnelCheckState !== 'checking'
                    ? 'bg-cyan-600 hover:bg-cyan-500 text-white shadow-md shadow-cyan-500/20 cursor-pointer'
                    : isDark
                    ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                }`}
              >
                {tunnelCheckState === 'checking' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                <span>
                  {tunnelCheckState === 'checking' ? t.tunnelChecking : t.tunnelCheckBtn}
                </span>
              </button>
              {domainValid && (
                <span className="text-xs font-mono opacity-75">
                  https://{cleanTunnelDomain}/data
                </span>
              )}
            </div>

            {tunnelCheckState === 'ok' && (
              <div
                className={`rounded-xl border p-3 flex items-start gap-2.5 text-xs sm:text-sm font-semibold ${
                  isDark
                    ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>{t.tunnelCheckOk}</span>
              </div>
            )}

            {tunnelCheckState === 'auth' && (
              <div
                className={`rounded-xl border p-3 flex items-start gap-2.5 text-xs sm:text-sm ${
                  isDark
                    ? 'bg-amber-950/35 border-amber-700/50 text-amber-200'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <span>{t.tunnelCheckAuth}</span>
              </div>
            )}

            {tunnelCheckState === 'fail' && (
              <div
                className={`rounded-xl border p-3 flex items-start gap-2.5 text-xs sm:text-sm ${
                  isDark
                    ? 'bg-red-950/40 border-red-700/60 text-red-200'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span>{t.tunnelCheckFail}</span>
              </div>
            )}

            <p className="text-xs opacity-70">{t.tunnelCheckPrivateNote}</p>
          </div>

          {/* Bottom tips */}
          <div className={`rounded-2xl border p-5 space-y-2 ${subtleCardClass}`}>
            <h3 className="text-sm font-bold">{t.tunnelFooterTitle}</h3>
            <ul className="list-disc pl-4 text-xs sm:text-sm space-y-1 opacity-90">
              <li>{t.tunnelFooterTip1}</li>
              <li>{t.tunnelFooterTip2}</li>
            </ul>
          </div>
        </div>
      )}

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
