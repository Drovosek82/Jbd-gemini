import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FolderOpen,
  Github,
  Loader2,
  RotateCcw,
  Terminal,
  Trash2,
  Upload,
  Usb,
  Wifi,
  Zap,
} from 'lucide-react';
import { espWebFlasher, isWebSerialSupported, FlashState } from '../lib/espWebFlasher';
import { translations } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';
import { Esp32DisplayWiringDiagram } from './Esp32DisplayWiringDiagram';

type FlasherTab = 'usb' | 'wifi';

interface Esp32FlashingConsoleProps {
  onChangeTab?: (tab: string) => void;
}

const GITHUB_REPO_URL = 'https://github.com/Drovosek82/Jbd-gemini';
const GITHUB_OTA_APP_BIN_URL =
  'https://github.com/Drovosek82/Jbd-gemini/releases/download/firmware-latest/jbd_bms_esp32s3.app.bin';

function normalizeBoardUrl(rawIp: string): string {
  const trimmed = rawIp.trim();
  if (!trimmed) return 'http://192.168.4.1';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed.replace(/^\/+/, '')}`;
}

interface FormattedError {
  title: string;
  tips?: string[];
}

function formatErrorMessage(rawError: string | null): FormattedError | null {
  if (!rawError) return null;
  const lower = rawError.toLowerCase();

  if (lower.includes('notfounderror') || lower.includes('скасовано') || lower.includes('cancelled')) {
    return {
      title: 'Вибір USB-порту скасовано. Натисніть «Прошити» та оберіть порт плати ESP32-S3.',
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
      title: 'Не вдалося відкрити USB-порт плати (0x303a:0x1001).',
      tips: [
        'Закрийте програми, які можуть займати COM-порт (Arduino IDE, Монітор порту, PlatformIO, PuTTY або інші вкладки браузера).',
        'Переведіть ESP32-S3 у режим прошивки вручну: затисніть BOOT, коротко натисніть і відпустіть RESET, відпустіть BOOT — і знову натисніть «Прошити».',
        'Підключіть плату напряму до USB-порту ПК (без хаба) кабелем із передачею даних. На Linux перевірте права групи dialout.',
      ],
    };
  }

  if (lower.includes('failed to connect') || lower.includes('timed out') || lower.includes('sync')) {
    return {
      title: 'Плата не відповідає на запит завантажувача.',
      tips: [
        'Затисніть кнопку BOOT на ESP32-S3, коротко натисніть і відпустіть RESET, потім відпустіть BOOT і натисніть «Прошити» ще раз.',
      ],
    };
  }

  return { title: rawError };
}

export const Esp32FlashingConsole: React.FC<Esp32FlashingConsoleProps> = () => {
  const [activeTab, setActiveTab] = useState<FlasherTab>('usb');
  const [isDark, setIsDark] = useState(themeManager.theme === 'dark');

  // Flasher service state
  const [flashState, setFlashState] = useState<FlashState>(espWebFlasher.state);
  const [logs, setLogs] = useState<string[]>([...espWebFlasher.logs]);
  const [isDownloading, setIsDownloading] = useState(false);
  const [uiError, setUiError] = useState<string | null>(null);
  const [githubBinUrl, setGithubBinUrl] = useState<string | null>(null);

  // Advanced USB options (collapsed by default)
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [customFile, setCustomFile] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [flashAddress, setFlashAddress] = useState<0x0 | 0x10000>(0x0);
  const [baudrate, setBaudrate] = useState<921600 | 460800>(921600);
  const [eraseAll, setEraseAll] = useState<boolean>(false);

  // WiFi OTA tab state
  const [boardIp, setBoardIp] = useState<string>('192.168.4.1');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const logEndRef = useRef<HTMLDivElement>(null);

  const t = translations.uk.flasherPage;
  const webSerialSupported = isWebSerialSupported();

  useEffect(() => {
    const unsubTheme = themeManager.subscribe(() => setIsDark(themeManager.theme === 'dark'));
    const unsubFlasher = espWebFlasher.subscribe(() => {
      setFlashState({ ...espWebFlasher.state });
      setLogs([...espWebFlasher.logs]);
    });

    espWebFlasher.checkGitHubRawAvailability().then((res) => {
      if (res.available && res.url) {
        setGithubBinUrl(res.url);
      }
    });

    return () => {
      unsubTheme();
      unsubFlasher();
    };
  }, []);

  useEffect(() => {
    if (advancedOpen && logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs, advancedOpen]);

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
          const downloaded = await espWebFlasher.loadGitHubRawBinary(githubBinUrl);
          binaryData = downloaded.data;
          fileName = downloaded.name;
          targetAddress = 0x0;
          setGithubBinUrl(downloaded.url);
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

  return (
    <div className="max-w-3xl mx-auto pb-10 space-y-5 animate-fadeIn">
      {/* Mode switcher: First Install (USB) / WiFi Update */}
      <div
        className={`grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl border ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
        }`}
      >
        <button
          type="button"
          onClick={() => setActiveTab('usb')}
          className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'usb'
              ? 'bg-cyan-600 text-white shadow-md shadow-cyan-500/20'
              : isDark
              ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <Usb className="w-4 h-4 shrink-0" />
          <span>{t.tabUsb}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('wifi')}
          className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-bold transition-all cursor-pointer ${
            activeTab === 'wifi'
              ? 'bg-cyan-600 text-white shadow-md shadow-cyan-500/20'
              : isDark
              ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <Wifi className="w-4 h-4 shrink-0" />
          <span>{t.tabWifi}</span>
        </button>
      </div>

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

          {/* Step 1: Connect ESP32-S3 via USB */}
          <div className={`rounded-2xl border p-5 space-y-2.5 ${cardClass}`}>
            <div className="flex items-center gap-2.5">
              <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-cyan-500/15 text-cyan-500 border border-cyan-500/30">
                {t.step1Label}
              </span>
              <h2 className="text-base font-bold">{t.step1Title}</h2>
            </div>
            <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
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
                {customFile
                  ? `${customFile.name} • 0x${flashAddress.toString(16).toUpperCase()}`
                  : t.step2Desc}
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
            <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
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
                      : t.usingGithubAuto}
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
            </div>

            <a
              href={GITHUB_OTA_APP_BIN_URL}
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

            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <label className="block text-xs font-semibold opacity-80 mb-1.5">
                  {t.wifiIpLabel}
                </label>
                <input
                  type="text"
                  value={boardIp}
                  onChange={(e) => setBoardIp(e.target.value)}
                  placeholder="192.168.4.1"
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
          </div>

          {/* Instructions & Warning */}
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
          </div>
        </div>
      )}

      {/* Visual ESP32-S3 + Display Wiring Diagram */}
      <Esp32DisplayWiringDiagram isDark={isDark} />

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
