import React, { useState, useEffect, useRef } from 'react';
import {
  esp32WifiService,
  MeshNodeInfo,
  getNodeWebUrl,
  getDeviceIpFreshness,
  formatUpdatedAgoText,
  isAppOnLocalNetwork,
  getBatteryDisplayName,
  formatBatteryCountLabel,
  formatLastSeen,
  formatShortMac,
} from '../lib/esp32WifiService';
import { bleManager } from '../lib/bleManager';
import { getMissingMqttFieldsMessage, mqttCloudService, sanitizeMqttPrefix } from '../lib/mqttCloudService';
import { firmwareUpdates } from '../lib/firmwareUpdates';
import { appSettings } from '../lib/appSettings';
import { currentLimits } from '../lib/currentLimits';
import {
  getBatteryChemKey,
  getManualBatteryChemistry,
  resolveCellChemistry,
} from '../lib/batteryChemistry';
import { langManager, translations } from '../lib/i18n';
import { useEnergySource } from '../lib/useEnergySource';
import { SourceBadge } from './SourceBadge';
import { EnergyFlow } from './EnergyFlow';
import { BatteryIcon } from './BatteryIcon';
import { CurrentLimitBar } from './CurrentLimitBar';
import { PowerChart } from './PowerChart';
import { HubOtaStatusBanner } from './HubOtaStatusBanner';
import { LegacyMqttBanner } from './LegacyMqttBanner';
import { InfoTip } from './InfoTip';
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
  Bluetooth,
  Wifi,
  Cloud,
  Sparkles,
  CheckCircle2,
  OctagonAlert,
  Clock,
  WifiOff,
  Trash2,
  Network,
  Link2,
  Unlink2,
  X,
} from 'lucide-react';

interface FleetDashboardProps {
  onSelectBms: (deviceName: string) => void;
  onOpenConnectModal?: () => void;
  onOpenConnectWithTab?: (
    tab: 'ble' | 'wifi' | 'cloud' | 'demo',
    opts?: { notice?: string; highlightMissing?: boolean; isHashPrefill?: boolean }
  ) => void;
  onOpenFirmwareUpdates?: (focusDeviceId?: string) => void;
  onOpenAlerts?: () => void;
  onOpenDevices?: () => void;
}

interface LastKnownSnapshot {
  avgVoltage: number;
  totalCurrentA: number;
  totalPowerW: number;
  aggSoc: number;
  maxTempC: number | null;
  totalRemainingAh: number;
  totalCapacityAh: number;
}

