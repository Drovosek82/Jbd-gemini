import React, { useState, useEffect } from 'react';
import {
  Bluetooth,
  Wifi,
  Cloud,
  Sparkles,
  PlusCircle,
  CheckCircle2,
  Power,
  RefreshCw,
  Network,
  ChevronRight,
  Lock,
  Unlock,
} from 'lucide-react';
import { bleManager } from '../lib/bleManager';
import { esp32WifiService } from '../lib/esp32WifiService';
import { mqttCloudService } from '../lib/mqttCloudService';
import { langManager } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';
import { InfoTip } from './InfoTip';
import { ErrorHint } from './ErrorHint';
import { getFriendlyError, FriendlyErrorInfo } from '../lib/friendlyErrors';

interface ConnectionPageProps {
  onOpenConnectModal: () => void;
  onStartAddDevice: () => void;
  onOpenMqttSetup?: () => void;
  onOpenDevices?: () => void;
}

export const ConnectionPage: React.FC<ConnectionPageProps> = ({
  onOpenConnectModal,
  onStartAddDevice,
  onOpenMqttSetup,
  onOpenDevices,
}) => {
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [friendlyErr, setFriendlyErr] = useState<{ domain: 'ble' | 'wifi' | 'mqtt'; info: FriendlyErrorInfo } | null>(null);

  useEffect(() => {
    const u1 = bleManager.subscribe(() => setTick((v) => v + 1));
    const u2 = esp32WifiService.subscribe(() => setTick((v) => v + 1));
    const u3 = mqttCloudService.subscribe(() => setTick((v) => v + 1));
    const u4 = langManager.subscribe(() => setTick((v) => v + 1));
    const u5 = themeManager.subscribe(() => setTick((v) => v + 1));
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, []);

  const lang = langManager.lang;
  const uk = lang === 'uk';
  const isBle = bleManager.connectionState === 'connected' && !bleManager.isSimulationMode;
  const isWifi = esp32WifiService.isConnected() && !esp32WifiService.isDemoMode;
  const isMqtt = mqttCloudService.connectionState === 'connected';
  const isDemo = bleManager.isSimulationMode || esp32WifiService.isDemoMode;
  const devicesReg = esp32WifiService.devicesRegistry;

  const handleQuickBle = async () => {
    setBusy('ble');
    setFriendlyErr(null);
    try {
      await bleManager.connectRealDevice();
    } catch (e: any) {
      setFriendlyErr({
        domain: 'ble',
        info: getFriendlyError({ domain: 'ble', rawError: e?.message || String(e), lang }),
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5 max-w-4xl mx-auto">
      {/* Header + Add Device CTA */}
      <section className="jbd-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div>
          <h2 className="text-lg font-extrabold" style={{ color: 'var(--text-primary)' }}>
            {uk ? 'Підключення' : 'Connection'}
          </h2>
          <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
            {uk
              ? 'Оберіть зручний спосіб підключення до батареї або додайте новий пристрій.'
              : 'Pick how to connect to your battery or add a new device step by step.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onStartAddDevice}
          className="min-h-[48px] px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 shadow-sm"
        >
          <PlusCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{uk ? 'Додати пристрій' : 'Add device'}</span>
        </button>
      </section>

      {/* Active connection summary */}
      {(isBle || isWifi || isMqtt || isDemo) && (
        <div
          className="jbd-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: isDemo ? 'var(--accent-amber)' : 'var(--accent-emerald)' }}
        >
          <div className="flex items-center gap-3">
            <CheckCircle2
              className="w-5 h-5 shrink-0"
              style={{ color: isDemo ? 'var(--accent-amber)' : 'var(--accent-emerald)' }}
              aria-hidden="true"
            />
            <div>
              <div className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                {isDemo
                  ? uk ? 'Демо-режим активний' : 'Demo mode active'
                  : isMqtt
                  ? uk ? 'Підключено через Хмару (MQTT)' : 'Connected via Cloud (MQTT)'
                  : isWifi
                  ? uk ? `Підключено по Wi-Fi (${esp32WifiService.status.activeIp})` : `Connected via Wi-Fi (${esp32WifiService.status.activeIp})`
                  : uk ? 'Підключено по Bluetooth' : 'Connected via Bluetooth'}
              </div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {isDemo
                  ? uk ? 'Показано приклади даних без реальної батареї.' : 'Showing sample data without a real battery.'
                  : uk ? 'Живі дані надходять.' : 'Receiving live data.'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={async () => {
              if (isDemo) {
                bleManager.toggleSimulationMode(false);
                esp32WifiService.stopDemoFleet();
              } else if (isMqtt) {
                mqttCloudService.disconnect();
              } else if (isWifi) {
                esp32WifiService.disconnect();
              } else if (isBle) {
                await bleManager.disconnectDevice();
              }
            }}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Power className="w-4 h-4" aria-hidden="true" />
            <span>{uk ? 'Відключити' : 'Disconnect'}</span>
          </button>
        </div>
      )}

      {friendlyErr && (
        <ErrorHint
          error={friendlyErr.info}
          onRetry={friendlyErr.domain === 'ble' ? handleQuickBle : onOpenConnectModal}
        />
      )}

      {/* Connection options grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={handleQuickBle}
          disabled={busy === 'ble'}
          className="jbd-card rounded-2xl p-5 text-left space-y-2 hover:border-cyan-500/60 transition-colors cursor-pointer min-h-[120px] flex flex-col justify-between"
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-cyan-500/15 text-cyan-500 flex items-center justify-center shrink-0">
              {busy === 'ble' ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Bluetooth className="w-5 h-5" />}
            </div>
            <div className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              Bluetooth
            </div>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {uk
              ? 'Пряме підключення поруч із батареєю (до 3–5 метрів), без роутера й інтернету.'
              : 'Direct connection next to your battery (3–5 m), no router or internet required.'}
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenConnectModal}
          className="jbd-card rounded-2xl p-5 text-left space-y-2 hover:border-cyan-500/60 transition-colors cursor-pointer min-h-[120px] flex flex-col justify-between"
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-sky-500/15 text-sky-500 flex items-center justify-center shrink-0">
              <Wifi className="w-5 h-5" />
            </div>
            <div className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              Wi-Fi
            </div>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {uk
              ? 'Підключення до хаба у вашій домашній мережі Wi-Fi (лише 2,4 ГГц).'
              : 'Connect to the Hub on your home Wi-Fi network (2.4 GHz only).'}
          </p>
        </button>

        <div className="relative jbd-card rounded-2xl hover:border-emerald-500/60 transition-colors min-h-[120px] flex">
          <button
            type="button"
            onClick={onOpenMqttSetup || onOpenConnectModal}
            className="w-full p-5 text-left space-y-2 cursor-pointer flex flex-col justify-between rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <div className="flex items-center gap-3 pr-8">
              <div className="w-11 h-11 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                <Cloud className="w-5 h-5" />
              </div>
              <div className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                {uk ? 'Хмара (MQTT)' : 'Cloud (MQTT)'}
              </div>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {uk
                ? 'Перегляд стану батарей через інтернет із будь-якого місця.'
                : 'Check your batteries over the internet from anywhere.'}
            </p>
          </button>
          <div className="absolute top-7 right-4">
            <InfoTip term="mqtt" />
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            bleManager.toggleSimulationMode(true);
            esp32WifiService.startDemoFleet();
          }}
          className="jbd-card rounded-2xl p-5 text-left space-y-2 hover:border-amber-500/60 transition-colors cursor-pointer min-h-[120px] flex flex-col justify-between"
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              {uk ? 'Спробувати демо без пристрою' : 'Try demo without a device'}
            </div>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {uk
              ? 'Безпечний режим знайомства з прикладом батарей, графіків і сповіщень.'
              : 'Safe preview mode with sample batteries, charts, and alerts.'}
          </p>
        </button>
      </div>

      <section className="jbd-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
              mqttCloudService.ctrlState === 'connected'
                ? 'bg-emerald-500/15 text-emerald-500'
                : 'bg-amber-500/15 text-amber-500'
            }`}
          >
            {mqttCloudService.ctrlState === 'connected' ? (
              <Unlock className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Lock className="w-5 h-5" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm sm:text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                {mqttCloudService.getControlStatusLabel(uk)}
              </span>
            </div>
            <p className="text-xs leading-relaxed mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {uk
                ? 'Потрібен для віддалених команд (оновлення прошивки, MOSFET, запис EEPROM) через MQTT.'
                : 'Required for remote commands (firmware updates, MOSFET, EEPROM writes) via MQTT.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => mqttCloudService.openControlAuthModal()}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
        >
          <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{uk ? 'Вхід керування' : 'Control sign-in'}</span>
        </button>
      </section>

      {onOpenDevices && (
        <button
          type="button"
          onClick={onOpenDevices}
          className="w-full jbd-card rounded-2xl p-4 sm:p-5 text-left flex items-center justify-between gap-3 hover:border-cyan-500/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-cyan-500/15 text-cyan-500 flex items-center justify-center shrink-0">
              <Network className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                  {uk ? 'Пристрої' : 'Devices'}
                </span>
                <span className="px-2 py-0.5 rounded-lg border border-cyan-500/35 bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 text-[11px] font-bold tabular-nums">
                  ESP32: {devicesReg.total}
                </span>
              </div>
              <p className="text-xs leading-relaxed mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {uk
                  ? 'Реєстр усіх плат ESP32 у мережі (хаб, вузли, репітери) та швидкий перехід на їхній веб-інтерфейс.'
                  : 'Registry of all ESP32 boards on the network (Hub, Nodes, Repeaters) with quick web UI links.'}
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
