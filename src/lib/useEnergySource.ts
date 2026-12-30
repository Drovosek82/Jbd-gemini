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

export function decodeProtectionCausesText(protWord: number, which: 'chg' | 'dsg' | 'all', uk: boolean): string {
  if (!protWord) return '';
  const causes: string[] = [];
  if ((protWord & 0x1000) !== 0) {
    causes.push(uk ? 'програмне блокування (0x1000)' : 'software lock (0x1000)');
  }
  if (which === 'chg') {
    if ((protWord & (0x0001 | 0x0004)) !== 0) causes.push(uk ? 'перезаряд (OVP)' : 'overcharge (OVP)');
    if ((protWord & 0x0100) !== 0) causes.push(uk ? 'перевантаження заряду (OCP)' : 'charge overcurrent (OCP)');
    if ((protWord & (0x0010 | 0x0020)) !== 0) causes.push(uk ? 'температура (OTP/UTP)' : 'temperature (OTP/UTP)');
  } else if (which === 'dsg') {
    if ((protWord & (0x0002 | 0x0008)) !== 0) causes.push(uk ? 'перерозряд (UVP)' : 'over-discharge (UVP)');
    if ((protWord & 0x0200) !== 0) causes.push(uk ? 'перевантаження розряду (OCP)' : 'discharge overcurrent (OCP)');
    if ((protWord & (0x0040 | 0x0080)) !== 0) causes.push(uk ? 'температура (OTP/UTP)' : 'temperature (OTP/UTP)');
  }
  if ((protWord & 0x0400) !== 0) causes.push(uk ? 'коротке замикання (КЗ)' : 'short circuit');
  if ((protWord & 0x0800) !== 0) causes.push(uk ? 'помилка AFE/IC' : 'AFE/IC error');
  if (causes.length === 0) {
    if ((protWord & (0x0001 | 0x0004)) !== 0) causes.push(uk ? 'перезаряд (OVP)' : 'overcharge (OVP)');
    if ((protWord & (0x0002 | 0x0008)) !== 0) causes.push(uk ? 'перерозряд (UVP)' : 'over-discharge (UVP)');
    if ((protWord & (0x0100 | 0x0200)) !== 0) causes.push(uk ? 'перевантаження (OCP)' : 'overcurrent (OCP)');
    if ((protWord & 0x00f0) !== 0) causes.push(uk ? 'температура' : 'temperature');
  }
  return causes.join(', ');
}

export function formatMqttMosfetError(err: string | undefined, uk: boolean): string {
  const raw = (err || '').trim();
  if (!raw) return uk ? 'Не вдалося перемкнути MOSFET' : 'Failed to switch MOSFET';
  if (raw.startsWith('rate_limit:')) {
    const sec = raw.slice('rate_limit:'.length) || '3';
    return uk ? `Зачекайте ${sec} с перед наступною командою MOSFET` : `Wait ${sec} s before next MOSFET command`;
  }
  if (raw === 'bms_not_connected') return uk ? 'BMS не підключена' : 'BMS is not connected';
  if (raw === 'no_response') return uk ? 'Немає відповіді від BMS' : 'No response from BMS';
  if (raw.startsWith('bms_rejected:')) {
    const code = raw.slice('bms_rejected:'.length);
    return uk ? `BMS відхилила команду (код ${code})` : `BMS rejected command (code ${code})`;
  }
  if (raw.startsWith('not_switched:')) {
    const hex = raw.slice('not_switched:'.length);
    const val = parseInt(hex, 16);
    const causes = Number.isFinite(val) ? decodeProtectionCausesText(val, 'all', uk) : '';
    return causes
      ? (uk ? `Команда прийнята, але ключ не перемкнувся (${causes})` : `Command accepted, but switch did not change (${causes})`)
      : (uk ? 'Команда прийнята, але ключ не перемкнувся' : 'Command accepted, but switch did not change');
  }
  if (raw === 'state_unconfirmed') {
    return uk ? 'Команда прийнята, але ключ не перемкнувся' : 'Command accepted, but switch did not change';
  }
  if (raw === 'espnow_timeout' || raw === 'timeout') {
    return uk ? 'Немає відповіді від вузла/хаба (таймаут)' : 'No response from node/hub (timeout)';
  }
  if (raw === 'node_offline') return uk ? 'Вузол офлайн' : 'Node is offline';
  if (raw === 'radio_busy') return uk ? 'Радіо ESP-NOW зайняте' : 'ESP-NOW radio busy';
  if (raw === 'disabled') {
    return uk ? 'Керування MOSFET вимкнено в налаштуваннях хаба' : 'MOSFET control is disabled in hub settings';
  }
  if (raw === 'control_not_connected') {
    return uk ? 'Підключіть обліковий запис керування MQTT' : 'Connect MQTT control account';
  }
  return raw;
}

