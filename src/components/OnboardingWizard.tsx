import React, { useState, useEffect, useRef } from 'react';
import {
  Wifi,
  Cloud,
  Bluetooth,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ExternalLink,
  RefreshCw,
  Eye,
  EyeOff,
  Sparkles,
  Usb,
} from 'lucide-react';
import {
  DEFAULT_MQTT_HOST,
  DEFAULT_MQTT_PREFIX,
  DEFAULT_MQTT_READONLY_USER,
  DEFAULT_MQTT_WS_PORT,
  SUGGESTED_MQTT_WS_PORT,
  buildMqttWssUrl,
  getMissingMqttFieldsMessage,
  mqttCloudService,
  sanitizeMqttHost,
  sanitizeMqttPrefix,
  validateMqttHostInput,
  validateMqttPrefixInput,
  validateMqttWsPort,
} from '../lib/mqttCloudService';
import {
  isWebBluetoothSupported,
  provisionBoardOverBle,
  ProvisionPayload,
  ProvisionResult,
} from '../lib/bleProvisioning';
import { provisionBoardOverSerial, SerialPongInfo, SerialProvisionError } from '../lib/serialProvisioning';
import { espWebFlasher, FirmwareRole, isWebSerialSupported } from '../lib/espWebFlasher';
import { langManager } from '../lib/i18n';
import { getFriendlyError } from '../lib/friendlyErrors';
import { ErrorHint } from './ErrorHint';
import { EmqxSetupGuide } from './EmqxSetupGuide';

export type OnboardingMode = 'local' | 'mqtt';

