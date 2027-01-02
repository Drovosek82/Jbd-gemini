import React, { useState, useEffect } from 'react';
import { bleManager } from '../lib/bleManager';
import { esp32WifiService, Esp32Device } from '../lib/esp32WifiService';
import { langManager, translations } from '../lib/i18n';
import { getFriendlyError, ErrorDomain } from '../lib/friendlyErrors';
import { ErrorHint } from './ErrorHint';
import {
  DEFAULT_MQTT_ADMIN_USER,
  DEFAULT_MQTT_HOST,
  DEFAULT_MQTT_PREFIX,
  DEFAULT_MQTT_READONLY_USER,
  DEFAULT_MQTT_WS_PORT,
  MqttCloudMode,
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
  Bluetooth,
  Wifi,
  Cloud,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  X,
  Radio,
  Sparkles,
  Server,
  Zap,
  Lock,
  Eye,
  EyeOff,
} from 'lucide-react';

interface BleConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'ble' | 'wifi' | 'cloud' | 'demo';
  initialNotice?: string | null;
  initialHighlightMissing?: boolean;
  isHashPrefill?: boolean;
}

export const BleConnectModal: React.FC<BleConnectModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'ble',
  initialNotice = null,
  initialHighlightMissing = false,
  isHashPrefill = false,
}) => {
  const [activeTab, setActiveTab] = useState<'ble' | 'wifi' | 'cloud' | 'demo'>(initialTab);
  const [isConnecting, setIsConnecting] = useState(false);
  const [errorInfo, setErrorInfo] = useState<{ domain: ErrorDomain; raw: string; retry: () => void } | null>(null);
  const [mqttValidationMsg, setMqttValidationMsg] = useState<string | null>(null);
  const [highlightMissing, setHighlightMissing] = useState(false);
  const [prefillBanner, setPrefillBanner] = useState<string | null>(null);

  // Wi-Fi Local State
  const [customIp, setCustomIp] = useState(esp32WifiService.status.activeIp || '192.168.4.1');
  const [discoveredWifi, setDiscoveredWifi] = useState<Esp32Device[]>(esp32WifiService.discoveredDevices);
  const [isScanningWifi, setIsScanningWifi] = useState(false);

  const fallbackWsPort = DEFAULT_MQTT_WS_PORT || SUGGESTED_MQTT_WS_PORT;
  // MQTT Cloud State
  const [mqttHost, setMqttHost] = useState(mqttCloudService.config.host || DEFAULT_MQTT_HOST);
  const [mqttPort, setMqttPort] = useState(
    mqttCloudService.config.wsPort
      ? String(mqttCloudService.config.wsPort)
      : (DEFAULT_MQTT_WS_PORT ? String(DEFAULT_MQTT_WS_PORT) : '')
  );
  const [mqttUser, setMqttUser] = useState(mqttCloudService.config.username || DEFAULT_MQTT_READONLY_USER);
  const [mqttPass, setMqttPass] = useState(mqttCloudService.config.password);
  const [mqttPrefix, setMqttPrefix] = useState(mqttCloudService.config.prefix || DEFAULT_MQTT_PREFIX);

  const [cloudMode, setCloudMode] = useState<MqttCloudMode>(mqttCloudService.cloudMode);
  const [ctrlUser, setCtrlUser] = useState(
    () => mqttCloudService.getSavedControlUsername() || DEFAULT_MQTT_ADMIN_USER
  );
  // Control password is NEVER persisted — always empty when modal opens
  const [ctrlPass, setCtrlPass] = useState('');
  const [showCtrlPass, setShowCtrlPass] = useState(false);
  const [ctrlInlineError, setCtrlInlineError] = useState<string | null>(null);

  const [, setLangTick] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setErrorInfo(null);
      setMqttHost(mqttCloudService.config.host || DEFAULT_MQTT_HOST);
      setMqttPort(
        mqttCloudService.config.wsPort
          ? String(mqttCloudService.config.wsPort)
          : (DEFAULT_MQTT_WS_PORT ? String(DEFAULT_MQTT_WS_PORT) : '')
      );
      setMqttUser(mqttCloudService.config.username || DEFAULT_MQTT_READONLY_USER);
      setMqttPass(mqttCloudService.config.password);
      setMqttPrefix(mqttCloudService.config.prefix || DEFAULT_MQTT_PREFIX);
      setCloudMode(mqttCloudService.cloudMode);
      setCtrlUser(mqttCloudService.getSavedControlUsername() || DEFAULT_MQTT_ADMIN_USER);
      setCtrlPass('');
      setShowCtrlPass(false);
      setCtrlInlineError(null);
      if (isHashPrefill && initialNotice) {
        setPrefillBanner(initialNotice);
        setMqttValidationMsg(null);
        setHighlightMissing(false);
      } else if (initialHighlightMissing && initialNotice) {
        setMqttValidationMsg(initialNotice);
        setHighlightMissing(true);
        setPrefillBanner(null);
      } else {
        setMqttValidationMsg(initialNotice);
        setHighlightMissing(false);
        setPrefillBanner(null);
      }
    }
  }, [isOpen, initialTab, initialNotice, initialHighlightMissing, isHashPrefill]);

  useEffect(() => {
    const unsubWifi = esp32WifiService.subscribe(() => {
      setDiscoveredWifi([...esp32WifiService.discoveredDevices]);
      setIsScanningWifi(esp32WifiService.isScanning);
    });
    const unsubMqtt = mqttCloudService.subscribe(() => setLangTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setLangTick((t) => t + 1));
    return () => {
      unsubWifi();
      unsubMqtt();
      unsubLang();
    };
  }, []);

  const lang = langManager.lang;
  const uk = lang === 'uk';
  const t = translations[lang].bleModal;
  const tMode = translations[lang].cloudMode;

  if (!isOpen) return null;

  const handleConnectBle = async () => {
    setIsConnecting(true);
    setErrorInfo(null);
    try {
      await bleManager.connectRealDevice();
      onClose();
    } catch (e: any) {
      setErrorInfo({
        domain: 'ble',
        raw: e?.message || t.bleError,
        retry: handleConnectBle,
      });
    } finally {
      setIsConnecting(false);
    }
  };

  const handleConnectWifiIp = async (ip: string) => {
    setIsConnecting(true);
    setErrorInfo(null);
    try {
      const ok = await esp32WifiService.connectToEsp32(ip);
      if (ok) {
        onClose();
      } else {
        setErrorInfo({
          domain: 'wifi',
          raw: esp32WifiService.status.lastError || `${t.wifiErrorPrefix}${ip}`,
          retry: () => handleConnectWifiIp(ip),
        });
      }
    } catch (e: any) {
      setErrorInfo({
        domain: 'wifi',
        raw: e?.message || t.wifiConnectError,
        retry: () => handleConnectWifiIp(ip),
      });
    } finally {
      setIsConnecting(false);
    }
  };

  const handleModeChange = (nextMode: MqttCloudMode) => {
    setCloudMode(nextMode);
    setCtrlInlineError(null);
    mqttCloudService.setCloudMode(
      nextMode,
      nextMode === 'view+control' ? ctrlUser : undefined
    );
  };

  const handleConnectMqtt = async () => {
    const rawPortNum = Number(mqttPort);
    const portToUse = mqttPort.trim() === '' ? fallbackWsPort : rawPortNum;
    setCtrlInlineError(null);

    const hostErr = validateMqttHostInput(mqttHost, uk);
    const prefixErr = validateMqttPrefixInput(mqttPrefix, uk);
    const wsPortErr = validateMqttWsPort(portToUse, uk);

    if (cloudMode === 'view') {
      const missing = getMissingMqttFieldsMessage(
        { host: mqttHost, prefix: mqttPrefix, username: mqttUser },
        uk
      );
      if (missing) {
        setErrorInfo(null);
        setHighlightMissing(true);
        setMqttValidationMsg(missing.message);
        return;
      }
    }

    if (hostErr) {
      setErrorInfo(null);
      setHighlightMissing(true);
      setMqttValidationMsg(hostErr);
      return;
    }
    if (prefixErr) {
      setErrorInfo(null);
      setHighlightMissing(true);
      setMqttValidationMsg(prefixErr);
      return;
    }
    if (wsPortErr) {
      setErrorInfo(null);
      setHighlightMissing(true);
      setMqttValidationMsg(wsPortErr);
      return;
    }

    const cleanCfg = {
      host: sanitizeMqttHost(mqttHost),
      wsPort: Math.floor(portToUse),
      username: mqttUser.trim(),
      password: mqttPass,
      prefix: sanitizeMqttPrefix(mqttPrefix),
    };

    if (cloudMode === 'view') {
      setIsConnecting(true);
      setErrorInfo(null);
      setMqttValidationMsg(null);
      setHighlightMissing(false);
      mqttCloudService.clearHashPrefillNotice();
      mqttCloudService.setCloudMode('view');
      try {
        mqttCloudService.connect(cleanCfg);
        onClose();
      } catch (e: any) {
        setErrorInfo({
          domain: 'mqtt',
          raw: e?.message || t.cloudConnectError,
          retry: handleConnectMqtt,
        });
      } finally {
        setIsConnecting(false);
      }
      return;
    }

    const cleanCtrlUser = ctrlUser.trim();
    if (!cleanCtrlUser) {
      setCtrlInlineError(tMode.ctrlUserRequired);
      return;
    }
    if (!ctrlPass) {
      setCtrlInlineError(tMode.ctrlPassHint);
      return;
    }

    setIsConnecting(true);
    setErrorInfo(null);
    setMqttValidationMsg(null);
    setHighlightMissing(false);
    mqttCloudService.clearHashPrefillNotice();
    mqttCloudService.saveConfig(cleanCfg);
    mqttCloudService.setCloudMode('view+control', cleanCtrlUser);
    mqttCloudService.manuallyDisconnected = false;
    mqttCloudService.autoConnectEnabled = true;

    try {
      const enteredCtrlPass = ctrlPass;
      const res = await mqttCloudService.connectControl(cleanCtrlUser, enteredCtrlPass, {
        remember: false,
        ensureReader: true,
        trySingleSession: true,
      });
      if (!res.ok) {
        setCtrlInlineError(
          res.error || (uk ? 'Не вдалося підключити акаунт керування.' : 'Could not connect control account.')
        );
        return;
      }
      setCtrlPass('');
      if (res.readerError) {
        setCtrlInlineError(res.readerError);
        return;
      }
      onClose();
    } catch (e: any) {
      setErrorInfo({
        domain: 'mqtt',
        raw: e?.message || t.cloudConnectError,
        retry: handleConnectMqtt,
      });
    } finally {
      setIsConnecting(false);
    }
  };

  const handleScanWifi = async () => {
    setIsScanningWifi(true);
    setErrorInfo(null);
    try {
      await esp32WifiService.scanWifiDevices();
    } catch (e: any) {
      setErrorInfo({
        domain: 'wifi',
        raw: e?.message || t.wifiScanError,
        retry: handleScanWifi,
      });
    } finally {
      setIsScanningWifi(false);
    }
  };

  const handleStartDemo = () => {
    bleManager.toggleSimulationMode(true);
    esp32WifiService.startDemoFleet();
    onClose();
  };

  const inputCls =
    'w-full rounded-xl px-3 py-2.5 text-xs font-mono border focus:outline-none focus:border-cyan-500 min-h-[44px]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t.title}
    >
      <div className="jbd-card rounded-3xl max-w-xl w-full p-5 sm:p-6 shadow-2xl relative space-y-5 max-h-[92vh] overflow-y-auto">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label={uk ? 'Закрити вікно підключення' : 'Close connection modal'}
          className="absolute top-4 right-4 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer hover:bg-slate-500/15"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Header */}
        <div className="flex items-center space-x-3 pr-10">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-600 dark:text-cyan-400 shrink-0">
            <Radio className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-bold text-lg" style={{ color: 'var(--text-primary)' }}>
              {t.title}
            </h3>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {t.subtitle}
            </p>
          </div>
        </div>

        {/* Active Connection Status & Disconnect */}
        {(bleManager.connectionState === 'connected' || esp32WifiService.isConnected() || bleManager.isSimulationMode) && (
          <div className="bg-emerald-500/10 border border-emerald-500/35 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center space-x-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wide">
                  {t.activeConnection}
                </div>
                <div className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                  {bleManager.isSimulationMode
                    ? t.demoConnectedLabel
                    : bleManager.connectionState === 'connected'
                    ? `${t.bleConnectedLabel} (${bleManager.bmsData.hardwareName || 'BMS'})`
                    : `${t.wifiConnectedLabel} (${esp32WifiService.status.activeIp})`}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                if (bleManager.isSimulationMode) {
                  bleManager.toggleSimulationMode(false);
                  esp32WifiService.stopDemoFleet();
                } else if (bleManager.connectionState === 'connected') {
                  await bleManager.disconnectDevice();
                } else if (esp32WifiService.isConnected()) {
                  esp32WifiService.disconnect();
                }
                onClose();
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow transition-all shrink-0 cursor-pointer flex items-center space-x-1.5"
            >
              <span>{t.disconnectBtn}</span>
            </button>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="grid grid-cols-2 sm:grid-cols-4 jbd-card-alt p-1 rounded-xl text-xs font-semibold gap-1">
          {([
            { id: 'ble', label: t.tabBle, icon: Bluetooth },
            { id: 'wifi', label: t.tabWifi, icon: Wifi },
            { id: 'cloud', label: t.tabCloud, icon: Cloud },
            { id: 'demo', label: t.tabDemo, icon: Sparkles },
          ] as const).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setErrorInfo(null);
                }}
                className={`min-h-[44px] py-2 px-2 rounded-lg flex items-center justify-center space-x-1.5 transition-all cursor-pointer min-w-0 ${
                  active ? 'bg-cyan-600 text-white shadow' : 'hover:opacity-80'
                }`}
                style={!active ? { color: 'var(--text-muted)' } : undefined}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate text-[11px] sm:text-xs">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: Direct Web Bluetooth (BLE) */}
        {activeTab === 'ble' && (
          <div className="space-y-4">
            <div className="jbd-card-alt rounded-2xl p-4 space-y-3">
              <div className="flex items-center space-x-2 text-cyan-600 dark:text-cyan-400 text-sm font-semibold">
                <Bluetooth className="w-4 h-4" aria-hidden="true" />
                <span>{t.bleHeading}</span>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {t.bleDesc}
              </p>
              <ul className="text-xs space-y-1.5 list-disc list-inside" style={{ color: 'var(--text-primary)' }}>
                <li>{t.bleFeat1}</li>
                <li>{t.bleFeat2}</li>
                <li>{t.bleFeat3}</li>
              </ul>
            </div>

            <button
              type="button"
              onClick={handleConnectBle}
              disabled={isConnecting}
              className="w-full min-h-[48px] py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-bold text-sm shadow-lg flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
            >
              {isConnecting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>{t.bleScanning}</span>
                </>
              ) : (
                <>
                  <Bluetooth className="w-4 h-4" aria-hidden="true" />
                  <span>{t.bleConnectBtn}</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* TAB 2: Local Wi-Fi (ESP32 AP / IP) */}
        {activeTab === 'wifi' && (
          <div className="space-y-4">
            <div className="jbd-card-alt rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                  {t.wifiHeading}
                </span>
                <button
                  type="button"
                  onClick={handleScanWifi}
                  disabled={isScanningWifi}
                  className="min-h-[40px] px-2.5 text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:opacity-80 flex items-center space-x-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanningWifi ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{isScanningWifi ? t.wifiScanning : t.wifiScanBtn}</span>
                </button>
              </div>

              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {uk
                  ? 'Підтримується лише мережа Wi-Fi 2,4 ГГц (не 5 ГГц).'
                  : '2.4 GHz Wi-Fi network only (not 5 GHz).'}
              </p>

              {discoveredWifi.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {discoveredWifi.map((dev) => (
                    <div
                      key={dev.ip}
                      className="jbd-card p-3 rounded-xl flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                          {dev.name}
                        </div>
                        <div className="text-[11px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
                          {dev.ip} {dev.voltage ? `• ${dev.voltage.toFixed(1)}V` : ''} {dev.soc ? `• ${dev.soc}%` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleConnectWifiIp(dev.ip)}
                        disabled={isConnecting}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold cursor-pointer shrink-0"
                      >
                        {t.wifiSelectBtn}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-1">
                <label className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--text-primary)' }}>
                  {t.wifiManualLabel}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customIp}
                    onChange={(e) => setCustomIp(e.target.value)}
                    placeholder="192.168.4.1"
                    className={`flex-1 ${inputCls}`}
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-card)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => handleConnectWifiIp(customIp)}
                    disabled={isConnecting || !customIp}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {t.wifiConnectBtn}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: MQTT Cloud (WSS) */}
        {activeTab === 'cloud' && (() => {
          const liveHostErr = mqttHost.trim() ? validateMqttHostInput(mqttHost, uk) : null;
          const livePrefixErr = mqttPrefix.trim() ? validateMqttPrefixInput(mqttPrefix, uk) : null;
          const hostInvalid = Boolean(liveHostErr) || (highlightMissing && !mqttHost.trim());
          const prefixInvalid = Boolean(livePrefixErr) || (highlightMissing && !mqttPrefix.trim());
          const userInvalid = highlightMissing && !mqttUser.trim();
          const portToUse = mqttPort.trim() === '' ? fallbackWsPort : Number(mqttPort);
          const wsErr = validateMqttWsPort(portToUse, uk);
          const cleanHost = !liveHostErr ? sanitizeMqttHost(mqttHost) : '';
          const invalidBorder = { borderColor: '#f43f5e', boxShadow: '0 0 0 2px rgba(244,63,94,0.22)' };
          const prefillRing = { borderColor: '#06b6d4', boxShadow: '0 0 0 2px rgba(6,182,212,0.20)' };
          const isReadConn = mqttCloudService.connectionState === 'connected';
          const isReadErr = mqttCloudService.connectionState === 'error' || mqttCloudService.authFailed;
          const isReadConnecting = mqttCloudService.connectionState === 'connecting';
          const readBadgeCls = isReadConn
            ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
            : isReadConnecting
            ? 'border-amber-500/40 bg-amber-500/12 text-amber-600 dark:text-amber-400'
            : isReadErr
            ? 'border-rose-500/40 bg-rose-500/12 text-rose-600 dark:text-rose-400'
            : 'border-slate-500/30 bg-slate-500/10 opacity-80';
          const readBadgeText = isReadConn
            ? tMode.statusConnected
            : isReadConnecting
            ? tMode.statusConnecting
            : isReadErr
            ? tMode.statusError
            : tMode.statusDisconnected;

          const isCtrlConn = mqttCloudService.ctrlState === 'connected';
          const isCtrlConnecting = mqttCloudService.ctrlState === 'connecting' || (isConnecting && cloudMode === 'view+control');
          const isCtrlErr = mqttCloudService.ctrlState === 'error';
          const ctrlBadgeCls = isCtrlConn
            ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
            : isCtrlConnecting
            ? 'border-amber-500/40 bg-amber-500/12 text-amber-600 dark:text-amber-400'
            : isCtrlErr
            ? 'border-rose-500/40 bg-rose-500/12 text-rose-600 dark:text-rose-400'
            : 'border-slate-500/30 bg-slate-500/10 opacity-80';
          const ctrlBadgeText = isCtrlConn
            ? tMode.statusConnected
            : isCtrlConnecting
            ? tMode.statusConnecting
            : isCtrlErr
            ? tMode.statusError
            : tMode.statusDisconnected;

          return (
          <div className="space-y-4">
            <div className="jbd-card-alt rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center space-x-2 text-cyan-600 dark:text-cyan-400 text-sm font-semibold">
                  <Cloud className="w-4 h-4" aria-hidden="true" />
                  <span>{t.cloudHeading}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${readBadgeCls}`}>
                    {tMode.readLabel}: {readBadgeText}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${ctrlBadgeCls}`}>
                    {tMode.controlLabel}: {ctrlBadgeText}
                  </span>
                  {mqttCloudService.singleSessionActive && isReadConn && isCtrlConn && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-cyan-500/40 bg-cyan-500/12 text-cyan-600 dark:text-cyan-400">
                      {tMode.singleSessionBadge}
                    </span>
                  )}
                </div>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {t.cloudDescPrefix}{fallbackWsPort}{t.cloudDescSuffix}
              </p>

              {/* Connection mode segmented switch */}
              <div className="space-y-1.5 pt-0.5">
                <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {tMode.label}
                </div>
                <div
                  role="group"
                  aria-label={tMode.label}
                  className="grid grid-cols-2 rounded-xl border p-1 gap-1"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-card)',
                  }}
                >
                  <button
                    type="button"
                    aria-pressed={cloudMode === 'view'}
                    onClick={() => handleModeChange('view')}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      cloudMode === 'view'
                        ? 'bg-cyan-600 text-white shadow-sm'
                        : 'hover:bg-slate-500/10'
                    }`}
                    style={cloudMode === 'view' ? undefined : { color: 'var(--text-muted)' }}
                  >
                    {tMode.viewOnly}
                  </button>
                  <button
                    type="button"
                    aria-pressed={cloudMode === 'view+control'}
                    onClick={() => handleModeChange('view+control')}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      cloudMode === 'view+control'
                        ? 'bg-amber-600 text-white shadow-sm'
                        : 'hover:bg-slate-500/10'
                    }`}
                    style={cloudMode === 'view+control' ? undefined : { color: 'var(--text-muted)' }}
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{tMode.viewAndControl}</span>
                  </button>
                </div>
              </div>

              {prefillBanner && (
                <div role="status" className="p-3 bg-cyan-500/12 border border-cyan-500/40 rounded-xl flex items-start space-x-2 text-cyan-900 dark:text-cyan-200 text-xs font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-cyan-500" aria-hidden="true" />
                  <span>{prefillBanner}</span>
                </div>
              )}

              {mqttValidationMsg && (
                <div role="alert" className="p-3 bg-rose-500/12 border border-rose-500/45 rounded-xl flex items-start space-x-2 text-rose-800 dark:text-rose-200 text-xs font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" aria-hidden="true" />
                  <span>{mqttValidationMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-primary)' }}>
                    {t.cloudHostLabel}
                  </label>
                  <input
                    type="text"
                    value={mqttHost}
                    aria-invalid={hostInvalid || undefined}
                    onChange={(e) => {
                      setMqttHost(e.target.value);
                      if (mqttValidationMsg) setMqttValidationMsg(null);
                    }}
                    placeholder={DEFAULT_MQTT_HOST || 'your-broker.example.com'}
                    className={inputCls}
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-card)',
                      color: 'var(--text-primary)',
                      ...(hostInvalid ? invalidBorder : {}),
                    }}
                  />
                  {liveHostErr && (
                    <p className="text-[11px] text-rose-500 font-medium mt-1">{liveHostErr}</p>
                  )}
                  {!liveHostErr && highlightMissing && !mqttHost.trim() && (
                    <p className="text-[11px] text-rose-500 font-medium mt-1">
                      {uk ? 'Не вказано host брокера (потрібно ввести один раз)' : 'Broker host is not specified (needs to be entered once)'}
                    </p>
                  )}
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-primary)' }}>
                    {t.cloudPortLabel}
                  </label>
                  <input
                    type="number"
                    value={mqttPort}
                    aria-invalid={Boolean(wsErr) || undefined}
                    onChange={(e) => setMqttPort(e.target.value)}
                    placeholder={String(fallbackWsPort)}
                    className={inputCls}
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-card)',
                      color: 'var(--text-primary)',
                      ...(wsErr ? invalidBorder : {}),
                    }}
                  />
                </div>
              </div>
              {wsErr ? (
                <div className="p-2.5 bg-amber-500/10 border border-amber-500/35 rounded-xl flex items-start space-x-2 text-amber-800 dark:text-amber-300 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{wsErr}</span>
                </div>
              ) : cleanHost ? (
                <p className="text-[11px] font-mono break-all" style={{ color: 'var(--text-muted)' }}>
                  URL: <span className="text-cyan-600 dark:text-cyan-400">{buildMqttWssUrl(cleanHost, portToUse)}</span>
                </p>
              ) : null}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-primary)' }}>
                    {t.cloudUserLabel}
                  </label>
                  <input
                    type="text"
                    value={mqttUser}
                    aria-invalid={userInvalid || undefined}
                    onChange={(e) => {
                      setMqttUser(e.target.value);
                      if (mqttValidationMsg) setMqttValidationMsg(null);
                    }}
                    placeholder={DEFAULT_MQTT_READONLY_USER || 'viewer_user'}
                    className={inputCls}
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-card)',
                      color: 'var(--text-primary)',
                      ...(userInvalid ? invalidBorder : prefillBanner && !mqttUser.trim() ? prefillRing : {}),
                    }}
                  />
                  {userInvalid && (
                    <p className="text-[11px] text-rose-500 font-medium mt-1">
                      {uk ? 'Введіть логін додатка' : 'Enter app username'}
                    </p>
                  )}
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-primary)' }}>
                    {t.cloudPassLabel}
                  </label>
                  <div className="relative">
                    <input
                      type="password"
                      value={mqttPass}
                      onChange={(e) => setMqttPass(e.target.value)}
                      placeholder="••••••"
                      className={`${inputCls} pr-9`}
                      style={{
                        backgroundColor: 'var(--bg-card)',
                        borderColor: 'var(--border-card)',
                        color: 'var(--text-primary)',
                        ...(prefillBanner && !mqttPass ? prefillRing : {}),
                      }}
                    />
                    <Lock className="w-4 h-4 absolute right-3 top-3" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                  </div>
                </div>
              </div>

              {cloudMode === 'view+control' && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/8 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                      <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{tMode.viewAndControl}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-primary)' }}>
                        {tMode.ctrlUserLabel}
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        value={ctrlUser}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCtrlUser(val);
                          if (ctrlInlineError) setCtrlInlineError(null);
                          mqttCloudService.saveControlUsernameForMode(val);
                        }}
                        placeholder={DEFAULT_MQTT_ADMIN_USER || 'admin_user'}
                        className={inputCls}
                        style={{
                          backgroundColor: 'var(--bg-card)',
                          borderColor: 'var(--border-card)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-primary)' }}>
                        {tMode.ctrlPassLabel}
                      </label>
                      <div className="relative">
                        <input
                          type={showCtrlPass ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={ctrlPass}
                          onChange={(e) => {
                            setCtrlPass(e.target.value);
                            if (ctrlInlineError) setCtrlInlineError(null);
                          }}
                          placeholder={tMode.ctrlPassPlaceholder}
                          className={`${inputCls} pr-10`}
                          style={{
                            backgroundColor: 'var(--bg-card)',
                            borderColor: 'var(--border-card)',
                            color: 'var(--text-primary)',
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => setShowCtrlPass((v) => !v)}
                          className="absolute right-2.5 top-3 opacity-65 hover:opacity-100 cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                          aria-label={uk ? 'Показати пароль керування' : 'Toggle control password'}
                        >
                          {showCtrlPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {!ctrlPass && !isCtrlConn && (
                        <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium mt-1">
                          {tMode.ctrlPassHint}
                        </p>
                      )}
                    </div>
                  </div>
                  {ctrlInlineError && (
                    <div role="alert" className="p-2.5 bg-rose-500/12 border border-rose-500/45 rounded-lg flex items-start space-x-2 text-rose-700 dark:text-rose-300 text-xs font-medium">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" aria-hidden="true" />
                      <span>{ctrlInlineError}</span>
                    </div>
                  )}
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {tMode.ctrlNotStoredNote}
                  </p>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-primary)' }}>
                  {t.cloudPrefixLabel}
                </label>
                <input
                  type="text"
                  value={mqttPrefix}
                  aria-invalid={prefixInvalid || undefined}
                  onChange={(e) => {
                    setMqttPrefix(e.target.value);
                    if (mqttValidationMsg) setMqttValidationMsg(null);
                  }}
                  placeholder={DEFAULT_MQTT_PREFIX || 'jbd/my-hub'}
                  className={inputCls}
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-primary)',
                    ...(prefixInvalid ? invalidBorder : {}),
                  }}
                />
                {livePrefixErr && (
                  <p className="text-[11px] text-rose-500 font-medium mt-1">{livePrefixErr}</p>
                )}
                {!livePrefixErr && highlightMissing && !mqttPrefix.trim() && (
                  <p className="text-[11px] text-rose-500 font-medium mt-1">
                    {uk ? 'Не вказано префікс теми' : 'Topic prefix is not specified'}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handleConnectMqtt}
              disabled={isConnecting}
              className="w-full min-h-[48px] py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-sm shadow-lg flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
            >
              {isConnecting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>{t.cloudConnecting}</span>
                </>
              ) : (
                <>
                  <Server className="w-4 h-4" aria-hidden="true" />
                  <span>{t.cloudConnectBtn}</span>
                </>
              )}
            </button>
          </div>
          );
        })()}

        {/* TAB 4: Demo / Simulation */}
        {activeTab === 'demo' && (
          <div className="space-y-4">
            <div className="jbd-card-alt rounded-2xl p-4 space-y-2">
              <div className="flex items-center space-x-2 text-amber-600 dark:text-amber-400 text-sm font-semibold">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>{t.demoHeading}</span>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {t.demoDesc}
              </p>
            </div>

            <button
              type="button"
              onClick={handleStartDemo}
              className="w-full min-h-[48px] py-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-sm shadow-lg flex items-center justify-center space-x-2 transition-all cursor-pointer"
            >
              <Zap className="w-4 h-4" aria-hidden="true" />
              <span>{t.demoStartBtn}</span>
            </button>
          </div>
        )}

        {/* Actionable Friendly Error Hint */}
        {errorInfo && (
          <ErrorHint
            error={getFriendlyError({
              domain: errorInfo.domain,
              rawError: errorInfo.raw,
              lang,
            })}
            onRetry={errorInfo.retry}
          />
        )}
      </div>
    </div>
  );
};
