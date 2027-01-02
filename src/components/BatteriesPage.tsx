import React, { useState, useEffect } from 'react';
import { Battery, Grid3X3, Trash2, ExternalLink } from 'lucide-react';
import { Dashboard } from './Dashboard';
import { CellVoltages } from './CellVoltages';
import {
  esp32WifiService,
  isNodeVisibleInFleet,
  getNodeWebUrl,
  getDeviceIpFreshness,
  formatUpdatedAgoText,
  isAppOnLocalNetwork,
  getBatteryDisplayName,
  getBatterySubtitle,
  formatBatteryCountLabel,
  formatLastSeen,
} from '../lib/esp32WifiService';
import { mqttCloudService } from '../lib/mqttCloudService';
import { currentLimits, formatAmpsValue } from '../lib/currentLimits';
import { CurrentLimitBar } from './CurrentLimitBar';
import { langManager, translations } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';
import { InfoTip } from './InfoTip';

export type BatteriesSubTab = 'overview' | 'cells';

interface BatteriesPageProps {
  initialSubTab?: BatteriesSubTab;
  subTabSeq?: number;
}

export const BatteriesPage: React.FC<BatteriesPageProps> = ({
  initialSubTab = 'overview',
  subTabSeq = 0,
}) => {
  const [subTab, setSubTab] = useState<BatteriesSubTab>(initialSubTab);
  const [confirmForgetId, setConfirmForgetId] = useState<number | null>(null);
  const [forgetError, setForgetError] = useState<string | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab, subTabSeq]);

  useEffect(() => {
    const u1 = esp32WifiService.subscribe(() => setTick((v) => v + 1));
    const u2 = langManager.subscribe(() => setTick((v) => v + 1));
    const u3 = themeManager.subscribe(() => setTick((v) => v + 1));
    const u4 = mqttCloudService.subscribe(() => setTick((v) => v + 1));
    const u5 = currentLimits.subscribe(() => setTick((v) => v + 1));
    const timer = window.setInterval(() => setTick((v) => v + 1), 5000);
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      window.clearInterval(timer);
    };
  }, []);

  const uk = langManager.lang === 'uk';
  const ds = translations[langManager.lang].fleetHome.deviceStatus;
  const isDark = themeManager.theme === 'dark';
  const isWifiConnected = esp32WifiService.isConnected() && !esp32WifiService.isDemoMode;
  const isMqttConnected = mqttCloudService.connectionState === 'connected' && !esp32WifiService.isDemoMode;
  const isMqttControlMode = isMqttConnected && !isWifiConnected;
  const isHubBacked = isWifiConnected || isMqttConnected;
  const isMqttHubOffline = isMqttConnected && !mqttCloudService.isHubOnline;
  const selectedHubId = mqttCloudService.selectedHubId;

  useEffect(() => {
    setConfirmForgetId(null);
    setForgetError(null);
  }, [selectedHubId]);

  const nodes = [...esp32WifiService.nodesList]
    .map((n) => (isMqttHubOffline ? { ...n, online: false } : n))
    .filter((n) => isNodeVisibleInFleet(n, isHubBacked))
    .sort((a, b) => {
      const ah = a.local || a.id === 1 ? 0 : 1;
      const bh = b.local || b.id === 1 ? 0 : 1;
      if (ah !== bh) return ah - bh;
      return a.id - b.id;
    });
  const selectedId = esp32WifiService.selectedNodeId;
  const selectedNode = nodes.find((n) => n.id === selectedId) || nodes[0];
  const onlineCount = nodes.filter((n) => n.online).length;
  const selectedNodeIp =
    selectedNode?.ip || (selectedNode?.local || selectedNode?.id === 1 ? esp32WifiService.getHubWebIp() : '');
  const selectedNodeWebUrl = getNodeWebUrl(selectedNodeIp);
  const selectedNodeFreshness = getDeviceIpFreshness({
    online: selectedNode?.online,
    hasData: Boolean(selectedNode?.known),
    lastReceivedAt:
      selectedNode && (selectedNode.local || selectedNode.id === 1) && isMqttControlMode
        ? mqttCloudService.lastReceivedAt
        : selectedNode?.lastReceivedAt,
    hubOnline: isMqttControlMode ? mqttCloudService.isHubOnline : undefined,
    presence: isMqttControlMode ? mqttCloudService.hubStatus : undefined,
    isMqttMode: isMqttControlMode,
    isDemo: esp32WifiService.isDemoMode,
  });
  const isRemoteMqtt =
    isMqttConnected &&
    !isWifiConnected &&
    !isAppOnLocalNetwork();

  useEffect(() => {
    if (nodes.length > 0 && !nodes.some((n) => n.id === selectedId)) {
      esp32WifiService.selectNode(nodes[0].id);
    }
  }, [nodes, selectedId]);

  const handleConfirmForget = async (nodeId: number) => {
    setForgetError(null);
    let res: { ok: boolean; error?: string };
    if (!esp32WifiService.isDemoMode && !isWifiConnected && isMqttConnected) {
      const targetBlock = mqttCloudService.getCommandTargetBlockError(uk);
      if (targetBlock) {
        res = { ok: false, error: targetBlock.message };
      } else {
        const mRes = await mqttCloudService.sendForgetNodeCommand(nodeId);
        if (mRes.ok) {
          esp32WifiService.clearLocalNodeSlot(nodeId);
          res = { ok: true };
        } else {
          const errText =
            mRes.error === 'control_not_connected'
              ? (uk ? 'Підключіть акаунт керування MQTT' : 'Connect MQTT control account')
              : mRes.error === 'legacy_mqtt_format' || mRes.error === 'cmd_not_subscribed' || mRes.error === 'no_hub_selected' || mRes.error === 'hub_version_unknown'
              ? (mqttCloudService.getCommandTargetBlockError(uk)?.message || mRes.error)
              : mRes.error === 'timeout'
              ? (uk ? 'Хаб не відповів на команду' : 'Hub did not respond to the command')
              : mRes.error || (uk ? 'Не вдалося забути вузол' : 'Failed to forget node');
          res = { ok: false, error: errText };
        }
      }
    } else {
      res = await esp32WifiService.forgetNode(nodeId);
    }
    setConfirmForgetId(null);
    if (!res.ok && res.error) {
      setForgetError(res.error);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Battery Selector Card */}
      <section className="jbd-card rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-base sm:text-lg font-bold truncate" style={{ color: 'var(--text-primary)' }}>
              {uk ? 'Батареї' : 'Batteries'}
            </h2>
            <InfoTip term="bms" />
            {selectedNode && (
              <div className="min-w-0">
                <span className="text-xs truncate block" style={{ color: 'var(--text-muted)' }}>
                  · {selectedNode.local || selectedNode.id === 1 ? (uk ? 'Хаб ' : 'Hub ') : ''}#{selectedNode.id}{' '}
                  {getBatteryDisplayName(selectedNode.id, selectedNode.name, selectedNode.bmsName, uk)}
                </span>
                {getBatterySubtitle(selectedNode.id, selectedNode.name, selectedNode.bmsName, uk) && (
                  <span className="text-[10px] truncate block opacity-75" style={{ color: 'var(--text-muted)' }}>
                    {getBatterySubtitle(selectedNode.id, selectedNode.name, selectedNode.bmsName, uk)}
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedNode &&
              (selectedNodeFreshness.isOnline && selectedNodeWebUrl ? (
                <>
                  <a
                    href={selectedNodeWebUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={
                      isRemoteMqtt
                        ? uk
                          ? 'Відкриття локальної адреси працює лише в тій самій Wi-Fi мережі'
                          : 'Opening the local address works only on the same Wi-Fi network'
                        : undefined
                    }
                    className="px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 transition-colors hover:brightness-110"
                    style={{
                      backgroundColor: 'rgba(34, 211, 238, 0.10)',
                      borderColor: 'rgba(34, 211, 238, 0.35)',
                      color: 'var(--accent-cyan)',
                    }}
                  >
                    <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>
                      {uk ? 'Веб-інтерфейс вузла' : 'Node web UI'} ({selectedNodeIp} ·{' '}
                      {formatUpdatedAgoText(selectedNodeFreshness.ageSec, uk)})
                    </span>
                  </a>
                  {selectedNodeFreshness.isOutdated && (
                    <span className="px-2 py-0.5 rounded-lg border border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                      ⚠️ {ds.outdatedAddress}
                    </span>
                  )}
                </>
              ) : (
                <>
                  <span
                    className="px-2 py-0.5 rounded-lg border text-[11px] font-semibold"
                    style={{
                      borderColor: 'var(--border-card)',
                      backgroundColor: 'var(--bg-card-alt)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    ⚫ {ds.offlineShort} · {formatLastSeen(selectedNodeFreshness.ageSec, uk)}
                  </span>
                  {selectedNodeFreshness.isOutdated && (
                    <span className="px-2 py-0.5 rounded-lg border border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                      ⚠️ {ds.outdatedAddress}
                    </span>
                  )}
                </>
              ))}
            <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {formatBatteryCountLabel(nodes.length, onlineCount, uk)}
            </span>
          </div>
        </div>

        {nodes.length === 0 ? (
          <div
            className="rounded-xl border border-dashed p-5 text-center text-sm"
            style={{
              borderColor: 'var(--border-card)',
              backgroundColor: 'var(--bg-card-alt)',
              color: 'var(--text-muted)',
            }}
          >
            {uk ? 'Немає батарей: підключіть пристрій' : 'No batteries: connect a device'}
          </div>
        ) : (
          /* Scrollable Battery Pills (>= 44px touch height) */
          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none" role="tablist" aria-label={uk ? 'Вибір батареї' : 'Select battery'}>
            {nodes.slice(0, 10).map((node) => {
              const active = selectedNode?.id === node.id;
              const isHub = Boolean(node.local || node.id === 1);
              const dispName = getBatteryDisplayName(node.id, node.name, node.bmsName, uk);
              const stateText = node.online
                ? node.bmsConnected
                  ? `${Math.round(node.soc || 0)}%`
                  : uk ? 'без BMS' : 'no BMS'
                : uk ? 'офлайн' : 'offline';

              return (
                <button
                  key={node.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => esp32WifiService.selectNode(node.id)}
                  className={`min-h-[44px] min-w-[96px] max-w-[180px] px-3 py-2 rounded-xl border text-left transition-colors shrink-0 cursor-pointer flex flex-col justify-center ${
                    active
                      ? 'bg-cyan-600 text-white border-cyan-500 shadow-sm'
                      : isDark
                      ? 'bg-slate-900/70 border-slate-700/80 text-slate-200 hover:bg-slate-800'
                      : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <span className="text-xs font-bold leading-tight whitespace-nowrap truncate">
                    #{node.id}{isHub ? (uk ? ' · Хаб' : ' · Hub') : ''} · {dispName}
                  </span>
                  <span
                    className={`text-[11px] tabular-nums leading-tight whitespace-nowrap ${
                      active ? 'text-cyan-50' : ''
                    }`}
                    style={!active ? { color: node.online ? 'var(--accent-emerald)' : 'var(--text-muted)' } : undefined}
                  >
                    {stateText}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {forgetError && (
          <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-200">
            {forgetError}
          </div>
        )}

        {selectedNode && !selectedNode.online && (
          <div
            className="rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{
              borderColor: 'var(--border-card)',
              backgroundColor: 'var(--bg-card-alt)',
              color: 'var(--text-muted)',
            }}
          >
            <span>
              {!selectedNode.local && selectedNode.reserved && !selectedNode.bound ? (
                <>
                  <b className="text-amber-600 dark:text-amber-300">
                    {uk ? 'Зарезервовано без прив’язаної батареї' : 'Reserved without a bound battery'}
                  </b>
                  {' — '}
                  {uk
                    ? 'невідомо, чи її не прив’язано, чи вона зникла.'
                    : 'unknown whether it was never bound or went missing.'}
                  {selectedNode.lastSeenSec < 999999 && (
                    <>
                      {' '}
                      ({uk ? 'остання відома:' : 'last seen:'}{' '}
                      <b style={{ color: 'var(--text-primary)' }}>{formatLastSeen(selectedNode.lastSeenSec, uk)}</b>)
                    </>
                  )}
                </>
              ) : (
                <>
                  {uk ? 'Офлайн, остання відома:' : 'Offline, last seen:'}{' '}
                  <b style={{ color: 'var(--text-primary)' }}>{formatLastSeen(selectedNode.lastSeenSec, uk)}</b>
                </>
              )}
            </span>
            {!selectedNode.local && selectedNode.id >= 2 && (
              confirmForgetId === selectedNode.id ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!esp32WifiService.isDemoMode && !isWifiConnected && isMqttConnected && mqttCloudService.isCmdSubBlocked}
                    title={(!esp32WifiService.isDemoMode && !isWifiConnected && isMqttConnected && mqttCloudService.isCmdSubBlocked) ? mqttCloudService.getCmdSubFailedMessage(uk) : undefined}
                    onClick={() => handleConfirmForget(selectedNode.id)}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {uk ? 'Підтвердити' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmForgetId(null)}
                    className="px-2.5 py-1 rounded-lg border font-semibold cursor-pointer"
                    style={{ borderColor: 'var(--border-card)' }}
                  >
                    {uk ? 'Скасувати' : 'Cancel'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!esp32WifiService.isDemoMode && !isWifiConnected && isMqttConnected && mqttCloudService.isCmdSubBlocked}
                  title={(!esp32WifiService.isDemoMode && !isWifiConnected && isMqttConnected && mqttCloudService.isCmdSubBlocked) ? mqttCloudService.getCmdSubFailedMessage(uk) : undefined}
                  onClick={() => setConfirmForgetId(selectedNode.id)}
                  className="px-2.5 py-1 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{uk ? 'Забути' : 'Forget'}</span>
                </button>
              )
            )}
          </div>
        )}

        {/* Sub-tabs: Overview / Cells */}
        <div
          className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl border ${
            isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-100 border-slate-200'
          }`}
          role="tablist"
          aria-label={uk ? 'Розділ батареї' : 'Battery view'}
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'overview'}
            onClick={() => setSubTab('overview')}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              subTab === 'overview'
                ? isDark
                  ? 'bg-cyan-600/25 text-cyan-300 border border-cyan-500/40'
                  : 'bg-white text-cyan-800 border border-slate-300 shadow-xs'
                : ''
            }`}
            style={subTab !== 'overview' ? { color: 'var(--text-muted)' } : undefined}
          >
            <Battery className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{uk ? 'Огляд' : 'Overview'}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'cells'}
            onClick={() => setSubTab('cells')}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              subTab === 'cells'
                ? isDark
                  ? 'bg-cyan-600/25 text-cyan-300 border border-cyan-500/40'
                  : 'bg-white text-cyan-800 border border-slate-300 shadow-xs'
                : ''
            }`}
            style={subTab !== 'cells' ? { color: 'var(--text-muted)' } : undefined}
          >
            <Grid3X3 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{uk ? 'Комірки' : 'Cells'}</span>
          </button>
        </div>

        {/* Selected battery current limit & breaker settings */}
        {selectedNode && (() => {
          const cfg = currentLimits.getBatteryConfig(selectedNode.id);
          const eff = currentLimits.getEffectiveBatteryLimit(selectedNode.id, selectedNode.current || 0, selectedNode.limitA);
          const ampUnit = uk ? 'А' : 'A';
          return (
            <div
              className="rounded-xl border p-3 space-y-2.5"
              style={{
                borderColor: 'var(--border-card)',
                backgroundColor: 'var(--bg-card-alt)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold" style={{ color: 'var(--text-primary)' }}>
                  {uk
                    ? `Налаштування батареї #${selectedNode.id} · Ліміт струму`
                    : `Battery #${selectedNode.id} settings · Current limit`}
                </span>
                <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {cfg.bmsDischargeLimitA !== null || cfg.bmsChargeLimitA !== null
                    ? uk
                      ? `BMS: розряд ${cfg.bmsDischargeLimitA !== null ? `${formatAmpsValue(cfg.bmsDischargeLimitA)} ${ampUnit}` : '—'} · заряд ${cfg.bmsChargeLimitA !== null ? `${formatAmpsValue(cfg.bmsChargeLimitA)} ${ampUnit}` : '—'}`
                      : `BMS: dsg ${cfg.bmsDischargeLimitA !== null ? `${formatAmpsValue(cfg.bmsDischargeLimitA)} ${ampUnit}` : '—'} · chg ${cfg.bmsChargeLimitA !== null ? `${formatAmpsValue(cfg.bmsChargeLimitA)} ${ampUnit}` : '—'}`
                    : uk
                    ? 'BMS: пороги ще не зчитано'
                    : 'BMS: thresholds not read yet'}
                </span>
              </div>

              {selectedNode.online && selectedNode.bmsConnected && (
                <CurrentLimitBar
                  currentA={eff.absCurrentA}
                  limitA={eff.limitA}
                  source={eff.source}
                />
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-xs">
                  <span style={{ color: 'var(--text-muted)' }}>
                    {uk ? `Автомат батареї #${selectedNode.id}, А` : `Battery #${selectedNode.id} breaker, A`}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    placeholder={uk ? 'Не задано' : 'Not set'}
                    value={cfg.breakerA ?? ''}
                    onChange={(e) => currentLimits.setBatteryBreakerA(selectedNode.id, e.target.value)}
                    className="w-full min-h-[40px] rounded-xl px-3 py-1.5 text-sm font-mono border focus:border-cyan-500 focus:outline-none"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-card)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>

                <label className="flex flex-col gap-1 text-xs">
                  <span style={{ color: 'var(--text-muted)' }}>
                    {uk ? 'Загальний автомат, А' : 'Main breaker, A'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    placeholder={uk ? 'напр. 125' : 'e.g. 125'}
                    value={currentLimits.globalBreakerA ?? ''}
                    onChange={(e) => currentLimits.setGlobalBreakerA(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl px-3 py-1.5 text-sm font-mono border focus:border-cyan-500 focus:outline-none"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-card)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>
              </div>
            </div>
          );
        })()}
      </section>

      {/* Active Sub-view */}
      {subTab === 'overview' ? <Dashboard /> : <CellVoltages />}
    </div>
  );
};