interface OnboardingWizardProps {
  isDark: boolean;
  flashDone: boolean;
  selectedRole?: FirmwareRole;
  onSaveBoardIp?: (ip: string) => void;
}

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  isDark,
  flashDone,
  selectedRole = 'hub',
  onSaveBoardIp,
}) => {
  const [, setTick] = useState(0);
  const [mode, setMode] = useState<OnboardingMode>('local');

  useEffect(() => {
    if (selectedRole !== 'hub' && mode === 'mqtt') {
      setMode('local');
    }
  }, [selectedRole, mode]);

  // Wi-Fi fields (in-memory only during onboarding)
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPass, setWifiPass] = useState('');
  const [showWifiPass, setShowWifiPass] = useState(false);

  const fallbackWsPort = DEFAULT_MQTT_WS_PORT || SUGGESTED_MQTT_WS_PORT;
  // EMQX Cloud fields (empty by default, neutral placeholders shown!)
  const [mqttHost, setMqttHost] = useState(mqttCloudService.config.host || DEFAULT_MQTT_HOST);
  const [mqttWsPort, setMqttWsPort] = useState(
    mqttCloudService.config.wsPort
      ? String(mqttCloudService.config.wsPort)
      : (DEFAULT_MQTT_WS_PORT ? String(DEFAULT_MQTT_WS_PORT) : '')
  );
  const [mqttTlsPort, setMqttTlsPort] = useState('');
  const [mqttReadUser, setMqttReadUser] = useState(mqttCloudService.config.username || DEFAULT_MQTT_READONLY_USER);
  const [mqttReadPass, setMqttReadPass] = useState('');
  const [mqttHubUser, setMqttHubUser] = useState('');
  const [mqttHubPass, setMqttHubPass] = useState('');
  const [mqttPrefix, setMqttPrefix] = useState(mqttCloudService.config.prefix || DEFAULT_MQTT_PREFIX);
  const [showHubPass, setShowHubPass] = useState(false);

  // Pre-flash WSS test state
  const [wssTest, setWssTest] = useState<'idle' | 'checking' | 'ok' | 'offline' | 'fail'>('idle');
  const [wssTestDetail, setWssTestDetail] = useState('');
  const [wssHighlightMissing, setWssHighlightMissing] = useState(false);

  // Provisioning state (USB Web Serial first, BLE fallback)
  const [provTransport, setProvTransport] = useState<'none' | 'usb' | 'ble'>('none');
  const [provStage, setProvStage] = useState<
    | 'idle'
    | 'waiting_reboot'
    | 'opening'
    | 'waiting_boot'
    | 'board_replied'
    | 'picking'
    | 'connecting'
    | 'sending'
    | 'waiting'
    | 'done'
    | 'error'
  >('idle');
  const [provResult, setProvResult] = useState<ProvisionResult | null>(null);
  const [provError, setProvError] = useState<string | null>(null);
  const [provWarning, setProvWarning] = useState<string | null>(null);
  const [usbFallbackNote, setUsbFallbackNote] = useState<string | null>(null);
  const [boardLogs, setBoardLogs] = useState<string[]>([]);
  const [pongInfo, setPongInfo] = useState<SerialPongInfo | null>(null);
  const [flashNeedsReset, setFlashNeedsReset] = useState(espWebFlasher.needsManualReset);
  const [flashWaitingPort, setFlashWaitingPort] = useState(espWebFlasher.waitingForPort);
  const autoPromptAttemptedRef = useRef(false);
  const usbAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const unsub = langManager.subscribe(() => setTick((t) => t + 1));
    const unsubFlash = espWebFlasher.subscribe(() => {
      setFlashNeedsReset(espWebFlasher.needsManualReset);
      setFlashWaitingPort(espWebFlasher.waitingForPort);
    });
    return () => {
      unsub();
      unsubFlash();
    };
  }, []);

  const uk = langManager.lang === 'uk';
  const cardClass = isDark
    ? 'bg-slate-900/80 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900 shadow-sm';
  const subtleClass = isDark
    ? 'bg-slate-950/60 border-slate-800 text-slate-200'
    : 'bg-slate-50 border-slate-200 text-slate-800';
  const inputClass = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500 focus:border-cyan-500'
    : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400 focus:border-cyan-600';

  if (selectedRole === 'repeater') {
    return (
      <div className={`rounded-2xl border p-5 space-y-2.5 ${cardClass}`}>
        <div className="flex items-center gap-2">
          <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-violet-500/15 text-violet-400 border border-violet-500/30">
            ESP-NOW Repeater
          </span>
          <h2 className="text-base font-bold">
            {uk ? 'Налаштування Репітера після прошивки' : 'Repeater Setup After Flashing'}
          </h2>
        </div>
        <p className="text-xs sm:text-sm opacity-80 leading-relaxed">
          {uk
            ? 'Прошивка Репітера не містить BLE і не потребує домашнього Wi-Fi або MQTT. Після ввімкнення живлення плата на 60 секунд піднімає сервісну точку доступу JBD-Repeater-Setup (пароль 12345678) на 192.168.4.1 — там можна задати канал ESP-NOW, перевірити сусідні вузли через ESP-NOW Discovery та за потреби увімкнути дисплей.'
            : 'Repeater firmware strips BLE and does not require home Wi-Fi or MQTT. At boot it opens the temporary 60-second service AP JBD-Repeater-Setup (password 12345678) at 192.168.4.1 to set the ESP-NOW channel, run ESP-NOW Discovery, and optionally enable display GPIO pins.'}
        </p>
      </div>
    );
  }

  const handleTestWss = async () => {
    const missing = getMissingMqttFieldsMessage(
      { host: mqttHost, prefix: mqttPrefix, username: mqttReadUser },
      uk
    );
    if (missing) {
      setWssHighlightMissing(true);
      setWssTest('fail');
      setWssTestDetail(missing.message);
      return;
    }
    const hostErr = validateMqttHostInput(mqttHost, uk);
    if (hostErr) {
      setWssHighlightMissing(true);
      setWssTest('fail');
      setWssTestDetail(hostErr);
      return;
    }
    const prefixErr = validateMqttPrefixInput(mqttPrefix, uk);
    if (prefixErr) {
      setWssHighlightMissing(true);
      setWssTest('fail');
      setWssTestDetail(prefixErr);
      return;
    }
    const cleanHost = sanitizeMqttHost(mqttHost);
    const cleanPrefix = sanitizeMqttPrefix(mqttPrefix);
    const rawPortNum = Number(mqttWsPort);
    const portToUse = mqttWsPort.trim() === '' ? fallbackWsPort : rawPortNum;
    const wsErr = validateMqttWsPort(portToUse, uk);
    if (wsErr) {
      setWssHighlightMissing(true);
      setWssTest('fail');
      setWssTestDetail(wsErr);
      return;
    }
    const portNum = Math.min(65535, Math.max(1, Math.floor(portToUse)));

    setWssHighlightMissing(false);
    setWssTest('checking');
    setWssTestDetail('');
    const res = await mqttCloudService.testConnection({
      host: cleanHost,
      wsPort: portNum,
      username: mqttReadUser.trim(),
      password: mqttReadPass,
      prefix: cleanPrefix,
    });
    if (res.ok) {
      setWssTest('ok');
    } else if (res.status === 'offline') {
      // Broker connection + auth succeeded even though the hub isn't online yet!
      setWssTest('offline');
    } else {
      setWssTest('fail');
      setWssTestDetail(res.error || res.status);
    }
  };

  const mqttHostFmtErr = mqttHost.trim() ? validateMqttHostInput(mqttHost, uk) : null;
  const mqttPrefixFmtErr = mqttPrefix.trim() ? validateMqttPrefixInput(mqttPrefix, uk) : null;
  const canProvision =
    wifiSsid.trim().length > 0 &&
    (mode === 'local' ||
      (sanitizeMqttHost(mqttHost).length > 0 &&
        !mqttHostFmtErr &&
        sanitizeMqttPrefix(mqttPrefix).length > 0 &&
        !mqttPrefixFmtErr));

  const buildProvisionPayload = (): ProvisionPayload => ({
    cmd: 'provision',
    wifi_ssid: wifiSsid.trim(),
    wifi_pass: wifiPass,
    mqtt_enable: selectedRole === 'hub' && mode === 'mqtt',
    ...(selectedRole === 'hub' && mode === 'mqtt'
      ? {
          mqtt_host: sanitizeMqttHost(mqttHost),
          mqtt_port: Math.min(65535, Math.max(1, Number(mqttTlsPort) || 8883)),
          mqtt_user: mqttHubUser.trim(),
          mqtt_pass: mqttHubPass,
          mqtt_prefix: sanitizeMqttPrefix(mqttPrefix),
        }
      : {}),
  });

  const handleProvisionResult = (res: ProvisionResult) => {
    setProvResult(res);
    setProvWarning(null);

    if (res.ip) {
      onSaveBoardIp?.(res.ip);
    }

    const reasonText = res.errorText || res.error || '';

    if (res.wifi && (mode === 'local' || res.mqtt)) {
      setProvStage('done');
      setUsbFallbackNote(null);
      if (mode === 'mqtt') {
        mqttCloudService.saveConfig({
          host: sanitizeMqttHost(mqttHost),
          wsPort: Number(mqttWsPort) || fallbackWsPort,
          username: mqttReadUser.trim(),
          password: mqttReadPass,
          prefix: sanitizeMqttPrefix(mqttPrefix),
        });
      }
    } else if (res.wifi && mode === 'mqtt' && !res.mqtt) {
      // Wi-Fi succeeded, MQTT/NTP failed: show clickable IP and warning reason
      setProvStage('done');
      setUsbFallbackNote(null);
      setProvWarning(
        reasonText ||
          (uk
            ? 'Wi-Fi підключено, але MQTT ще не підключений.'
            : 'Wi-Fi connected, but MQTT is not connected yet.')
      );
      mqttCloudService.saveConfig({
        host: sanitizeMqttHost(mqttHost),
        wsPort: Number(mqttWsPort) || fallbackWsPort,
        username: mqttReadUser.trim(),
        password: mqttReadPass,
        prefix: sanitizeMqttPrefix(mqttPrefix),
      });
    } else {
      setProvStage('error');
      const codeSuffix = res.errorCode ? ` [${res.errorCode}]` : '';
      setProvError(
        (reasonText ||
          (uk
            ? 'Плата повідомила про помилку підключення.'
            : 'The board reported a connection error.')) + codeSuffix
      );
    }
  };

  const skipUsbToBle = () => {
    if (usbAbortRef.current) {
      usbAbortRef.current.abort();
      usbAbortRef.current = null;
    }
    setProvTransport('ble');
    setProvStage('idle');
    setProvError(null);
    setUsbFallbackNote(
      uk
        ? 'USB-крок пропущено. Натисніть «Передати налаштування по BLE» для бездротового налаштування.'
        : 'USB step skipped. Click "Send settings via BLE" to provision wirelessly.'
    );
  };

  const startUsbProvisioning = async (autoMode = false) => {
    if (!canProvision) {
      setProvError(uk ? 'Спочатку вкажіть SSID домашнього Wi-Fi.' : 'Please enter your home Wi-Fi SSID first.');
      setProvStage('error');
      return;
    }

    if (!isWebSerialSupported()) {
      setUsbFallbackNote(
        uk
          ? 'Web Serial недоступний у цьому браузері — використайте Bluetooth (BLE).'
          : 'Web Serial is not supported in this browser — use Bluetooth (BLE).'
      );
      setProvTransport('ble');
      return;
    }

    setProvTransport('usb');
    setProvError(null);
    setProvWarning(null);
    setProvResult(null);
    setUsbFallbackNote(null);
    setBoardLogs([]);
    setPongInfo(null);

    let port: SerialPort | null = espWebFlasher.lastFlashedPort;
    if (!port) {
      if (autoMode) {
        setProvTransport('ble');
        setProvStage('idle');
        setUsbFallbackNote(
          uk
            ? 'Відкритий USB-порт недоступний. Перейдіть до налаштування по Bluetooth (BLE) або натисніть «Надіслати по USB».'
            : 'No open USB port found. Continue via Bluetooth (BLE) or click "Send via USB".'
        );
        return;
      }
      try {
        port = await espWebFlasher.requestSerialPort();
      } catch (e: any) {
        setProvStage('error');
        setProvError(e?.message || (uk ? 'Не вдалося обрати USB-порт.' : 'Failed to select USB port.'));
        return;
      }
      if (!port) {
        setProvStage('idle');
        return;
      }
    }

    const controller = new AbortController();
    usbAbortRef.current = controller;

    try {
      const res = await provisionBoardOverSerial(
        port,
        buildProvisionPayload(),
        (st) => setProvStage(st),
        {
          rebootDelayMs: autoMode ? 500 : 0,
          pingTimeoutMs: 25000,
          timeoutMs: 60000,
          signal: controller.signal,
          onResolvedPort: (resolved) => {
            espWebFlasher.lastFlashedPort = resolved;
          },
          onBoardLog: (lines) => {
            setBoardLogs(lines);
          },
          onPong: (info) => {
            setPongInfo(info);
          },
        }
      );
      handleProvisionResult(res);
    } catch (e: any) {
      if (controller.signal.aborted) {
        return;
      }
      if (e instanceof SerialProvisionError && e.boardLogs.length > 0) {
        setBoardLogs(e.boardLogs);
      }
      const msg = e?.message || (uk ? 'Помилка передачі конфігурації по USB.' : 'USB provisioning failed.');
      setProvTransport('ble');
      setProvStage('error');
      setProvError(msg);
      if (e instanceof SerialProvisionError && e.phase === 'ping_timeout') {
        setUsbFallbackNote(
          uk
            ? 'Можна натиснути RESET і повторити «Надіслати по USB», або перейти на Bluetooth (BLE).'
            : 'You can press RESET and retry "Send via USB", or switch to Bluetooth (BLE).'
        );
      } else {
        setUsbFallbackNote(
          uk
            ? 'Ви можете повторити «Надіслати по USB» або перейти на Bluetooth (BLE).'
            : 'You can retry "Send via USB" or switch to Bluetooth (BLE).'
        );
      }
    } finally {
      if (usbAbortRef.current === controller) {
        usbAbortRef.current = null;
      }
    }
  };

  const startBleProvisioning = async () => {
    if (!canProvision) {
      setProvError(uk ? 'Спочатку вкажіть SSID домашнього Wi-Fi.' : 'Please enter your home Wi-Fi SSID first.');
      setProvStage('error');
      return;
    }

    if (usbAbortRef.current) {
      usbAbortRef.current.abort();
      usbAbortRef.current = null;
    }

    setProvTransport('ble');
    setProvError(null);
    setProvResult(null);

    try {
      const res = await provisionBoardOverBle(buildProvisionPayload(), (st) => setProvStage(st));
      handleProvisionResult(res);
    } catch (e: any) {
      setProvStage('error');
      setProvError(e?.message || (uk ? 'Помилка BLE-налаштування.' : 'BLE provisioning failed.'));
    }
  };

  // Automatically try USB (Web Serial) provisioning first after flashing finishes; fall back to BLE if unavailable.
  useEffect(() => {
    if (!flashDone) {
      autoPromptAttemptedRef.current = false;
      return;
    }
    if (autoPromptAttemptedRef.current || !canProvision) return;
    autoPromptAttemptedRef.current = true;
    if (isWebSerialSupported() && espWebFlasher.lastFlashedPort) {
      startUsbProvisioning(true).catch(() => {
        setProvTransport('ble');
      });
    } else if (isWebBluetoothSupported()) {
      setProvTransport('ble');
      setUsbFallbackNote(
        uk
          ? 'USB-порт недоступний після прошивки — виконуємо перехід на Bluetooth (BLE).'
          : 'USB port unavailable after flashing — falling back to Bluetooth (BLE).'
      );
    }
  }, [flashDone]);

  useEffect(() => {
    return () => {
      if (usbAbortRef.current) {
        usbAbortRef.current.abort();
      }
    };
  }, []);

  const isProvisionBusy =
    provStage === 'waiting_reboot' ||
    provStage === 'opening' ||
    provStage === 'waiting_boot' ||
    provStage === 'board_replied' ||
    provStage === 'picking' ||
    provStage === 'connecting' ||
    provStage === 'sending' ||
    provStage === 'waiting';

  const stageLabel: Record<string, string> = {
    waiting_reboot: uk
      ? 'Чекаю, поки плата завантажиться'
      : 'Waiting for board to boot',
    opening: uk ? 'Відкриття USB-порту (115200 baud)…' : 'Opening USB port (115200 baud)…',
    waiting_boot: uk ? 'Чекаю, поки плата завантажиться' : 'Waiting for board to boot',
    board_replied: uk
      ? `Плата відповіла${pongInfo?.role ? ` (${pongInfo.role}${pongInfo.version ? ` v${pongInfo.version}` : ''})` : ''}`
      : `Board replied${pongInfo?.role ? ` (${pongInfo.role}${pongInfo.version ? ` v${pongInfo.version}` : ''})` : ''}`,
    picking: uk ? 'Оберіть плату JBD-Setup-… у вікні Bluetooth…' : 'Select JBD-Setup-… in the Bluetooth picker…',
    connecting: uk ? 'Підключення до плати по BLE…' : 'Connecting to board over BLE…',
    sending: uk ? 'Передаю налаштування' : 'Sending settings',
    waiting:
      provTransport === 'usb'
        ? uk
          ? 'Плата підключається до Wi-Fi'
          : 'Board is connecting to Wi-Fi'
        : uk
        ? 'Очікування підключення плати до мережі та IP…'
        : 'Waiting for board Wi-Fi / MQTT & IP…',
  };

  const successIp = provResult?.ip && provResult.wifi ? provResult.ip : null;

  return (
    <div className="space-y-4">
      {/* Step 0: Mode Selector & Pre-Flash Config */}
      <div className={`rounded-2xl border p-5 space-y-4 ${cardClass}`}>
        <div className="flex items-center gap-2">
          <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-cyan-500/15 text-cyan-500 border border-cyan-500/30">
            {uk ? 'Майстер запуску' : 'Onboarding Wizard'}
          </span>
          <h2 className="text-base font-bold flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <span>{uk ? '1. Режим роботи та налаштування мережі' : '1. Operating mode & network setup'}</span>
          </h2>
        </div>

        {/* Mode options */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setMode('local')}
            className={`p-4 rounded-xl border text-left transition-all cursor-pointer space-y-1 ${
              mode === 'local'
                ? 'border-cyan-500 bg-cyan-500/10 ring-1 ring-cyan-500/40'
                : subtleClass
            }`}
          >
            <div className="flex items-center gap-2 font-bold text-sm">
              <Wifi className="w-4 h-4 text-cyan-500" />
              <span>{uk ? 'Локально' : 'Local only'}</span>
            </div>
            <p className="text-xs opacity-75">
              {uk
                ? 'Домашня Wi-Fi мережа та BLE без хмарного MQTT.'
                : 'Home Wi-Fi and BLE without cloud MQTT.'}
            </p>
          </button>

          <button
            type="button"
            disabled={selectedRole !== 'hub'}
            onClick={() => {
              if (selectedRole === 'hub') setMode('mqtt');
            }}
            className={`p-4 rounded-xl border text-left transition-all space-y-1 ${
              selectedRole !== 'hub'
                ? `${subtleClass} opacity-50 cursor-not-allowed`
                : mode === 'mqtt'
                ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/40 cursor-pointer'
                : `${subtleClass} cursor-pointer`
            }`}
          >
            <div className="flex items-center gap-2 font-bold text-sm">
              <Cloud className="w-4 h-4 text-emerald-500" />
              <span>{uk ? 'MQTT + Локально' : 'MQTT + Local'}</span>
            </div>
            <p className="text-xs opacity-75">
              {selectedRole !== 'hub'
                ? uk
                  ? 'Хмарний MQTT доступний лише для прошивки Wi-Fi Хаб (ESP32-S3).'
                  : 'Cloud MQTT is only available in Wi-Fi Hub firmware (ESP32-S3).'
                : uk
                ? 'Повний режим із віддаленим доступом через EMQX Cloud.'
                : 'Full mode with remote access via EMQX Cloud.'}
            </p>
          </button>
        </div>

        {selectedRole === 'node' && (
          <div className={`rounded-xl border p-3.5 text-xs leading-relaxed ${
            isDark
              ? 'bg-cyan-950/30 border-cyan-800/50 text-cyan-200'
              : 'bg-cyan-50 border-cyan-200 text-cyan-900'
          }`}>
            {uk
              ? 'ID вузла задається у веб-інтерфейсі самого вузла (вкладка ESP-NOW). Доступні значення: 2–10 (за замовчуванням 2). ID 1 зарезервовано для локальної батареї хаба.'
              : 'Set the Node ID in the Node web interface (ESP-NOW tab). Allowed range: 2–10 (default 2). ID 1 is reserved for the Hub’s local battery.'}
          </div>
        )}

        {/* Home Wi-Fi Form */}
        <div className={`rounded-xl border p-4 space-y-3 ${subtleClass}`}>
          <h3 className="text-xs font-bold uppercase tracking-wide opacity-80">
            {uk ? 'Домашній Wi-Fi' : 'Home Wi-Fi'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold opacity-80 mb-1">SSID</label>
              <input
                type="text"
                value={wifiSsid}
                onChange={(e) => setWifiSsid(e.target.value)}
                placeholder={uk ? 'Назва вашої Wi-Fi мережі' : 'Your Wi-Fi network name'}
                className={`w-full px-3 py-2 rounded-xl border text-sm outline-none ${inputClass}`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold opacity-80 mb-1">
                {uk ? 'Пароль Wi-Fi' : 'Wi-Fi Password'}
              </label>
              <div className="relative">
                <input
                  type={showWifiPass ? 'text' : 'password'}
                  value={wifiPass}
                  onChange={(e) => setWifiPass(e.target.value)}
                  placeholder="••••••••"
                  className={`w-full px-3 py-2 pr-9 rounded-xl border text-sm outline-none ${inputClass}`}
                />
                <button
                  type="button"
                  onClick={() => setShowWifiPass((v) => !v)}
                  className="absolute right-2.5 top-2.5 opacity-60 hover:opacity-100 cursor-pointer"
                >
                  {showWifiPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* EMQX Cloud Form (only in mqtt mode) */}
        {mode === 'mqtt' && (
          <div className={`rounded-xl border p-4 space-y-3 ${subtleClass}`}>
            <h3 className="text-xs font-bold uppercase tracking-wide opacity-80">
              {uk ? 'Хмара EMQX Cloud' : 'EMQX Cloud'}
            </h3>
            <EmqxSetupGuide isDark={isDark} compact />
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold opacity-80 mb-1">Host</label>
                <input
                  type="text"
                  value={mqttHost}
                  placeholder={DEFAULT_MQTT_HOST || 'your-broker.example.com'}
                  aria-invalid={Boolean(mqttHostFmtErr) || (wssHighlightMissing && !mqttHost.trim()) || undefined}
                  onChange={(e) => setMqttHost(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none ${
                    mqttHostFmtErr || (wssHighlightMissing && !mqttHost.trim())
                      ? 'border-rose-500 ring-2 ring-rose-500/25 focus:border-rose-500'
                      : inputClass
                  }`}
                />
                {mqttHostFmtErr && <p className="text-[11px] text-rose-500 font-medium mt-1">{mqttHostFmtErr}</p>}
              </div>
              <div>
                <label className="block text-xs font-semibold opacity-80 mb-1">TLS Port</label>
                <input
                  type="number"
                  value={mqttTlsPort}
                  placeholder="8883"
                  onChange={(e) => setMqttTlsPort(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold opacity-80 mb-1">WSS Port</label>
                <input
                  type="number"
                  value={mqttWsPort}
                  placeholder={String(fallbackWsPort)}
                  onChange={(e) => setMqttWsPort(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none ${inputClass}`}
                />
              </div>
            </div>
            {(() => {
              const portToUse = mqttWsPort.trim() === '' ? fallbackWsPort : Number(mqttWsPort);
              const wsErr = validateMqttWsPort(portToUse, uk);
              const cleanHost = sanitizeMqttHost(mqttHost);
              if (wsErr) {
                return (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 p-2.5 text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{wsErr}</span>
                  </div>
                );
              }
              if (cleanHost) {
                return (
                  <p className="text-[11px] font-mono opacity-75">
                    {uk ? 'Браузер (WSS): ' : 'Browser (WSS): '}
                    <span className="text-cyan-400">{buildMqttWssUrl(cleanHost, portToUse)}</span>
                  </p>
                );
              }
              return null;
            })()}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold opacity-80 mb-1">
                  {uk ? 'Логін хаба (для плати)' : 'Hub username (for board)'}
                </label>
                <input
                  type="text"
                  value={mqttHubUser}
                  placeholder="hub_user"
                  onChange={(e) => setMqttHubUser(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold opacity-80 mb-1">
                  {uk ? 'Пароль хаба (для плати)' : 'Hub password (for board)'}
                </label>
                <div className="relative">
                  <input
                    type={showHubPass ? 'text' : 'password'}
                    value={mqttHubPass}
                    onChange={(e) => setMqttHubPass(e.target.value)}
                    placeholder="••••••••"
                    className={`w-full px-3 py-2 pr-9 rounded-xl border text-xs font-mono outline-none ${inputClass}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowHubPass((v) => !v)}
                    className="absolute right-2.5 top-2 opacity-60 hover:opacity-100 cursor-pointer"
                  >
                    {showHubPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold opacity-80 mb-1">
                  {uk ? 'Логін читання (браузер)' : 'Read-only user (browser)'}
                </label>
                <input
                  type="text"
                  value={mqttReadUser}
                  placeholder={DEFAULT_MQTT_READONLY_USER || 'viewer_user'}
                  aria-invalid={(wssHighlightMissing && !mqttReadUser.trim()) || undefined}
                  onChange={(e) => setMqttReadUser(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none ${
                    wssHighlightMissing && !mqttReadUser.trim()
                      ? 'border-rose-500 ring-2 ring-rose-500/25 focus:border-rose-500'
                      : inputClass
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold opacity-80 mb-1">
                  {uk ? 'Пароль читання (для тесту WSS)' : 'Read-only password (WSS test)'}
                </label>
                <input
                  type="password"
                  value={mqttReadPass}
                  onChange={(e) => setMqttReadPass(e.target.value)}
                  placeholder="••••••••"
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold opacity-80 mb-1">
                  {uk ? 'Префікс теми' : 'Topic prefix'}
                </label>
                <input
                  type="text"
                  value={mqttPrefix}
                  placeholder={DEFAULT_MQTT_PREFIX || 'jbd/my-hub'}
                  aria-invalid={Boolean(mqttPrefixFmtErr) || (wssHighlightMissing && !mqttPrefix.trim()) || undefined}
                  onChange={(e) => setMqttPrefix(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none ${
                    mqttPrefixFmtErr || (wssHighlightMissing && !mqttPrefix.trim())
                      ? 'border-rose-500 ring-2 ring-rose-500/25 focus:border-rose-500'
                      : inputClass
                  }`}
                />
                {mqttPrefixFmtErr && <p className="text-[11px] text-rose-500 font-medium mt-1">{mqttPrefixFmtErr}</p>}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleTestWss}
                disabled={wssTest === 'checking'}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${wssTest === 'checking' ? 'animate-spin' : ''}`} />
                <span>
                  {wssTest === 'checking'
                    ? (uk ? 'Перевірка WSS…' : 'Testing WSS…')
                    : (uk ? 'Перевірити EMQX (WSS) перед прошивкою' : 'Test EMQX (WSS) before flashing')}
                </span>
              </button>
              {wssTest === 'ok' && (
                <span className="text-xs text-emerald-400 font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {uk ? 'WSS підключено, хаб online!' : 'WSS connected, hub online!'}
                </span>
              )}
              {wssTest === 'offline' && (
                <span className="text-xs text-emerald-400 font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {uk ? 'Брокер WSS доступний (хаб ще не прошитий).' : 'WSS broker reachable (hub not flashed yet).'}
                </span>
              )}
              {wssTest === 'fail' && (
                <span className="text-xs text-rose-400 font-semibold flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {uk ? `Помилка WSS: ${wssTestDetail}` : `WSS error: ${wssTestDetail}`}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Automatic Provisioning Card: USB (Web Serial) first, BLE fallback */}
      <div
        className={`rounded-2xl border p-5 space-y-3 ${
          flashDone ? 'border-emerald-500/60 bg-emerald-500/5' : cardClass
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm sm:text-base font-bold flex items-center gap-2">
            {provTransport === 'ble' ? (
              <Bluetooth className="w-4 h-4 text-cyan-400" />
            ) : (
              <Usb className="w-4 h-4 text-emerald-400" />
            )}
            <span>
              {uk
                ? 'Автоматичне налаштування плати (USB або BLE)'
                : 'Automatic Board Provisioning (USB or BLE)'}
            </span>
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => startUsbProvisioning(false)}
              disabled={!canProvision || !isWebSerialSupported() || isProvisionBusy}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer"
            >
              {isProvisionBusy && provTransport === 'usb' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Usb className="w-3.5 h-3.5" />
              )}
              <span>{uk ? 'Надіслати по USB' : 'Send via USB'}</span>
            </button>

            {isProvisionBusy && provTransport === 'usb' && (
              <button
                type="button"
                onClick={skipUsbToBle}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-500/40 hover:bg-slate-800/40 text-xs font-semibold cursor-pointer"
              >
                <span>{uk ? 'Пропустити → BLE' : 'Skip → BLE'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={startBleProvisioning}
              disabled={!canProvision || !isWebBluetoothSupported() || isProvisionBusy}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer"
            >
              {isProvisionBusy && provTransport === 'ble' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Bluetooth className="w-3.5 h-3.5" />
              )}
              <span>
                {uk ? 'Передати по BLE' : 'Send via BLE'}
              </span>
            </button>
          </div>
        </div>

        <p className="text-xs opacity-75">
          {uk
            ? 'Спочатку додаток чекає відповіді {"cmd":"ping"} від плати по USB (до 25 с), а потім передає налаштування з повтором кожні 3 с (до 60 с). Якщо USB недоступний — використайте Bluetooth (BLE) та оберіть JBD-Setup-….'
            : 'The app first waits for a {"cmd":"ping"} reply over USB (up to 25 s), then sends settings retrying every 3 s (up to 60 s). If USB is unavailable, use Bluetooth (BLE) and select JBD-Setup-….'}
        </p>

        {(flashNeedsReset || flashWaitingPort) && (
          <div className="rounded-xl border border-amber-500/50 bg-amber-500/15 text-amber-300 p-3 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {uk
                ? flashNeedsReset
                  ? 'Натисніть RESET на платі — чекаю автоматичної появи USB-порту (до 60 с)…'
                  : 'Очікування повторної появи USB-порту після скидання плати…'
                : flashNeedsReset
                ? 'Press RESET on the board — waiting automatically for the USB port to reappear (up to 60 s)…'
                : 'Waiting for the USB port to reappear after board reset…'}
            </span>
          </div>
        )}

        {stageLabel[provStage] && (
          <div className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 text-cyan-300 p-3 text-xs flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{stageLabel[provStage]}</span>
          </div>
        )}

        {provWarning && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 p-3 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{provWarning}</span>
          </div>
        )}

        {usbFallbackNote && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 p-3 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{usbFallbackNote}</span>
          </div>
        )}

        {provError && (
          <ErrorHint
            error={getFriendlyError({
              domain: provTransport === 'ble' ? 'ble' : 'usb',
              rawError: provError,
              errorCode: provResult?.errorCode,
              errorText: provResult?.errorText,
              lang: langManager.lang,
            })}
            onRetry={() => {
              if (provTransport === 'ble') startBleProvisioning();
              else startUsbProvisioning(false);
            }}
          />
        )}

        {boardLogs.length > 0 && (
          <details className={`rounded-xl border p-3 text-xs ${subtleClass}`}>
            <summary className="cursor-pointer font-semibold select-none">
              {uk
                ? `Технічні подробиці (${boardLogs.length})`
                : `Technical details (${boardLogs.length})`}
            </summary>
            <pre className="mt-2 max-h-56 overflow-auto rounded-lg bg-slate-950 text-slate-200 p-2.5 text-[11px] font-mono whitespace-pre-wrap break-all">
              {boardLogs.join('\n')}
            </pre>
          </details>
        )}

        {/* Final Success Card with clickable local IP */}
        {successIp && (
          <div className="rounded-2xl border border-emerald-500/60 bg-emerald-500/10 p-4 space-y-3">
            <div className="flex items-start gap-2.5 text-emerald-400">
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs sm:text-sm leading-relaxed">
                <p className="font-bold">
                  {uk
                    ? 'Плата успішно підключена до мережі!'
                    : 'Board successfully connected to the network!'}
                </p>
                <p className="opacity-95">
                  {uk ? (
                    <>
                      Плата успішно підключена до мережі! Перейдіть на локальну сторінку плати за адресою{' '}
                      <a
                        href={`http://${successIp}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline font-mono font-bold text-emerald-300 hover:text-white"
                      >
                        http://{successIp}
                      </a>
                      , щоб налаштувати підключення до BMS або вузлів ESP-NOW Mesh.
                    </>
                  ) : (
                    <>
                      Open the board’s local web page at{' '}
                      <a
                        href={`http://${successIp}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline font-mono font-bold text-emerald-300 hover:text-white"
                      >
                        http://{successIp}
                      </a>{' '}
                      to configure your BMS connection or ESP-NOW Mesh nodes.
                    </>
                  )}
                </p>
              </div>
            </div>
            <a
              href={`http://${successIp}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>http://{successIp}</span>
            </a>
          </div>
        )}
      </div>
    </div>
  );
};
