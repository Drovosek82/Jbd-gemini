import React, { useState, useEffect } from 'react';
import { bleManager } from '../lib/bleManager';
import { esp32WifiService, Esp32Device } from '../lib/esp32WifiService';
import { langManager, translations } from '../lib/i18n';
import {
  DEFAULT_MQTT_HOST,
  DEFAULT_MQTT_PREFIX,
  DEFAULT_MQTT_READONLY_USER,
  DEFAULT_MQTT_WS_PORT,
  buildMqttWssUrl,
  mqttCloudService,
  sanitizeMqttHost,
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
  Globe,
  Lock,
  ArrowRight,
} from 'lucide-react';

interface BleConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const BleConnectModal: React.FC<BleConnectModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<'ble' | 'wifi' | 'cloud' | 'demo'>('ble');
  const [isConnecting, setIsConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Wi-Fi Local State
  const [customIp, setCustomIp] = useState(esp32WifiService.status.activeIp || '192.168.4.1');
  const [discoveredWifi, setDiscoveredWifi] = useState<Esp32Device[]>(esp32WifiService.discoveredDevices);
  const [isScanningWifi, setIsScanningWifi] = useState(false);

  // MQTT Cloud State
  const [mqttHost, setMqttHost] = useState(mqttCloudService.config.host || DEFAULT_MQTT_HOST);
  const [mqttPort, setMqttPort] = useState(String(mqttCloudService.config.wsPort || DEFAULT_MQTT_WS_PORT));
  const [mqttUser, setMqttUser] = useState(mqttCloudService.config.username || DEFAULT_MQTT_READONLY_USER);
  const [mqttPass, setMqttPass] = useState(mqttCloudService.config.password);
  const [mqttPrefix, setMqttPrefix] = useState(mqttCloudService.config.prefix || DEFAULT_MQTT_PREFIX);

  const [, setLangTick] = useState(0);

  useEffect(() => {
    const unsubWifi = esp32WifiService.subscribe(() => {
      setDiscoveredWifi([...esp32WifiService.discoveredDevices]);
      setIsScanningWifi(esp32WifiService.isScanning);
    });
    const unsubLang = langManager.subscribe(() => setLangTick((t) => t + 1));
    return () => {
      unsubWifi();
      unsubLang();
    };
  }, []);

  const t = translations[langManager.lang].bleModal;

  if (!isOpen) return null;

  const handleConnectBle = async () => {
    setIsConnecting(true);
    setErrorMsg(null);
    try {
      await bleManager.connectRealDevice();
      onClose();
    } catch (e: any) {
      setErrorMsg(e.message || t.bleError);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleConnectWifiIp = async (ip: string) => {
    setIsConnecting(true);
    setErrorMsg(null);
    try {
      const ok = await esp32WifiService.connectToEsp32(ip);
      if (ok) {
        onClose();
      } else {
        setErrorMsg(esp32WifiService.status.lastError || `${t.wifiErrorPrefix}${ip}`);
      }
    } catch (e: any) {
      setErrorMsg(e.message || t.wifiConnectError);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleConnectMqtt = async () => {
    const uk = langManager.lang === 'uk';
    const rawPortNum = Number(mqttPort);
    const portToUse = mqttPort.trim() === '' ? DEFAULT_MQTT_WS_PORT : rawPortNum;
    if (!sanitizeMqttHost(mqttHost) || !mqttPrefix.trim()) {
      setErrorMsg(t.cloudValidationError);
      return;
    }
    const wsPortErr = validateMqttWsPort(portToUse, uk);
    if (wsPortErr) {
      setErrorMsg(wsPortErr);
      return;
    }
    setIsConnecting(true);
    setErrorMsg(null);
    try {
      mqttCloudService.connect({
        host: mqttHost.trim(),
        wsPort: Math.floor(portToUse),
        username: mqttUser.trim(),
        password: mqttPass,
        prefix: mqttPrefix.trim(),
      });
      onClose();
    } catch (e: any) {
      setErrorMsg(e.message || t.cloudConnectError);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleScanWifi = async () => {
    setIsScanningWifi(true);
    setErrorMsg(null);
    try {
      await esp32WifiService.scanWifiDevices();
    } catch (e: any) {
      setErrorMsg(e.message || t.wifiScanError);
    } finally {
      setIsScanningWifi(false);
    }
  };

  const handleStartDemo = () => {
    bleManager.toggleSimulationMode(true);
    esp32WifiService.startDemoFleet();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-xl w-full p-6 shadow-2xl relative space-y-6">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-5 right-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Header */}
        <div className="flex items-center space-x-3 text-cyan-400">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center">
            <Radio className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-bold text-lg text-white">{t.title}</h3>
            <p className="text-xs text-slate-400">{t.subtitle}</p>
          </div>
        </div>

        {/* Active Connection Status & Disconnect */}
        {(bleManager.connectionState === 'connected' || esp32WifiService.isConnected() || bleManager.isSimulationMode) && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 flex items-center justify-between gap-3 animate-fade-in">
            <div className="flex items-center space-x-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-emerald-400 uppercase tracking-wide">
                  {t.activeConnection}
                </div>
                <div className="text-sm font-semibold text-white truncate">
                  {bleManager.isSimulationMode
                    ? t.demoConnectedLabel
                    : bleManager.connectionState === 'connected'
                    ? `${t.bleConnectedLabel} (${bleManager.bmsData.hardwareName || 'BMS'})`
                    : `${t.wifiConnectedLabel} (${esp32WifiService.status.activeIp})`}
                </div>
              </div>
            </div>
            <button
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
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-lg shadow-rose-950/50 transition-all shrink-0 cursor-pointer flex items-center space-x-1.5"
            >
              <span>{t.disconnectBtn}</span>
            </button>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="grid grid-cols-2 sm:grid-cols-4 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-semibold gap-1">
          <button
            onClick={() => setActiveTab('ble')}
            className={`py-2 px-2 rounded-lg flex items-center justify-center space-x-1.5 transition-all cursor-pointer min-w-0 ${
              activeTab === 'ble' ? 'bg-cyan-600 text-white shadow-md' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Bluetooth className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate text-[11px] sm:text-xs">{t.tabBle}</span>
          </button>

          <button
            onClick={() => setActiveTab('wifi')}
            className={`py-2 px-2 rounded-lg flex items-center justify-center space-x-1.5 transition-all cursor-pointer min-w-0 ${
              activeTab === 'wifi' ? 'bg-cyan-600 text-white shadow-md' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Wifi className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate text-[11px] sm:text-xs">{t.tabWifi}</span>
          </button>

          <button
            onClick={() => setActiveTab('cloud')}
            className={`py-2 px-2 rounded-lg flex items-center justify-center space-x-1.5 transition-all cursor-pointer min-w-0 ${
              activeTab === 'cloud' ? 'bg-cyan-600 text-white shadow-md' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cloud className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate text-[11px] sm:text-xs">{t.tabCloud}</span>
          </button>

          <button
            onClick={() => setActiveTab('demo')}
            className={`py-2 px-2 rounded-lg flex items-center justify-center space-x-1.5 transition-all cursor-pointer min-w-0 ${
              activeTab === 'demo' ? 'bg-cyan-600 text-white shadow-md' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate text-[11px] sm:text-xs">{t.tabDemo}</span>
          </button>
        </div>

        {/* TAB 1: Direct Web Bluetooth (BLE) */}
        {activeTab === 'ble' && (
          <div className="space-y-4">
            <div className="bg-slate-950/70 border border-slate-800/80 rounded-2xl p-4 space-y-3">
              <div className="flex items-center space-x-2 text-cyan-400 text-sm font-semibold">
                <Bluetooth className="w-4 h-4" />
                <span>{t.bleHeading}</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {t.bleDesc}
              </p>
              <ul className="text-xs text-slate-300 space-y-1.5 list-disc list-inside">
                <li>{t.bleFeat1}</li>
                <li>{t.bleFeat2}</li>
                <li>{t.bleFeat3}</li>
              </ul>
            </div>

            <button
              onClick={handleConnectBle}
              disabled={isConnecting}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-bold text-sm shadow-lg shadow-cyan-950/50 flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
            >
              {isConnecting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>{t.bleScanning}</span>
                </>
              ) : (
                <>
                  <Bluetooth className="w-4 h-4" />
                  <span>{t.bleConnectBtn}</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* TAB 2: Local Wi-Fi (ESP32 AP / IP) */}
        {activeTab === 'wifi' && (
          <div className="space-y-4">
            <div className="bg-slate-950/70 border border-slate-800/80 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300">{t.wifiHeading}</span>
                <button
                  onClick={handleScanWifi}
                  disabled={isScanningWifi}
                  className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center space-x-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanningWifi ? 'animate-spin' : ''}`} />
                  <span>{isScanningWifi ? t.wifiScanning : t.wifiScanBtn}</span>
                </button>
              </div>

              {discoveredWifi.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  {discoveredWifi.map((dev) => (
                    <div
                      key={dev.ip}
                      className="bg-slate-900 border border-slate-800 p-2.5 rounded-xl flex items-center justify-between"
                    >
                      <div>
                        <div className="text-xs font-bold text-white">{dev.name}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {dev.ip} • {dev.voltage ? `${dev.voltage.toFixed(1)}V` : ''} • {dev.soc ? `${dev.soc}%` : ''}
                        </div>
                      </div>
                      <button
                        onClick={() => handleConnectWifiIp(dev.ip)}
                        disabled={isConnecting}
                        className="px-3 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold cursor-pointer"
                      >
                        {t.wifiSelectBtn}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2">
                <label className="text-[11px] text-slate-400 block mb-1">{t.wifiManualLabel}</label>
                <div className="flex space-x-2">
                  <input
                    type="text"
                    value={customIp}
                    onChange={(e) => setCustomIp(e.target.value)}
                    placeholder="192.168.4.1"
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                  <button
                    onClick={() => handleConnectWifiIp(customIp)}
                    disabled={isConnecting || !customIp}
                    className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {t.wifiConnectBtn}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: MQTT Cloud (WSS) */}
        {activeTab === 'cloud' && (
          <div className="space-y-4">
            <div className="bg-slate-950/70 border border-slate-800/80 rounded-2xl p-4 space-y-3">
              <div className="flex items-center space-x-2 text-cyan-400 text-sm font-semibold">
                <Cloud className="w-4 h-4" />
                <span>{t.cloudHeading}</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {t.cloudDescPrefix}{DEFAULT_MQTT_WS_PORT}{t.cloudDescSuffix}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-bold text-slate-300 block mb-1">{t.cloudHostLabel}</label>
                  <input
                    type="text"
                    value={mqttHost}
                    onChange={(e) => setMqttHost(e.target.value)}
                    placeholder={DEFAULT_MQTT_HOST}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-300 block mb-1">{t.cloudPortLabel}</label>
                  <input
                    type="number"
                    value={mqttPort}
                    onChange={(e) => setMqttPort(e.target.value)}
                    placeholder={String(DEFAULT_MQTT_WS_PORT)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>
              {(() => {
                const uk = langManager.lang === 'uk';
                const portToUse = mqttPort.trim() === '' ? DEFAULT_MQTT_WS_PORT : Number(mqttPort);
                const wsErr = validateMqttWsPort(portToUse, uk);
                const cleanHost = sanitizeMqttHost(mqttHost);
                if (wsErr) {
                  return (
                    <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-start space-x-2 text-amber-300 text-[11px]">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{wsErr}</span>
                    </div>
                  );
                }
                if (cleanHost) {
                  return (
                    <p className="text-[10px] font-mono text-slate-400">
                      {uk ? 'URL: ' : 'URL: '}
                      <span className="text-cyan-400">{buildMqttWssUrl(cleanHost, portToUse)}</span>
                    </p>
                  );
                }
                return null;
              })()}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-bold text-slate-300 block mb-1">{t.cloudUserLabel}</label>
                  <input
                    type="text"
                    value={mqttUser}
                    onChange={(e) => setMqttUser(e.target.value)}
                    placeholder={DEFAULT_MQTT_READONLY_USER}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-300 block mb-1">{t.cloudPassLabel}</label>
                  <div className="relative">
                    <input
                      type="password"
                      value={mqttPass}
                      onChange={(e) => setMqttPass(e.target.value)}
                      placeholder="••••••"
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500 pr-8"
                    />
                    <Lock className="w-3.5 h-3.5 text-slate-500 absolute right-3 top-2.5" />
                  </div>
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-300 block mb-1">{t.cloudPrefixLabel}</label>
                <input
                  type="text"
                  value={mqttPrefix}
                  onChange={(e) => setMqttPrefix(e.target.value)}
                  placeholder={DEFAULT_MQTT_PREFIX}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <button
              onClick={handleConnectMqtt}
              disabled={isConnecting}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-sm shadow-lg shadow-emerald-950/50 flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50"
            >
              {isConnecting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>{t.cloudConnecting}</span>
                </>
              ) : (
                <>
                  <Server className="w-4 h-4" />
                  <span>{t.cloudConnectBtn}</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* TAB 4: Demo / Simulation */}
        {activeTab === 'demo' && (
          <div className="space-y-4">
            <div className="bg-slate-950/70 border border-slate-800/80 rounded-2xl p-4 space-y-2">
              <div className="flex items-center space-x-2 text-amber-400 text-sm font-semibold">
                <Sparkles className="w-4 h-4" />
                <span>{t.demoHeading}</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {t.demoDesc}
              </p>
            </div>

            <button
              onClick={handleStartDemo}
              className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-sm shadow-lg shadow-amber-950/50 flex items-center justify-center space-x-2 transition-all cursor-pointer"
            >
              <Zap className="w-4 h-4" />
              <span>{t.demoStartBtn}</span>
            </button>
          </div>
        )}

        {/* Error Alert Box */}
        {errorMsg && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl flex items-start space-x-2 text-rose-400 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>
    </div>
  );
};