export function protectionToBitmask(p?: {
  cellOverVoltage?: boolean;
  cellUnderVoltage?: boolean;
  packOverVoltage?: boolean;
  packUnderVoltage?: boolean;
  chargeOverTemp?: boolean;
  chargeUnderTemp?: boolean;
  dischargeOverTemp?: boolean;
  dischargeUnderTemp?: boolean;
  chargeOverCurrent?: boolean;
  dischargeOverCurrent?: boolean;
  shortCircuit?: boolean;
  icError?: boolean;
  mosfetLock?: boolean;
}): number {
  if (!p) return 0;
  let w = 0;
  if (p.cellOverVoltage) w |= 0x0001;
  if (p.cellUnderVoltage) w |= 0x0002;
  if (p.packOverVoltage) w |= 0x0004;
  if (p.packUnderVoltage) w |= 0x0008;
  if (p.chargeOverTemp) w |= 0x0010;
  if (p.chargeUnderTemp) w |= 0x0020;
  if (p.dischargeOverTemp) w |= 0x0040;
  if (p.dischargeUnderTemp) w |= 0x0080;
  if (p.chargeOverCurrent) w |= 0x0100;
  if (p.dischargeOverCurrent) w |= 0x0200;
  if (p.shortCircuit) w |= 0x0400;
  if (p.icError) w |= 0x0800;
  if (p.mosfetLock) w |= 0x1000;
  return w;
}

