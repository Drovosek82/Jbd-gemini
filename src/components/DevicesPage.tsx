import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Cpu,
  ExternalLink,
  Network,
  Radio,
  RefreshCw,
  Trash2,
  Wifi,
  Zap,
  BatteryCharging,
  Link2,
  Unlink2,
  Lock,
} from 'lucide-react';
import {
  esp32WifiService,
  formatLastSeen,
  formatShortMac,
  formatUpdatedAgoText,
  getDeviceIpFreshness,
  getNodeWebUrl,
  isAppOnLocalNetwork,
  NetworkDeviceInfo,
} from '../lib/esp32WifiService';
import { mqttCloudService } from '../lib/mqttCloudService';
import { langManager, translations } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';

interface DevicesPageProps {
  onBack?: () => void;
}

export const DevicesPage: React.FC<DevicesPageProps> = ({ onBack }) => {
  const [, setTick] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmForgetMac, setConfirmForgetMac] = useState<string | null>(null);
  const [forgetBusyMac, setForgetBusyMac] = useState<string | null>(null);
  const [forgetError, setForgetError] = useState<string | null>(null);
  const [confirmUnbindNodeId, setConfirmUnbindNodeId] = useState<number | null>(null);
  const [bindBusyNodeId, setBindBusyNodeId] = useState<number | null>(null);
  const [selectedBindSlots, setSelectedBindSlots] = useState<Record<string, number>>({});
  const [bindFeedback, setBindFeedback] = useState<{
    ok: boolean;
    text: string;
    errorCode?: string;
    retryAction?: () => Promise<void>;
    retryLabel?: string;
  } | null>(null);

  useEffect(() => {
    const u1 = esp32WifiService.subscribe(() => setTick((v) => v + 1));
    const u2 = mqttCloudService.subscribe(() => setTick((v) => v + 1));
    const u3 = langManager.subscribe(() => setTick((v) => v + 1));
    const u4 = themeManager.subscribe(() => setTick((v) => v + 1));
    if (esp32WifiService.isConnected() && !esp32WifiService.isDemoMode) {
      esp32WifiService.fetchDevices();
    }
    const timer = window.setInterval(() => setTick((v) => v + 1), 5000);
    return () => {
      u1();
      u2();
      u3();
      u4();
      window.clearInterval(timer);
    };
  }, []);

  const uk = langManager.lang === 'uk';
  const ds = translations[langManager.lang].fleetHome.deviceStatus;
  const tAuth = translations[langManager.lang].controlAuth;
  const isWifi = esp32WifiService.isConnected() && !esp32WifiService.isDemoMode;
  const isMqtt = mqttCloudService.connectionState === 'connected' && !esp32WifiService.isDemoMode;
  const isMqttControlMode = isMqtt && !isWifi;
  const mqttTargetBlock = isMqttControlMode ? mqttCloudService.getCommandTargetBlockError(uk) : null;
  const isRemoteMqtt = isMqtt && !isWifi && !isAppOnLocalNetwork();
  const selectedHubId = mqttCloudService.selectedHubId;
  const registry = esp32WifiService.devicesRegistry;
  const hubUrl = getNodeWebUrl(esp32WifiService.getHubWebIp());
  const hubDevice = registry.list.find((d) => d.self || d.role === 3);
  const hubOnlineFlag = isMqttControlMode
    ? mqttCloudService.hubStatus === 'online'
    : hubDevice
    ? hubDevice.online
    : isWifi;
  const hubLastReceivedAt = isMqttControlMode
    ? mqttCloudService.lastReceivedAt
    : hubDevice?.lastReceivedAt || (isWifi ? registry.updatedAt : 0);
  const hubFreshness = getDeviceIpFreshness({
    online: hubOnlineFlag,
    hasData: Boolean(hubDevice || isWifi || mqttCloudService.lastState),
    lastReceivedAt: hubLastReceivedAt,
    hubOnline: isMqttControlMode ? mqttCloudService.isHubOnline : undefined,
    presence: isMqttControlMode ? mqttCloudService.hubStatus : undefined,
    isMqttMode: isMqttControlMode,
    isDemo: esp32WifiService.isDemoMode,
  });

  useEffect(() => {
    setConfirmForgetMac(null);
    setConfirmUnbindNodeId(null);
    setSelectedBindSlots({});
    setBindFeedback(null);
    setForgetError(null);
  }, [selectedHubId]);

  const suggestBindSlot = (dev: NetworkDeviceInfo): number => {
    const boundBySlot = new Set<number>();
    for (const n of esp32WifiService.nodesList) {
      if (n.id >= 2 && n.id <= 10 && n.bound) boundBySlot.add(n.id);
    }
    const nameMatch = /(?:battery|батарея|node|вузол)[\s#-]*(\d+)/i.exec(dev.name || '');
    if (nameMatch) {
      const parsed = Number(nameMatch[1]);
      if (parsed >= 2 && parsed <= 10 && !boundBySlot.has(parsed)) {
        return parsed;
      }
    }
    for (let id = 2; id <= 10; id++) {
      if (!boundBySlot.has(id)) return id;
    }
    return 2;
  };

  const computedDevices = registry.list.map((dev) => {
    const isHubRole = Boolean(dev.self || dev.role === 3);
    const freshness = getDeviceIpFreshness({
      online: isHubRole && isMqttControlMode ? mqttCloudService.hubStatus === 'online' : dev.online,
      hasData: true,
      lastReceivedAt: isHubRole && isMqttControlMode ? mqttCloudService.lastReceivedAt : dev.lastReceivedAt,
      hubOnline: isMqttControlMode ? hubFreshness.isOnline : undefined,
      presence: isMqttControlMode ? mqttCloudService.hubStatus : undefined,
      isMqttMode: isMqttControlMode,
      isDemo: esp32WifiService.isDemoMode,
    });
    return { dev, freshness };
  });

  const sortedDevices = [...computedDevices].sort((a, b) => {
    const aSelf = a.dev.self || a.dev.role === 3 ? 0 : 1;
    const bSelf = b.dev.self || b.dev.role === 3 ? 0 : 1;
    if (aSelf !== bSelf) return aSelf - bSelf;
    if (a.freshness.isOnline !== b.freshness.isOnline) return a.freshness.isOnline ? -1 : 1;
    if (a.dev.role !== b.dev.role) return b.dev.role - a.dev.role;
    return a.dev.name.localeCompare(b.dev.name);
  });
  const liveOnlineCount = computedDevices.filter((x) => x.freshness.isOnline).length;

  const handleRefresh = async () => {
    setRefreshing(true);
    setForgetError(null);
    if (isWifi) {
      await esp32WifiService.fetchDevices();
    }
    setRefreshing(false);
  };

  const handleConfirmForget = async (mac: string) => {
    setForgetBusyMac(mac);
    setForgetError(null);
    const res = await esp32WifiService.forgetDevice(mac);
    setForgetBusyMac(null);
    setConfirmForgetMac(null);
    if (!res.ok && res.error) {
      setForgetError(res.error);
    }
  };

  const formatBindError = (err?: string) => {
    if (err === 'node_bound_to_other_hub') {
      return uk ? 'Вузол уже прив’язаний до іншого хаба' : 'Node is already bound to another Hub';
    }
    if (err === 'control_not_connected') {
      return uk ? 'Підключіть акаунт керування MQTT' : 'Connect MQTT control account';
    }
    if (err === 'legacy_mqtt_format' || err === 'cmd_not_subscribed' || err === 'no_hub_selected' || err === 'hub_version_unknown') {
      return mqttCloudService.getCommandTargetBlockError(uk)?.message || err;
    }
    if (err === 'timeout') {
      return uk ? 'Хаб не відповів на команду' : 'Hub did not respond to the command';
    }
    return err || (uk ? 'Помилка команди' : 'Command failed');
  };

  const openControlAuthForRetry = (
    retryAction?: () => Promise<void>,
    retryLabel?: string
  ) => {
    if (retryAction) {
      mqttCloudService.runWithControlAuth(() => {
        void retryAction();
      }, retryLabel);
    } else {
      mqttCloudService.openControlAuthModal();
    }
  };

  const handleBindNode = async (nodeId: number, mac: string) => {
    if (!mac) return;
    setBindBusyNodeId(nodeId);
    setBindFeedback(null);
    setForgetError(null);
    try {
      const liveWifi = esp32WifiService.isConnected() && !esp32WifiService.isDemoMode;
      const liveMqtt = mqttCloudService.connectionState === 'connected' && !esp32WifiService.isDemoMode;
      if (liveMqtt && !liveWifi) {
        const res = await mqttCloudService.sendBindNodeCommand(nodeId, mac);
        if (res.ok) {
          setBindFeedback({
            ok: true,
            text: res.verified
              ? (uk ? `Вузол #${nodeId} прив’язано до вибраного хаба` : `Node #${nodeId} bound to selected Hub`)
              : (uk ? `Збережено локально на хабі (очікує ACK від вузла #${nodeId})` : `Saved locally on Hub (awaiting node #${nodeId} ACK)`),
          });
        } else if (res.error === 'control_not_connected') {
          const retryLabel = uk ? `Прив’язати до #${nodeId}` : `Bind to #${nodeId}`;
          setBindFeedback({
            ok: false,
            text: formatBindError(res.error),
            errorCode: res.error,
            retryLabel,
            retryAction: () => handleBindNode(nodeId, mac),
          });
        } else {
          setBindFeedback({ ok: false, text: formatBindError(res.error), errorCode: res.error });
        }
      } else {
        const res = await esp32WifiService.bindNode(nodeId, mac);
        if (res.ok) {
          setBindFeedback({
            ok: true,
            text: res.verified
              ? (uk ? `Вузол #${nodeId} прив’язано до вибраного хаба` : `Node #${nodeId} bound to selected Hub`)
              : (uk ? `Збережено локально на хабі (очікує ACK від вузла #${nodeId})` : `Saved locally on Hub (awaiting node #${nodeId} ACK)`),
          });
          if (liveWifi) await esp32WifiService.fetchDevices();
        } else {
          setBindFeedback({ ok: false, text: formatBindError(res.error), errorCode: res.error });
        }
      }
    } finally {
      setBindBusyNodeId(null);
    }
  };

  const handleConfirmUnbind = async (nodeId: number) => {
    setBindBusyNodeId(nodeId);
    setBindFeedback(null);
    setForgetError(null);
    try {
      const liveWifi = esp32WifiService.isConnected() && !esp32WifiService.isDemoMode;
      const liveMqtt = mqttCloudService.connectionState === 'connected' && !esp32WifiService.isDemoMode;
      if (liveMqtt && !liveWifi) {
        const res = await mqttCloudService.sendUnbindNodeCommand(nodeId);
        setConfirmUnbindNodeId(null);
        if (res.ok) {
          setBindFeedback({
            ok: true,
            text: uk ? `Вузол #${nodeId} відв’язано від вибраного хаба` : `Node #${nodeId} unbound from selected Hub`,
          });
        } else if (res.error === 'control_not_connected') {
          const retryLabel = uk ? `Відв’язати #${nodeId}` : `Unbind #${nodeId}`;
          setBindFeedback({
            ok: false,
            text: formatBindError(res.error),
            errorCode: res.error,
            retryLabel,
            retryAction: () => handleConfirmUnbind(nodeId),
          });
        } else {
          setBindFeedback({ ok: false, text: formatBindError(res.error), errorCode: res.error });
        }
      } else {
        const res = await esp32WifiService.unbindNode(nodeId);
        setConfirmUnbindNodeId(null);
        if (res.ok) {
          setBindFeedback({
            ok: true,
            text: uk ? `Вузол #${nodeId} відв’язано від вибраного хаба` : `Node #${nodeId} unbound from selected Hub`,
          });
          if (liveWifi) await esp32WifiService.fetchDevices();
        } else {
          setBindFeedback({ ok: false, text: formatBindError(res.error), errorCode: res.error });
        }
      }
    } finally {
      setBindBusyNodeId(null);
    }
  };

  const roleMeta = (role: number) => {
    if (role === 3) {
      return {
        label: uk ? 'Хаб' : 'Hub',
        Icon: Zap,
        badgeCls: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/35',
      };
    }
    if (role === 2) {
      return {
        label: uk ? 'Репітер' : 'Repeater',
        Icon: Radio,
        badgeCls: 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/35',
      };
    }
    return {
      label: uk ? 'Вузол' : 'Node',
      Icon: BatteryCharging,
      badgeCls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35',
    };
  };

  return (
    <div className="space-y-4 sm:space-y-5 max-w-4xl mx-auto">
      {/* Header card */}
      <section className="jbd-card rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label={uk ? 'Назад' : 'Back'}
                className="min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center cursor-pointer transition-opacity hover:opacity-85 shrink-0"
                style={{
                  backgroundColor: 'var(--bg-card-alt)',
                  borderColor: 'var(--border-card)',
                  color: 'var(--text-primary)',
                }}
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-500 flex items-center justify-center shrink-0">
              <Network className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold truncate" style={{ color: 'var(--text-primary)' }}>
                {uk
                  ? `ESP32 у мережі: ${registry.total} · онлайн ${liveOnlineCount}`
                  : `ESP32 on network: ${registry.total} · ${liveOnlineCount} online`}
              </h2>
              <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {uk
                  ? `Хаб: ${registry.counts.hub} · Вузлів: ${registry.counts.node} · Репітерів: ${registry.counts.repeater}`
                  : `Hub: ${registry.counts.hub} · Nodes: ${registry.counts.node} · Repeaters: ${registry.counts.repeater}`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hubUrl && hubFreshness.isOnline && (
              <a
                href={hubUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={
                  isRemoteMqtt
                    ? uk
                      ? 'Відкриття локальної адреси працює лише в тій самій Wi-Fi мережі'
                      : 'Opening the local address works only on the same Wi-Fi network'
                    : undefined
                }
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors"
              >
                <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{uk ? 'Відкрити веб-інтерфейс хаба' : 'Open Hub web UI'}</span>
              </a>
            )}

            {isWifi && (
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                aria-label={uk ? 'Оновити список' : 'Refresh list'}
                className="min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center cursor-pointer transition-opacity hover:opacity-85 disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-card-alt)',
                  borderColor: 'var(--border-card)',
                  color: 'var(--text-primary)',
                }}
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {isRemoteMqtt && (
          <div
            className="rounded-xl border px-3 py-2 text-xs flex items-center gap-2"
            style={{
              backgroundColor: 'var(--bg-card-alt)',
              borderColor: 'var(--border-card)',
              color: 'var(--text-muted)',
            }}
          >
            <Wifi className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
            <span>
              {uk
                ? 'Ви підключені через Хмару (MQTT): прямі переходи на локальні IP доступні лише в тій самій Wi-Fi мережі.'
                : 'Connected via Cloud (MQTT): direct local IP links are available only when on the same Wi-Fi network.'}
            </span>
          </div>
        )}
      </section>

      {forgetError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-600 dark:text-rose-200 flex items-center justify-between gap-2"
        >
          <span>{forgetError}</span>
          <button type="button" onClick={() => setForgetError(null)} className="font-bold cursor-pointer">
            ×
          </button>
        </div>
      )}

      {bindFeedback && (
        <div
          role={bindFeedback.ok ? 'status' : 'alert'}
          className={`rounded-xl border px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
            bindFeedback.ok
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-200'
          }`}
        >
          {!bindFeedback.ok && bindFeedback.errorCode === 'control_not_connected' ? (
            <div
              role="button"
              tabIndex={0}
              onClick={() => openControlAuthForRetry(bindFeedback.retryAction, bindFeedback.retryLabel)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  openControlAuthForRetry(bindFeedback.retryAction, bindFeedback.retryLabel);
                }
              }}
              className="flex-1 min-w-0 cursor-pointer underline underline-offset-2 decoration-rose-400/70 hover:decoration-rose-400 focus:outline-none focus:ring-2 focus:ring-amber-400/60 rounded"
            >
              <span className="font-semibold">{bindFeedback.text}</span>
              <span className="ml-1.5 opacity-90">— {tAuth.tapToSignIn}</span>
            </div>
          ) : (
            <span className="flex-1 min-w-0">{bindFeedback.text}</span>
          )}

          <div className="flex items-center gap-2 shrink-0">
            {!bindFeedback.ok && bindFeedback.errorCode === 'control_not_connected' && (
              <button
                type="button"
                onClick={() => openControlAuthForRetry(bindFeedback.retryAction, bindFeedback.retryLabel)}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{tAuth.signInToControl}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setBindFeedback(null)}
              className="font-bold cursor-pointer px-1"
              aria-label={uk ? 'Закрити' : 'Close'}
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Devices list or empty state */}
      {sortedDevices.length === 0 ? (
        <div className="jbd-card rounded-2xl p-8 text-center space-y-2.5">
          <Cpu className="w-8 h-8 mx-auto opacity-60" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
          <div className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
            {uk ? 'Пристрої ESP32 ще не виявлено' : 'No ESP32 devices discovered yet'}
          </div>
          <p className="text-xs max-w-md mx-auto leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {uk
              ? 'Підключіться до Хаба по Wi-Fi або MQTT. Усі плати в мережі ESP-NOW (навіть вузли без батарей і репітери) з’являться тут автоматично.'
              : 'Connect to the Hub over Wi-Fi or MQTT. All boards in the ESP-NOW mesh (including battery-less nodes and repeaters) appear here automatically.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {sortedDevices.map(({ dev, freshness: devFreshness }) => {
            const meta = roleMeta(dev.role);
            const RoleIcon = meta.Icon;
            const webUrl = getNodeWebUrl(dev.ip);
            const canForget = isWifi && !devFreshness.isOnline && !dev.self && Boolean(dev.mac);
            const devMacNorm = (dev.mac || '').trim().toUpperCase();
            const shortMac = formatShortMac(devMacNorm);
            const isRemoteNodeDev = dev.role === 1 && !dev.self && Boolean(devMacNorm);
            const matchedNode = isRemoteNodeDev
              ? esp32WifiService.nodesList.find((n) => {
                  if (n.local || n.id < 2) return false;
                  const nMac = (n.boundMac || n.mac || '').trim().toUpperCase();
                  return Boolean(nMac) && nMac === devMacNorm;
                })
              : undefined;
            const nodeId = matchedNode?.id;
            const isBound = Boolean(matchedNode?.bound);
            const chosenSlot = selectedBindSlots[devMacNorm] ?? suggestBindSlot(dev);
            const targetBindNodeId = nodeId ?? chosenSlot;
            const canBind = Boolean(isRemoteNodeDev && !isBound);
            const canUnbind = Boolean(isRemoteNodeDev && nodeId && (isBound || dev.online));
            const isBindBusy = Boolean(bindBusyNodeId && bindBusyNodeId === targetBindNodeId);
            const remoteCmdBlocked = isMqttControlMode && Boolean(mqttTargetBlock);
            const bmsSummary =
              dev.role === 2
                ? uk
                  ? 'ретранслятор ESP-NOW'
                  : 'ESP-NOW relay'
                : dev.bmsSlots > 0
                ? uk
                  ? `батарей: ${dev.bmsSlots}`
                  : `batteries: ${dev.bmsSlots}`
                : uk
                ? 'без батарей'
                : 'no batteries';

            return (
              <div
                key={`${dev.mac}-${dev.role}`}
                className="jbd-card rounded-2xl p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${meta.badgeCls}`}
                  >
                    <RoleIcon className="w-5 h-5" aria-hidden="true" />
                  </div>

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold truncate" style={{ color: 'var(--text-primary)' }}>
                        {dev.name || meta.label}
                      </span>
                      <span className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${meta.badgeCls}`}>
                        {meta.label}
                        {dev.self ? (uk ? ' (цей пристрій)' : ' (this)') : ''}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${
                          devFreshness.isOnline
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/35'
                            : 'bg-slate-500/10 border-slate-500/30'
                        }`}
                        style={!devFreshness.isOnline ? { color: 'var(--text-muted)' } : undefined}
                      >
                        {devFreshness.isOnline
                          ? uk
                            ? 'Онлайн'
                            : 'Online'
                          : `⚫ ${ds.offlineShort} · ${formatLastSeen(devFreshness.ageSec, uk)}`}
                      </span>
                      {isRemoteNodeDev && (
                        <span
                          className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${
                            isBound
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                          }`}
                        >
                          {isBound
                            ? (uk ? `Прив’язаний · #${nodeId}` : `Bound · #${nodeId}`)
                            : (uk ? 'Не прив’язаний' : 'Unbound')}
                        </span>
                      )}
                    </div>

                    <div className="text-xs flex flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      <span>{dev.version ? `v${dev.version}` : '—'}</span>
                      <span>·</span>
                      <span>{bmsSummary}</span>
                      <span>·</span>
                      <span className="font-mono text-[11px]" title={devMacNorm || undefined}>
                        {shortMac || '—'}
                      </span>
                      {devFreshness.isOnline && webUrl ? (
                        <>
                          <span>·</span>
                          <span className="font-mono text-[11px]" style={{ color: 'var(--accent-cyan)' }}>
                            {dev.ip}{' '}
                            <span className="font-sans opacity-80" style={{ color: 'var(--text-muted)' }}>
                              ({formatUpdatedAgoText(devFreshness.ageSec, uk)})
                            </span>
                          </span>
                          {devFreshness.isOutdated && (
                            <span className="px-1.5 py-0.5 rounded border border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-sans text-[10px] font-bold">
                              ⚠️ {ds.outdatedAddress}
                            </span>
                          )}
                        </>
                      ) : !devFreshness.isOnline ? (
                        <>
                          <span>·</span>
                          <span className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                            —
                          </span>
                          {devFreshness.isOutdated && (
                            <span className="px-1.5 py-0.5 rounded border border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-sans text-[10px] font-bold">
                              ⚠️ {ds.outdatedAddress}
                            </span>
                          )}
                        </>
                      ) : null}
                    </div>

                    {(!webUrl || !devFreshness.isOnline) && !isRemoteMqtt && dev.apSsid && (
                      <div className="text-[11px] pt-0.5 leading-snug" style={{ color: 'var(--text-muted)' }}>
                        {uk
                          ? `Підключіться до його Wi-Fi ${dev.apSsid} (пароль 12345678) і відкрийте 192.168.4.1`
                          : `Connect to its Wi-Fi ${dev.apSsid} (password 12345678) and open 192.168.4.1`}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 sm:justify-end">
                  {webUrl && devFreshness.isOnline && (
                    <a
                      href={webUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={
                        isRemoteMqtt
                          ? uk
                            ? 'Відкриття локальної адреси працює лише в тій самій Wi-Fi мережі'
                            : 'Opening the local address works only on the same Wi-Fi network'
                          : undefined
                      }
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors hover:brightness-110"
                      style={{
                        backgroundColor: 'rgba(34, 211, 238, 0.10)',
                        borderColor: 'rgba(34, 211, 238, 0.35)',
                        color: 'var(--accent-cyan)',
                      }}
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{uk ? 'Відкрити веб-інтерфейс' : 'Open web UI'}</span>
                    </a>
                  )}

                  {canBind && (
                    <div className="inline-flex items-center gap-1.5">
                      {!nodeId && (
                        <select
                          aria-label={uk ? 'Вибір слота для прив’язки' : 'Select slot to bind'}
                          value={chosenSlot}
                          disabled={isBindBusy || remoteCmdBlocked}
                          onChange={(e) => {
                            const nextSlot = Number(e.target.value);
                            setSelectedBindSlots((prev) => ({ ...prev, [devMacNorm]: nextSlot }));
                          }}
                          className="min-h-[40px] px-2.5 py-1.5 rounded-xl border text-xs font-bold outline-none cursor-pointer disabled:opacity-45"
                          style={{
                            backgroundColor: 'var(--bg-card-alt)',
                            borderColor: 'var(--border-card)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((sid) => {
                            const slotNode = esp32WifiService.nodesList.find((n) => n.id === sid);
                            const slotBound = Boolean(slotNode?.bound);
                            const suffix = slotBound
                              ? (uk ? ' (зайнято)' : ' (bound)')
                              : '';
                            return (
                              <option key={sid} value={sid} className="text-slate-900">
                                #{sid}{suffix}
                              </option>
                            );
                          })}
                        </select>
                      )}
                      <button
                        type="button"
                        disabled={isBindBusy || remoteCmdBlocked}
                        title={remoteCmdBlocked ? mqttTargetBlock?.message : devMacNorm}
                        onClick={() => handleBindNode(targetBindNodeId, devMacNorm)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <Link2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {nodeId
                            ? (uk ? 'Прив’язати сюди' : 'Bind here')
                            : (uk ? `Прив’язати до #${chosenSlot}` : `Bind to #${chosenSlot}`)}
                        </span>
                      </button>
                    </div>
                  )}

                  {canUnbind && nodeId && (
                    confirmUnbindNodeId === nodeId ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBindBusy || remoteCmdBlocked}
                          onClick={() => handleConfirmUnbind(nodeId)}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {uk ? 'Підтвердити' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmUnbindNodeId(null)}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer"
                          style={{ borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
                        >
                          {uk ? 'Ні' : 'No'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBindBusy || remoteCmdBlocked}
                        title={remoteCmdBlocked ? mqttTargetBlock?.message : undefined}
                        onClick={() => setConfirmUnbindNodeId(nodeId)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <Unlink2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{uk ? 'Відв’язати' : 'Unbind'}</span>
                      </button>
                    )
                  )}

                  {canForget && (
                    confirmForgetMac === dev.mac ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={forgetBusyMac === dev.mac}
                          onClick={() => handleConfirmForget(dev.mac)}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {uk ? 'Підтвердити' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmForgetMac(null)}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer"
                          style={{ borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
                        >
                          {uk ? 'Ні' : 'No'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmForgetMac(dev.mac)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{uk ? 'Забути' : 'Forget'}</span>
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
