import { useState, useEffect, useCallback } from 'react';
import { bleManager } from './bleManager';
import { esp32WifiService, MeshNodeInfo, IdConflict, SlotConflict, isNodeVisibleInFleet } from './esp32WifiService';
import { mqttCloudService } from './mqttCloudService';
import { langManager, translations } from './i18n';

export type EnergySourceKind =
  | 'demo'
  | 'mqtt_online'
  | 'mqtt_offline'
  | 'wifi'
  | 'ble'
  | 'offline';

export interface PowerSample {
  p: number;
  t?: number;
}

export interface SystemWarnings {
  noBmsCount: number;
  noBmsIds: number[];
  offlineCount: number;
  offlineIds: number[];
  highTempC: number | null;
  activeProtections: string[];
  idConflicts: IdConflict[];
  slotConflicts: SlotConflict[];
  reservedUnboundIds: number[];
  hasAny: boolean;
}

const DEFAULT_MQTT_INTERVAL_SEC = 10; // Matches firmware/mqtt_cloud.h Hub heartbeat interval (10000ms)

export function useEnergySource() {
  const [, setTick] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [lastBleUpdateMs, setLastBleUpdateMs] = useState<number>(0);
  const [lastWifiUpdateMs, setLastWifiUpdateMs] = useState<number>(0);
  const [mosfetBusy, setMosfetBusy] = useState(false);

  useEffect(() => {
    const bump = () => {
      setNowMs(Date.now());
      if (bleManager.connectionState === 'connected' || bleManager.isSimulationMode) {
        setLastBleUpdateMs(Date.now());
      }
      if (esp32WifiService.isConnected() || esp32WifiService.isDemoMode) {
        setLastWifiUpdateMs(Date.now());
      }
      setTick((t) => t + 1);
    };

    const unsubBle = bleManager.subscribe(bump);
    const unsubWifi = esp32WifiService.subscribe(bump);
    const unsubMqtt = mqttCloudService.subscribe(bump);
    const unsubLang = langManager.subscribe(bump);

    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      unsubBle();
      unsubWifi();
      unsubMqtt();
      unsubLang();
      window.clearInterval(timer);
    };
  }, []);

  // Poll PSRAM 30s history from Hub when locally connected over Wi-Fi
  useEffect(() => {
    const isWifiLive =
      esp32WifiService.isConnected() &&
      !esp32WifiService.isDemoMode &&
      mqttCloudService.connectionState !== 'connected';
    if (!isWifiLive) return;

    esp32WifiService.fetchHistory(esp32WifiService.selectedNodeId, 120);
    const id = window.setInterval(() => {
      if (esp32WifiService.isConnected() && !esp32WifiService.isDemoMode) {
        esp32WifiService.fetchHistory(esp32WifiService.selectedNodeId, 120);
      }
    }, 30000);
    return () => window.clearInterval(id);
  }, [esp32WifiService.status.state, esp32WifiService.selectedNodeId]);

  const lang = langManager.lang;
  const t = translations[lang].fleetHome;

  const isDemo = bleManager.isSimulationMode || esp32WifiService.isDemoMode;
  const isMqttConnected = mqttCloudService.connectionState === 'connected';
  const isWifiConnected = esp32WifiService.isConnected() && !isDemo;
  const isBleConnected = bleManager.connectionState === 'connected' && !isDemo;

  // MQTT staleness threshold: offline if data is older than 3 * intervalSec (30s, matches mqttCloudService.isStale)
  const staleThresholdMs = 3 * DEFAULT_MQTT_INTERVAL_SEC * 1000;
  const mqttAgeMs =
    mqttCloudService.lastUpdateMs > 0 ? Math.max(0, nowMs - mqttCloudService.lastUpdateMs) : Infinity;
  const isMqttLive =
    isMqttConnected &&
    mqttCloudService.hubStatus === 'online' &&
    mqttAgeMs <= staleThresholdMs;

  let sourceKind: EnergySourceKind = 'offline';
  if (isDemo) {
    sourceKind = 'demo';
  } else if (isMqttConnected) {
    sourceKind = isMqttLive ? 'mqtt_online' : 'mqtt_offline';
  } else if (isWifiConnected) {
    sourceKind = 'wifi';
  } else if (isBleConnected) {
    sourceKind = 'ble';
  }

  // Determine nodes list: in standalone BLE mode without mesh, map live BLE data to Node #1
  const rawNodes = esp32WifiService.nodesList;
  const meshHasOnline = rawNodes.some((n) => n.online);
  const bms = bleManager.bmsData;

  const nodes: MeshNodeInfo[] =
    sourceKind === 'mqtt_offline' || sourceKind === 'offline'
      ? rawNodes.map((slot) => ({ ...slot, online: false }))
      : sourceKind === 'ble' && !meshHasOnline
      ? rawNodes.map((slot, idx) =>
          idx === 0
            ? {
                ...slot,
                id: 1,
                name: slot.name && slot.name !== (lang === 'uk' ? 'Батарея 1' : 'Battery 1') ? slot.name : (bms.hardwareName || 'JBD-BMS'),
                bmsName: bms.hardwareName || slot.bmsName || '',
                known: true,
                online: true,
                bmsConnected: true,
                lastSeenSec: 0,
                voltage: bms.totalVoltage,
                current: bms.current,
                soc: bms.soc,
                power: bms.power,
                capacityRemaining: bms.remainingCapacity,
                capacityTotal: bms.nominalCapacity,
                cellCount: bms.cellCount,
                fetStatus: (bms.chargeMosEnabled ? 1 : 0) | (bms.dischargeMosEnabled ? 2 : 0),
                temperatures: bms.temperatures,
                cellVoltages: bms.cells.map((c) => c.voltage),
              }
            : slot
        )
      : rawNodes;

  const isHubBackedSource =
    sourceKind === 'wifi' || sourceKind === 'mqtt_online' || sourceKind === 'mqtt_offline';
  const knownNodes = nodes.filter((n) => isNodeVisibleInFleet(n, isHubBackedSource));
  const knownCount = knownNodes.length;
  const onlineNodes = knownNodes.filter((n) => n.online);
  const activeBatteryCount =
    sourceKind === 'offline' || sourceKind === 'mqtt_offline'
      ? 0
      : sourceKind === 'ble' && !meshHasOnline
      ? 1
      : onlineNodes.length;

  let lastDataMs = 0;
  if (sourceKind === 'mqtt_online' || sourceKind === 'mqtt_offline') {
    lastDataMs = mqttCloudService.lastUpdateMs;
  } else if (sourceKind === 'wifi') {
    lastDataMs = lastWifiUpdateMs || nowMs;
  } else if (sourceKind === 'ble' || sourceKind === 'demo') {
    lastDataMs = Math.max(lastBleUpdateMs, lastWifiUpdateMs) || nowMs;
  }
  const secondsAgo =
    lastDataMs > 0 ? Math.max(0, Math.floor((nowMs - lastDataMs) / 1000)) : null;

  const connectedNodes = onlineNodes.filter((n) => n.bmsConnected);
  const noBmsNodes = onlineNodes.filter((n) => !n.bmsConnected);

  // Aggregated telemetry (real data only; zeros when offline)
  const useSingleBle = sourceKind === 'ble' && !meshHasOnline;
  const totalCurrentA = useSingleBle
    ? bms.current
    : connectedNodes.reduce((sum, n) => sum + (n.current || 0), 0);
  const totalPowerW = useSingleBle
    ? bms.power
    : connectedNodes.reduce((sum, n) => sum + (n.power || 0), 0);

  const validVoltages = useSingleBle
    ? bms.totalVoltage > 0
      ? [bms.totalVoltage]
      : []
    : connectedNodes.map((n) => n.voltage).filter((v) => v > 0);
  const avgVoltage =
    validVoltages.length > 0
      ? validVoltages.reduce((a, b) => a + b, 0) / validVoltages.length
      : 0;

  const totalRemainingAh = useSingleBle
    ? bms.remainingCapacity
    : connectedNodes.reduce((sum, n) => sum + (n.capacityRemaining || 0), 0);
  const totalCapacityAh = useSingleBle
    ? bms.nominalCapacity
    : connectedNodes.reduce((sum, n) => sum + (n.capacityTotal || 0), 0);

  const aggSoc = useSingleBle
    ? bms.soc
    : totalCapacityAh > 0
    ? Math.round((totalRemainingAh / totalCapacityAh) * 100)
    : connectedNodes.length > 0
    ? Math.round(connectedNodes.reduce((sum, n) => sum + (n.soc || 0), 0) / connectedNodes.length)
    : 0;

  const allTemps: number[] = [];
  if (useSingleBle) {
    allTemps.push(...(bms.temperatures || []).filter((v) => v > -100 && v < 140));
  } else {
    for (const n of connectedNodes) {
      if (n.temperatures && n.temperatures.length > 0) {
        allTemps.push(...n.temperatures.filter((v) => v > -100 && v < 140));
      }
    }
    if (allTemps.length === 0 && (isWifiConnected || isDemo || isMqttLive) && bms.temperatures?.length) {
      allTemps.push(...bms.temperatures.filter((v) => v > -100 && v < 140));
    }
  }
  const maxTempC = allTemps.length > 0 ? Math.max(...allTemps) : null;

  // Warnings based on existing alert / protection logic
  const activeProtections: string[] = [];
  const prot = bms.protection;
  if (prot) {
    if (prot.cellOverVoltage) activeProtections.push(t.warnings.protections.cellOverVoltage);
    if (prot.cellUnderVoltage) activeProtections.push(t.warnings.protections.cellUnderVoltage);
    if (prot.packOverVoltage) activeProtections.push(t.warnings.protections.packOverVoltage);
    if (prot.packUnderVoltage) activeProtections.push(t.warnings.protections.packUnderVoltage);
    if (prot.chargeOverTemp || prot.dischargeOverTemp) activeProtections.push(t.warnings.protections.overTemp);
    if (prot.chargeUnderTemp || prot.dischargeUnderTemp) activeProtections.push(t.warnings.protections.underTemp);
    if (prot.chargeOverCurrent || prot.dischargeOverCurrent) activeProtections.push(t.warnings.protections.overCurrent);
    if (prot.shortCircuit) activeProtections.push(t.warnings.protections.shortCircuit);
    if (prot.icError) activeProtections.push(t.warnings.protections.afeError);
    if (prot.mosfetLock) activeProtections.push(t.warnings.protections.mosLock);
  }

  const highTempThreshold = bleManager.thresholds?.tempHigh ?? 45;
  const highTempC = maxTempC !== null && maxTempC >= highTempThreshold ? maxTempC : null;

  const offlineNodesInMesh =
    sourceKind === 'wifi' || sourceKind === 'mqtt_online' || sourceKind === 'demo'
      ? knownNodes.filter((n) => !n.online)
      : [];

  const idConflicts =
    sourceKind === 'wifi' || sourceKind === 'mqtt_online'
      ? esp32WifiService.idConflicts || []
      : [];

  const slotConflicts =
    sourceKind === 'wifi' || sourceKind === 'mqtt_online'
      ? esp32WifiService.slotConflicts || []
      : [];

  const reservedUnboundIds = isHubBackedSource
    ? knownNodes
        .filter((n) => !n.local && n.id >= 2 && n.reserved && !n.bound)
        .map((n) => n.id)
    : [];

  const warnings: SystemWarnings = {
    noBmsCount: noBmsNodes.length,
    noBmsIds: noBmsNodes.map((n) => n.id),
    offlineCount: offlineNodesInMesh.length,
    offlineIds: offlineNodesInMesh.map((n) => n.id),
    highTempC,
    activeProtections,
    idConflicts,
    slotConflicts,
    reservedUnboundIds,
    hasAny:
      noBmsNodes.length > 0 ||
      offlineNodesInMesh.length > 0 ||
      highTempC !== null ||
      activeProtections.length > 0 ||
      idConflicts.length > 0 ||
      slotConflicts.length > 0 ||
      reservedUnboundIds.length > 0,
  };

  // Power chart series (only real recorded points; demo points only in demo mode)
  const powerSeries: PowerSample[] =
    esp32WifiService.historyPoints.length > 0
      ? esp32WifiService.historyPoints.map((pt) => ({ p: pt.p, t: pt.t }))
      : bleManager.history.length > 0
      ? bleManager.history.map((h) => ({ p: h.power, t: h.timestamp }))
      : [];

  // MOSFET control availability for selected node
  const selectedNodeId = esp32WifiService.selectedNodeId;
  const selectedNode = nodes.find((n) => n.id === selectedNodeId);
  const selectedNodeOnline =
    sourceKind === 'demo' ||
    sourceKind === 'ble' ||
    Boolean(selectedNode && selectedNode.online);

  const chargeEnabled =
    selectedNode && selectedNode.fetStatus !== undefined
      ? (selectedNode.fetStatus & 0x01) !== 0
      : bms.chargeMosEnabled;
  const dischargeEnabled =
    selectedNode && selectedNode.fetStatus !== undefined
      ? (selectedNode.fetStatus & 0x02) !== 0
      : bms.dischargeMosEnabled;

  let canControlMosfet = false;
  let mosfetDisabledReason = '';
  if (sourceKind === 'offline' || sourceKind === 'mqtt_offline' || !selectedNodeOnline) {
    canControlMosfet = false;
    mosfetDisabledReason = t.controls.disabledOffline;
  } else if (sourceKind === 'mqtt_online') {
    if (mqttCloudService.legacyOnlyDetected) {
      canControlMosfet = false;
      mosfetDisabledReason = mqttCloudService.getLegacyMqttMessage(lang === 'uk');
    } else {
      canControlMosfet =
        mqttCloudService.ctrlState === 'connected' && mqttCloudService.allowMosfet === true;
      if (!canControlMosfet) {
        mosfetDisabledReason = t.controls.disabledMqtt;
      }
    }
  } else {
    // Local Wi-Fi HTTP, BLE, or Demo
    canControlMosfet = true;
  }

  const applyMosfet = useCallback(
    async (nextChg: boolean, nextDsg: boolean) => {
      if (!canControlMosfet || mosfetBusy) return;
      setMosfetBusy(true);
      try {
        if (sourceKind === 'mqtt_online') {
          const mask = (!nextChg ? 0x01 : 0x00) | (!nextDsg ? 0x02 : 0x00);
          await mqttCloudService.sendMosfetCommand(selectedNodeId, mask);
        } else {
          await bleManager.setMosfetState(nextChg, nextDsg);
        }
      } finally {
        setMosfetBusy(false);
      }
    },
    [canControlMosfet, mosfetBusy, sourceKind, selectedNodeId]
  );

  const refreshNow = useCallback(async () => {
    if (isWifiConnected) {
      await esp32WifiService.fetchNodes();
      await esp32WifiService.fetchActiveNodeTelemetry();
      await esp32WifiService.fetchHistory(esp32WifiService.selectedNodeId, 120);
    }
  }, [isWifiConnected]);

  const forgetNode = useCallback(async (nodeId: number): Promise<{ ok: boolean; error?: string }> => {
    const uk = langManager.lang === 'uk';
    if (!isDemo && !isWifiConnected && isMqttConnected) {
      const targetBlock = mqttCloudService.getCommandTargetBlockError(uk);
      if (targetBlock) {
        return { ok: false, error: targetBlock.message };
      }
      const res = await mqttCloudService.sendForgetNodeCommand(nodeId);
      if (res.ok) {
        esp32WifiService.clearLocalNodeSlot(nodeId);
        return { ok: true };
      }
      const errText =
        res.error === 'control_not_connected'
          ? (uk ? 'Підключіть акаунт керування MQTT' : 'Connect MQTT control account')
          : res.error === 'legacy_mqtt_format' || res.error === 'cmd_not_subscribed' || res.error === 'no_hub_selected' || res.error === 'hub_version_unknown'
          ? (mqttCloudService.getCommandTargetBlockError(uk)?.message || res.error)
          : res.error === 'timeout'
          ? (uk ? 'Хаб не відповів на команду' : 'Hub did not respond to the command')
          : res.error || (uk ? 'Не вдалося забути вузол' : 'Failed to forget node');
      return { ok: false, error: errText };
    }
    return esp32WifiService.forgetNode(nodeId);
  }, [isDemo, isWifiConnected, isMqttConnected]);

  return {
    sourceKind,
    nodes,
    knownNodes,
    knownCount,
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
    mosfet: {
      chargeEnabled,
      dischargeEnabled,
      canControl: canControlMosfet,
      disabledReason: mosfetDisabledReason,
      busy: mosfetBusy,
      applyMosfet,
    },
    refreshNow,
    forgetNode,
  };
}