export const FleetDashboard: React.FC<FleetDashboardProps> = ({
  onSelectBms,
  onOpenConnectModal,
  onOpenConnectWithTab,
  onOpenFirmwareUpdates,
  onOpenAlerts,
  onOpenDevices,
}) => {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [confirmForgetId, setConfirmForgetId] = useState<number | null>(null);
  const [forgetError, setForgetError] = useState<string | null>(null);
  const [confirmUnbindId, setConfirmUnbindId] = useState<number | null>(null);
  const [bindBusyId, setBindBusyId] = useState<number | null>(null);
  const [bindFeedback, setBindFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [, setMetaTick] = useState(0);
  const lastKnownRef = useRef<LastKnownSnapshot | null>(null);

  useEffect(() => {
    const u1 = firmwareUpdates.subscribe(() => setMetaTick((v) => v + 1));
    const u2 = appSettings.subscribe(() => setMetaTick((v) => v + 1));
    const u3 = currentLimits.subscribe(() => setMetaTick((v) => v + 1));
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  const lang = langManager.lang;
  const uk = lang === 'uk';
  const t = translations[lang].fleetHome;
  const expertMode = appSettings.expertMode;
  const selectedHubId = mqttCloudService.selectedHubId;

  useEffect(() => {
    lastKnownRef.current = null;
    setConfirmForgetId(null);
    setConfirmUnbindId(null);
    setBindFeedback(null);
    setForgetError(null);
  }, [selectedHubId]);

  const {
    sourceKind,
    knownNodes,
    onlineNodes,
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
    forgetNode,
  } = useEnergySource();

  // Remember last valid telemetry snapshot so stale MQTT state shows dimmed last values instead of zeros
  const isLive =
    sourceKind === 'demo' ||
    sourceKind === 'mqtt_online' ||
    sourceKind === 'wifi' ||
    sourceKind === 'ble';

  if (sourceKind === 'offline') {
    lastKnownRef.current = null;
  } else if (isLive && (avgVoltage > 0 || totalCapacityAh > 0 || aggSoc > 0)) {
    lastKnownRef.current = {
      avgVoltage,
      totalCurrentA,
      totalPowerW,
      aggSoc,
      maxTempC,
      totalRemainingAh,
      totalCapacityAh,
    };
  }

  const isTrulyOffline = sourceKind === 'offline';
  const isStale = sourceKind === 'mqtt_offline';
  const hasLastKnown = isStale && lastKnownRef.current !== null;

  const displayAvgVoltage = hasLastKnown ? lastKnownRef.current!.avgVoltage : avgVoltage;
  const displayCurrentA = hasLastKnown ? lastKnownRef.current!.totalCurrentA : totalCurrentA;
  const displayPowerW = hasLastKnown ? lastKnownRef.current!.totalPowerW : totalPowerW;
  const displaySoc = hasLastKnown ? lastKnownRef.current!.aggSoc : aggSoc;
  const displayMaxTempC = hasLastKnown ? lastKnownRef.current!.maxTempC : maxTempC;
  const displayRemainingAh = hasLastKnown ? lastKnownRef.current!.totalRemainingAh : totalRemainingAh;
  const displayCapacityAh = hasLastKnown ? lastKnownRef.current!.totalCapacityAh : totalCapacityAh;

  const openConnect = (
    tab?: 'ble' | 'wifi' | 'cloud' | 'demo',
    opts?: { notice?: string; highlightMissing?: boolean; isHashPrefill?: boolean }
  ) => {
    if (tab && onOpenConnectWithTab) {
      onOpenConnectWithTab(tab, opts);
    } else if (onOpenConnectModal) {
      onOpenConnectModal();
    }
  };

  const handleStartDemo = () => {
    bleManager.toggleSimulationMode(true);
    esp32WifiService.startDemoFleet();
  };

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    await refreshNow();
    setIsRefreshing(false);
  };

  const handleSelectNode = (node: MeshNodeInfo) => {
    esp32WifiService.selectNode(node.id);
    onSelectBms(getBatteryDisplayName(node.id, node.name, node.bmsName, uk));
  };

  const handleConfirmForget = async (nodeId: number) => {
    setForgetError(null);
    const res = await forgetNode(nodeId);
    setConfirmForgetId(null);
    if (!res.ok && res.error) {
      setForgetError(res.error);
    }
  };

  const isDirectWifi = esp32WifiService.isConnected() && !esp32WifiService.isDemoMode;
  const isMqttControlMode =
    !esp32WifiService.isDemoMode &&
    !isDirectWifi &&
    mqttCloudService.connectionState === 'connected';
  const mqttTargetBlock = isMqttControlMode ? mqttCloudService.getCommandTargetBlockError(uk) : null;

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

  const handleBindNode = async (nodeId: number, mac: string) => {
    if (!mac) return;
    setBindBusyId(nodeId);
    setBindFeedback(null);
    setForgetError(null);
    try {
      if (isMqttControlMode) {
        const res = await mqttCloudService.sendBindNodeCommand(nodeId, mac);
        if (res.ok) {
          setBindFeedback({
            ok: true,
            text: res.verified
              ? (uk ? `Вузол #${nodeId} прив’язано до цього хаба` : `Node #${nodeId} bound to this Hub`)
              : (uk ? `Збережено локально на хабі (очікує ACK від вузла #${nodeId})` : `Saved locally on Hub (awaiting node #${nodeId} ACK)`),
          });
        } else {
          setBindFeedback({ ok: false, text: formatBindError(res.error) });
        }
      } else {
        const res = await esp32WifiService.bindNode(nodeId, mac);
        if (res.ok) {
          setBindFeedback({
            ok: true,
            text: res.verified
              ? (uk ? `Вузол #${nodeId} прив’язано до цього хаба` : `Node #${nodeId} bound to this Hub`)
              : (uk ? `Збережено локально на хабі (очікує ACK від вузла #${nodeId})` : `Saved locally on Hub (awaiting node #${nodeId} ACK)`),
          });
        } else {
          setBindFeedback({ ok: false, text: formatBindError(res.error) });
        }
      }
    } finally {
      setBindBusyId(null);
    }
  };

  const handleConfirmUnbind = async (nodeId: number) => {
    setBindBusyId(nodeId);
    setBindFeedback(null);
    setForgetError(null);
    try {
      if (isMqttControlMode) {
        const res = await mqttCloudService.sendUnbindNodeCommand(nodeId);
        setConfirmUnbindId(null);
        if (res.ok) {
          setBindFeedback({
            ok: true,
            text: uk ? `Вузол #${nodeId} відв’язано від цього хаба` : `Node #${nodeId} unbound from this Hub`,
          });
        } else {
          setBindFeedback({ ok: false, text: formatBindError(res.error) });
        }
      } else {
        const res = await esp32WifiService.unbindNode(nodeId);
        setConfirmUnbindId(null);
        if (res.ok) {
          setBindFeedback({
            ok: true,
            text: uk ? `Вузол #${nodeId} відв’язано від цього хаба` : `Node #${nodeId} unbound from this Hub`,
          });
        } else {
          setBindFeedback({ ok: false, text: formatBindError(res.error) });
        }
      }
    } finally {
      setBindBusyId(null);
    }
  };

  const mosfetTargetLabel = (() => {
    const batName = selectedNode
      ? getBatteryDisplayName(selectedNode.id, selectedNode.name, selectedNode.bmsName, uk)
      : '';
    const prefix = uk ? `Батарея #${selectedNodeId}` : `Battery #${selectedNodeId}`;
    return batName ? `${prefix} (${batName})` : prefix;
  })();

  const fmtMosfetCur = (on: boolean) =>
    !mosfet.isKnown ? t.controls.statusUnknown : mosfet.isStale ? t.controls.statusStale : on ? t.controls.onWord : t.controls.offWord;

  const handleToggleCharge = async () => {
    if (!mosfet.canControl || mosfet.busy) return;
    const nextChg = !mosfet.chargeEnabled;
    const curLine = `${t.controls.currentStateLabel}: ${t.controls.chargeShort} — ${fmtMosfetCur(mosfet.chargeEnabled)}, ${t.controls.dischargeShort} — ${fmtMosfetCur(mosfet.dischargeEnabled)}.`;
    const msg = `${mosfetTargetLabel}\n${curLine}\n\n${nextChg ? t.controls.confirmChargeOn : t.controls.confirmChargeOff}`;
    if (!window.confirm(msg)) return;
    await mosfet.applyMosfet(nextChg, mosfet.dischargeEnabled, 'chg');
  };

  const handleToggleDischarge = async () => {
    if (!mosfet.canControl || mosfet.busy) return;
    const nextDsg = !mosfet.dischargeEnabled;
    const curLine = `${t.controls.currentStateLabel}: ${t.controls.chargeShort} — ${fmtMosfetCur(mosfet.chargeEnabled)}, ${t.controls.dischargeShort} — ${fmtMosfetCur(mosfet.dischargeEnabled)}.`;
    const msg = `${mosfetTargetLabel}\n${curLine}\n\n${nextDsg ? t.controls.confirmDischargeOn : t.controls.confirmDischargeOff}`;
    if (!window.confirm(msg)) return;
    await mosfet.applyMosfet(mosfet.chargeEnabled, nextDsg, 'dsg');
  };

  const staleAgeLabel = (() => {
    if (secondsAgo === null) return uk ? 'давно' : 'a while ago';
    if (secondsAgo < 60) return uk ? `${secondsAgo} с тому` : `${secondsAgo}s ago`;
    const mins = Math.max(1, Math.round(secondsAgo / 60));
    return uk ? `${mins} хв тому` : `${mins} min ago`;
  })();

  const batCountWord = activeBatteryCount === 1 ? t.batterySingle : t.batteriesCount;
  const subtitleText =
    secondsAgo !== null
      ? `${activeBatteryCount} ${batCountWord} · ${t.updatedAgo} ${staleAgeLabel}`
      : `${activeBatteryCount} ${batCountWord} · ${t.waitingData}`;

  const currentDirectionLabel = isTrulyOffline
    ? '—'
    : displayCurrentA > 0.3
    ? t.metrics.charging
    : displayCurrentA < -0.3
    ? t.metrics.discharging
    : t.metrics.idle;

  const connectedOnlineNodes = onlineNodes.filter((n) => n.bmsConnected);
  const fleetChemistryUnknown = (() => {
    if (connectedOnlineNodes.length > 0) {
      return connectedOnlineNodes.some((n) => {
        const key = getBatteryChemKey({
          isDirectBle: false,
          hubId: selectedHubId,
          nodeId: n.id,
          boundMac: n.boundMac,
          mac: n.mac,
        });
        return resolveCellChemistry({
          manualChem: getManualBatteryChemistry(key),
          eepromChem: n.chem,
          covpMv: n.covpMv,
          cuvpMv: n.cuvpMv,
          cellVoltages: n.cellVoltages,
        }).isUnknown;
      });
    }
    if (sourceKind === 'ble') {
      const bms = bleManager.bmsData;
      const key = getBatteryChemKey({
        isDirectBle: true,
        hardwareName: bms.hardwareName,
        hubId: selectedHubId,
      });
      return resolveCellChemistry({
        manualChem: getManualBatteryChemistry(key),
        eepromChem: bms.chem,
        covpMv:
          bms.covpMv ||
          (bleManager.hasLoadedEeprom && bleManager.parameters.covp > 0
            ? bleManager.parameters.covp
            : undefined),
        cuvpMv:
          bms.cuvpMv ||
          (bleManager.hasLoadedEeprom && bleManager.parameters.cuvp > 0
            ? bleManager.parameters.cuvp
            : undefined),
        cellVoltages: bms.cells.map((c) => c.voltage),
      }).isUnknown;
    }
    return false;
  })();

  // Build prioritized 1-line plain-language verdict
  const verdict = (() => {
    const tempWarnThreshold = bleManager.thresholds?.tempHigh ?? 45;

    if (warnings.idConflicts.length > 0 || warnings.slotConflicts.length > 0) {
      return {
        level: 'red' as const,
        text: uk
          ? 'Потрібна дія: перейдіть на вузол та змініть номер батареї'
          : 'Action needed: open the node page and change battery ID',
      };
    }
    if (warnings.activeProtections.length > 0) {
      return {
        level: 'red' as const,
        text: uk
          ? `Потрібна дія: спрацював захист (${warnings.activeProtections[0]})`
          : `Action needed: protection triggered (${warnings.activeProtections[0]})`,
      };
    }
    if (warnings.highTempC !== null) {
      // Find warmest online battery ID
      let warmestId: number | null = null;
      let warmestTemp = -Infinity;
      for (const n of knownNodes) {
        if (!n.online || !n.bmsConnected || !n.temperatures?.length) continue;
        const maxT = Math.max(...n.temperatures.filter((v) => v > -100 && v < 140));
        if (maxT > warmestTemp) {
          warmestTemp = maxT;
          warmestId = n.id;
        }
      }
      const tempVal = Math.round(warnings.highTempC);
      return {
        level: 'yellow' as const,
        text: uk
          ? warmestId
            ? `Увага: батарея №${warmestId} гріється (${tempVal} °C)`
            : `Увага: підвищена температура батареї (${tempVal} °C)`
          : warmestId
          ? `Attention: battery #${warmestId} is warm (${tempVal} °C)`
          : `Attention: elevated battery temperature (${tempVal} °C)`,
      };
    }
    if (warnings.noBmsCount > 0) {
      const ids = warnings.noBmsIds.map((id) => `№${id}`).join(', ');
      return {
        level: 'yellow' as const,
        text: uk
          ? `Увага: немає зв’язку з батареєю (${ids})`
          : `Attention: no BMS link on ${ids}`,
      };
    }
    if (warnings.offlineCount > 0) {
      const ids = warnings.offlineIds.map((id) => `№${id}`).join(', ');
      return {
        level: 'yellow' as const,
        text: uk
          ? `Увага: частина батарей не відповідає (${ids})`
          : `Attention: some batteries are offline (${ids})`,
      };
    }
    if (displaySoc > 0 && displaySoc <= 20) {
      return {
        level: 'yellow' as const,
        text: uk
          ? `Увага: низький заряд батарей (${Math.round(displaySoc)}%) — бажано підзарядити`
          : `Attention: low battery charge (${Math.round(displaySoc)}%) — consider recharging`,
      };
    }
    if (displayMaxTempC !== null && displayMaxTempC >= tempWarnThreshold) {
      return {
        level: 'yellow' as const,
        text: uk
          ? `Увага: температура досягла ${Math.round(displayMaxTempC)} °C`
          : `Attention: temperature reached ${Math.round(displayMaxTempC)} °C`,
      };
    }

    // Green OK verdict with runtime estimate when discharging (only when chemistry is known)
    const socPct = Math.round(displaySoc || 0);
    if (displayCurrentA < -0.5 && displayRemainingAh > 0) {
      if (fleetChemistryUnknown) {
        return {
          level: 'green' as const,
          text: uk
            ? `Усе гаразд: батареї на ${socPct}% · Хімія: невизначена (прочитайте EEPROM або виберіть тип вручну)`
            : `All good: batteries at ${socPct}% · Chemistry: unknown (read EEPROM or choose manually)`,
        };
      }
      const hrs = displayRemainingAh / Math.abs(displayCurrentA);
      const hrsRounded = hrs >= 10 ? Math.round(hrs) : Math.max(0.5, Math.round(hrs * 2) / 2);
      const etaText =
        hrs >= 99
          ? uk ? 'більше доби' : 'over a day'
          : uk ? `≈ ${hrsRounded} год` : `≈ ${hrsRounded} h`;
      return {
        level: 'green' as const,
        text: uk
          ? `Усе гаразд: батареї на ${socPct}%, вистачить ще на ${etaText}`
          : `All good: batteries at ${socPct}%, about ${etaText} left`,
      };
    }
    if (displayCurrentA > 0.5) {
      return {
        level: 'green' as const,
        text: uk
          ? `Усе гаразд: батареї на ${socPct}%, зараз іде заряджання${fleetChemistryUnknown ? ' · Хімія: невизначена' : ''}`
          : `All good: batteries at ${socPct}%, currently charging${fleetChemistryUnknown ? ' · Chemistry: unknown' : ''}`,
      };
    }
    return {
      level: 'green' as const,
      text: uk
        ? `Усе гаразд: батареї на ${socPct}%, режим очікування${fleetChemistryUnknown ? ' · Хімія: невизначена (прочитайте EEPROM)' : ''}`
        : `All good: batteries at ${socPct}%, standing by${fleetChemistryUnknown ? ' · Chemistry: unknown (read EEPROM)' : ''}`,
    };
  })();

  const warningParts: string[] = [];
  if (warnings.idConflicts.length > 0) {
    const macs = warnings.idConflicts.map((c) => c.mac).join(', ');
    warningParts.push(`${t.warnings.idConflict} (MAC ${macs})`);
  }
  if (warnings.reservedUnboundIds.length > 0) {
    warningParts.push(
      uk
        ? `Зарезервовано без прив’язаної батареї: ${warnings.reservedUnboundIds.map((id) => `#${id}`).join(', ')} (невідомо, чи не прив’язано, чи зникла)`
        : `Reserved without bound battery: ${warnings.reservedUnboundIds.map((id) => `#${id}`).join(', ')} (unknown if unbound or missing)`
    );
  }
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
  const ds = t.deviceStatus;
  const selectedNodeIp =
    selectedNode?.ip || (selectedNode?.local || selectedNode?.id === 1 ? esp32WifiService.getHubWebIp() : '');
  const selectedNodeWebUrl = getNodeWebUrl(selectedNodeIp);
  const hubWebUrl = getNodeWebUrl(esp32WifiService.getHubWebIp());
  const isRemoteMqtt =
    (sourceKind === 'mqtt_online' || sourceKind === 'mqtt_offline') && !isAppOnLocalNetwork();
  const hubDevice = esp32WifiService.devicesRegistry.list.find((d) => d.self || d.role === 3);
  const hubFreshness = getDeviceIpFreshness({
    online: isMqttControlMode
      ? mqttCloudService.hubStatus === 'online'
      : hubDevice
      ? hubDevice.online
      : sourceKind === 'wifi' || sourceKind === 'demo',
    hasData: Boolean(hubDevice || sourceKind === 'wifi' || sourceKind === 'demo' || mqttCloudService.lastState),
    lastReceivedAt: isMqttControlMode
      ? mqttCloudService.lastReceivedAt
      : hubDevice?.lastReceivedAt || (sourceKind === 'wifi' ? esp32WifiService.devicesRegistry.updatedAt : 0),
    hubOnline: isMqttControlMode ? mqttCloudService.isHubOnline : undefined,
    presence: isMqttControlMode ? mqttCloudService.hubStatus : undefined,
    isMqttMode: isMqttControlMode,
    isDemo: sourceKind === 'demo',
  });
  const selectedNodeFreshness = getDeviceIpFreshness({
    online: selectedNode?.online,
    hasData: Boolean(selectedNode?.known),
    lastReceivedAt:
      selectedNode && (selectedNode.local || selectedNode.id === 1) && isMqttControlMode
        ? mqttCloudService.lastReceivedAt
        : selectedNode?.lastReceivedAt,
    hubOnline: isMqttControlMode ? hubFreshness.isOnline : undefined,
    presence: isMqttControlMode ? mqttCloudService.hubStatus : undefined,
    isMqttMode: isMqttControlMode,
    isDemo: sourceKind === 'demo',
  });
  const devicesTotal = esp32WifiService.devicesRegistry.total;
  const tempWarnThreshold = bleManager.thresholds?.tempHigh ?? 45;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact quick-connect strip when offline (keeps Home dashboard as start page) */}
      {isTrulyOffline && (
        <section
          className="jbd-card rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border"
          style={{ borderColor: 'rgba(34, 211, 238, 0.35)' }}
          aria-label={uk ? 'Швидке підключення' : 'Quick connect'}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: 'var(--bg-card-alt)',
                borderColor: 'var(--border-card)',
                color: 'var(--text-muted)',
              }}
            >
              <WifiOff className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                {uk ? 'Пристрій ще не підключено' : 'No device connected yet'}
              </div>
              <p className="text-[11px] sm:text-xs" style={{ color: 'var(--text-muted)' }}>
                {uk
                  ? 'Оберіть спосіб підключення або увімкніть демо.'
                  : 'Choose a connection method or start demo mode.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openConnect('ble')}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-cyan-500/60"
              style={{ backgroundColor: 'var(--bg-card-alt)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
            >
              <Bluetooth className="w-3.5 h-3.5 text-cyan-500" aria-hidden="true" />
              <span>Bluetooth</span>
            </button>
            <button
              type="button"
              onClick={() => openConnect('wifi')}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-cyan-500/60"
              style={{ backgroundColor: 'var(--bg-card-alt)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
            >
              <Wifi className="w-3.5 h-3.5 text-sky-500" aria-hidden="true" />
              <span>Wi-Fi</span>
            </button>
            <button
              type="button"
              onClick={() => openConnect('cloud')}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-emerald-500/60"
              style={{ backgroundColor: 'var(--bg-card-alt)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
            >
              <Cloud className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              <span>{uk ? 'Хмара' : 'Cloud'}</span>
            </button>
            <button
              type="button"
              onClick={handleStartDemo}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{uk ? 'Демо' : 'Demo'}</span>
            </button>
          </div>
        </section>
      )}

      {/* 1. HEADER */}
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
            <Zap className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2
                className="text-base sm:text-lg font-extrabold tracking-tight leading-tight truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {t.title}
              </h2>
              {expertMode && (
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300">
                  {uk ? 'Експертний режим' : 'Expert mode'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-0.5">
              <p
                className="text-xs tabular-nums truncate"
                style={{ color: 'var(--text-muted)' }}
              >
                {subtitleText}
              </p>
              {onOpenDevices && (
                <button
                  type="button"
                  onClick={onOpenDevices}
                  className="px-2 py-0.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-600 dark:text-cyan-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer tabular-nums"
                >
                  <Network className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>ESP32: {devicesTotal}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hubWebUrl && hubFreshness.isOnline && (
            <a
              href={hubWebUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={
                isRemoteMqtt
                  ? uk
                    ? 'Відкриття локальної адреси працює лише в тій самій Wi-Fi мережі'
                    : 'Opening the local address works only on the same Wi-Fi network'
                  : undefined
              }
              className="min-h-[44px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors hover:brightness-110"
              style={{
                backgroundColor: 'rgba(34, 211, 238, 0.10)',
                borderColor: 'rgba(34, 211, 238, 0.35)',
                color: 'var(--accent-cyan)',
              }}
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{uk ? 'Відкрити веб-інтерфейс хаба' : 'Open Hub web UI'}</span>
            </a>
          )}
          <SourceBadge kind={sourceKind} onClick={() => openConnect()} />
          {sourceKind === 'wifi' && (
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              aria-label={t.flow.refreshBtn}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50"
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

      {/* STALE DATA BANNER (preserves dimmed last-known readings) */}
      {isStale && (() => {
        const diagPrefix = sanitizeMqttPrefix(mqttCloudService.config.prefix || '') || '—';
        const diagRx = mqttCloudService.rxCount;
        const diagTopic = mqttCloudService.lastRxTopic;
        const diagErr = mqttCloudService.lastError;
        const diagParseErr = mqttCloudService.lastParseError;
        const diagHubs = mqttCloudService.getHubList().length;
        const diagDeleted = mqttCloudService.getDeletedHubIds().length;
        return (
          <div
            role="alert"
            className="rounded-2xl border p-3.5 sm:p-4 flex flex-col gap-2.5 bg-amber-500/10 border-amber-500/45 text-amber-900 dark:text-amber-100"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Clock className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <div className="text-xs sm:text-sm font-bold leading-snug">
                  {uk
                    ? `Дані застаріли (${staleAgeLabel}). Показано останні відомі значення.`
                    : `Data is stale (${staleAgeLabel}). Showing last known values.`}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {diagDeleted > 0 && (
                  <button
                    type="button"
                    onClick={() => mqttCloudService.restoreAllDeletedHubs()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    {uk
                      ? `Відновити приховані хаби (${diagDeleted})`
                      : `Restore hidden hubs (${diagDeleted})`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const missing = getMissingMqttFieldsMessage(mqttCloudService.config, uk);
                    if (missing) {
                      openConnect('cloud', { notice: missing.message, highlightMissing: true });
                    } else {
                      openConnect('cloud');
                    }
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer shrink-0"
                >
                  {uk ? 'Перевірити з’єднання' : 'Check connection'}
                </button>
              </div>
            </div>
            <div className="text-[11px] font-mono leading-relaxed break-all opacity-90 border-t border-amber-500/25 pt-2 space-y-0.5">
              <div>
                {uk ? 'Префікс' : 'Prefix'}: {diagPrefix}
                {' · '}
                {uk ? 'Повідомлень' : 'Msgs'}: {diagRx}
                {' · '}
                {uk ? 'Хабів' : 'Hubs'}: {diagHubs}
                {diagDeleted > 0
                  ? ` · ${uk ? 'Приховано' : 'Hidden'}: ${diagDeleted}`
                  : ''}
                {diagTopic ? ` · ${uk ? 'Остання тема' : 'Last topic'}: ${diagTopic}` : ''}
              </div>
              {diagErr && (
                <div className="text-rose-700 dark:text-rose-300 font-semibold">
                  {uk ? 'Помилка MQTT' : 'MQTT error'}: {diagErr}
                </div>
              )}
              {diagParseErr && (
                <div className="text-amber-800 dark:text-amber-300 font-semibold">
                  {translations[lang].cloudData.hubDataError}
                  {mqttCloudService.lastParseErrorDetail
                    ? ` (${mqttCloudService.lastParseErrorDetail})`
                    : ''}
                  {' — '}
                  <span className="font-normal">{translations[lang].cloudData.hubDataErrorHint}</span>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* LIVE HUB JSON PARSE ERROR BANNER (keeps MQTT subscription active) */}
      {!isStale && mqttCloudService.lastParseError && (
        <div
          role="alert"
          className="rounded-2xl border p-3 sm:p-3.5 flex items-start gap-2.5 bg-amber-500/10 border-amber-500/45 text-amber-900 dark:text-amber-100"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 text-xs leading-snug space-y-0.5">
            <div className="font-bold">
              {translations[lang].cloudData.hubDataError}
            </div>
            <div className="opacity-85">
              {translations[lang].cloudData.hubDataErrorHint}
            </div>
            {mqttCloudService.lastParseErrorDetail && (
              <div className="font-mono text-[11px] opacity-75 break-all">
                {mqttCloudService.lastParseErrorDetail}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ONE-LINE TOP VERDICT (Green / Yellow / Red with icon + text) */}
      {!isStale && (
        <button
          type="button"
          onClick={() => {
            if (verdict.level !== 'green' && onOpenAlerts) onOpenAlerts();
          }}
          className={`w-full min-h-[48px] rounded-2xl border px-4 py-3 flex items-center gap-3 text-left transition-opacity ${
            verdict.level === 'red'
              ? 'bg-rose-500/12 border-rose-500/50 text-rose-900 dark:text-rose-100 cursor-pointer hover:opacity-90'
              : verdict.level === 'yellow'
              ? 'bg-amber-500/12 border-amber-500/50 text-amber-900 dark:text-amber-100 cursor-pointer hover:opacity-90'
              : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-900 dark:text-emerald-100 cursor-default'
          }`}
          role={verdict.level === 'green' ? 'status' : 'alert'}
        >
          {verdict.level === 'red' ? (
            <OctagonAlert className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
          ) : verdict.level === 'yellow' ? (
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          )}
          <span className="text-xs sm:text-sm font-bold leading-snug flex-1 min-w-0">
            {verdict.text}
          </span>
        </button>
      )}

      {/* Responsive 2-column layout on >=768px (md:) */}
      <div className={`grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5 items-start ${isStale ? 'opacity-70' : ''}`}>
        {/* LEFT COLUMN */}
        <div className="md:col-span-7 space-y-4 sm:space-y-5">
          {/* 2. ENERGY FLOW DIAGRAM */}
          <EnergyFlow
            soc={displaySoc}
            totalPowerW={displayPowerW}
            totalCurrentA={displayCurrentA}
            remainingAh={displayRemainingAh}
            nominalAh={displayCapacityAh}
            isOffline={isStale && !hasLastKnown}
            chemistryUnknown={fleetChemistryUnknown}
          />

          {/* 3. THREE METRIC TILES */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
            {/* Voltage */}
            <div className="jbd-card rounded-2xl p-3 sm:p-4 shadow-md min-w-0">
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <span
                  className="text-[11px] sm:text-xs font-medium truncate inline-flex items-center gap-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t.metrics.voltage}
                  <InfoTip term="soc" className="hidden sm:inline-flex" />
                </span>
                <Zap className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-cyan)' }} aria-hidden="true" />
              </div>
              <div
                className="text-lg sm:text-2xl font-extrabold tabular-nums truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {displayAvgVoltage <= 0 ? '—' : `${displayAvgVoltage.toFixed(1)} ${t.metrics.voltUnit}`}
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
                  aria-hidden="true"
                  style={{
                    color:
                      displayCurrentA > 0.3
                        ? 'var(--accent-emerald)'
                        : displayCurrentA < -0.3
                        ? 'var(--accent-cyan)'
                        : 'var(--text-muted)',
                  }}
                />
              </div>
              <div
                className="text-lg sm:text-2xl font-extrabold tabular-nums truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {`${displayCurrentA >= 0 ? '+' : '−'}${Math.abs(displayCurrentA).toFixed(1)} ${t.metrics.ampUnit}`}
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
                  aria-hidden="true"
                  style={{
                    color:
                      displayMaxTempC !== null && displayMaxTempC >= tempWarnThreshold
                        ? 'var(--accent-amber)'
                        : 'var(--accent-emerald)',
                  }}
                />
              </div>
              <div
                className="text-lg sm:text-2xl font-extrabold tabular-nums truncate"
                style={{
                  color:
                    displayMaxTempC !== null && displayMaxTempC >= tempWarnThreshold
                      ? 'var(--accent-amber)'
                      : 'var(--text-primary)',
                }}
              >
                {displayMaxTempC === null ? '—' : `${displayMaxTempC.toFixed(1)} °C`}
              </div>
            </div>
          </div>

          {/* 3.5 DEVICE UPDATE BANNER */}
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

            const updateSummary = visibleUpdates
              .map(
                (d) =>
                  `${d.name}: ${
                    d.currentVersion !== 'unknown' ? `v${d.currentVersion}` : '?'
                  } → v${d.latestVersion}`
              )
              .join(' · ');

            return (
              <div
                className="rounded-2xl p-3.5 sm:p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                style={{
                  backgroundColor: 'rgba(34, 211, 238, 0.10)',
                  borderColor: 'rgba(34, 211, 238, 0.45)',
                }}
              >
                <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                  <ArrowUpCircle
                    className="w-5 h-5 shrink-0 mt-0.5 sm:mt-0"
                    style={{ color: 'var(--accent-cyan)' }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div
                      className="text-xs sm:text-sm font-bold leading-snug"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {t.fwUpdate.bannerPrefix} {n} {unitWord}
                    </div>
                    <div
                      className="text-[11px] font-mono truncate opacity-85 mt-0.5"
                      style={{ color: 'var(--text-muted)' }}
                      title={updateSummary}
                    >
                      {updateSummary}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {onOpenFirmwareUpdates && (
                    <button
                      type="button"
                      onClick={() => onOpenFirmwareUpdates(visibleUpdates[0]?.id)}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold transition-colors cursor-pointer"
                    >
                      {t.fwUpdate.viewBtn}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => firmwareUpdates.dismissCurrentUpdates()}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer hover:opacity-80"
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

          {/* Legacy MQTT Format Warning Banner */}
          <LegacyMqttBanner />

          {/* Live Hub / Node OTA Status Banner */}
          <HubOtaStatusBanner />

          {/* Slot Conflict Banner (instructs user to open Node web page and change battery ID) */}
          {warnings.slotConflicts.length > 0 && (
            <div
              role="alert"
              className="rounded-2xl p-3.5 sm:p-4 border border-rose-500/55 bg-rose-500/12 flex items-start gap-3"
            >
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-500" aria-hidden="true" />
              <div className="text-xs sm:text-sm min-w-0 flex-1 space-y-2">
                <div>
                  <div className="font-bold text-rose-600 dark:text-rose-300">
                    {uk
                      ? 'Потрібно змінити номер батареї на вузлі'
                      : 'Change battery number on the node'}
                  </div>
                  <div className="mt-0.5 leading-snug" style={{ color: 'var(--text-primary)' }}>
                    {uk
                      ? 'Після появи хаба виявлено конфлікт або номер, обраний без хаба. Перейдіть на веб-сторінку вузла та змініть номер батареї на вільний.'
                      : 'After the Hub appeared, a slot conflict or number picked offline was detected. Open the Node web page and change the battery number to a free one.'}
                  </div>
                </div>
                <div className="space-y-1.5">
                  {warnings.slotConflicts.map((sc, idx) => {
                    const nodeUrl = getNodeWebUrl(sc.ip);
                    const scFreshness = getDeviceIpFreshness({
                      online: hubFreshness.isOnline,
                      hasData: true,
                      lastReceivedAt: sc.lastReceivedAt ?? (hubFreshness.isOnline ? mqttCloudService.lastReceivedAt : 0),
                      hubOnline: isMqttControlMode ? hubFreshness.isOnline : undefined,
                      presence: isMqttControlMode ? mqttCloudService.hubStatus : undefined,
                      isMqttMode: isMqttControlMode,
                      isDemo: sourceKind === 'demo',
                    });
                    const reasonLabel =
                      sc.reason === 1
                        ? (uk ? 'ID #1 зарезервовано хабом' : 'ID #1 reserved by Hub')
                        : sc.reason === 4
                        ? (uk ? 'Слот зарезервовано без прив’язаної батареї' : 'Slot reserved without bound battery')
                        : sc.reason === 3
                        ? (uk ? 'Номер було обрано без хаба' : 'Number was picked while Hub was offline')
                        : (uk ? 'Конфлікт із прив’язаним вузлом' : 'Conflicts with a bound node');
                    return (
                      <div
                        key={`${sc.nodeId}-${sc.mac}-${idx}`}
                        className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-bold">
                            #{sc.nodeId}{sc.name ? ` · ${sc.name}` : ''}
                          </span>
                          <span className="mx-1.5 opacity-60">·</span>
                          <span className="font-mono opacity-85">{sc.mac}</span>
                          <div className="text-[11px] opacity-85 mt-0.5">{reasonLabel}</div>
                        </div>
                        {nodeUrl && !isRemoteMqtt && scFreshness.isOnline ? (
                          <a
                            href={nodeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[32px] px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                          >
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            <span>{uk ? 'Відкрити вузол' : 'Open Node'}</span>
                          </a>
                        ) : !scFreshness.isOnline ? (
                          <span
                            className="min-h-[28px] px-2 py-0.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            ⚫ {ds.offlineShort} · {formatLastSeen(scFreshness.ageSec, uk)}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* 4. DETAILED WARNING BANNER */}
          {warnings.hasAny && warningParts.length > 0 && (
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
                aria-hidden="true"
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

          {/* 5. BATTERY BANK */}
          <section className="jbd-card rounded-2xl p-3.5 sm:p-5 shadow-lg">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
              <h3 className="text-sm sm:text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                {t.bank.title}
              </h3>
              <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {formatBatteryCountLabel(knownNodes.length, onlineNodes.length, uk)}
              </span>
            </div>

            {knownNodes.length > 0 && (() => {
              const totalAbsCurrentA = onlineNodes
                .filter((n) => n.bmsConnected)
                .reduce((sum, n) => sum + Math.abs(n.current || 0), 0);
              const totalStatus = currentLimits.getTotalCurrentStatus(totalAbsCurrentA, esp32WifiService.breakerTotalA);
              return (
                <div
                  className="mb-3 rounded-xl border px-3 py-2.5"
                  style={{
                    borderColor: 'var(--border-card)',
                    backgroundColor: 'var(--bg-card-alt)',
                  }}
                >
                  <CurrentLimitBar
                    currentA={totalStatus.totalAbsCurrentA}
                    limitA={totalStatus.limitA}
                    prefix={uk ? 'Сума:' : 'Total:'}
                    source={totalStatus.limitA !== null ? 'global_breaker' : null}
                  />
                </div>
              );
            })()}

            {forgetError && (
              <div
                role="alert"
                className="mb-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2"
              >
                <span>{forgetError}</span>
                <button
                  type="button"
                  onClick={() => setForgetError(null)}
                  className="font-bold opacity-80 hover:opacity-100 cursor-pointer"
                >
                  ×
                </button>
              </div>
            )}

            {bindFeedback && (
              <div
                role={bindFeedback.ok ? 'status' : 'alert'}
                className={`mb-3 rounded-xl border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
                  bindFeedback.ok
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200'
                    : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-200'
                }`}
              >
                <span>{bindFeedback.text}</span>
                <button
                  type="button"
                  onClick={() => setBindFeedback(null)}
                  className="font-bold opacity-80 hover:opacity-100 cursor-pointer"
                >
                  ×
                </button>
              </div>
            )}

            {knownNodes.length === 0 ? (
              <div
                className="rounded-xl border border-dashed p-6 text-center text-sm"
                style={{
                  borderColor: 'var(--border-card)',
                  backgroundColor: 'var(--bg-card-alt)',
                  color: 'var(--text-muted)',
                }}
              >
                {uk ? 'Немає батарей: підключіть пристрій' : 'No batteries: connect a device'}
              </div>
            ) : (() => {
              const sortedKnown = [...knownNodes]
                .sort((a, b) => {
                  const aHub = a.local || a.id === 1 ? 0 : 1;
                  const bHub = b.local || b.id === 1 ? 0 : 1;
                  if (aHub !== bHub) return aHub - bHub;
                  return a.id - b.id;
                })
                .slice(0, 10);
              const cnt = sortedKnown.length;
              const layoutClass =
                cnt === 1
                  ? 'grid grid-cols-1 gap-3'
                  : cnt <= 5
                  ? 'grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5'
                  : 'grid grid-cols-3 sm:grid-cols-5 gap-1.5 sm:gap-2.5';

              return (
                <div className={layoutClass}>
                  {sortedKnown.map((node) => {
                    const isHub = Boolean(node.local || node.id === 1);
                    const isRemoteNode = !isHub && node.id >= 2;
                    const nodeMac = (node.boundMac || node.mac || '').trim().toUpperCase();
                    const shortMac = formatShortMac(nodeMac);
                    const isBound = Boolean(node.bound);
                    const verRaw = (node.version || '').trim().replace(/^v/i, '');
                    const verMatch = /^(\d+)\.(\d+)\.(\d+)/.exec(verRaw);
                    const isLegacyNoAirBind =
                      Boolean(node.legacyAirBindUnsupported) ||
                      (verMatch !== null &&
                        (Number(verMatch[1]) < 1 ||
                          (Number(verMatch[1]) === 1 &&
                            Number(verMatch[2]) === 0 &&
                            Number(verMatch[3]) <= 86)));
                    const nodeUnconfirmed =
                      isRemoteNode &&
                      isBound &&
                      (isLegacyNoAirBind ||
                        (Boolean(node.boardOnline || node.online) && node.nodeHubBound === false));
                    const fb = translations[lang].fleetBind;
                    const legacyHintText = fb.legacyUsbHint.replace(
                      '{ver}',
                      verRaw ? `v${verRaw}` : 'v1.0.86'
                    );
                    const isReservedUnbound = isRemoteNode && Boolean(node.reserved) && !isBound;
                    const canBind = isRemoteNode && !isBound && Boolean(nodeMac);
                    const canUnbind = isRemoteNode && (isBound || node.online);
                    const canForget = !node.online && isRemoteNode;
                    const isBusy = bindBusyId === node.id;
                    const remoteCmdBlocked = isMqttControlMode && Boolean(mqttTargetBlock);
                    const isRow = cnt >= 2 && cnt <= 5;
                    const wrapCls = isRow ? 'sm:flex-1 sm:min-w-[110px]' : '';
                    return (
                      <div key={node.id} className={`flex flex-col gap-1.5 min-w-0 ${wrapCls}`}>
                        <BatteryIcon
                          node={node}
                          isSelected={selectedNodeId === node.id}
                          onSelect={handleSelectNode}
                          tempWarningThreshold={tempWarnThreshold}
                          variant={cnt === 1 ? 'large' : 'compact'}
                          subtitleOverride={
                            isReservedUnbound
                              ? `${uk ? 'Невідомо: не прив’язано або зникла' : 'Unknown: unbound or missing'}${
                                  node.lastSeenSec < 999999 ? ` · ${formatLastSeen(node.lastSeenSec, uk)}` : ''
                                }`
                              : !node.online
                              ? `${uk ? 'Офлайн, остання відома:' : 'Offline, last seen:'} ${formatLastSeen(node.lastSeenSec, uk)}`
                              : undefined
                          }
                        />
                        {isRemoteNode && (
                          <div className="flex flex-col items-center justify-center gap-1 px-0.5 text-[10px]">
                            <div className="flex flex-wrap items-center justify-center gap-1">
                              {shortMac && (
                                <span
                                  title={nodeMac}
                                  className="font-mono opacity-80"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {shortMac}
                                </span>
                              )}
                              <span
                                title={nodeUnconfirmed ? (isLegacyNoAirBind ? legacyHintText : fb.boundUnconfirmed) : undefined}
                                className={`px-1.5 py-0.5 rounded border font-semibold leading-tight text-center ${
                                  nodeUnconfirmed
                                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : isBound
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                    : isReservedUnbound
                                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {nodeUnconfirmed
                                  ? fb.boundUnconfirmed
                                  : isBound
                                  ? fb.bound
                                  : isReservedUnbound
                                  ? fb.reservedUnbound
                                  : fb.unbound}
                              </span>
                            </div>
                            {isLegacyNoAirBind && (
                              <span className="text-[9px] leading-tight text-center text-amber-700 dark:text-amber-300">
                                {legacyHintText}
                              </span>
                            )}
                          </div>
                        )}
                        {canBind && (
                          <button
                            type="button"
                            disabled={isBusy || remoteCmdBlocked}
                            title={remoteCmdBlocked ? mqttTargetBlock?.message : nodeMac}
                            onClick={() => handleBindNode(node.id, nodeMac)}
                            className="w-full min-h-[28px] px-2 py-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 text-[10px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            <Link2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>{uk ? 'Прив’язати сюди' : 'Bind here'}</span>
                          </button>
                        )}
                        {canUnbind && (
                          confirmUnbindId === node.id ? (
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                disabled={isBusy || remoteCmdBlocked}
                                onClick={() => handleConfirmUnbind(node.id)}
                                className="flex-1 min-h-[28px] px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                {uk ? 'Підтвердити' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmUnbindId(null)}
                                className="min-h-[28px] px-2 py-1 rounded-lg border text-[10px] font-semibold cursor-pointer"
                                style={{ borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
                              >
                                {uk ? 'Ні' : 'No'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy || remoteCmdBlocked}
                              title={remoteCmdBlocked ? mqttTargetBlock?.message : undefined}
                              onClick={() => setConfirmUnbindId(node.id)}
                              className="w-full min-h-[28px] px-2 py-1 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[10px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              <Unlink2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>{uk ? 'Відв’язати' : 'Unbind'}</span>
                            </button>
                          )
                        )}
                        {canForget && (
                          confirmForgetId === node.id ? (
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                disabled={remoteCmdBlocked}
                                onClick={() => handleConfirmForget(node.id)}
                                className="flex-1 min-h-[28px] px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                              >
                                {uk ? 'Підтвердити' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmForgetId(null)}
                                className="min-h-[28px] px-2 py-1 rounded-lg border text-[10px] font-semibold cursor-pointer"
                                style={{ borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
                              >
                                {uk ? 'Ні' : 'No'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={remoteCmdBlocked}
                              title={remoteCmdBlocked ? mqttTargetBlock?.message : undefined}
                              onClick={() => setConfirmForgetId(node.id)}
                              className="w-full min-h-[28px] px-2 py-1 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 text-[10px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              <Trash2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>{uk ? 'Забути' : 'Forget'}</span>
                            </button>
                          )
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </section>
        </div>

        {/* RIGHT COLUMN */}
        <div className="md:col-span-5 space-y-4 sm:space-y-5">
          {/* 6. 24H POWER CHART */}
          <PowerChart points={powerSeries} />

          {/* 7. CHARGE / DISCHARGE SWITCHES */}
          <section className="jbd-card rounded-2xl p-4 sm:p-5 shadow-lg">
            <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
              <div>
                <h3
                  className="text-sm sm:text-base font-bold inline-flex items-center gap-1.5"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <span>{t.controls.title}</span>
                  <span
                    className="px-2 py-0.5 rounded-md text-xs font-semibold border"
                    style={{
                      backgroundColor: 'rgba(34, 211, 238, 0.12)',
                      borderColor: 'rgba(34, 211, 238, 0.35)',
                      color: 'var(--accent-cyan)',
                    }}
                  >
                    #{selectedNodeId}
                  </span>
                  <InfoTip term="mosfet" />
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  {t.controls.subtitle} ({uk ? `Батарея #${selectedNodeId}` : `Battery #${selectedNodeId}`}
                  {selectedNode ? ` · ${getBatteryDisplayName(selectedNode.id, selectedNode.name, selectedNode.bmsName, uk)}` : ''})
                </p>
              </div>
              {selectedNode &&
                (selectedNodeFreshness.isOnline && selectedNodeWebUrl ? (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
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
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors hover:brightness-110 shrink-0"
                      style={{
                        backgroundColor: 'rgba(34, 211, 238, 0.10)',
                        borderColor: 'rgba(34, 211, 238, 0.35)',
                        color: 'var(--accent-cyan)',
                      }}
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {selectedNodeIp}{' '}
                        <span className="opacity-80 font-normal" style={{ color: 'var(--text-muted)' }}>
                          ({formatUpdatedAgoText(selectedNodeFreshness.ageSec, uk)})
                        </span>
                      </span>
                    </a>
                    {selectedNodeFreshness.isOutdated && (
                      <span className="px-2 py-0.5 rounded-lg border border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                        ⚠️ {ds.outdatedAddress}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <span
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-semibold"
                      style={{
                        backgroundColor: 'var(--bg-card-alt)',
                        borderColor: 'var(--border-card)',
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
                  </div>
                ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              {/* Charge Switch Card */}
              <button
                type="button"
                role="switch"
                aria-checked={mosfet.chargeEnabled}
                aria-label={`${t.controls.chargeTitle}: ${mosfet.chargeEnabled ? t.controls.enabled : t.controls.disabled}`}
                disabled={!mosfet.canControl || mosfet.busy}
                onClick={handleToggleCharge}
                className="min-h-[108px] p-3.5 sm:p-4 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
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
                    <BatteryCharging className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <span
                    className="w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0"
                    style={{
                      backgroundColor: mosfet.chargeEnabled ? '#10b981' : '#64748b',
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
                    color:
                      mosfet.pendingWhich === 'chg' || mosfet.isStale
                        ? 'var(--accent-amber)'
                        : mosfet.chargeEnabled
                        ? 'var(--accent-emerald)'
                        : 'var(--text-muted)',
                  }}
                >
                  {mosfet.pendingWhich === 'chg'
                    ? `${uk ? 'Виконується…' : 'Executing…'} (${fmtMosfetCur(mosfet.chargeEnabled)})`
                    : !mosfet.isKnown
                    ? t.controls.statusUnknown
                    : mosfet.isStale
                    ? t.controls.statusStale
                    : mosfet.chargeEnabled
                    ? t.controls.enabled
                    : t.controls.disabled}
                </div>
                {!mosfet.isStale && !mosfet.chargeEnabled && mosfet.chargeReason && (
                  <div className="text-[11px] mt-1 leading-snug" style={{ color: 'var(--accent-amber)' }}>
                    {uk ? 'Захист' : 'Protection'}: {mosfet.chargeReason}
                  </div>
                )}
              </button>

              {/* Discharge Switch Card */}
              <button
                type="button"
                role="switch"
                aria-checked={mosfet.dischargeEnabled}
                aria-label={`${t.controls.dischargeTitle}: ${fmtMosfetCur(mosfet.dischargeEnabled)}`}
                disabled={!mosfet.canControl || mosfet.busy}
                onClick={handleToggleDischarge}
                className="min-h-[108px] p-3.5 sm:p-4 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                style={{
                  backgroundColor: mosfet.dischargeEnabled && !mosfet.isStale
                    ? 'rgba(34, 211, 238, 0.10)'
                    : 'var(--bg-card-alt)',
                  borderColor: mosfet.dischargeEnabled && !mosfet.isStale
                    ? 'rgba(34, 211, 238, 0.50)'
                    : 'var(--border-card)',
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center"
                    style={{
                      backgroundColor: mosfet.dischargeEnabled && !mosfet.isStale
                        ? 'rgba(34, 211, 238, 0.18)'
                        : 'rgba(141, 162, 189, 0.12)',
                      color: mosfet.dischargeEnabled && !mosfet.isStale ? 'var(--accent-cyan)' : 'var(--text-muted)',
                    }}
                  >
                    <Power className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <span
                    className="w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0"
                    style={{
                      backgroundColor: mosfet.isStale ? '#d97706' : mosfet.dischargeEnabled ? '#0891b2' : '#64748b',
                      justifyContent: mosfet.dischargeEnabled && !mosfet.isStale ? 'flex-end' : 'flex-start',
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
                    color:
                      mosfet.pendingWhich === 'dsg' || mosfet.isStale
                        ? 'var(--accent-amber)'
                        : mosfet.dischargeEnabled
                        ? 'var(--accent-cyan)'
                        : 'var(--text-muted)',
                  }}
                >
                  {mosfet.pendingWhich === 'dsg'
                    ? `${uk ? 'Виконується…' : 'Executing…'} (${fmtMosfetCur(mosfet.dischargeEnabled)})`
                    : !mosfet.isKnown
                    ? t.controls.statusUnknown
                    : mosfet.isStale
                    ? t.controls.statusStale
                    : mosfet.dischargeEnabled
                    ? t.controls.enabled
                    : t.controls.disabled}
                </div>
                {!mosfet.isStale && !mosfet.dischargeEnabled && mosfet.dischargeReason && (
                  <div className="text-[11px] mt-1 leading-snug" style={{ color: 'var(--accent-amber)' }}>
                    {uk ? 'Захист' : 'Protection'}: {mosfet.dischargeReason}
                  </div>
                )}
              </button>
            </div>

            {mosfet.mismatchDetails.length > 0 && (
              <div
                role="alert"
                className="mt-3 rounded-xl p-2.5 text-xs space-y-1 border"
                style={{
                  backgroundColor: 'rgba(245, 158, 11, 0.12)',
                  borderColor: 'rgba(245, 158, 11, 0.45)',
                  color: 'var(--accent-amber)',
                }}
              >
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t.controls.mismatchTitle}</span>
                </div>
                {mosfet.mismatchDetails.map((line, idx) => (
                  <div key={idx}>{line}</div>
                ))}
              </div>
            )}

            {mosfet.error && (
              <div
                role="alert"
                className="mt-3 rounded-xl p-2.5 text-xs flex items-center gap-2 border"
                style={{
                  backgroundColor: 'rgba(244, 63, 94, 0.12)',
                  borderColor: 'rgba(244, 63, 94, 0.45)',
                  color: '#fda4af',
                }}
              >
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" aria-hidden="true" />
                <span className="flex-1 font-medium">{mosfet.error}</span>
                <button
                  type="button"
                  onClick={mosfet.clearError}
                  aria-label={uk ? 'Закрити помилку' : 'Dismiss error'}
                  className="p-1 rounded-lg hover:bg-rose-500/20 text-rose-300 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {!mosfet.canControl && mosfet.disabledReason && (
              sourceKind === 'mqtt_online' && !mqttCloudService.legacyOnlyDetected ? (
                <div
                  className="mt-3 rounded-xl p-2.5 text-xs space-y-1.5 border"
                  style={{
                    backgroundColor: 'var(--bg-card-alt)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" style={{ color: mqttCloudService.ctrlState === 'connected' ? 'var(--accent-emerald)' : 'var(--accent-amber)' }} aria-hidden="true" />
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
                            className="font-semibold underline underline-offset-2 cursor-pointer text-left hover:opacity-90 transition-opacity"
                            style={{ color: 'var(--accent-amber)' }}
                          >
                            {t.controls.signInAsAdminBtn}
                          </button>
                          <span className="ml-1.5 opacity-80">
                            ({t.controls.signInAsAdminHint})
                          </span>
                        </div>
                      ) : (
                        <div className="font-semibold" style={{ color: 'var(--accent-emerald)' }}>
                          {t.controls.adminSignedInLabel}
                        </div>
                      )}
                      <div>
                        <span>{t.controls.hubMosfetPermLabel} </span>
                        <span
                          className="font-semibold"
                          style={{
                            color: mqttCloudService.allowMosfet
                              ? 'var(--accent-emerald)'
                              : 'var(--accent-amber)',
                          }}
                        >
                          {mqttCloudService.allowMosfet
                            ? t.controls.hubMosfetPermOn
                            : t.controls.hubMosfetPermOff}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  className="mt-3 rounded-xl p-2.5 text-xs flex items-start gap-2 border"
                  style={{
                    backgroundColor: 'var(--bg-card-alt)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent-amber)' }} aria-hidden="true" />
                  <span>{mosfet.disabledReason}</span>
                </div>
              )
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