export function useEnergySource() {
  const [, setTick] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [lastBleUpdateMs, setLastBleUpdateMs] = useState<number>(0);
  const [lastWifiUpdateMs, setLastWifiUpdateMs] = useState<number>(0);
  const [mosfetBusy, setMosfetBusy] = useState(false);
  const [mosfetPendingWhich, setMosfetPendingWhich] = useState<'chg' | 'dsg' | null>(null);
  const [mosfetError, setMosfetError] = useState<string | null>(null);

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

  // MOSFET state strictly from latest battery/node reply (no stale fallback to another node)
  const MOSFET_STALE_MS = 10_000;
  const selectedNodeId = esp32WifiService.selectedNodeId;
  const selectedNode = nodes.find((n) => n.id === selectedNodeId);
  const selectedNodeOnline =
    sourceKind === 'demo' ||
    sourceKind === 'ble' ||
    Boolean(selectedNode && selectedNode.online);

  const hasNodeFet = Boolean(
    selectedNode && selectedNode.fetStatus !== undefined && Number.isFinite(selectedNode.fetStatus)
  );
  const hasBmsFet = bms.fetStatusKnown !== false && (bms.fetUpdatedAtMs ?? 0) > 0;
  const useNodeFetSource = sourceKind === 'wifi' || sourceKind === 'mqtt_online' || sourceKind === 'mqtt_offline';

  let mosfetKnown = false;
  let mosfetAgeSec = 9999;
  let chargeEnabled = false;
  let dischargeEnabled = false;

  if (sourceKind === 'demo') {
    mosfetKnown = true;
    mosfetAgeSec = 0;
    chargeEnabled = hasNodeFet ? (selectedNode!.fetStatus! & 0x01) !== 0 : bms.chargeMosEnabled;
    dischargeEnabled = hasNodeFet ? (selectedNode!.fetStatus! & 0x02) !== 0 : bms.dischargeMosEnabled;
  } else if (useNodeFetSource) {
    if (hasNodeFet && selectedNode?.online) {
      mosfetKnown = true;
      chargeEnabled = (selectedNode.fetStatus! & 0x01) !== 0;
      dischargeEnabled = (selectedNode.fetStatus! & 0x02) !== 0;
      const nodeLastSeenMs =
        typeof selectedNode.lastSeenSec === 'number' && selectedNode.lastSeenSec < 9999
          ? selectedNode.lastSeenSec * 1000
          : 0;
      const sourceAgeMs =
        sourceKind === 'mqtt_online' || sourceKind === 'mqtt_offline'
          ? mqttAgeMs
          : lastWifiUpdateMs > 0
          ? Math.max(0, nowMs - lastWifiUpdateMs)
          : 0;
      const effectiveAgeMs = Math.max(nodeLastSeenMs, Number.isFinite(sourceAgeMs) ? sourceAgeMs : MOSFET_STALE_MS + 1000);
      mosfetAgeSec = Math.floor(effectiveAgeMs / 1000);
    }
  } else if (sourceKind === 'ble') {
    if (bms.fetStatusKnown !== false) {
      mosfetKnown = true;
      chargeEnabled = bms.chargeMosEnabled;
      dischargeEnabled = bms.dischargeMosEnabled;
      const bleTs = bms.fetUpdatedAtMs && bms.fetUpdatedAtMs > 0 ? bms.fetUpdatedAtMs : lastBleUpdateMs;
      mosfetAgeSec = bleTs > 0 ? Math.max(0, Math.floor((nowMs - bleTs) / 1000)) : 9999;
    }
  }

  const mosfetStale = !mosfetKnown || mosfetAgeSec * 1000 > MOSFET_STALE_MS;

  // Detect mismatch between app cached BMS object and real battery/node fetStatus (warning only, no auto-fix)
  const mismatchDetails: string[] = [];
  if (useNodeFetSource && hasNodeFet && hasBmsFet && selectedNode?.online) {
    const nodeChg = (selectedNode!.fetStatus! & 0x01) !== 0;
    const nodeDsg = (selectedNode!.fetStatus! & 0x02) !== 0;
    const fmt = (on: boolean) => (on ? t.controls.onWord : t.controls.offWord);
    if (nodeChg !== bms.chargeMosEnabled) {
      mismatchDetails.push(
        t.controls.mismatchDetail
          .replace('{label}', t.controls.chargeShort)
          .replace('{ui}', fmt(bms.chargeMosEnabled))
          .replace('{bms}', fmt(nodeChg))
      );
    }
    if (nodeDsg !== bms.dischargeMosEnabled) {
      mismatchDetails.push(
        t.controls.mismatchDetail
          .replace('{label}', t.controls.dischargeShort)
          .replace('{ui}', fmt(bms.dischargeMosEnabled))
          .replace('{bms}', fmt(nodeDsg))
      );
    }
  }

  const protWord =
    selectedNode && selectedNode.protectionStatus !== undefined
      ? selectedNode.protectionStatus
      : protectionToBitmask(bms.protection);
  const chargeReason = mosfetKnown && !chargeEnabled
    ? decodeProtectionCausesText(protWord, 'chg', lang === 'uk')
    : '';
  const dischargeReason = mosfetKnown && !dischargeEnabled
    ? decodeProtectionCausesText(protWord, 'dsg', lang === 'uk')
    : '';

  // Remote allowMosfet permission is required only for Internet MQTT control;
  // local Wi-Fi, direct BLE, and Demo allow control locally (callers still require confirmation).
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

  const clearMosfetError = useCallback(() => {
    setMosfetError(null);
  }, []);

  const applyMosfet = useCallback(
    async (nextChg: boolean, nextDsg: boolean, which?: 'chg' | 'dsg') => {
      if (!canControlMosfet || mosfetBusy) return;
      const uk = langManager.lang === 'uk';
      if (sourceKind === 'mqtt_online' && !mqttCloudService.allowMosfet) {
        setMosfetError(formatMqttMosfetError('disabled', uk));
        return;
      }
      setMosfetBusy(true);
      setMosfetPendingWhich(which ?? null);
      try {
        if (sourceKind === 'mqtt_online') {
          const mask = (!nextChg ? 0x01 : 0x00) | (!nextDsg ? 0x02 : 0x00);
          const res = await mqttCloudService.sendMosfetCommand(selectedNodeId, mask);
          if (!res.ok || !res.verified) {
            setMosfetError(formatMqttMosfetError(res.error, uk));
          } else {
            setMosfetError(null);
          }
        } else {
          await bleManager.setMosfetState(nextChg, nextDsg);
          setMosfetError(null);
        }
      } catch (e: any) {
        setMosfetError(
          e?.message || (uk ? 'Не вдалося перемкнути MOSFET' : 'Failed to switch MOSFET')
        );
      } finally {
        setMosfetBusy(false);
        setMosfetPendingWhich(null);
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
      isKnown: mosfetKnown,
      isStale: mosfetStale,
      ageSec: mosfetAgeSec,
      mismatchDetails,
      chargeReason,
      dischargeReason,
      canControl: canControlMosfet,
      disabledReason: mosfetDisabledReason,
      busy: mosfetBusy,
      pendingWhich: mosfetPendingWhich,
      error: mosfetError,
      clearError: clearMosfetError,
      applyMosfet,
    },
    refreshNow,
    forgetNode,
  };
}
