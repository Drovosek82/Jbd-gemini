import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Cpu,
  FolderCode,
  Download,
  CheckCircle2,
  Copy,
  Radio,
  Server,
  Repeat,
  Battery,
  Usb,
  Upload,
  Zap,
  AlertTriangle,
  Terminal,
  Trash2,
  RefreshCw,
  HardDrive,
  Info,
  ExternalLink,
} from 'lucide-react';
import { FIRMWARE_FILES } from '../lib/firmwareData';
import { espWebFlasher, isWebSerialSupported } from '../lib/espWebFlasher';

interface Esp32FlashingConsoleProps {
  onChangeTab?: (tab: string) => void;
}

export const Esp32FlashingConsole: React.FC<Esp32FlashingConsoleProps> = () => {
  const [activeFile, setActiveFile] = useState<string>('GLOBAL_STATE.h');
  const [copiedFile, setCopiedFile] = useState<string | null>(null);

  // USB Web Serial Flasher State
  const [, setTick] = useState(0);
  const [selectedBinName, setSelectedBinName] = useState<string | null>(null);
  const [selectedBinData, setSelectedBinData] = useState<Uint8Array | null>(null);
  const [flashAddress, setFlashAddress] = useState<number>(0x0);
  const [baudrate, setBaudrate] = useState<921600 | 460800>(921600);
  const [eraseAll, setEraseAll] = useState<boolean>(false);
  const [isCheckingGithubBin, setIsCheckingGithubBin] = useState<boolean>(true);
  const [githubBinAvailable, setGithubBinAvailable] = useState<boolean>(false);
  const [githubBinUrl, setGithubBinUrl] = useState<string | null>(null);
  const [githubBinSizeKb, setGithubBinSizeKb] = useState<number | null>(null);
  const [isLoadingRepoBin, setIsLoadingRepoBin] = useState<boolean>(false);
  const [binLoadError, setBinLoadError] = useState<string | null>(null);
  const [binLoadReleaseUrl, setBinLoadReleaseUrl] = useState<string | null>(null);
  const [binLoadDirectUrl, setBinLoadDirectUrl] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const terminalEndRef = useRef<HTMLDivElement | null>(null);

  // 3-Role Configurator State
  const [role, setRole] = useState<'hub' | 'node' | 'repeater'>('hub');
  const [hubChannel, setHubChannel] = useState<number>(1);
  const [nodeId, setNodeId] = useState<number>(1);
  const [nodeName, setNodeName] = useState<string>('Акумулятор 1');
  const [tunnelDomain, setTunnelDomain] = useState<string>('your-domain.com');
  const [tunnelDevice, setTunnelDevice] = useState<string>('home-bms-hub');
  const [tunnelSecret, setTunnelSecret] = useState<string>('jbd_hub_secret_123');
  const [tunnelEnabled, setTunnelEnabled] = useState<boolean>(true);
  const [wifiSsid, setWifiSsid] = useState<string>('Home_WiFi');
  const [wifiPass, setWifiPass] = useState<string>('Password123');

  const webSerialSupported = isWebSerialSupported();

  useEffect(() => {
    const unsub = espWebFlasher.subscribe(() => setTick((t) => t + 1));
    return unsub;
  }, []);

  useEffect(() => {
    if (terminalEndRef.current) {
      terminalEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [espWebFlasher.logs.length]);

  const flashState = espWebFlasher.state;
  const isFlashing =
    flashState.status === 'connecting' ||
    flashState.status === 'erasing' ||
    flashState.status === 'flashing' ||
    flashState.status === 'resetting';

  const checkGithubAvailability = async () => {
    setIsCheckingGithubBin(true);
    setBinLoadError(null);
    setBinLoadReleaseUrl(null);
    setBinLoadDirectUrl(null);
    try {
      const check = await espWebFlasher.checkGitHubRawAvailability();
      if (check.available && check.url) {
        setGithubBinAvailable(true);
        setGithubBinUrl(check.url);
        setGithubBinSizeKb(check.sizeBytes ? Math.round(check.sizeBytes / 1024) : null);
        setBinLoadError(null);
      } else {
        setGithubBinAvailable(false);
        setGithubBinUrl(null);
        setGithubBinSizeKb(null);
        setBinLoadError(
          check.error ||
            'Готовий файл jbd_bms_esp32s3.merged.bin наразі недоступний на GitHub. Використайте ручний вибір .bin файлу з диска або GitHub Releases.'
        );
        setBinLoadReleaseUrl('https://github.com/Drovosek82/Jbd-gemini/releases/tag/firmware-latest');
        setBinLoadDirectUrl(
          'https://github.com/Drovosek82/Jbd-gemini/releases/download/firmware-latest/jbd_bms_esp32s3.merged.bin'
        );
      }
    } finally {
      setIsCheckingGithubBin(false);
    }
  };

  useEffect(() => {
    void checkGithubAvailability();
  }, []);

  const handleLoadRepoBin = async () => {
    setIsLoadingRepoBin(true);
    setBinLoadError(null);
    setBinLoadReleaseUrl(null);
    setBinLoadDirectUrl(null);
    try {
      const result = await espWebFlasher.loadGitHubRawBinary(githubBinUrl);
      setSelectedBinName(result.name);
      setSelectedBinData(result.data);
      setFlashAddress(0x0); // Merged full image (0x0000)
      setGithubBinAvailable(true);
      setGithubBinUrl(result.url);
      setGithubBinSizeKb(Math.round(result.data.length / 1024));
    } catch (e: any) {
      setBinLoadError(e?.message || 'Помилка завантаження .bin файлу з GitHub');
      setBinLoadReleaseUrl(
        e?.releaseUrl || 'https://github.com/Drovosek82/Jbd-gemini/releases/tag/firmware-latest'
      );
      setBinLoadDirectUrl(
        e?.directUrl ||
          'https://github.com/Drovosek82/Jbd-gemini/releases/download/firmware-latest/jbd_bms_esp32s3.merged.bin'
      );
    } finally {
      setIsLoadingRepoBin(false);
    }
  };

  const handleLocalFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBinLoadError(null);
    setBinLoadReleaseUrl(null);
    setBinLoadDirectUrl(null);
    try {
      const buf = await file.arrayBuffer();
      const data = new Uint8Array(buf);
      setSelectedBinName(file.name);
      setSelectedBinData(data);

      // Auto-guess offset from filename if it includes merged or 0x0
      if (file.name.toLowerCase().includes('merged') || file.name.toLowerCase().includes('0x0')) {
        setFlashAddress(0x0);
      }
      espWebFlasher.appendLog(
        `[File] Обрано локальний файл ${file.name} (${(data.length / 1024).toFixed(1)} KB)`
      );
    } catch (err: any) {
      setBinLoadError(err?.message || 'Не вдалося прочитати вибраний файл');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleStartUsbFlash = async () => {
    if (!selectedBinData) {
      setBinLoadError('Спочатку виберіть готовий .bin з репозиторію або завантажте .bin файл з диска.');
      return;
    }
    setBinLoadError(null);
    await espWebFlasher.flashBinary({
      data: selectedBinData,
      address: flashAddress,
      baudrate,
      eraseAll,
      fileName: selectedBinName || 'firmware.bin',
    });
  };

  // Dynamic code generation for GLOBAL_STATE.h
  const customizedGlobalStateH = useMemo(() => {
    let raw = FIRMWARE_FILES['GLOBAL_STATE.h'] || '';

    const roleConstant =
      role === 'hub' ? 'ROLE_WIFI_HUB' : role === 'node' ? 'ROLE_BMS_NODE' : 'ROLE_REPEATER';

    raw = raw.replace(
      /#define DEFAULT_DEVICE_ROLE .*/,
      `#define DEFAULT_DEVICE_ROLE ${roleConstant}`
    );
    raw = raw.replace(/inline uint8_t nodeId = \d+;/, `inline uint8_t nodeId = ${nodeId};`);
    raw = raw.replace(/inline String nodeName = "[^"]*";/, `inline String nodeName = "${nodeName}";`);
    raw = raw.replace(/inline uint8_t hubChannel = [^;]+;/, `inline uint8_t hubChannel = ${hubChannel};`);
    raw = raw.replace(/inline String tunnelDomain = "[^"]*";/, `inline String tunnelDomain = "${tunnelDomain}";`);
    raw = raw.replace(/inline String tunnelDevice = "[^"]*";/, `inline String tunnelDevice = "${tunnelDevice}";`);
    raw = raw.replace(/inline String tunnelSecret = "[^"]*";/, `inline String tunnelSecret = "${tunnelSecret}";`);
    raw = raw.replace(
      /inline bool tunnelEnabled = [^;]+;/,
      `inline bool tunnelEnabled = ${tunnelEnabled ? 'true' : 'false'};`
    );
    raw = raw.replace(/inline String wifiSSID = "[^"]*";/, `inline String wifiSSID = "${wifiSsid}";`);
    raw = raw.replace(/inline String wifiPassword = "[^"]*";/, `inline String wifiPassword = "${wifiPass}";`);

    return raw;
  }, [
    role,
    hubChannel,
    nodeId,
    nodeName,
    tunnelDomain,
    tunnelDevice,
    tunnelSecret,
    tunnelEnabled,
    wifiSsid,
    wifiPass,
  ]);

  const activeCode =
    activeFile === 'GLOBAL_STATE.h' ? customizedGlobalStateH : FIRMWARE_FILES[activeFile] || '';

  const handleCopyCode = (code: string, fileName: string) => {
    navigator.clipboard.writeText(code);
    setCopiedFile(fileName);
    setTimeout(() => setCopiedFile(null), 2500);
  };

  const handleDownloadFile = (code: string, fileName: string) => {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadAll = () => {
    Object.keys(FIRMWARE_FILES).forEach((fName) => {
      const code = fName === 'GLOBAL_STATE.h' ? customizedGlobalStateH : FIRMWARE_FILES[fName];
      handleDownloadFile(code, fName);
    });
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto py-6">
      {/* SECTION 1: DIRECT USB WEB SERIAL FLASHER */}
      <div className="bg-slate-900/90 border border-cyan-500/30 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between pb-5 border-b border-slate-800 gap-4">
          <div className="flex items-center space-x-3">
            <div className="p-3 bg-cyan-500/15 border border-cyan-500/30 rounded-xl text-cyan-400">
              <Usb className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <span>⚡ Прошити ESP32-S3 по USB (прямо з браузера)</span>
              </h2>
              <p className="text-sm text-slate-400 mt-0.5">
                Офіційний протокол <code>esptool-js</code> (Web Serial API) — без встановлення Arduino IDE або драйверів
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <span
              className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold border ${
                webSerialSupported
                  ? 'bg-emerald-950/60 text-emerald-400 border-emerald-700/50'
                  : 'bg-rose-950/60 text-rose-400 border-rose-700/50'
              }`}
            >
              {webSerialSupported ? '✓ Web Serial API готовий' : '✗ Web Serial недоступний'}
            </span>
          </div>
        </div>

        {!webSerialSupported && (
          <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-4 flex items-start space-x-3 text-rose-300 text-xs">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <strong className="block text-sm text-rose-200 mb-1">
                Браузер не підтримує Web Serial API
              </strong>
              Для прошивки ESP32-S3 по USB відкрийте цей додаток у браузері Google Chrome, Microsoft Edge або Opera на ПК (Linux/Windows/macOS).
            </div>
          </div>
        )}

        {/* Binary Source Selection */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Left: File Picker & Flash Options */}
          <div className="space-y-4">
            <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                1. Файл прошивки (.bin):
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleLoadRepoBin}
                  disabled={isCheckingGithubBin || !githubBinAvailable || isLoadingRepoBin || isFlashing}
                  className="flex-1 min-w-[230px] px-4 py-2.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/40 text-xs font-bold flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isCheckingGithubBin || isLoadingRepoBin ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <HardDrive className="w-4 h-4" />
                  )}
                  <span>
                    {isCheckingGithubBin
                      ? 'Перевірка файлу на GitHub...'
                      : isLoadingRepoBin
                      ? 'Завантаження з GitHub...'
                      : `Завантажити jbd_bms_esp32s3.merged.bin (1 клік)${githubBinSizeKb ? ` • ${githubBinSizeKb} KB` : ''}`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isFlashing}
                  className="flex-1 min-w-[180px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-4 h-4" />
                  <span>Завантажити .bin з диска</span>
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".bin"
                  onChange={handleLocalFileChange}
                  className="hidden"
                />
              </div>

              {/* Selected file badge */}
              {selectedBinData ? (
                <div className="bg-emerald-950/30 border border-emerald-700/40 rounded-xl px-3.5 py-2.5 flex items-center justify-between text-xs">
                  <div className="flex items-center space-x-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="font-mono font-bold text-emerald-300 truncate">
                      {selectedBinName}
                    </span>
                  </div>
                  <span className="font-mono text-slate-300 shrink-0 ml-2">
                    {(selectedBinData.length / 1024).toFixed(1)} KB
                  </span>
                </div>
              ) : (
                <div className="bg-slate-900/60 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-slate-400">
                  {githubBinAvailable
                    ? 'Готовий образ jbd_bms_esp32s3.merged.bin знайдено на GitHub (200 OK). Натисніть кнопку вище для завантаження в 1 клік або виберіть локальний .bin файл.'
                    : 'Файл прошивки ще не вибрано. Завантажте зібраний jbd_bms_esp32s3.merged.bin з GitHub або виберіть локальний файл з диска.'}
                </div>
              )}

              {binLoadError && (
                <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-3 text-xs text-rose-300 flex items-start space-x-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-2 flex-1 min-w-0">
                    <span className="block leading-relaxed">{binLoadError}</span>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void checkGithubAvailability()}
                        disabled={isCheckingGithubBin}
                        className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 font-semibold transition-colors cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isCheckingGithubBin ? 'animate-spin' : ''}`} />
                        <span>Перевірити знову</span>
                      </button>
                      {binLoadDirectUrl && (
                        <a
                          href={binLoadDirectUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-cyan-600/25 hover:bg-cyan-600/40 text-cyan-200 border border-cyan-500/40 font-bold transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Завантажити з GitHub Releases</span>
                        </a>
                      )}
                      {binLoadReleaseUrl && (
                        <a
                          href={binLoadReleaseUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-600 font-semibold transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Сторінка релізу (firmware-latest)</span>
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Offset & Baudrate Options */}
            <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                2. Адреса запису та швидкість:
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFlashAddress(0x0)}
                  disabled={isFlashing}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    flashAddress === 0x0
                      ? 'bg-cyan-950/50 border-cyan-500 text-white'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-bold font-mono text-cyan-300">0x0000 (Merged)</div>
                  <div className="text-[11px] mt-0.5 leading-snug">
                    Повний образ (bootloader + partitions + app)
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setFlashAddress(0x10000)}
                  disabled={isFlashing}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    flashAddress === 0x10000
                      ? 'bg-cyan-950/50 border-cyan-500 text-white'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-bold font-mono text-cyan-300">0x10000 (App)</div>
                  <div className="text-[11px] mt-0.5 leading-snug">
                    Тільки додаток (.ino.bin)
                  </div>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center space-x-2">
                  <span className="text-xs text-slate-400">Швидкість (Baud):</span>
                  <select
                    value={baudrate}
                    onChange={(e) => setBaudrate(Number(e.target.value) as 921600 | 460800)}
                    disabled={isFlashing}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  >
                    <option value={921600}>921600 (Швидко)</option>
                    <option value={460800}>460800 (Стабільно)</option>
                  </select>
                </div>

                <label className="flex items-center space-x-2 text-xs text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={eraseAll}
                    onChange={(e) => setEraseAll(e.target.checked)}
                    disabled={isFlashing}
                    className="rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                  />
                  <span>Стерти всю Flash перед записом</span>
                </label>
              </div>
            </div>

            {/* Super Mini Tip */}
            <div className="bg-amber-950/25 border border-amber-700/40 rounded-xl p-3.5 flex items-start space-x-2.5 text-xs text-amber-200/90">
              <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <strong className="text-amber-300">Підказка для ESP32-S3 Super Mini:</strong> якщо плата не переходить у режим завантаження автоматично — затисніть кнопку <code className="bg-slate-800 px-1 py-0.5 rounded text-amber-300">BOOT</code>, коротко натисніть <code className="bg-slate-800 px-1 py-0.5 rounded text-amber-300">RESET</code> і відпустіть <code className="bg-slate-800 px-1 py-0.5 rounded text-amber-300">BOOT</code>, потім натисніть кнопку нижче.
              </div>
            </div>

            {/* Flash Action Button */}
            <button
              type="button"
              onClick={handleStartUsbFlash}
              disabled={!webSerialSupported || !selectedBinData || isFlashing}
              className="w-full py-3.5 px-6 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500 text-white font-bold text-sm shadow-lg shadow-cyan-950/50 flex items-center justify-center space-x-2 transition-all cursor-pointer"
            >
              {isFlashing ? (
                <>
                  <RefreshCw className="w-5 h-5 animate-spin" />
                  <span>
                    {flashState.status === 'connecting'
                      ? 'Підключення до ESP32-S3...'
                      : flashState.status === 'erasing'
                      ? 'Очищення флеш-пам’яті...'
                      : flashState.status === 'resetting'
                      ? 'Перезавантаження плати...'
                      : `Прошивка флеш-пам’яті (${flashState.percent}%)...`}
                  </span>
                </>
              ) : (
                <>
                  <Zap className="w-5 h-5" />
                  <span>Підключити USB та Прошити</span>
                </>
              )}
            </button>
          </div>

          {/* Right: Progress Bar & Terminal Output */}
          <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2 text-xs font-bold text-slate-300">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  <span>Термінал прошивальника (esptool-js)</span>
                </div>

                <div className="flex items-center space-x-2">
                  {flashState.chipName && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800/60">
                      {flashState.chipName} {flashState.flashSize ? `(${flashState.flashSize})` : ''}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => espWebFlasher.clearLogs()}
                    disabled={isFlashing}
                    title="Очистити лог"
                    className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span
                    className={
                      flashState.status === 'done'
                        ? 'text-emerald-400 font-bold'
                        : flashState.status === 'error'
                        ? 'text-rose-400 font-bold'
                        : 'text-cyan-400'
                    }
                  >
                    {flashState.status === 'idle' && 'Очікування підключення'}
                    {flashState.status === 'connecting' && 'Синхронізація ROM-завантажувача...'}
                    {flashState.status === 'erasing' && 'Стирання секторів флеш-пам’яті...'}
                    {flashState.status === 'flashing' &&
                      `Запис: ${(flashState.writtenBytes / 1024).toFixed(0)} / ${(flashState.totalBytes / 1024).toFixed(0)} KB`}
                    {flashState.status === 'resetting' && 'Виконання Hard Reset...'}
                    {flashState.status === 'done' && '✅ Прошивку успішно завершено!'}
                    {flashState.status === 'error' && `❌ Помилка: ${flashState.error}`}
                  </span>
                  <span className="font-bold text-white">{flashState.percent}%</span>
                </div>

                <div className="w-full h-3 bg-slate-900 border border-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${
                      flashState.status === 'done'
                        ? 'bg-emerald-500'
                        : flashState.status === 'error'
                        ? 'bg-rose-500'
                        : 'bg-gradient-to-r from-cyan-500 to-blue-500'
                    }`}
                    style={{ width: `${flashState.percent}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Log Window */}
            <div className="bg-black/80 border border-slate-800/80 rounded-xl p-3 h-64 overflow-y-auto font-mono text-[11px] leading-relaxed text-emerald-300 space-y-0.5">
              {espWebFlasher.logs.length === 0 ? (
                <div className="text-slate-500 italic">
                  Лог esptool-js з’явиться тут після вибору файлу або запуску прошивки...
                </div>
              ) : (
                espWebFlasher.logs.map((line, i) => (
                  <div
                    key={i}
                    className={
                      line.includes('[ERROR]') || line.includes('❌')
                        ? 'text-rose-400'
                        : line.includes('[TIP]')
                        ? 'text-amber-300'
                        : line.includes('[OK]') || line.includes('✅')
                        ? 'text-emerald-400 font-bold'
                        : 'text-slate-300'
                    }
                  >
                    {line}
                  </div>
                ))
              )}
              <div ref={terminalEndRef} />
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2: 3-ROLE SOURCE CONFIGURATOR & ARDUINO IDE FALLBACK */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between pb-6 border-b border-slate-800 gap-4">
          <div className="flex items-center space-x-3">
            <div className="p-3 bg-cyan-950/80 border border-cyan-800/50 rounded-xl text-cyan-400">
              <Cpu className="w-8 h-8" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">
                Генератор Вихідного Коду ESP32-S3 (Для Arduino IDE)
              </h2>
              <p className="text-sm text-slate-400 mt-1">
                Конфігуратор 3 ролей для розподіленої бездротової системи ESP-NOW + Репітер + Wi-Fi Хаб з ESPTunnel
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <span className="px-3 py-1.5 bg-cyan-950/80 text-cyan-300 border border-cyan-800/60 rounded-xl text-xs font-mono font-bold">
              Папка проекту: /firmware
            </span>
          </div>
        </div>

        {/* 3-Role Selector */}
        <div className="space-y-3">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
            Оберіть роль цього ESP32 у системі:
          </label>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Role 1: Hub */}
            <button
              type="button"
              onClick={() => setRole('hub')}
              className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                role === 'hub'
                  ? 'bg-cyan-950/40 border-cyan-500 shadow-lg shadow-cyan-950/50 ring-1 ring-cyan-500/50'
                  : 'bg-slate-950/80 border-slate-800 hover:border-slate-700 text-slate-400'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="p-2.5 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                  <Server className="w-5 h-5" />
                </div>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    role === 'hub'
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30 font-bold'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  ROLE_WIFI_HUB = 3
                </span>
              </div>
              <div className="mt-3">
                <h4 className="text-sm font-bold text-white">Wi-Fi Хаб (Центральний шлюз)</h4>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  ESP32-S3 з PSRAM. Збирає дані з 10 батарей по ESP-NOW, підключається до домашнього Wi-Fi, запускає тунель ESPTunnel та буферизує 30-сек історію в PSRAM.
                </p>
              </div>
            </button>

            {/* Role 2: Node */}
            <button
              type="button"
              onClick={() => setRole('node')}
              className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                role === 'node'
                  ? 'bg-emerald-950/40 border-emerald-500 shadow-lg shadow-emerald-950/50 ring-1 ring-emerald-500/50'
                  : 'bg-slate-950/80 border-slate-800 hover:border-slate-700 text-slate-400'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <Battery className="w-5 h-5" />
                </div>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    role === 'node'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30 font-bold'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  ROLE_BMS_NODE = 1
                </span>
              </div>
              <div className="mt-3">
                <h4 className="text-sm font-bold text-white">Вузол біля батареї (BMS Node)</h4>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Встановлюється біля кожного акумулятора. Читає JBD BMS через BLE, транслює телеметрію у ESP-NOW mesh і підтримує гібридний веб-сервер.
                </p>
              </div>
            </button>

            {/* Role 3: Repeater */}
            <button
              type="button"
              onClick={() => setRole('repeater')}
              className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                role === 'repeater'
                  ? 'bg-purple-950/40 border-purple-500 shadow-lg shadow-purple-950/50 ring-1 ring-purple-500/50'
                  : 'bg-slate-950/80 border-slate-800 hover:border-slate-700 text-slate-400'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="p-2.5 rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20">
                  <Repeat className="w-5 h-5" />
                </div>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    role === 'repeater'
                      ? 'bg-purple-500/20 text-purple-300 border-purple-500/30 font-bold'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  ROLE_REPEATER = 2
                </span>
              </div>
              <div className="mt-3">
                <h4 className="text-sm font-bold text-white">Репітер мережі (Mesh Repeater)</h4>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Проміжний ретранслятор ESP-NOW. Ретранслює пакети між віддаленими батареями та хабом, фільтрує дублікати (48 записів) і засинає при бездіяльності.
                </p>
              </div>
            </button>
          </div>
        </div>

        {/* Dynamic Parameter Settings Form */}
        <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center space-x-2 text-cyan-400 text-sm font-bold">
            <Radio className="w-4 h-4" />
            <span>Параметри конфігурації для обраної ролі:</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Common Wi-Fi Channel */}
            <div>
              <label className="text-xs text-slate-400 font-medium block mb-1">
                Канал Wi-Fi (ESP-NOW Channel 1..13):
              </label>
              <input
                type="number"
                min="1"
                max="13"
                value={hubChannel}
                onChange={(e) => setHubChannel(parseInt(e.target.value, 10) || 1)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
              />
              <span className="text-[10px] text-slate-500 mt-0.5 block">
                Усі 10 батарей, репітери та хаб повинні мати однаковий канал
              </span>
            </div>

            {role === 'node' && (
              <>
                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    ID Батареї (Node ID 1..10):
                  </label>
                  <select
                    value={nodeId}
                    onChange={(e) => {
                      const id = parseInt(e.target.value, 10);
                      setNodeId(id);
                      setNodeName(`Акумулятор ${id}`);
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  >
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((id) => (
                      <option key={id} value={id}>
                        Нода #{id} (Батарея {id})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    Назва вузла:
                  </label>
                  <input
                    type="text"
                    value={nodeName}
                    onChange={(e) => setNodeName(e.target.value)}
                    placeholder="Акумулятор 1 (Стійка А)"
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </>
            )}

            {role === 'hub' && (
              <>
                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    Домашній Wi-Fi SSID:
                  </label>
                  <input
                    type="text"
                    value={wifiSsid}
                    onChange={(e) => setWifiSsid(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    Пароль Wi-Fi:
                  </label>
                  <input
                    type="password"
                    value={wifiPass}
                    onChange={(e) => setWifiPass(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    ESPTunnel Домен або IP сервера:
                  </label>
                  <input
                    type="text"
                    value={tunnelDomain}
                    onChange={(e) => setTunnelDomain(e.target.value)}
                    placeholder="your-domain.com"
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    Ідентифікатор пристрою у тунелі:
                  </label>
                  <input
                    type="text"
                    value={tunnelDevice}
                    onChange={(e) => setTunnelDevice(e.target.value)}
                    placeholder="home-bms-hub"
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    Секретний токен тунелю (X-Hub-Secret):
                  </label>
                  <input
                    type="text"
                    value={tunnelSecret}
                    onChange={(e) => setTunnelSecret(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div className="flex items-end pb-2">
                  <label className="flex items-center space-x-2 text-xs text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={tunnelEnabled}
                      onChange={(e) => setTunnelEnabled(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-900 text-cyan-500"
                    />
                    <span>Автозапуск ESPTunnel при старті</span>
                  </label>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Board & Display Specs summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-950/80 p-4 rounded-xl border border-slate-800 space-y-1">
            <span className="text-xs text-slate-400 block">Плата</span>
            <strong className="text-white text-sm font-mono">ESP32-S3 Super Mini FH4R2</strong>
          </div>
          <div className="bg-slate-950/80 p-4 rounded-xl border border-slate-800 space-y-1">
            <span className="text-xs text-slate-400 block">Дисплей & Графіка</span>
            <strong className="text-white text-sm font-mono">LovyanGFX • ST7789 240×320</strong>
          </div>
          <div className="bg-slate-950/80 p-4 rounded-xl border border-slate-800 space-y-1 sm:col-span-2">
            <span className="text-xs text-slate-400 block">Піни дисплея та Рендеринг</span>
            <div className="text-cyan-300 text-xs font-mono mt-1">
              SCLK=13, MOSI=12, DC=10, CS=9, RST=11 • 80px DMA Sprite (Flicker-Free)
            </div>
          </div>
        </div>

        {/* Arduino IDE Required Settings Guide */}
        <div className="bg-cyan-950/20 border border-cyan-800/40 rounded-2xl p-4 sm:p-5 space-y-3 text-xs">
          <div className="flex items-center space-x-2 text-cyan-300 font-bold text-sm">
            <Info className="w-4 h-4 shrink-0" />
            <span>Обов’язкові налаштування плати в Arduino IDE (ESP32-S3 Super Mini):</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-slate-300">
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2">
              <span className="text-slate-400 block text-[11px]">Board &amp; Core (Плата та ядро):</span>
              <code className="text-cyan-300 font-bold">ESP32S3 Dev Module (esp32 v2.0.17)</code>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2">
              <span className="text-slate-400 block text-[11px]">Partition Scheme (Схема розділів):</span>
              <code className="text-amber-300 font-bold">Huge APP (3MB No OTA/1MB SPIFFS)</code>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2">
              <span className="text-slate-400 block text-[11px]">USB CDC On Boot:</span>
              <code className="text-emerald-300 font-bold">Enabled (CDCOnBoot=cdc)</code>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2">
              <span className="text-slate-400 block text-[11px]">PSRAM:</span>
              <code className="text-cyan-300 font-bold">OPI PSRAM (PSRAM=opi)</code>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2">
              <span className="text-slate-400 block text-[11px]">Flash Size:</span>
              <code className="text-cyan-300 font-bold">4MB (32Mb)</code>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2">
              <span className="text-slate-400 block text-[11px]">Головний файл та бібліотеки:</span>
              <span className="text-slate-200">
                Перейменуйте <code>main.cpp</code> → <code>firmware.ino</code>; бібліотеки: <code>ArduinoJson</code>, <code>LovyanGFX</code>, <code>ESPTunnel</code>
              </span>
            </div>
          </div>
          <p className="text-[11px] text-slate-400">
            Примітка: через одночасну роботу BLE, Wi-Fi, ESP-NOW, ESPTunnel та LovyanGFX бінарний файл перевищує стандартний розділ 1.2 МБ, тому вибір схеми <code>Huge APP (huge_app)</code> є обов’язковим.
          </p>
        </div>

        {/* Firmware Code Viewer & File Tabs */}
        <div className="bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          <div className="bg-slate-900 border-b border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center space-x-2 overflow-x-auto py-1">
              <FolderCode className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="text-xs font-bold text-slate-300 mr-2">Файли /firmware:</span>
              {Object.keys(FIRMWARE_FILES).map((fileName) => (
                <button
                  key={fileName}
                  onClick={() => setActiveFile(fileName)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-all cursor-pointer ${
                    activeFile === fileName
                      ? 'bg-cyan-600 text-white font-bold shadow'
                      : 'bg-slate-800/80 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  {fileName}
                  {fileName === 'GLOBAL_STATE.h' && ' ★'}
                </button>
              ))}
            </div>

            <div className="flex items-center space-x-2">
              <button
                onClick={() => handleCopyCode(activeCode, activeFile)}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-400 border border-slate-700 text-xs font-medium flex items-center space-x-1.5 transition-all cursor-pointer"
              >
                {copiedFile === activeFile ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400 font-bold">Скопійовано!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Копіювати код</span>
                  </>
                )}
              </button>

              <button
                onClick={() => handleDownloadFile(activeCode, activeFile)}
                className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer shadow"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Завантажити {activeFile}</span>
              </button>

              <button
                onClick={handleDownloadAll}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer shadow"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Завантажити всі</span>
              </button>
            </div>
          </div>

          {activeFile === 'GLOBAL_STATE.h' && (
            <div className="bg-cyan-950/40 border-b border-cyan-800/40 px-4 py-2 flex items-center justify-between text-xs text-cyan-300">
              <span>
                ★ Код <code>GLOBAL_STATE.h</code> згенеровано автоматично під роль:{' '}
                <strong>
                  {role === 'hub'
                    ? 'Wi-Fi Хаб (ROLE_WIFI_HUB)'
                    : role === 'node'
                    ? `Вузол #${nodeId} (ROLE_BMS_NODE)`
                    : 'Репітер (ROLE_REPEATER)'}
                </strong>
                , канал Wi-Fi: {hubChannel}
              </span>
              <span className="text-[10px] bg-cyan-500/20 px-2 py-0.5 rounded-md font-mono">
                Live Generated
              </span>
            </div>
          )}

          <pre className="p-4 text-xs font-mono text-emerald-300 overflow-x-auto max-h-[500px] scrollbar-thin bg-slate-950 leading-relaxed select-all">
            {activeCode}
          </pre>
        </div>
      </div>
    </div>
  );
};
