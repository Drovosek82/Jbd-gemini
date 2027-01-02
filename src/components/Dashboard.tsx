import React, { useState, useEffect } from 'react';
import { bleManager } from '../lib/bleManager';
import {
  esp32WifiService,
  getNodeWebUrl,
  isNodeVisibleInFleet,
  getBatteryDisplayName,
  getBatterySubtitle,
} from '../lib/esp32WifiService';
import { mqttCloudService } from '../lib/mqttCloudService';
import { currentLimits } from '../lib/currentLimits';
import { langManager, translations } from '../lib/i18n';
import {
  getBatteryChemKey,
  getChemSourceLabel,
  getManualBatteryChemistry,
  resolveCellChemistry,
} from '../lib/batteryChemistry';
import { RuntimeEstimator } from './RuntimeEstimator';
import { CurrentLimitBar } from './CurrentLimitBar';
import { HubOtaStatusBanner } from './HubOtaStatusBanner';
import { InfoTip } from './InfoTip';
import {
  Zap,
  Battery,
  ShieldCheck,
  AlertOctagon,
  Thermometer,
  Activity,
  Layers,
  Power,
  ArrowUpRight,
  ArrowDownRight,
  RefreshCw,
  Clock,
  Radio,
  ExternalLink,
  BluetoothOff,
  AlertTriangle,
  X,
} from 'lucide-react';
import {
  decodeProtectionCausesText,
  formatMqttMosfetError,
  protectionToBitmask,
} from '../lib/useEnergySource';

