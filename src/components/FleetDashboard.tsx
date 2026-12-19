import React, { useState, useEffect } from 'react';
import { esp32WifiService, MeshNodeInfo, getNodeWebUrl } from '../lib/esp32WifiService';
import { bleManager } from '../lib/bleManager';
import { firmwareUpdates } from '../lib/firmwareUpdates';
import { langManager, translations } from '../lib/i18n';
import { useEnergySource } from '../lib/useEnergySource';
import { SourceBadge } from './SourceBadge';
import { EnergyFlow } from './EnergyFlow';
import { BatteryIcon } from './BatteryIcon';
import { PowerChart } from './PowerChart';
import { HubOtaStatusBanner } from './HubOtaStatusBanner';
import {
  Zap,
  Activity,
  Thermometer,
  AlertTriangle,
  BatteryCharging,
  Power,
  RefreshCw,
  ShieldAlert,
  ArrowUpCircle,
  ExternalLink,
} from 'lucide-react';

interface FleetDashboardProps {
  onSelectBms: (deviceName: string) => void;
  onOpenConnectModal?: () => void;
  onOpenFirmwareUpdates?: () => void;
}

export const FleetDashboard: React.FC<FleetDashboardProps> = ({
  onSelectBms,
  onOpenConnectModal,
  onOpenFirmwareUpdates,
}) => {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [, setFwTick] = useState(0);

  useEffect(() => {
    return firmwareUpdates.subscribe(() => setFwTick((v) => v + 1));
  }, []);

  const lang = langManager.lang;
  const t = translations[lang].fleetHome;

  const {
    sourceKind,
    nodes,
    activeBatteryCount,
    selectedNodeId,
    selectedNode,
    secondsAgo,
    avgVoltage,
    totalCurrentA,
    totalPowerW,
    aggSoc,
    maxTempC,
    totalRemainingAh,
    totalCapacityAh,
    warnings,
    powerSeries,
    mosfet,
    refreshNow,
  } = useEnergySource();

  const isOffline = sourceKind === 'offline' || sourceKind === 'mqtt_offline';

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    await refreshNow();
    setIsRefreshing(false);
  };

  const handleSelectNode = (node: MeshNodeInfo) => {
    esp32WifiService.selectNode(node.id);
    onSelectBms(node.name);
  };

  const handleToggleCharge = async () => {
    if (!mosfet.canControl || mosfet.busy) return;
    const nextChg = !mosfet.chargeEnabled;
    const msg = nextChg ? t.controls.confirmChargeOn : t.controls.confirmChargeOff;
    if (!window.confirm(msg)) return;
    await mosfet.applyMosfet(nextChg, mosfet.dischargeEnabled);
  };

  const handleToggleDischarge = async () => {
    if (!mosfet.canControl || mosfet.busy) return;
    const nextDsg = !mosfet.dischargeEnabled;
    const msg = nextDsg ? t.controls.confirmDischargeOn : t.controls.confirmDischargeOff;
    if (!window.confirm(msg)) return;
    await mosfet.applyMosfet(mosfet.chargeEnabled, nextDsg);
  };

  const batCountWord =
    activeBatteryCount === 1 ? t.batterySingle : t.batteriesCount;
  const subtitleText =
    secondsAgo !== null
      ? `${activeBatteryCount} ${batCountWord} · ${t.updatedAgo} ${secondsAgo} ${t.secAgo}`
      : `${activeBatteryCount} ${batCountWord} · ${t.waitingData}`;

  const currentDirectionLabel = isOffline
    ? '—'
    : totalCurrentA > 0.3
    ? t.metrics.charging
    : totalCurrentA < -0.3
    ? t.metrics.discharging
    : t.metrics.idle;

  const warningParts: string[] = [];
  if (warnings.noBmsCount > 0) {
    warningParts.push(
      `${t.warnings.noBmsNodes}: ${warnings.noBmsIds.map((id) => `#${id}`).join(', ')}`
    );
  }
  if (warnings.offlineCount > 0) {
    warningParts.push(
      `${t.warnings.offlineNodes}: ${warnings.offlineIds.map((id) => `#${id}`).join(', ')}`
    );
  }
  if (warnings.highTempC !== null) {
    warningParts.push(`${t.warnings.highTemp}: ${warnings.highTempC.toFixed(1)} °C`);
  }
  if (warnings.activeProtections.length > 0) {
    warningParts.push(`${t.warnings.protectionActive}: ${warnings.activeProtections.join(', ')}`);
  }
  const selectedNodeWebUrl = getNodeWebUrl(selectedNode?.ip);

  const tempWarnThreshold = bleManager.thresholds?.tempHigh ?? 45;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* 1. HEADER: Logo + «JBD BMS», «N батарей · оновлено X с тому», SourceBadge */}
      <header className="jbd-card rounded-2xl px-4 py-3.5 sm:px-5 sm:py-4 shadow-lg flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border"
            style={{
              backgroundColor: 'rgba(34, 211, 238, 0.12)',
              borderColor: 'rgba(34, 211, 238, 0.35)',
              color: 'var(--accent-cyan)',
            }}
          >
            <Zap className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2
              className="text-base sm:text-lg font-extrabold tracking-tight leading-tight truncate"
              style={{ color: 'var(--text-primary)' }}
            >
              {t.title}
            </h2>
            <p
              className="text-xs tabular-nums truncate mt-0.5"
              style={{ color: 'var(--text-muted)' }}
            >
              {subtitleText}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <SourceBadge kind={sourceKind} onClick={onOpenConnectModal} />
          {sourceKind === 'wifi' && (
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              aria-label={t.flow.refreshBtn}
              className="p-2 rounded-xl border transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-card-alt)',
                borderColor: 'var(--border-card)',
                color: 'var(--text-primary)',
              }}
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </header>

      {/* Responsive 2-column layout on >=768px (md:) */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* LEFT COLUMN (md: 7 cols): EnergyFlow + 3 Metric Tiles + Warning Banner + Battery Bank */}
        <div className="md:col-span-7 space-y-4 sm:space-y-5">
          {/* 2. ENERGY FLOW DIAGRAM */}
          <EnergyFlow
            soc={aggSoc}
            totalPowerW={totalPowerW}
            totalCurrentA={totalCurrentA}
            remainingAh={totalRemainingAh}
            nominalAh={totalCapacityAh}
            isOffline={isOffline}
          />

          {/* 3. THREE METRIC TILES: Voltage, Current, Max Temperature */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
            {/* Voltage */}
            <div className="jbd-card rounded-2xl p-3 sm:p-4 shadow-md min-w-0">
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <span
                  className="text-[11px] sm:text-xs font-medium truncate"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t.metrics.voltage}
                </span>
                <Zap className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-cyan)' }} />
              </div>
              <div
                className="text-lg sm:text-2xl font-extrabold tabular-nums truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {isOffline || avgVoltage <= 0 ? '—' : `${avgVoltage.toFixed(1)} ${t.metrics.voltUnit}`}
              </div>
            </div>

            {/* Current */}
            <div className="jbd-card rounded-2xl p-3 sm:p-4 shadow-md min-w-0">
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <span
                  className="text-[11px] sm:text-xs font-medium truncate"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t.metrics.current}
                </span>
                <Activity
                  className="w-4 h-4 shrink-0"
                  style={{
                    color:
                      totalCurrentA > 0.3
                        ? 'var(--accent-emerald)'
                        : totalCurrentA < -0.3
                        ? 'var(--accent-cyan)'
                        : 'var(--text-muted)',
                  }}
                />
              </div>
              <div
                className="text-lg sm:text-2xl font-extrabold tabular-nums truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {isOffline ? '—' : `${totalCurrentA >= 0 ? '+' : '−'}${Math.abs(totalCurrentA).toFixed(1)} ${t.metrics.ampUnit}`}
              </div>
              <div
                className="text-[10px] sm:text-[11px] font-medium truncate mt-0.5"
                style={{ color: 'var(--text-muted)' }}
              >
                {currentDirectionLabel}
              </div>
            </div>

            {/* Max Temperature */}
            <div className="jbd-card rounded-2xl p-3 sm:p-4 shadow-md min-w-0">
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <span
                  className="text-[11px] sm:text-xs font-medium truncate"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t.metrics.maxTemp}
                </span>
                <Thermometer
                  className="w-4 h-4 shrink-0"
                  style={{
                    color:
                      maxTempC !== null && maxTempC >= tempWarnThreshold
                        ? 'var(--accent-amber)'
                        : 'var(--accent-emerald)',
                  }}
                />
              </div>
              <div
                className="text-lg sm:text-2xl font-extrabold tabular-nums truncate"
                style={{
                  color:
                    maxTempC !== null && maxTempC >= tempWarnThreshold
                      ? 'var(--accent-amber)'
                      : 'var(--text-primary)',
                }}
              >
                {isOffline || maxTempC === null ? '—' : `${maxTempC.toFixed(1)} °C`}
              </div>
            </div>
          </div>

          {/* 3.5 FIRMWARE UPDATE BANNER (hidden when up to date or dismissed for current version) */}
          {(() => {
            const visibleUpdates = firmwareUpdates.getVisibleBannerUpdates();
            const n = visibleUpdates.length;
            if (n === 0) return null;
            const unitWord =
              lang === 'uk'
                ? n % 10 === 1 && n % 100 !== 11
                  ? t.fwUpdate.deviceOne
                  : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)
                  ? t.fwUpdate.deviceFew
                  : t.fwUpdate.deviceMany
                : n === 1
                ? t.fwUpdate.deviceOne
                : t.fwUpdate.deviceMany;

            return (
              <div
                className="rounded-2xl p-3.5 sm:p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                style={{
                  backgroundColor: 'rgba(34, 211, 238, 0.10)',
                  borderColor: 'rgba(34, 211, 238, 0.45)',
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <ArrowUpCircle
                    className="w-5 h-5 shrink-0"
                    style={{ color: 'var(--accent-cyan)' }}
                  />
                  <span
                    className="text-xs sm:text-sm font-bold leading-snug"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {t.fwUpdate.bannerPrefix} {n} {unitWord}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {onOpenFirmwareUpdates && (
                    <button
                      type="button"
                      onClick={onOpenFirmwareUpdates}
                      className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold transition-colors cursor-pointer"
                    >
                      {t.fwUpdate.viewBtn}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => firmwareUpdates.dismissCurrentUpdates()}
                    className="px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer hover:opacity-80"
                    style={{
                      borderColor: 'var(--border-card)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {t.fwUpdate.laterBtn}
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Live Hub / Node OTA Status Banner */}
          <HubOtaStatusBanner />

          {/* 4. YELLOW WARNING BANNER (hidden when no warnings) */}
          {warnings.hasAny && (
            <div
              role="alert"
              className="rounded-2xl p-3.5 sm:p-4 border flex items-start gap-3"
              style={{
                backgroundColor: 'rgba(251, 191, 36, 0.10)',
                borderColor: 'rgba(251, 191, 36, 0.45)',
              }}
            >
              <AlertTriangle
                className="w-5 h-5 shrink-0 mt-0.5"
                style={{ color: 'var(--accent-amber)' }}
              />
              <div className="text-xs sm:text-sm min-w-0">
                <div className="font-bold" style={{ color: 'var(--accent-amber)' }}>
                  {t.warnings.title}
                </div>
                <div className="mt-0.5 leading-snug" style={{ color: 'var(--text-primary)' }}>
                  {warningParts.join(' · ')}
                </div>
              </div>
            </div>
          )}

          {/* 5. BATTERY BANK (5 per row) */}
          <section className="jbd-card rounded-2xl p-3.5 sm:p-5 shadow-lg">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
              <h3 className="text-sm sm:text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                {t.bank.title}
              </h3>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {t.bank.subtitle}
              </span>
            </div>

            <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5">
              {nodes.slice(0, 10).map((node) => (
                <BatteryIcon
                  key={node.id}
                  node={node}
                  isSelected={selectedNodeId === node.id}
                  onSelect={handleSelectNode}
                  tempWarningThreshold={tempWarnThreshold}
                />
              ))}
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN (md: 5 cols): 24h Power Chart + MOSFET Controls */}
        <div className="md:col-span-5 space-y-4 sm:space-y-5">
          {/* 6. 24H POWER CHART */}
          <PowerChart points={powerSeries} />

          {/* 7. MOSFET CONTROLS */}
          <section className="jbd-card rounded-2xl p-4 sm:p-5 shadow-lg">
            <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm sm:text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                  {t.controls.title}
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  {t.controls.subtitle} ({t.controls.targetNode} #{selectedNodeId}
                  {selectedNode?.name ? ` · ${selectedNode.name}` : ''})
                </p>
              </div>
              {selectedNodeWebUrl && (
                <a
                  href={selectedNodeWebUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors hover:brightness-110 shrink-0"
                  style={{
                    backgroundColor: 'rgba(34, 211, 238, 0.10)',
                    borderColor: 'rgba(34, 211, 238, 0.35)',
                    color: 'var(--accent-cyan)',
                  }}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{selectedNode?.ip}</span>
                </a>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              {/* Charge Switch Card */}
              <button
                type="button"
                role="switch"
                aria-checked={mosfet.chargeEnabled}
                disabled={!mosfet.canControl || mosfet.busy}
                onClick={handleToggleCharge}
                className="p-3.5 sm:p-4 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                style={{
                  backgroundColor: mosfet.chargeEnabled
                    ? 'rgba(52, 211, 153, 0.10)'
                    : 'var(--bg-card-alt)',
                  borderColor: mosfet.chargeEnabled
                    ? 'rgba(52, 211, 153, 0.50)'
                    : 'var(--border-card)',
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center"
                    style={{
                      backgroundColor: mosfet.chargeEnabled
                        ? 'rgba(52, 211, 153, 0.18)'
                        : 'rgba(141, 162, 189, 0.12)',
                      color: mosfet.chargeEnabled ? 'var(--accent-emerald)' : 'var(--text-muted)',
                    }}
                  >
                    <BatteryCharging className="w-5 h-5" />
                  </div>
                  <span
                    className="w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0"
                    style={{
                      backgroundColor: mosfet.chargeEnabled ? '#34d399' : '#334155',
                      justifyContent: mosfet.chargeEnabled ? 'flex-end' : 'flex-start',
                    }}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
                  </span>
                </div>
                <div className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                  {t.controls.chargeTitle}
                </div>
                <div
                  className="text-xs font-semibold mt-0.5"
                  style={{
                    color: mosfet.chargeEnabled ? 'var(--accent-emerald)' : 'var(--text-muted)',
                  }}
                >
                  {mosfet.chargeEnabled ? t.controls.enabled : t.controls.disabled}
                </div>
              </button>

              {/* Discharge Switch Card */}
              <button
                type="button"
                role="switch"
                aria-checked={mosfet.dischargeEnabled}
                disabled={!mosfet.canControl || mosfet.busy}
                onClick={handleToggleDischarge}
                className="p-3.5 sm:p-4 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                style={{
                  backgroundColor: mosfet.dischargeEnabled
                    ? 'rgba(34, 211, 238, 0.10)'
                    : 'var(--bg-card-alt)',
                  borderColor: mosfet.dischargeEnabled
                    ? 'rgba(34, 211, 238, 0.50)'
                    : 'var(--border-card)',
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center"
                    style={{
                      backgroundColor: mosfet.dischargeEnabled
                        ? 'rgba(34, 211, 238, 0.18)'
                        : 'rgba(141, 162, 189, 0.12)',
                      color: mosfet.dischargeEnabled ? 'var(--accent-cyan)' : 'var(--text-muted)',
                    }}
                  >
                    <Power className="w-5 h-5" />
                  </div>
                  <span
                    className="w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0"
                    style={{
                      backgroundColor: mosfet.dischargeEnabled ? '#22d3ee' : '#334155',
                      justifyContent: mosfet.dischargeEnabled ? 'flex-end' : 'flex-start',
                    }}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
                  </span>
                </div>
                <div className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                  {t.controls.dischargeTitle}
                </div>
                <div
                  className="text-xs font-semibold mt-0.5"
                  style={{
                    color: mosfet.dischargeEnabled ? 'var(--accent-cyan)' : 'var(--text-muted)',
                  }}
                >
                  {mosfet.dischargeEnabled ? t.controls.enabled : t.controls.disabled}
                </div>
              </button>
            </div>

            {!mosfet.canControl && mosfet.disabledReason && (
              <div
                className="mt-3 rounded-xl p-2.5 text-xs flex items-start gap-2 border"
                style={{
                  backgroundColor: 'var(--bg-card-alt)',
                  borderColor: 'var(--border-card)',
                  color: 'var(--text-muted)',
                }}
              >
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent-amber)' }} />
                <span>{mosfet.disabledReason}</span>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