export const Dashboard: React.FC = () => {
  const [, setTick] = useState(0);
  const [toggleLoading, setToggleLoading] = useState(false);
  const [pendingMosWhich, setPendingMosWhich] = useState<'chg' | 'dsg' | null>(null);
  const [mosError, setMosError] = useState<string | null>(null);

  useEffect(() => {
    const unsubBle = bleManager.subscribe(() => setTick((t) => t + 1));
    const unsubWifi = esp32WifiService.subscribe(() => setTick((t) => t + 1));
    const unsubMqtt = mqttCloudService.subscribe(() => setTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    const unsubLim = currentLimits.subscribe(() => setTick((t) => t + 1));
    const timer = window.setInterval(() => setTick((t) => t + 1), 5000);
    return () => {
      unsubBle();
      unsubWifi();
      unsubMqtt();
      unsubLang();
      unsubLim();
      window.clearInterval(timer);
    };
  }, []);

  const bms = bleManager.bmsData;
  const lang = langManager.lang;
  const t = translations[lang].dashboardPage;
  const tAgg = translations[lang].dashboardAgg;
  const tDemo = translations[lang].demo;
  const isCharging = bms.current > 0.1;
  const isDischarging = bms.current < -0.1;

  const isMqttHubOffline =
    mqttCloudService.connectionState === 'connected' &&
    !esp32WifiService.isDemoMode &&
    !mqttCloudService.isHubOnline;

  const isHubBacked =
    !esp32WifiService.isDemoMode &&
    (esp32WifiService.isConnected() || mqttCloudService.connectionState === 'connected');

  // Aggregate metrics across all known & bound batteries in the mesh
  const knownNodes = esp32WifiService.nodesList.filter((n) => isNodeVisibleInFleet(n, isHubBacked));
  const onlineNodes = isMqttHubOffline
    ? []
    : knownNodes.filter((n) => n.online);
  const connectedOnlineNodes = onlineNodes.filter((n) => n.bmsConnected);
  const rawSelectedNode =
    knownNodes.find((n) => n.id === esp32WifiService.selectedNodeId) || knownNodes[0];
  const selectedNode = rawSelectedNode && isMqttHubOffline ? { ...rawSelectedNode, online: false } : rawSelectedNode;
  const selectedNodeIp =
    selectedNode?.ip || (selectedNode?.local || selectedNode?.id === 1 ? esp32WifiService.getHubWebIp() : '');
  const selectedNodeWebUrl = getNodeWebUrl(selectedNodeIp);
  const selectedNoBms = Boolean(selectedNode?.online && !selectedNode.bmsConnected);
  const hasAggregated = onlineNodes.length > 0;
  const isDemoFleet = esp32WifiService.isDemoMode;

  const aggTotalCap = connectedOnlineNodes.reduce((sum, n) => sum + (n.capacityTotal || 0), 0);
  const aggRemCap = connectedOnlineNodes.reduce((sum, n) => sum + (n.capacityRemaining || 0), 0);
  const aggSoc = aggTotalCap > 0 ? Math.round((aggRemCap / aggTotalCap) * 100) : 0;
  const aggCurrent = connectedOnlineNodes.reduce((sum, n) => sum + (n.current || 0), 0);
  const aggPower = connectedOnlineNodes.reduce((sum, n) => sum + (n.power || 0), 0);
  const aggVoltages = connectedOnlineNodes.map((n) => n.voltage).filter((v) => v > 0);
  const aggAvgVoltage = aggVoltages.length > 0
    ? aggVoltages.reduce((a, b) => a + b, 0) / aggVoltages.length
    : 0;
  const aggMinPackV = aggVoltages.length > 0 ? Math.min(...aggVoltages) : 0;
  const aggMaxPackV = aggVoltages.length > 0 ? Math.max(...aggVoltages) : 0;

  let aggMaxDeltaMv = 0;
  let aggMaxCell = { v: 0, nodeId: 0 };
  let aggMinCell = { v: Infinity, nodeId: 0 };
  const allTemps: number[] = [];

  for (const node of connectedOnlineNodes) {
    if (node.cellVoltages && node.cellVoltages.length > 0) {
      const nMax = Math.max(...node.cellVoltages);
      const nMin = Math.min(...node.cellVoltages);
      const deltaMv = Math.round((nMax - nMin) * 1000);
      if (deltaMv > aggMaxDeltaMv) aggMaxDeltaMv = deltaMv;
      if (nMax > aggMaxCell.v) aggMaxCell = { v: nMax, nodeId: node.id };
      if (nMin < aggMinCell.v) aggMinCell = { v: nMin, nodeId: node.id };
    }
    if (node.temperatures && node.temperatures.length > 0) {
      allTemps.push(...node.temperatures.filter((v) => v > -100 && v < 140));
    }
  }
  const aggAvgTemp = allTemps.length > 0
    ? allTemps.reduce((a, b) => a + b, 0) / allTemps.length
    : 0;
  const aggMaxTemp = allTemps.length > 0 ? Math.max(...allTemps) : 0;
  const aggIsCharging = aggCurrent > 0.1;
  const aggIsDischarging = aggCurrent < -0.1;

  const isDirectBle = bleManager.connectionState === 'connected' && !bleManager.isSimulationMode;
  const activeBatteryKey = getBatteryChemKey({
    isDirectBle,
    hardwareName: bms.hardwareName,
    hubId: mqttCloudService.selectedHubId,
    nodeId: esp32WifiService.selectedNodeId,
    boundMac: selectedNode?.boundMac,
    mac: selectedNode?.mac,
  });
  const resolvedChem = resolveCellChemistry({
    manualChem: getManualBatteryChemistry(activeBatteryKey),
    eepromChem: bms.chem || selectedNode?.chem,
    covpMv:
      bms.covpMv ||
      selectedNode?.covpMv ||
      (isDirectBle && bleManager.hasLoadedEeprom && bleManager.parameters.covp > 0
        ? bleManager.parameters.covp
        : undefined),
    cuvpMv:
      bms.cuvpMv ||
      selectedNode?.cuvpMv ||
      (isDirectBle && bleManager.hasLoadedEeprom && bleManager.parameters.cuvp > 0
        ? bleManager.parameters.cuvp
        : undefined),
    cellVoltages: bms.cells.map((c) => c.voltage),
  });

  // Compute SOC color
  const getSocColor = (soc: number) => {
    if (soc > 50) return 'text-emerald-400 stroke-emerald-500 bg-emerald-500/10 border-emerald-500/30';
    if (soc > 20) return 'text-amber-400 stroke-amber-500 bg-amber-500/10 border-amber-500/30';
    return 'text-rose-400 stroke-rose-500 bg-rose-500/10 border-rose-500/30';
  };

  // Quick time estimate text (suppressed when battery chemistry is unknown)
  let quickTimeEstimateStr = '';
  if (!resolvedChem.isUnknown && isDischarging && Math.abs(bms.current) > 0.1) {
    const hours = bms.remainingCapacity / Math.abs(bms.current);
    const totalMins = Math.floor(hours * 60);
    const h = Math.floor(totalMins / 60);
    const m = totalMins % 60;
    quickTimeEstimateStr =
      h > 0
        ? `~${h}${t.hShort} ${m}${t.mShort} ${t.toEmptyPrefix}`
        : `~${m}${t.mShort} ${t.toEmptyPrefix}`;
  } else if (!resolvedChem.isUnknown && isCharging && bms.current > 0.1) {
    const missing = Math.max(0, bms.nominalCapacity - bms.remainingCapacity);
    const hours = (missing / bms.current) * 1.05;
    const totalMins = Math.floor(hours * 60);
    const h = Math.floor(totalMins / 60);
    const m = totalMins % 60;
    quickTimeEstimateStr =
      h > 0
        ? `~${h}${t.hShort} ${m}${t.mShort} ${t.toFullPrefix}`
        : `~${m}${t.mShort} ${t.toFullPrefix}`;
  }

  const uk = lang === 'uk';
  const activeMosfetNodeId =
    isDirectBle && !esp32WifiService.isConnected() && mqttCloudService.connectionState !== 'connected'
      ? 1
      : (selectedNode?.id || esp32WifiService.selectedNodeId || 1);
  const activeMosfetName = selectedNode
    ? getBatteryDisplayName(selectedNode.id, selectedNode.name, selectedNode.bmsName, uk)
    : getBatteryDisplayName(activeMosfetNodeId, bms.hardwareName, undefined, uk);

  const isMqttMosfetRoute =
    !bleManager.isSimulationMode &&
    !esp32WifiService.isConnected() &&
    bleManager.connectionState !== 'connected' &&
    mqttCloudService.connectionState === 'connected';

  const isLocalDirectRoute =
    bleManager.isSimulationMode ||
    esp32WifiService.isConnected() ||
    bleManager.connectionState === 'connected';

  let mosfetControlDisabled = false;
  let mosfetDisabledReason = '';
  if (isMqttMosfetRoute) {
    if (mqttCloudService.legacyOnlyDetected) {
      mosfetControlDisabled = true;
      mosfetDisabledReason = mqttCloudService.getLegacyMqttMessage(uk);
    } else if (isMqttHubOffline || (selectedNode && !selectedNode.online)) {
      mosfetControlDisabled = true;
      mosfetDisabledReason = translations[lang].fleetHome.controls.disabledOffline;
    } else if (mqttCloudService.ctrlState !== 'connected' || !mqttCloudService.allowMosfet) {
      mosfetControlDisabled = true;
      mosfetDisabledReason = translations[lang].fleetHome.controls.disabledMqtt;
    }
  } else if (!isLocalDirectRoute) {
    mosfetControlDisabled = true;
    mosfetDisabledReason = translations[lang].fleetHome.controls.disabledOffline;
  }

  const tCtrl = translations[lang].fleetHome.controls;
  const hasNodeFet = Boolean(
    rawSelectedNode && rawSelectedNode.fetStatus !== undefined && Number.isFinite(rawSelectedNode.fetStatus)
  );
  const useNodeFet = !bleManager.isSimulationMode && (isMqttMosfetRoute || esp32WifiService.isConnected());
  const actualChargeOn = useNodeFet
    ? (hasNodeFet ? (rawSelectedNode!.fetStatus! & 0x01) !== 0 : false)
    : bms.chargeMosEnabled;
  const actualDischargeOn = useNodeFet
    ? (hasNodeFet ? (rawSelectedNode!.fetStatus! & 0x02) !== 0 : false)
    : bms.dischargeMosEnabled;

  const fetKnown = bleManager.isSimulationMode
    ? true
    : useNodeFet
    ? Boolean(hasNodeFet && rawSelectedNode?.online)
    : bms.fetStatusKnown !== false;

  const fetAgeSec = (() => {
    if (bleManager.isSimulationMode) return 0;
    if (useNodeFet) {
      const nodeAge =
        typeof rawSelectedNode?.lastSeenSec === 'number' && rawSelectedNode.lastSeenSec < 9999
          ? rawSelectedNode.lastSeenSec
          : 0;
      const srcAge = isMqttMosfetRoute && mqttCloudService.lastUpdateMs > 0
        ? Math.max(0, Math.floor((Date.now() - mqttCloudService.lastUpdateMs) / 1000))
        : 0;
      return Math.max(nodeAge, srcAge);
    }
    const ts = bms.fetUpdatedAtMs && bms.fetUpdatedAtMs > 0
      ? bms.fetUpdatedAtMs
      : bms.lastUpdated instanceof Date
      ? bms.lastUpdated.getTime()
      : 0;
    return ts > 0 ? Math.max(0, Math.floor((Date.now() - ts) / 1000)) : 9999;
  })();
  const fetIsStale = !fetKnown || fetAgeSec > 10;

  const fetMismatchDetails: string[] = [];
  if (useNodeFet && hasNodeFet && rawSelectedNode?.online && bms.fetStatusKnown !== false && (bms.fetUpdatedAtMs ?? 0) > 0) {
    const nodeChg = (rawSelectedNode!.fetStatus! & 0x01) !== 0;
    const nodeDsg = (rawSelectedNode!.fetStatus! & 0x02) !== 0;
    const fmt = (on: boolean) => (on ? tCtrl.onWord : tCtrl.offWord);
    if (nodeChg !== bms.chargeMosEnabled) {
      fetMismatchDetails.push(
        tCtrl.mismatchDetail
          .replace('{label}', tCtrl.chargeShort)
          .replace('{ui}', fmt(bms.chargeMosEnabled))
          .replace('{bms}', fmt(nodeChg))
      );
    }
    if (nodeDsg !== bms.dischargeMosEnabled) {
      fetMismatchDetails.push(
        tCtrl.mismatchDetail
          .replace('{label}', tCtrl.dischargeShort)
          .replace('{ui}', fmt(bms.dischargeMosEnabled))
          .replace('{bms}', fmt(nodeDsg))
      );
    }
  }

  const fmtFetState = (on: boolean) => {
    if (!fetKnown) return tCtrl.statusUnknown;
    if (fetIsStale) return tCtrl.statusStale;
    return on ? tCtrl.onWord : tCtrl.offWord;
  };

  const handleMosfetSwitch = async (nextChg: boolean, nextDsg: boolean, which: 'chg' | 'dsg') => {
    if (mosfetControlDisabled) {
      if (mosfetDisabledReason) setMosError(mosfetDisabledReason);
      return;
    }
    const targetPrefix = uk
      ? `Батарея #${activeMosfetNodeId} (${activeMosfetName})`
      : `Battery #${activeMosfetNodeId} (${activeMosfetName})`;
    const currentLine = `${tCtrl.currentStateLabel}: ${tCtrl.chargeShort} — ${fmtFetState(actualChargeOn)}, ${tCtrl.dischargeShort} — ${fmtFetState(actualDischargeOn)}.`;
    const confirmMsg =
      which === 'chg'
        ? nextChg
          ? `${targetPrefix}\n${currentLine}\n\n${tCtrl.confirmChargeOn}`
          : `${targetPrefix}\n${currentLine}\n\n${tCtrl.confirmChargeOff}`
        : nextDsg
          ? `${targetPrefix}\n${currentLine}\n\n${tCtrl.confirmDischargeOn}`
          : `${targetPrefix}\n${currentLine}\n\n${tCtrl.confirmDischargeOff}`;
    if (!window.confirm(confirmMsg)) return;

    setToggleLoading(true);
    setPendingMosWhich(which);
    try {
      if (isMqttMosfetRoute) {
        if (!mqttCloudService.allowMosfet || mqttCloudService.ctrlState !== 'connected') {
          setMosError(tCtrl.disabledMqtt);
          return;
        }
        const mask = (!nextChg ? 0x01 : 0x00) | (!nextDsg ? 0x02 : 0x00);
        const res = await mqttCloudService.sendMosfetCommand(activeMosfetNodeId, mask);
        if (!res.ok || !res.verified) {
          setMosError(formatMqttMosfetError(res.error, uk));
        } else {
          setMosError(null);
        }
      } else {
        await bleManager.setMosfetState(nextChg, nextDsg);
        setMosError(null);
      }
    } catch (e: any) {
      setMosError(e?.message || (uk ? 'Не вдалося перемкнути MOSFET' : 'Failed to switch MOSFET'));
    } finally {
      setToggleLoading(false);
      setPendingMosWhich(null);
    }
  };

  const handleToggleChargeMos = async () => {
    await handleMosfetSwitch(!actualChargeOn, actualDischargeOn, 'chg');
  };

  const handleToggleDischargeMos = async () => {
    await handleMosfetSwitch(actualChargeOn, !actualDischargeOn, 'dsg');
  };

  const protMask =
    rawSelectedNode && rawSelectedNode.protectionStatus !== undefined
      ? rawSelectedNode.protectionStatus
      : protectionToBitmask(bms.protection);
  const chargeMosReason = fetKnown && !actualChargeOn
    ? decodeProtectionCausesText(protMask, 'chg', lang === 'uk')
    : '';
  const dischargeMosReason = !bms.dischargeMosEnabled
    ? decodeProtectionCausesText(protMask, 'dsg', lang === 'uk')
    : '';

  const protectionList = [
    { key: 'cellOverVoltage', label: t.protections.cellOverVoltage },
    { key: 'cellUnderVoltage', label: t.protections.cellUnderVoltage },
    { key: 'packOverVoltage', label: t.protections.packOverVoltage },
    { key: 'packUnderVoltage', label: t.protections.packUnderVoltage },
    { key: 'chargeOverTemp', label: t.protections.chargeOverTemp },
    { key: 'chargeUnderTemp', label: t.protections.chargeUnderTemp },
    { key: 'dischargeOverTemp', label: t.protections.dischargeOverTemp },
    { key: 'dischargeUnderTemp', label: t.protections.dischargeUnderTemp },
    { key: 'chargeOverCurrent', label: t.protections.chargeOverCurrent },
    { key: 'dischargeOverCurrent', label: t.protections.dischargeOverCurrent },
    { key: 'shortCircuit', label: t.protections.shortCircuit },
    { key: 'icError', label: t.protections.icError },
  ];

  const activeProtections = protectionList.filter(
    (item) => (bms.protection as any)?.[item.key]
  );

  return (
    <div className="space-y-6">
      {/* Aggregated All-Batteries Summary */}
      {hasAggregated && (
        <section className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
                <Radio className={`w-5 h-5 ${isDemoFleet ? 'text-amber-400' : 'text-cyan-400'}`} />
                <span>{tAgg.title}</span>
                {isDemoFleet && (
                  <span className="px-2 py-0.5 text-[10px] font-bold uppercase rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    {tDemo.badge}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">{tAgg.subtitle}</p>
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono font-bold text-emerald-400 shrink-0">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>
                {onlineNodes.length}/{knownNodes.length} {tAgg.onlineBadge}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {/* Total SOC */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-400 mb-1">{tAgg.totalSoc}</div>
              <div className="text-2xl font-extrabold font-mono text-white">{aggSoc}%</div>
              <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden mt-2">
                <div
                  className={`h-full rounded-full ${
                    aggSoc > 50 ? 'bg-emerald-500' : aggSoc > 20 ? 'bg-amber-500' : 'bg-rose-500'
                  }`}
                  style={{ width: `${Math.min(100, aggSoc)}%` }}
                />
              </div>
            </div>

            {/* Total Capacity */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-400 mb-1">{tAgg.totalCapacity}</div>
              <div className="text-xl font-extrabold font-mono text-cyan-300">
                {aggRemCap.toFixed(1)} <span className="text-xs font-normal text-slate-400">Ah</span>
              </div>
              <div className="text-[10px] text-slate-500 font-mono mt-1">
                / {aggTotalCap.toFixed(0)} Ah
              </div>
            </div>

            {/* Total Power */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-400 mb-1">{tAgg.totalPower}</div>
              <div className="text-xl font-extrabold font-mono text-white">
                {Math.abs(aggPower) >= 1000
                  ? `${(aggPower / 1000).toFixed(2)}`
                  : `${aggPower.toFixed(0)}`}{' '}
                <span className="text-xs font-normal text-slate-400">
                  {Math.abs(aggPower) >= 1000 ? 'kW' : 'W'}
                </span>
              </div>
              <div className="text-[10px] text-slate-400 mt-1">
                {aggIsCharging ? tAgg.charging : aggIsDischarging ? tAgg.discharging : tAgg.idle}
              </div>
            </div>

            {/* Total Current */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-400 mb-1">{tAgg.totalCurrent}</div>
              <div
                className={`text-xl font-extrabold font-mono ${
                  aggIsCharging ? 'text-emerald-400' : aggIsDischarging ? 'text-amber-400' : 'text-white'
                }`}
              >
                {aggCurrent > 0 ? `+${aggCurrent.toFixed(1)}` : aggCurrent.toFixed(1)}{' '}
                <span className="text-xs font-normal text-slate-400">A</span>
              </div>
              <div className="text-[10px] text-slate-500 mt-1">
                {onlineNodes.length} BMS Σ
              </div>
              {(() => {
                const aggAbs = connectedOnlineNodes.reduce((sum, n) => sum + Math.abs(n.current || 0), 0);
                const tot = currentLimits.getTotalCurrentStatus(aggAbs, esp32WifiService.breakerTotalA);
                return (
                  <CurrentLimitBar
                    currentA={tot.totalAbsCurrentA}
                    limitA={tot.limitA}
                    prefix={lang === 'uk' ? 'Сума:' : 'Total:'}
                    source={tot.limitA !== null ? 'global_breaker' : null}
                    compact
                    forceDark
                    className="mt-2"
                  />
                );
              })()}
            </div>

            {/* Avg Voltage */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-400 mb-1">{tAgg.avgVoltage}</div>
              <div className="text-xl font-extrabold font-mono text-white">
                {aggAvgVoltage.toFixed(2)} <span className="text-xs font-normal text-slate-400">V</span>
              </div>
              <div className="text-[10px] text-slate-500 font-mono mt-1">
                {aggMinPackV.toFixed(1)}–{aggMaxPackV.toFixed(1)} V
              </div>
            </div>

            {/* Max Delta & Temps */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-400 mb-1">{tAgg.maxDelta}</div>
              <div
                className={`text-xl font-extrabold font-mono ${
                  aggMaxDeltaMv <= 15
                    ? 'text-emerald-400'
                    : aggMaxDeltaMv <= 40
                    ? 'text-amber-400'
                    : 'text-rose-400'
                }`}
              >
                {aggMaxDeltaMv} <span className="text-xs font-normal text-slate-400">mV</span>
              </div>
              <div className="text-[10px] text-slate-500 font-mono mt-1 truncate">
                {allTemps.length > 0
                  ? `${aggAvgTemp.toFixed(1)} / ${aggMaxTemp.toFixed(1)}°C`
                  : aggMinCell.v < Infinity
                  ? `#${aggMinCell.nodeId}–#${aggMaxCell.nodeId}`
                  : '—'}
              </div>
            </div>
          </div>

          {/* Clickable Online Batteries Strip */}
          <div className="space-y-2">
            <div className="text-[11px] text-slate-400">{tAgg.clickToSelect}</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {onlineNodes.map((node) => {
                const isSelected = esp32WifiService.selectedNodeId === node.id;
                const noBms = !node.bmsConnected;
                return (
                  <button
                    key={node.id}
                    onClick={() => esp32WifiService.selectNode(node.id)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? noBms
                          ? 'bg-amber-500/15 border-amber-500/70 ring-1 ring-amber-500/40'
                          : 'bg-cyan-500/15 border-cyan-500/60 ring-1 ring-cyan-500/40'
                        : noBms
                        ? 'bg-amber-500/10 border-amber-500/40 hover:border-amber-400/70'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-xs mb-1">
                      <span className="font-bold text-white truncate">#{node.id}</span>
                      {noBms ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-[10px] text-amber-400 shrink-0">
                          <BluetoothOff className="w-3 h-3" />
                          {tAgg.noBmsBadge}
                        </span>
                      ) : (
                        <span className="font-mono font-bold text-emerald-400">{node.soc}%</span>
                      )}
                    </div>
                    {noBms ? (
                      <div className="text-[10px] text-amber-300/80 mt-0.5 truncate">
                        {node.ip || 'BLE —'}
                      </div>
                    ) : (
                      <>
                        <div className="text-[11px] font-mono text-slate-300">
                          {node.voltage.toFixed(2)}V • {node.current > 0 ? `+${node.current.toFixed(1)}` : node.current.toFixed(1)}A
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                          {node.power > 0 ? `+${node.power.toFixed(0)}` : node.power.toFixed(0)}W • {node.capacityRemaining.toFixed(0)}/{node.capacityTotal}Ah
                        </div>
                        {(() => {
                          const eff = currentLimits.getEffectiveBatteryLimit(node.id, node.current || 0, node.limitA);
                          return (
                            <CurrentLimitBar
                              currentA={eff.absCurrentA}
                              limitA={eff.limitA}
                              source={eff.source}
                              compact
                              forceDark
                              className="mt-1.5"
                            />
                          );
                        })()}
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {(hasAggregated || selectedNode?.online) && (
        <div className="space-y-2.5 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <h3 className="text-sm font-bold text-slate-300 flex items-center gap-2 min-w-0">
              <Battery className="w-4 h-4 text-cyan-400 shrink-0" />
              <div className="min-w-0">
                <span className="block truncate">
                  {tAgg.selectedBatteryHeader}:{' '}
                  <span className="font-mono text-white">
                    {getBatteryDisplayName(
                      esp32WifiService.selectedNodeId,
                      selectedNode?.name,
                      selectedNode?.bmsName || bms.hardwareName,
                      lang === 'uk'
                    )}
                  </span>
                </span>
                {getBatterySubtitle(
                  esp32WifiService.selectedNodeId,
                  selectedNode?.name,
                  selectedNode?.bmsName || bms.hardwareName,
                  lang === 'uk'
                ) && (
                  <span className="block text-[11px] font-normal text-slate-400 truncate">
                    {getBatterySubtitle(
                      esp32WifiService.selectedNodeId,
                      selectedNode?.name,
                      selectedNode?.bmsName || bms.hardwareName,
                      lang === 'uk'
                    )}
                  </span>
                )}
              </div>
            </h3>

            {selectedNodeWebUrl ? (
              <a
                href={selectedNodeWebUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-semibold transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>
                  {tAgg.openNodeWeb} ({selectedNodeIp})
                </span>
              </a>
            ) : (
              selectedNode?.online &&
              !isDemoFleet && (
                <span className="text-[11px] text-slate-400">
                  {tAgg.nodeIpMissing}
                </span>
              )
            )}
          </div>

          {selectedNoBms && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-300 text-xs sm:text-sm"
            >
              <BluetoothOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span className="font-medium leading-snug">{tAgg.noBmsBanner}</span>
            </div>
          )}

          <HubOtaStatusBanner filterNodeId={esp32WifiService.selectedNodeId} />
        </div>
      )}

      {/* Top Banner & Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* SOC Ring Gauge */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 flex flex-col items-center justify-center relative overflow-hidden shadow-xl">
          <div className="text-xs uppercase tracking-wider text-slate-400 font-medium mb-3 inline-flex items-center gap-1.5">
            <span>{t.socTitle}</span>
            <InfoTip term="soc" />
          </div>

          <div className="relative w-44 h-44 flex items-center justify-center">
            <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
              {/* Track */}
              <circle
                cx="50"
                cy="50"
                r="42"
                className="stroke-slate-800"
                strokeWidth="9"
                fill="transparent"
              />
              {/* Progress */}
              <circle
                cx="50"
                cy="50"
                r="42"
                className={`transition-all duration-700 ease-out ${getSocColor(bms.soc).split(' ')[1]}`}
                strokeWidth="9"
                strokeDasharray={263.89}
                strokeDashoffset={263.89 - (263.89 * bms.soc) / 100}
                strokeLinecap="round"
                fill="transparent"
              />
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <div className="flex items-baseline space-x-1">
                <span className="text-4xl font-extrabold text-white tracking-tight">{bms.soc}</span>
                <span className="text-lg font-semibold text-slate-400">%</span>
              </div>
              <div className="flex items-center space-x-1 mt-1 text-xs font-medium">
                {isCharging ? (
                  <span className="text-emerald-400 flex items-center">
                    <ArrowUpRight className="w-3.5 h-3.5 mr-0.5" /> {t.charging}
                  </span>
                ) : isDischarging ? (
                  <span className="text-amber-400 flex items-center">
                    <ArrowDownRight className="w-3.5 h-3.5 mr-0.5" /> {t.discharging}
                  </span>
                ) : (
                  <span className="text-slate-400">{t.idle}</span>
                )}
              </div>
              {quickTimeEstimateStr && (
                <div className="mt-1.5 px-2 py-0.5 rounded-md bg-slate-950/80 border border-slate-800 text-[11px] font-mono text-cyan-300 font-semibold flex items-center space-x-1">
                  <Clock className="w-3 h-3 text-cyan-400" />
                  <span>{quickTimeEstimateStr}</span>
                </div>
              )}
            </div>
          </div>

          {/* Remaining Capacity bar */}
          <div className="w-full mt-4 bg-slate-950/60 rounded-xl p-3 border border-slate-800/80 space-y-2">
            <div>
              <div className="flex justify-between text-xs text-slate-400 mb-1">
                <span>{t.remainingCapacity}</span>
                <span className="text-slate-200 font-mono font-semibold">
                  {bms.remainingCapacity.toFixed(1)} / {bms.nominalCapacity.toFixed(0)} Ah
                </span>
              </div>
              <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-cyan-500 h-full rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(100, (bms.remainingCapacity / (bms.nominalCapacity || 1)) * 100)}%` }}
                ></div>
              </div>
            </div>
            {(bms.cellCount > 0 || !resolvedChem.isUnknown) && (
              <div
                className={`text-[11px] rounded-lg px-2.5 py-1.5 border ${
                  resolvedChem.isUnknown
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                    : 'bg-slate-900/80 border-slate-800 text-slate-300'
                }`}
              >
                {resolvedChem.isUnknown ? (
                  <>
                    <div className="font-semibold">
                      {lang === 'uk' ? 'Хімія: невизначена' : 'Chemistry: unknown'}
                    </div>
                    <div className="text-[10px] text-amber-200/80 mt-0.5">
                      {lang === 'uk'
                        ? 'Прочитайте EEPROM або виберіть тип вручну'
                        : 'Read EEPROM or choose chemistry manually'}
                    </div>
                  </>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">{lang === 'uk' ? 'Хімія:' : 'Chemistry:'}</span>
                    <span className="font-semibold text-cyan-300">
                      {resolvedChem.label}{' '}
                      <span className="font-normal text-slate-400">
                        ({getChemSourceLabel(resolvedChem.source, lang)})
                      </span>
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Primary Metrics Grid */}
        <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-3 gap-4">
          {/* Total Voltage */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>{t.totalVoltage}</span>
              <Zap className="w-4 h-4 text-cyan-400" />
            </div>
            <div className="my-2">
              <div className="text-2xl sm:text-3xl font-extrabold text-white font-mono tracking-tight">
                {bms.totalVoltage.toFixed(2)} <span className="text-sm font-normal text-slate-400">{t.voltUnit}</span>
              </div>
            </div>
            <div className="text-xs text-slate-400 flex justify-between pt-1 border-t border-slate-800/80">
              <span>{t.cellAvg}</span>
              <span className="text-slate-300 font-mono">
                {(bms.totalVoltage / (bms.cellCount || 1)).toFixed(3)} V
              </span>
            </div>
          </div>

          {/* Current */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>{t.batteryCurrent}</span>
              <Activity
                className={`w-4 h-4 ${
                  isCharging ? 'text-emerald-400' : isDischarging ? 'text-amber-400' : 'text-slate-400'
                }`}
              />
            </div>
            <div className="my-2">
              <div
                className={`text-2xl sm:text-3xl font-extrabold font-mono tracking-tight ${
                  isCharging ? 'text-emerald-400' : isDischarging ? 'text-amber-400' : 'text-white'
                }`}
              >
                {bms.current > 0 ? `+${bms.current.toFixed(1)}` : bms.current.toFixed(1)}{' '}
                <span className="text-sm font-normal text-slate-400">{t.ampUnit}</span>
              </div>
            </div>
            <div className="space-y-2 pt-1 border-t border-slate-800/80">
              <div className="text-xs text-slate-400 flex justify-between">
                <span>{t.direction}</span>
                <span className="text-slate-300">
                  {isCharging ? t.chargingFull : isDischarging ? t.dischargingFull : t.noCurrent}
                </span>
              </div>
              {(() => {
                const eff = currentLimits.getEffectiveBatteryLimit(esp32WifiService.selectedNodeId, bms.current || 0, selectedNode?.limitA);
                return (
                  <CurrentLimitBar
                    currentA={eff.absCurrentA}
                    limitA={eff.limitA}
                    source={eff.source}
                    compact
                    forceDark
                  />
                );
              })()}
            </div>
          </div>

          {/* Power */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>{t.power}</span>
              <Power className="w-4 h-4 text-blue-400" />
            </div>
            <div className="my-2">
              <div className="text-2xl sm:text-3xl font-extrabold text-white font-mono tracking-tight">
                {Math.abs(bms.power) >= 1000
                  ? (bms.power / 1000).toFixed(2)
                  : Math.abs(bms.power).toFixed(0)}{' '}
                <span className="text-sm font-normal text-slate-400">
                  {Math.abs(bms.power) >= 1000 ? t.kwUnit : t.wUnit}
                </span>
              </div>
            </div>
            <div className="text-xs text-slate-400 flex justify-between pt-1 border-t border-slate-800/80">
              <span>{t.mode}</span>
              <span className="text-slate-300">
                {bms.power > 0 ? t.modeInput : bms.power < 0 ? t.modeOutput : t.modeZero}
              </span>
            </div>
          </div>

          {/* Delta Voltage */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span className="inline-flex items-center gap-1">
                <span>{t.cellDelta}</span>
                <InfoTip term="deltaV" />
              </span>
              <Layers className="w-4 h-4 text-purple-400" />
            </div>
            <div className="my-2">
              <div
                className={`text-2xl sm:text-3xl font-extrabold font-mono tracking-tight ${
                  bms.deltaVoltage <= 15
                    ? 'text-emerald-400'
                    : bms.deltaVoltage <= 40
                    ? 'text-amber-400'
                    : 'text-rose-400'
                }`}
              >
                {bms.deltaVoltage} <span className="text-sm font-normal text-slate-400">{t.mvUnit}</span>
              </div>
            </div>
            <div className="text-xs text-slate-400 flex justify-between pt-1 border-t border-slate-800/80">
              <span>{t.balance}</span>
              <span className="text-slate-300">
                {bms.deltaVoltage <= 15 ? t.balanceExcellent : bms.deltaVoltage <= 40 ? t.balanceNormal : t.balanceNeeded}
              </span>
            </div>
          </div>

          {/* Cycles Count */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>{t.cyclesCount}</span>
              <RefreshCw className="w-4 h-4 text-teal-400" />
            </div>
            <div className="my-2">
              <div className="text-2xl sm:text-3xl font-extrabold text-white font-mono tracking-tight">
                {bms.cycleCount}{' '}
                <span className="text-sm font-normal text-slate-400">{t.cyclesUnit}</span>
              </div>
            </div>
            <div className="text-xs text-slate-400 flex justify-between pt-1 border-t border-slate-800/80">
              <span>{t.mfgDate}</span>
              <span className="text-slate-300 font-mono">{bms.productionDate || 'N/A'}</span>
            </div>
          </div>

          {/* Cell Count & High/Low Cell summary */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between shadow-lg">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>{t.cellMaxMin}</span>
              <Battery className="w-4 h-4 text-indigo-400" />
            </div>
            <div className="my-1 space-y-1">
              <div className="flex justify-between items-center text-xs">
                <span className="text-purple-300 font-medium">MAX ({t.cellNumPrefix}{bms.maxCellIndex}):</span>
                <span className="font-mono text-white font-bold">{bms.maxCellVoltage.toFixed(3)} V</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-amber-300 font-medium">MIN ({t.cellNumPrefix}{bms.minCellIndex}):</span>
                <span className="font-mono text-white font-bold">{bms.minCellVoltage.toFixed(3)} V</span>
              </div>
            </div>
            <div className="text-xs text-slate-400 flex justify-between pt-1 border-t border-slate-800/80">
              <span>{t.configLabel}</span>
              <span className="text-slate-300 font-semibold">{bms.cellCount}S</span>
            </div>
          </div>
        </div>
      </div>

      {/* Remaining Runtime & Time to Charge Estimation Module */}
      <RuntimeEstimator />

      {/* Middle Row: MOSFET Switches & Temperature Sensors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* MOSFET Controls Card */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-white flex flex-wrap items-center gap-2">
                <Power className="w-5 h-5 text-cyan-400" />
                <span>{t.mosfetTitle}</span>
                <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                  #{activeMosfetNodeId}
                </span>
                <InfoTip term="mosfet" />
              </h3>
              <p className="text-xs text-slate-400">
                {t.mosfetSubtitle} · {uk ? `Батарея #${activeMosfetNodeId}` : `Battery #${activeMosfetNodeId}`} ({activeMosfetName})
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Charge MOS */}
            <div className="bg-slate-950/70 rounded-xl p-4 border border-slate-800 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-semibold text-slate-200">{t.chargeMosTitle}</span>
                  <span
                    className={`w-3 h-3 rounded-full ${
                      fetIsStale
                        ? 'bg-amber-500'
                        : actualChargeOn
                        ? 'bg-emerald-500 shadow-lg shadow-emerald-500/50'
                        : 'bg-rose-500'
                    }`}
                  ></span>
                </div>
                <p className="text-xs text-slate-400 mb-2">
                  {t.chargeMosDesc}
                </p>
                <div className={`text-xs font-semibold mb-3 ${
                  pendingMosWhich === 'chg' || fetIsStale
                    ? 'text-amber-400'
                    : actualChargeOn
                    ? 'text-emerald-400'
                    : 'text-slate-400'
                }`}>
                  {pendingMosWhich === 'chg'
                    ? `${uk ? 'Виконується…' : 'Executing…'} (${fmtFetState(actualChargeOn)})`
                    : !fetKnown
                    ? tCtrl.statusUnknown
                    : fetIsStale
                    ? tCtrl.statusStale
                    : actualChargeOn
                    ? tCtrl.enabled
                    : tCtrl.disabled}
                  {!fetIsStale && !actualChargeOn && chargeMosReason && (
                    <div className="text-[11px] font-normal text-amber-400 mt-0.5">
                      {uk ? 'Захист' : 'Protection'}: {chargeMosReason}
                    </div>
                  )}
                </div>
              </div>

              <button
                id="btn-toggle-charge-mos"
                disabled={toggleLoading || mosfetControlDisabled}
                onClick={handleToggleChargeMos}
                className={`w-full min-h-[44px] py-2.5 px-3 rounded-lg font-medium text-xs flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  actualChargeOn && !fetIsStale
                    ? 'bg-rose-600/20 text-rose-300 hover:bg-rose-600/30 border border-rose-500/30'
                    : 'bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg shadow-emerald-900/30'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                <span>
                  {pendingMosWhich === 'chg'
                    ? (uk ? 'Виконується…' : 'Executing…')
                    : actualChargeOn
                    ? `${t.turnOffCharge} (#${activeMosfetNodeId})`
                    : `${t.turnOnCharge} (#${activeMosfetNodeId})`}
                </span>
              </button>
            </div>

            {/* Discharge MOS */}
            <div className="bg-slate-950/70 rounded-xl p-4 border border-slate-800 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-semibold text-slate-200">{t.dischargeMosTitle}</span>
                  <span
                    className={`w-3 h-3 rounded-full ${
                      fetIsStale
                        ? 'bg-amber-500'
                        : actualDischargeOn
                        ? 'bg-emerald-500 shadow-lg shadow-emerald-500/50'
                        : 'bg-rose-500'
                    }`}
                  ></span>
                </div>
                <p className="text-xs text-slate-400 mb-2">
                  {t.dischargeMosDesc}
                </p>
                <div className={`text-xs font-semibold mb-3 ${
                  pendingMosWhich === 'dsg' || fetIsStale
                    ? 'text-amber-400'
                    : actualDischargeOn
                    ? 'text-emerald-400'
                    : 'text-slate-400'
                }`}>
                  {pendingMosWhich === 'dsg'
                    ? `${uk ? 'Виконується…' : 'Executing…'} (${fmtFetState(actualDischargeOn)})`
                    : !fetKnown
                    ? tCtrl.statusUnknown
                    : fetIsStale
                    ? tCtrl.statusStale
                    : actualDischargeOn
                    ? tCtrl.enabled
                    : tCtrl.disabled}
                  {!fetIsStale && !actualDischargeOn && dischargeMosReason && (
                    <div className="text-[11px] font-normal text-amber-400 mt-0.5">
                      {uk ? 'Захист' : 'Protection'}: {dischargeMosReason}
                    </div>
                  )}
                </div>
              </div>

              <button
                id="btn-toggle-discharge-mos"
                disabled={toggleLoading || mosfetControlDisabled}
                onClick={handleToggleDischargeMos}
                className={`w-full min-h-[44px] py-2.5 px-3 rounded-lg font-medium text-xs flex items-center justify-center space-x-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  actualDischargeOn && !fetIsStale
                    ? 'bg-rose-600/20 text-rose-300 hover:bg-rose-600/30 border border-rose-500/30'
                    : 'bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg shadow-emerald-900/30'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                <span>
                  {pendingMosWhich === 'dsg'
                    ? (uk ? 'Виконується…' : 'Executing…')
                    : actualDischargeOn
                    ? `${t.turnOffDischarge} (#${activeMosfetNodeId})`
                    : `${t.turnOnDischarge} (#${activeMosfetNodeId})`}
                </span>
              </button>
            </div>
          </div>

          {fetMismatchDetails.length > 0 && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-amber-500/45 bg-amber-500/12 p-3 text-xs text-amber-200 space-y-1"
            >
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span>{tCtrl.mismatchTitle}</span>
              </div>
              {fetMismatchDetails.map((line, idx) => (
                <div key={idx}>{line}</div>
              ))}
            </div>
          )}

          {mosError && (
            <div
              role="alert"
              className="mt-4 rounded-xl p-3 text-xs flex items-center gap-2 border border-rose-500/45 bg-rose-500/10 text-rose-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" aria-hidden="true" />
              <span className="flex-1 font-medium">{mosError}</span>
              <button
                type="button"
                onClick={() => setMosError(null)}
                aria-label={uk ? 'Закрити помилку' : 'Dismiss error'}
                className="p-1 rounded-lg hover:bg-rose-500/20 text-rose-300 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {mosfetControlDisabled && mosfetDisabledReason && (
            isMqttMosfetRoute && !mqttCloudService.legacyOnlyDetected && !isMqttHubOffline && (!selectedNode || selectedNode.online) ? (
              <div className="mt-4 rounded-xl p-3 text-xs flex items-start gap-2 border border-amber-500/30 bg-slate-950/60 text-slate-300">
                <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${mqttCloudService.ctrlState === 'connected' ? 'text-emerald-400' : 'text-amber-400'}`} aria-hidden="true" />
                <div className="space-y-1">
                  {mqttCloudService.ctrlState !== 'connected' ? (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          mqttCloudService.runWithControlAuth(
                            () => {},
                            uk ? 'Керування ключами заряду/розряду' : 'Charge/discharge switch control'
                          )
                        }
                        className="font-semibold text-amber-300 underline underline-offset-2 hover:text-amber-200 cursor-pointer text-left"
                      >
                        {tCtrl.signInAsAdminBtn}
                      </button>
                      <span className="ml-1.5 text-slate-400">
                        ({tCtrl.signInAsAdminHint})
                      </span>
                    </div>
                  ) : (
                    <div className="font-semibold text-emerald-400">
                      {tCtrl.adminSignedInLabel}
                    </div>
                  )}
                  <div>
                    <span className="text-slate-400">{tCtrl.hubMosfetPermLabel} </span>
                    <span className={mqttCloudService.allowMosfet ? 'font-semibold text-emerald-400' : 'font-semibold text-amber-400'}>
                      {mqttCloudService.allowMosfet ? tCtrl.hubMosfetPermOn : tCtrl.hubMosfetPermOff}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-xl p-3 text-xs flex items-start gap-2 border border-amber-500/30 bg-slate-950/60 text-slate-300">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
                <span>{mosfetDisabledReason}</span>
              </div>
            )
          )}
        </div>

        {/* Temperature Sensors Card */}
        {(() => {
          const sensorList = (bms.temperatures || []).slice(0, 6);
          const healthySensors = sensorList.filter((v) => Number.isFinite(v) && v > -100 && v < 140);
          const minTemp = healthySensors.length > 0 ? Math.min(...healthySensors) : null;
          const maxTemp = healthySensors.length > 0 ? Math.max(...healthySensors) : null;

          return (
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl">
              <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <Thermometer className="w-5 h-5 text-amber-400" />
                    <span>{t.ntcTitle}</span>
                  </h3>
                  <p className="text-xs text-slate-400">{t.ntcSubtitle}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                  <span className="px-2 py-0.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
                    {t.sensorsCountLabel} <strong className="text-white">{sensorList.length}</strong>
                  </span>
                  {minTemp !== null && maxTemp !== null && (
                    <span className="px-2 py-0.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
                      {t.minLabel} <strong className="text-cyan-300">{minTemp.toFixed(1)}°</strong> · {t.maxLabel}{' '}
                      <strong className={maxTemp > 50 ? 'text-rose-400' : maxTemp > 40 ? 'text-amber-300' : 'text-emerald-300'}>
                        {maxTemp.toFixed(1)}°C
                      </strong>
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {sensorList.length > 0 ? (
                  sensorList.map((temp, index) => {
                    const isOpen = temp <= -900;
                    const isShort = temp <= -800 && temp > -900;
                    const isFault = isOpen || isShort || temp <= -100 || temp >= 140;

                    return (
                      <div
                        key={index}
                        className={`rounded-xl p-3 border flex flex-col justify-between ${
                          isFault
                            ? 'bg-rose-500/10 border-rose-500/40'
                            : 'bg-slate-950/70 border-slate-800'
                        }`}
                      >
                        <span className="text-xs text-slate-400 font-medium">
                          {t.sensorPrefix} {index + 1}
                        </span>
                        {isOpen || isShort ? (
                          <div className="my-2">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-500/20 border border-rose-500/40 text-sm font-bold text-rose-400">
                              {isOpen ? t.openFault : t.shortFault}
                            </span>
                          </div>
                        ) : isFault ? (
                          <div className="my-2">
                            <span className="text-sm font-bold font-mono text-rose-400">—</span>
                          </div>
                        ) : (
                          <>
                            <div className="my-2 flex items-baseline justify-between">
                              <span className="text-xl font-bold font-mono text-white">{temp.toFixed(1)}</span>
                              <span className="text-xs font-medium text-slate-400">°C</span>
                            </div>
                            <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  temp > 50 ? 'bg-rose-500' : temp > 40 ? 'bg-amber-500' : 'bg-emerald-500'
                                }`}
                                style={{ width: `${Math.max(4, Math.min(100, (temp / 80) * 100))}%` }}
                              ></div>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="col-span-full text-center py-6 text-slate-500 text-xs">
                    {t.ntcEmpty}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Protection Alarms & Safety Status */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center space-x-2">
            <AlertOctagon className={`w-5 h-5 ${activeProtections.length > 0 ? 'text-rose-500' : 'text-emerald-400'}`} />
            <h3 className="text-base font-bold text-white">{t.protectionTitle}</h3>
          </div>
          {activeProtections.length === 0 && (
            <span className="text-xs text-emerald-400 font-medium flex items-center bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/20">
              <ShieldCheck className="w-3.5 h-3.5 mr-1" /> {t.noAlarms}
            </span>
          )}
        </div>

        {activeProtections.length > 0 ? (
          <div className="mb-4 bg-rose-500/10 border border-rose-500/30 rounded-xl p-4">
            <p className="text-xs font-semibold text-rose-400 mb-2">{t.activeFaultsHeader}</p>
            <div className="flex flex-wrap gap-2">
              {activeProtections.map((prot) => (
                <span key={prot.key} className="px-3 py-1 rounded-lg bg-rose-600 text-white font-medium text-xs shadow">
                  ⚠️ {prot.label}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {protectionList.map((item) => {
            const isActive = (bms.protection as any)?.[item.key];
            return (
              <div
                key={item.key}
                className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${
                  isActive
                    ? 'bg-rose-500/20 border-rose-500/50 text-rose-300 font-semibold'
                    : 'bg-slate-950/50 border-slate-800/80 text-slate-400'
                }`}
              >
                <span className="truncate pr-1">{item.label}</span>
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isActive ? 'bg-rose-500 shadow-sm shadow-rose-500' : 'bg-slate-700'
                  }`}
                ></span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
